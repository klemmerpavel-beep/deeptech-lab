import type { AiGateway, ParseContext } from '../ai/ports.ts';
import { isValidIsoDate, parseRelativeDate, todayIn } from '../domain/dates.ts';
import type { Operation, OperationDraft, OperationSource, PendingConfirmation } from '../domain/types.ts';
import type { Repositories } from '../db/repositories.ts';
import { decide, type Question } from './confidence.ts';

export type Outcome =
  | { type: 'saved'; operation: Operation }
  | { type: 'question'; pending: PendingConfirmation; question: Question; reason: string }
  | { type: 'error'; message: string };

export interface PipelineDeps {
  repos: Repositories;
  ai: AiGateway;
  timezone: string;
  currency: string;
  confidenceThreshold: number;
}

/**
 * Жизненный цикл сообщения (файл №2 §6).
 *
 * Инвариант: у каждого входящего сообщения есть конечное состояние — операция
 * создана, пользователь отвечает на вопрос, или ошибка показана. Тихих потерь
 * быть не должно.
 */
export class Pipeline {
  constructor(private readonly deps: PipelineDeps) {}

  private buildContext(): ParseContext {
    const { repos, timezone, currency } = this.deps;
    const categories = repos.categories.listActive();
    const byId = new Map(categories.map((category) => [category.id, category]));

    // Подсказки «магазин → категория» берём из недавних операций: это те
    // соответствия, которые пользователь уже подтвердил своими правками.
    const merchantHints = repos.operations
      .listRecent(40)
      .filter((operation) => operation.merchant)
      .map((operation) => ({
        merchant: operation.merchant,
        categoryName: byId.get(operation.categoryId)?.name ?? '',
      }))
      .filter((hint) => hint.categoryName)
      .slice(0, 15);

    return { categories, merchantHints, today: todayIn(timezone), currency };
  }

  /** Текст → черновик → развилка по уверенности. */
  async handleText(incomingMessageId: string, text: string, source: OperationSource): Promise<Outcome> {
    const { repos, ai, timezone, currency, confidenceThreshold } = this.deps;
    repos.incoming.setState(incomingMessageId, 'processing');

    const context = this.buildContext();
    const today = context.today;

    let parse;
    try {
      parse = await ai.parser.parse(text, context);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      repos.incoming.setState(incomingMessageId, 'failed', { error: message });
      return { type: 'error', message };
    }

    // Дату определяем сами, если модель её не вернула: собственный разбор
    // относительных дат дешевле и предсказуемее повторного обращения к AI.
    const modelDate = isValidIsoDate(parse.date) ? parse.date : '';
    const occurredOn = modelDate || parseRelativeDate(text, today) || today;

    // Правило «магазин → категория» имеет приоритет над догадкой модели:
    // это накопленное знание, подтверждённое правками пользователя.
    const rememberedCategory = parse.merchant ? repos.merchantRules.lookup(parse.merchant) : null;
    const categoryId = rememberedCategory ?? (parse.categoryId || null);
    const categoryConfidence = rememberedCategory ? 1 : parse.categoryConfidence;

    const draft: OperationDraft = {
      kind: parse.kind === 'income' ? 'income' : 'expense',
      amountMinor: parse.amountMinor || null,
      occurredOn,
      categoryId,
      categoryCandidates: parse.categoryCandidates,
      merchant: parse.merchant,
      description: parse.description || text.slice(0, 200),
      amountCandidates: parse.amountCandidates,
      amountConfidence: parse.amountConfidence,
      categoryConfidence,
    };

    const decision = decide(
      { ...parse, categoryConfidence },
      draft,
      {
        threshold: confidenceThreshold,
        currency,
        categoryHistory: categoryId
          ? repos.operations.recentInCategory(categoryId, 20).map((operation) => operation.amountMinor)
          : [],
        categories: context.categories,
      },
    );

    if (decision.action === 'ask') {
      const pending = repos.pending.create(incomingMessageId, decision.draft, decision.reason);
      repos.incoming.setState(incomingMessageId, 'awaiting');
      return { type: 'question', pending, question: decision.question, reason: decision.reason };
    }

    const operation = this.commit(decision.draft, source, false);
    repos.incoming.setState(incomingMessageId, 'done', { operationId: operation.id });
    return { type: 'saved', operation };
  }

  /** Создаёт операцию из черновика. Черновик обязан быть полным. */
  commit(draft: OperationDraft, source: OperationSource, requiredConfirmation: boolean): Operation {
    const { repos, currency } = this.deps;
    if (!draft.amountMinor || !draft.categoryId) {
      throw new Error('Черновик без суммы или категории не может стать операцией');
    }

    const operation = repos.operations.create({
      kind: draft.kind,
      amountMinor: draft.amountMinor,
      currency,
      occurredOn: draft.occurredOn,
      categoryId: draft.categoryId,
      description: draft.description,
      merchant: draft.merchant,
      source,
      parseConfidence: Math.min(draft.amountConfidence, draft.categoryConfidence),
      requiredConfirmation,
    });

    if (draft.merchant) repos.merchantRules.remember(draft.merchant, draft.categoryId);
    return operation;
  }

  /**
   * Правка операции. Если менялась категория и известен магазин — обновляем
   * правило: следующая встреча того же магазина применит исправленную
   * категорию (файл №2 §10).
   */
  edit(
    operationId: string,
    patch: Partial<Pick<Operation, 'amountMinor' | 'categoryId' | 'occurredOn' | 'description'>>,
  ): Operation | null {
    const { repos } = this.deps;
    const updated = repos.operations.update(operationId, patch);
    if (updated && patch.categoryId && updated.merchant) {
      repos.merchantRules.remember(updated.merchant, patch.categoryId);
    }
    return updated;
  }
}
