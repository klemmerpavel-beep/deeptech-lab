import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ParseResult } from '../ai/ports.ts';
import type { Category, OperationDraft } from '../domain/types.ts';
import { decide, isAnomalous, type ConfidenceOptions } from './confidence.ts';

const CATEGORIES: Category[] = [
  { id: 'dining', name: 'Кафе и рестораны', kind: 'expense', isBuiltin: true, sortOrder: 1, archivedAt: null },
  { id: 'groceries', name: 'Продукты', kind: 'expense', isBuiltin: true, sortOrder: 2, archivedAt: null },
  { id: 'transport', name: 'Транспорт', kind: 'expense', isBuiltin: true, sortOrder: 3, archivedAt: null },
  { id: 'salary', name: 'Зарплата', kind: 'income', isBuiltin: true, sortOrder: 4, archivedAt: null },
];

function options(overrides: Partial<ConfidenceOptions> = {}): ConfidenceOptions {
  return {
    threshold: 0.75,
    currency: 'RUB',
    categoryHistory: [],
    categories: CATEGORIES,
    ...overrides,
  };
}

function parse(overrides: Partial<ParseResult> = {}): ParseResult {
  return {
    kind: 'expense',
    amountMinor: 35000,
    amountCandidates: [35000],
    date: '2026-07-28',
    categoryId: 'dining',
    categoryCandidates: ['dining', 'groceries'],
    merchant: '',
    description: 'кофе',
    amountConfidence: 0.95,
    categoryConfidence: 0.92,
    ...overrides,
  };
}

function draft(overrides: Partial<OperationDraft> = {}): OperationDraft {
  return {
    kind: 'expense',
    amountMinor: 35000,
    occurredOn: '2026-07-28',
    categoryId: 'dining',
    categoryCandidates: ['dining', 'groceries'],
    merchant: '',
    description: 'кофе',
    amountCandidates: [35000],
    amountConfidence: 0.95,
    categoryConfidence: 0.92,
    ...overrides,
  };
}

test('уверенный разбор сохраняется молча — это главное преимущество продукта', () => {
  const decision = decide(parse(), draft(), options());
  assert.equal(decision.action, 'save');
});

test('сообщение не о деньгах не создаёт операцию', () => {
  const decision = decide(
    parse({ kind: 'unclear', amountMinor: 0, amountCandidates: [] }),
    draft({ amountMinor: null }),
    options(),
  );
  assert.equal(decision.action, 'ask');
  assert.equal(decision.action === 'ask' && decision.question.type, 'not_financial');
});

test('без суммы бот спрашивает сумму', () => {
  const decision = decide(
    parse({ amountMinor: 0, amountCandidates: [] }),
    draft({ amountMinor: null }),
    options(),
  );
  assert.equal(decision.action === 'ask' && decision.question.type, 'clarify_amount');
});

test('несколько чисел — бот предлагает выбрать кнопками', () => {
  const decision = decide(
    parse({ amountCandidates: [20000, 35000] }),
    draft({ amountCandidates: [20000, 35000] }),
    options(),
  );
  assert.equal(decision.action, 'ask');
  assert.equal(decision.action === 'ask' && decision.question.type, 'choose_amount');
  assert.deepEqual(
    decision.action === 'ask' && decision.question.type === 'choose_amount'
      ? decision.question.options
      : [],
    [20000, 35000],
  );
});

test('низкая уверенность в категории — вопрос с вариантами', () => {
  const decision = decide(
    parse({ categoryConfidence: 0.4 }),
    draft({ categoryConfidence: 0.4 }),
    options(),
  );
  assert.equal(decision.action, 'ask');
  assert.equal(decision.action === 'ask' && decision.question.type, 'choose_category');
});

test('вариантов категории всегда несколько — пользователю есть из чего выбрать', () => {
  const decision = decide(
    parse({ categoryConfidence: 0.3, categoryCandidates: [] }),
    draft({ categoryConfidence: 0.3, categoryCandidates: [] }),
    options(),
  );
  const optionsShown =
    decision.action === 'ask' && decision.question.type === 'choose_category'
      ? decision.question.options
      : [];
  assert.ok(optionsShown.length >= 2);
  assert.ok(
    optionsShown.every((category) => category.kind === 'expense'),
    'для расхода не предлагаем категории доходов',
  );
});

test('порог настраивается: тот же разбор при высоком пороге уходит на подтверждение', () => {
  const strict = decide(parse({ categoryConfidence: 0.8 }), draft(), options({ threshold: 0.9 }));
  const lenient = decide(parse({ categoryConfidence: 0.8 }), draft(), options({ threshold: 0.5 }));
  assert.equal(strict.action, 'ask');
  assert.equal(lenient.action, 'save');
});

test('аномально крупная сумма требует подтверждения — защита от опечатки в разряде', () => {
  const history = [30000, 35000, 40000, 32000, 38000];
  assert.equal(isAnomalous(35000, history), false);
  assert.equal(isAnomalous(3500000, history), true);

  const decision = decide(
    parse({ amountMinor: 3500000, amountCandidates: [3500000] }),
    draft({ amountMinor: 3500000, amountCandidates: [3500000] }),
    options({ categoryHistory: history }),
  );
  assert.equal(decision.action, 'ask');
});

test('на короткой истории механика аномалий молчит', () => {
  assert.equal(isAnomalous(3500000, [30000, 35000]), false, 'по двум операциям норма не определена');
  const decision = decide(
    parse({ amountMinor: 3500000, amountCandidates: [3500000] }),
    draft({ amountMinor: 3500000, amountCandidates: [3500000] }),
    options({ categoryHistory: [30000, 35000] }),
  );
  assert.equal(decision.action, 'save');
});

test('доход разбирается так же, как расход', () => {
  const decision = decide(
    parse({ kind: 'income', categoryId: 'salary', amountMinor: 12000000, amountCandidates: [12000000] }),
    draft({ kind: 'income', categoryId: 'salary', amountMinor: 12000000, amountCandidates: [12000000] }),
    options(),
  );
  assert.equal(decision.action, 'save');
});
