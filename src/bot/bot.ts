import { Bot, InlineKeyboard, type Context } from 'grammy';

import type { Config } from '../config.ts';
import type { AiGateway } from '../ai/ports.ts';
import { decide } from '../core/confidence.ts';
import { Pipeline, type Outcome } from '../core/pipeline.ts';
import { TaskQueue } from '../core/queue.ts';
import { shiftDays, todayIn } from '../domain/dates.ts';
import { formatAmount, parseAmount } from '../domain/money.ts';
import type { Operation } from '../domain/types.ts';
import type { Repositories } from '../db/repositories.ts';
import {
  categoryPicker,
  datePicker,
  editMenu,
  operationCard,
  questionCard,
  escapeHtml,
} from './cards.ts';

/**
 * Режим ожидания текстового ответа. Живёт в памяти: при перезапуске бота
 * пользователь просто пишет сумму заново, а незавершённые подтверждения
 * остаются в базе и никуда не пропадают.
 */
type InputMode =
  | { kind: 'operation_amount'; operationId: string }
  | { kind: 'operation_description'; operationId: string }
  | { kind: 'pending_amount'; pendingId: string };

export interface BotDeps {
  config: Config;
  repos: Repositories;
  ai: AiGateway;
}

export function createBot(deps: BotDeps): Bot {
  const { config, repos, ai } = deps;
  const bot = new Bot(config.telegram.token);

  const pipeline = new Pipeline({
    repos,
    ai,
    timezone: config.timezone,
    currency: config.currency,
    confidenceThreshold: config.confidenceThreshold,
  });

  const queue = new TaskQueue({
    maxAttempts: 3,
    baseDelayMs: 1000,
    onError: (error, attempt, willRetry) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        `[queue] попытка ${attempt} не удалась${willRetry ? ', повторяю' : ', попытки исчерпаны'}: ${message}`,
      );
    },
  });

  let inputMode: InputMode | null = null;

  const categoryName = (id: string): string => repos.categories.find(id)?.name ?? 'Без категории';

  async function sendOutcome(ctx: Context, outcome: Outcome): Promise<void> {
    switch (outcome.type) {
      case 'saved': {
        const card = operationCard(
          outcome.operation,
          categoryName(outcome.operation.categoryId),
          config.timezone,
        );
        await ctx.reply(card.text, { reply_markup: card.keyboard, parse_mode: 'HTML' });
        break;
      }
      case 'question': {
        const card = questionCard(
          outcome.pending,
          outcome.question,
          config.currency,
          config.timezone,
        );
        if (outcome.question.type === 'clarify_amount') {
          inputMode = { kind: 'pending_amount', pendingId: outcome.pending.id };
        }
        await ctx.reply(card.text, { reply_markup: card.keyboard });
        break;
      }
      case 'error':
        await ctx.reply(
          `Не смог разобрать сообщение: ${outcome.message}\n\nПопробуйте ещё раз или напишите трату явно — например «кофе 350».`,
        );
        break;
    }
  }

  /* ── Доступ ────────────────────────────────────────────────────────────
     Бот принимает сообщения только от одного разрешённого аккаунта (NFR-16).
     Это единственная граница доступа к вводу данных, и она обязательна. */
  bot.use(async (ctx, next) => {
    const userId = ctx.from?.id;
    if (userId !== config.telegram.ownerId) {
      if (userId) {
        console.warn(`[access] сообщение от постороннего пользователя id=${userId} — проигнорировано`);
      }
      return;
    }
    await next();
  });

  /* ── Команды ───────────────────────────────────────────────────────── */

  bot.command('start', async (ctx) => {
    await ctx.reply(
      'Онлайн Кошелёк на связи.\n\n' +
        'Просто пишите траты как обычное сообщение — «кофе 350», «заправка 2 тысячи вчера». ' +
        'Доходы тоже: «зарплата 120000».\n\n' +
        'Если я уверен — сохраню молча. Если нет — спрошу кнопками.\n\n' +
        '/categories — справочник категорий\n' +
        '/recent — последние операции\n' +
        '/metrics — как идут дела с учётом',
    );
  });

  bot.command('help', async (ctx) => {
    const voice = ai.speech
      ? 'Голосовые принимаю — наговорите трату, распознаю и разберу.'
      : 'Голосовые пока не принимаю: распознавание речи не настроено (переменная STT_API_KEY).';
    await ctx.reply(
      `Что я умею сейчас (очередь 1):\n\n` +
        `• текстовые сообщения о тратах и доходах\n` +
        `• ${voice}\n` +
        `• правка любой операции кнопкой «Исправить»\n` +
        `• справочник из 18 категорий расходов и 5 категорий доходов\n\n` +
        `Фото чеков, аналитика и еженедельная сводка появятся в следующих очередях.`,
    );
  });

  bot.command('categories', async (ctx) => {
    const expense = repos.categories.listActive('expense');
    const income = repos.categories.listActive('income');
    await ctx.reply(
      `<b>Расходы</b>\n${expense.map((category) => `• ${escapeHtml(category.name)}`).join('\n')}\n\n` +
        `<b>Доходы</b>\n${income.map((category) => `• ${escapeHtml(category.name)}`).join('\n')}`,
      { parse_mode: 'HTML' },
    );
  });

  bot.command('recent', async (ctx) => {
    const operations = repos.operations.listRecent(10);
    if (operations.length === 0) {
      await ctx.reply('Пока ни одной операции. Напишите первую — например «кофе 350».');
      return;
    }
    const lines = operations.map((operation) => {
      const sign = operation.kind === 'income' ? '+' : '−';
      return `${operation.occurredOn}  ${sign}${formatAmount(operation.amountMinor, operation.currency)} · ${categoryName(operation.categoryId)}`;
    });
    await ctx.reply(lines.join('\n'));
  });

  /**
   * Метрики критерия успеха (файл №1 §11). Они же — обратная связь для
   * настройки порога уверенности: много подтверждений значит порог завышен,
   * много ручных правок — занижен.
   */
  bot.command('metrics', async (ctx) => {
    const metrics = repos.operations.metrics();
    if (metrics.total === 0) {
      await ctx.reply('Метрики появятся после первой операции.');
      return;
    }
    const today = todayIn(config.timezone);
    const daysSince = metrics.lastOperationOn
      ? Math.round(
          (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${metrics.lastOperationOn}T00:00:00Z`)) /
            86_400_000,
        )
      : null;
    const percent = (part: number): string => `${Math.round((part / metrics.total) * 100)}%`;
    const weeks = repos.operations.weeklyCounts(4);

    await ctx.reply(
      `Операций всего: ${metrics.total}\n` +
        `Дней с последней операции: ${daysSince ?? '—'}\n` +
        `Без ручной правки: ${percent(metrics.withoutManualEdit)}\n` +
        `Потребовали подтверждения: ${percent(metrics.requiredConfirmation)}\n\n` +
        `По неделям: ${weeks.map((week) => week.count).join(' · ') || '—'}\n\n` +
        `Порог уверенности сейчас ${config.confidenceThreshold}. ` +
        `Если подтверждений заметно больше 20% — порог завышен; если много ручных правок — занижен.`,
    );
  });

  /* ── Ввод ──────────────────────────────────────────────────────────── */

  bot.on('message:text', async (ctx) => {
    const claimed = repos.incoming.claim(ctx.chat.id, ctx.message.message_id, 'text');
    if (!claimed) return; // повторная доставка того же сообщения (NFR-13)

    const text = ctx.message.text.trim();

    // Ожидаем конкретный ответ — сумму или описание.
    if (inputMode) {
      const mode = inputMode;
      inputMode = null;
      const handled = await handleAwaitedInput(ctx, mode, text);
      repos.incoming.setState(claimed.id, handled ? 'done' : 'ignored');
      if (handled) return;
    }

    await ctx.replyWithChatAction('typing');
    queue.push({
      run: async () => {
        const outcome = await pipeline.handleText(claimed.id, text, 'text');
        await sendOutcome(ctx, outcome);
      },
      onFinalFailure: async () => {
        repos.incoming.setState(claimed.id, 'failed', { error: 'исчерпаны попытки разбора' });
        await ctx.reply('Не получилось разобрать сообщение даже с повторами. Попробуйте ещё раз чуть позже.');
      },
    });
  });

  bot.on('message:voice', async (ctx) => {
    const claimed = repos.incoming.claim(ctx.chat.id, ctx.message.message_id, 'voice');
    if (!claimed) return;

    if (!ai.speech) {
      repos.incoming.setState(claimed.id, 'ignored');
      await ctx.reply(
        'Голосовые пока не принимаю — распознавание речи не настроено. Напишите трату текстом, например «кофе 350».',
      );
      return;
    }

    await ctx.replyWithChatAction('typing');
    const speech = ai.speech;

    queue.push({
      run: async () => {
        const file = await ctx.getFile();
        if (!file.file_path) throw new Error('Telegram не отдал путь к файлу');
        const url = `https://api.telegram.org/file/bot${config.telegram.token}/${file.file_path}`;
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Не удалось скачать голосовое: ${response.status}`);
        const audio = new Uint8Array(await response.arrayBuffer());

        const transcript = await speech.transcribe(audio, 'voice.ogg');
        // Показываем распознанный текст: пользователь должен видеть, что
        // именно услышала система (файл №1, US-02).
        await ctx.reply(`🎙 «${escapeHtml(transcript)}»`, { parse_mode: 'HTML' });

        const outcome = await pipeline.handleText(claimed.id, transcript, 'voice');
        await sendOutcome(ctx, outcome);
      },
      onFinalFailure: async () => {
        repos.incoming.setState(claimed.id, 'failed', { error: 'не удалось распознать голосовое' });
        await ctx.reply('Не смог распознать голосовое. Напишите трату текстом — например «кофе 350».');
      },
    });
  });

  bot.on(['message:photo', 'message:document', 'message:video', 'message:audio'], async (ctx) => {
    const claimed = repos.incoming.claim(ctx.chat.id, ctx.message.message_id, 'unsupported');
    if (!claimed) return;
    repos.incoming.setState(claimed.id, 'ignored');
    await ctx.reply(
      'Пока понимаю текст и голосовые. Фото чеков появятся в следующей очереди — ' +
        'а сейчас напишите трату сообщением, например «продукты 1250».',
    );
  });

  /* ── Ответы на карточки ────────────────────────────────────────────── */

  async function handleAwaitedInput(ctx: Context, mode: InputMode, text: string): Promise<boolean> {
    if (mode.kind === 'operation_description') {
      const updated = pipeline.edit(mode.operationId, { description: text });
      if (!updated) return false;
      const card = operationCard(updated, categoryName(updated.categoryId), config.timezone);
      await ctx.reply(card.text, { reply_markup: card.keyboard, parse_mode: 'HTML' });
      return true;
    }

    const amount = parseAmount(text);
    if (amount === null || amount <= 0) {
      await ctx.reply('Не понял сумму. Пришлите числом — например «350» или «1250,50».');
      inputMode = mode; // остаёмся в том же режиме, вопрос не потерян
      return true;
    }

    if (mode.kind === 'operation_amount') {
      const updated = pipeline.edit(mode.operationId, { amountMinor: amount });
      if (!updated) return false;
      const card = operationCard(updated, categoryName(updated.categoryId), config.timezone);
      await ctx.reply(card.text, { reply_markup: card.keyboard, parse_mode: 'HTML' });
      return true;
    }

    // pending_amount: у черновика появилась сумма — прогоняем правила заново.
    const pending = repos.pending.get(mode.pendingId);
    if (!pending) return false;
    const draft = { ...pending.draft, amountMinor: amount, amountCandidates: [amount], amountConfidence: 1 };
    repos.pending.updateDraft(pending.id, draft);
    await resolvePending(ctx, pending.id);
    return true;
  }

  /**
   * Пробует завершить черновик. Если данных хватает — создаёт операцию,
   * если нет — задаёт следующий вопрос. Так карточка-вопрос не может
   * зациклиться и не может потеряться.
   */
  async function resolvePending(ctx: Context, pendingId: string): Promise<void> {
    const pending = repos.pending.get(pendingId);
    if (!pending) return;
    const draft = pending.draft;

    if (draft.amountMinor && draft.categoryId) {
      const operation = pipeline.commit(draft, 'text', true);
      repos.incoming.setState(pending.incomingMessageId, 'done', { operationId: operation.id });
      repos.pending.delete(pending.id);
      const card = operationCard(operation, categoryName(operation.categoryId), config.timezone);
      await ctx.reply(card.text, { reply_markup: card.keyboard, parse_mode: 'HTML' });
      return;
    }

    const categories = repos.categories.listActive(draft.kind);
    const next = decide(
      {
        kind: draft.kind,
        amountMinor: draft.amountMinor ?? 0,
        amountCandidates: draft.amountCandidates,
        date: draft.occurredOn,
        categoryId: draft.categoryId ?? '',
        categoryCandidates: draft.categoryCandidates,
        merchant: draft.merchant,
        description: draft.description,
        amountConfidence: draft.amountConfidence,
        categoryConfidence: draft.categoryConfidence,
      },
      draft,
      {
        threshold: config.confidenceThreshold,
        currency: config.currency,
        categoryHistory: [],
        categories,
      },
    );

    if (next.action === 'save') {
      await resolvePending(ctx, pendingId);
      return;
    }

    const card = questionCard(
      { ...pending, reason: next.reason },
      next.question,
      config.currency,
      config.timezone,
    );
    if (next.question.type === 'clarify_amount') {
      inputMode = { kind: 'pending_amount', pendingId: pending.id };
    }
    await ctx.reply(card.text, { reply_markup: card.keyboard });
  }

  /* ── Кнопки ────────────────────────────────────────────────────────── */

  function parseCallback(data: string): { action: string; args: string[] } {
    const [action = '', ...args] = data.split(':');
    return { action, args };
  }

  async function withOperation(
    ctx: Context,
    operationId: string | undefined,
    action: (operation: Operation) => Promise<void>,
  ): Promise<void> {
    const operation = operationId ? repos.operations.get(operationId) : null;
    if (!operation) {
      await ctx.answerCallbackQuery({ text: 'Операция уже удалена' });
      return;
    }
    await action(operation);
  }

  bot.on('callback_query:data', async (ctx) => {
    const { action, args } = parseCallback(ctx.callbackQuery.data);

    switch (action) {
      case 'fix':
        await withOperation(ctx, args[0], async (operation) => {
          const menu = editMenu(operation);
          await ctx.editMessageText(menu.text, { reply_markup: menu.keyboard });
          await ctx.answerCallbackQuery();
        });
        return;

      case 'close':
        await withOperation(ctx, args[0], async (operation) => {
          const card = operationCard(operation, categoryName(operation.categoryId), config.timezone);
          await ctx.editMessageText(card.text, {
            reply_markup: card.keyboard,
            parse_mode: 'HTML',
          });
          await ctx.answerCallbackQuery();
        });
        return;

      case 'fixcat':
        await withOperation(ctx, args[0], async (operation) => {
          const picker = categoryPicker(operation.id, repos.categories.listActive(operation.kind));
          await ctx.editMessageText(picker.text, { reply_markup: picker.keyboard });
          await ctx.answerCallbackQuery();
        });
        return;

      case 'setcat': {
        const [operationId, categoryId] = args;
        if (!operationId || !categoryId) return;
        const updated = pipeline.edit(operationId, { categoryId });
        if (!updated) {
          await ctx.answerCallbackQuery({ text: 'Операция уже удалена' });
          return;
        }
        const card = operationCard(updated, categoryName(updated.categoryId), config.timezone);
        await ctx.editMessageText(card.text, { reply_markup: card.keyboard, parse_mode: 'HTML' });
        await ctx.answerCallbackQuery({ text: 'Категория обновлена' });
        return;
      }

      case 'fixdate':
        await withOperation(ctx, args[0], async (operation) => {
          const picker = datePicker(operation.id);
          await ctx.editMessageText(picker.text, { reply_markup: picker.keyboard });
          await ctx.answerCallbackQuery();
        });
        return;

      case 'setdate': {
        const [operationId, offset] = args;
        if (!operationId || offset === undefined) return;
        const occurredOn = shiftDays(todayIn(config.timezone), -Number(offset));
        const updated = pipeline.edit(operationId, { occurredOn });
        if (!updated) {
          await ctx.answerCallbackQuery({ text: 'Операция уже удалена' });
          return;
        }
        const card = operationCard(updated, categoryName(updated.categoryId), config.timezone);
        await ctx.editMessageText(card.text, { reply_markup: card.keyboard, parse_mode: 'HTML' });
        await ctx.answerCallbackQuery({ text: 'Дата обновлена' });
        return;
      }

      case 'fixamt':
        await withOperation(ctx, args[0], async (operation) => {
          inputMode = { kind: 'operation_amount', operationId: operation.id };
          await ctx.answerCallbackQuery();
          await ctx.reply('Пришлите правильную сумму сообщением.');
        });
        return;

      case 'fixdesc':
        await withOperation(ctx, args[0], async (operation) => {
          inputMode = { kind: 'operation_description', operationId: operation.id };
          await ctx.answerCallbackQuery();
          await ctx.reply('Пришлите новое описание сообщением.');
        });
        return;

      case 'del': {
        const operationId = args[0];
        if (!operationId) return;
        const keyboard = new InlineKeyboard()
          .text('Да, удалить', `delyes:${operationId}`)
          .text('Отмена', `close:${operationId}`);
        await ctx.editMessageText('Удалить операцию?', { reply_markup: keyboard });
        await ctx.answerCallbackQuery();
        return;
      }

      case 'delyes': {
        const operationId = args[0];
        if (!operationId) return;
        repos.operations.delete(operationId);
        await ctx.editMessageText('Операция удалена.');
        await ctx.answerCallbackQuery({ text: 'Удалено' });
        return;
      }

      /* Ответы на карточку-вопрос */

      case 'pcat': {
        const [pendingId, categoryId] = args;
        if (!pendingId || !categoryId) return;
        const pending = repos.pending.get(pendingId);
        if (!pending) {
          await ctx.answerCallbackQuery({ text: 'Вопрос уже закрыт' });
          return;
        }
        repos.pending.updateDraft(pendingId, {
          ...pending.draft,
          categoryId,
          categoryConfidence: 1,
        });
        await ctx.deleteMessage().catch(() => undefined);
        await ctx.answerCallbackQuery();
        await resolvePending(ctx, pendingId);
        return;
      }

      case 'pcatall': {
        const pendingId = args[0];
        if (!pendingId) return;
        const pending = repos.pending.get(pendingId);
        if (!pending) {
          await ctx.answerCallbackQuery({ text: 'Вопрос уже закрыт' });
          return;
        }
        const categories = repos.categories.listActive(pending.draft.kind);
        const keyboard = new InlineKeyboard();
        categories.forEach((category, index) => {
          keyboard.text(category.name, `pcat:${pendingId}:${category.id}`);
          if (index % 2 === 1) keyboard.row();
        });
        keyboard.row().text('Отменить', `pdrop:${pendingId}`);
        await ctx.editMessageText('Выберите категорию:', { reply_markup: keyboard });
        await ctx.answerCallbackQuery();
        return;
      }

      case 'pamt': {
        const [pendingId, indexRaw] = args;
        if (!pendingId || indexRaw === undefined) return;
        const pending = repos.pending.get(pendingId);
        if (!pending) {
          await ctx.answerCallbackQuery({ text: 'Вопрос уже закрыт' });
          return;
        }
        const chosen = pending.draft.amountCandidates[Number(indexRaw)] ?? pending.draft.amountMinor;
        if (!chosen) return;
        repos.pending.updateDraft(pendingId, {
          ...pending.draft,
          amountMinor: chosen,
          amountCandidates: [chosen],
          amountConfidence: 1,
        });
        await ctx.deleteMessage().catch(() => undefined);
        await ctx.answerCallbackQuery();
        await resolvePending(ctx, pendingId);
        return;
      }

      case 'pdrop': {
        const pendingId = args[0];
        if (!pendingId) return;
        const pending = repos.pending.get(pendingId);
        if (pending) {
          repos.incoming.setState(pending.incomingMessageId, 'ignored');
          repos.pending.delete(pendingId);
        }
        if (inputMode?.kind === 'pending_amount' && inputMode.pendingId === pendingId) {
          inputMode = null;
        }
        await ctx.editMessageText('Отменено — операция не создана.');
        await ctx.answerCallbackQuery();
        return;
      }

      default:
        await ctx.answerCallbackQuery();
    }
  });

  bot.catch((error) => {
    console.error('[bot] необработанная ошибка:', error.error);
  });

  return bot;
}
