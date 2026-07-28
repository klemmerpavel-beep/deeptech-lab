import { formatAmount } from '../domain/money.ts';
import type { Category, OperationDraft } from '../domain/types.ts';
import type { ParseResult } from '../ai/ports.ts';

/**
 * Правила уверенности (файл №2 §7).
 *
 * На этом разделе держится главное продуктовое решение: система сохраняет
 * молча, когда уверена, и спрашивает кнопками, когда нет. Порог задаётся
 * конфигурацией, а не зашивается в код — он подбирается опытным путём в первые
 * недели использования, и система сама считает две метрики обратной связи:
 * долю операций, ушедших на подтверждение, и долю исправленных вручную.
 */

export type Question =
  | { type: 'choose_amount'; options: number[] }
  | { type: 'choose_category'; options: Category[] }
  | { type: 'clarify_amount' }
  | { type: 'not_financial' };

export type Decision =
  | { action: 'save'; draft: OperationDraft }
  | { action: 'ask'; draft: OperationDraft; reason: string; question: Question };

export interface ConfidenceOptions {
  threshold: number;
  currency: string;
  /** Суммы предыдущих операций в этой категории — для проверки на аномалию. */
  categoryHistory: number[];
  categories: Category[];
}

/**
 * Защита от опечатки в разряде: сумма, во много раз превышающая обычную для
 * этой категории, требует подтверждения. На короткой истории механика молчит —
 * «обычный уровень» на трёх операциях ещё не определён.
 */
const ANOMALY_MULTIPLIER = 10;
const ANOMALY_MIN_SAMPLES = 5;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

export function isAnomalous(amountMinor: number, history: number[]): boolean {
  if (history.length < ANOMALY_MIN_SAMPLES) return false;
  const typical = median(history);
  if (typical <= 0) return false;
  return amountMinor > typical * ANOMALY_MULTIPLIER;
}

/** 2–3 наиболее вероятные категории для кнопок при низкой уверенности. */
function candidateCategories(parse: ParseResult, options: ConfidenceOptions): Category[] {
  const byId = new Map(options.categories.map((category) => [category.id, category]));
  const kind = parse.kind === 'income' ? 'income' : 'expense';

  const suggested = parse.categoryCandidates
    .map((id) => byId.get(id))
    .filter((category): category is Category => category !== undefined && category.kind === kind);

  if (suggested.length >= 2) return suggested.slice(0, 3);

  // Добираем до трёх вариантов остальными категориями того же типа, чтобы
  // пользователю всегда было из чего выбрать, не проваливаясь в «Другая».
  const filler = options.categories.filter(
    (category) => category.kind === kind && !suggested.some((item) => item.id === category.id),
  );
  return [...suggested, ...filler].slice(0, 3);
}

export function decide(
  parse: ParseResult,
  draft: OperationDraft,
  options: ConfidenceOptions,
): Decision {
  // 1. Сообщение вообще не о деньгах — операция не создаётся.
  if (parse.kind === 'unclear') {
    return {
      action: 'ask',
      draft,
      reason: 'Не похоже на трату или доход',
      question: { type: 'not_financial' },
    };
  }

  // 2. Сумма не найдена.
  if (!draft.amountMinor) {
    return {
      action: 'ask',
      draft,
      reason: 'Не понял сумму',
      question: { type: 'clarify_amount' },
    };
  }

  // 3. Несколько чисел, каждое могло быть суммой.
  if (parse.amountCandidates.length > 1) {
    return {
      action: 'ask',
      draft,
      reason: 'В сообщении несколько чисел — какое из них сумма?',
      question: { type: 'choose_amount', options: parse.amountCandidates.slice(0, 4) },
    };
  }

  // 4. Сумма аномально велика для этой категории — вероятна опечатка в разряде.
  if (isAnomalous(draft.amountMinor, options.categoryHistory)) {
    return {
      action: 'ask',
      draft,
      reason: `${formatAmount(draft.amountMinor, options.currency)} — заметно больше обычного для этой категории. Подтвердить?`,
      question: { type: 'choose_amount', options: [draft.amountMinor] },
    };
  }

  // 5. Категория определена неуверенно.
  if (!draft.categoryId || parse.categoryConfidence < options.threshold) {
    return {
      action: 'ask',
      draft,
      reason: 'Не уверен в категории',
      question: { type: 'choose_category', options: candidateCategories(parse, options) },
    };
  }

  // 6. Сумма извлечена неуверенно, даже если кандидат один.
  if (parse.amountConfidence < options.threshold) {
    return {
      action: 'ask',
      draft,
      reason: 'Не уверен в сумме',
      question: { type: 'choose_amount', options: [draft.amountMinor] },
    };
  }

  return { action: 'save', draft };
}
