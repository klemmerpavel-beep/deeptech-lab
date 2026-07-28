import assert from 'node:assert/strict';
import { test } from 'node:test';

import { openDatabase } from './index.ts';
import { createRepositories } from './repositories.ts';

function freshRepos() {
  const db = openDatabase(':memory:');
  return { db, repos: createRepositories(db) };
}

test('справочник категорий заполняется при первом запуске', () => {
  const { repos, db } = freshRepos();
  const expense = repos.categories.listActive('expense');
  const income = repos.categories.listActive('income');
  assert.equal(expense.length, 18);
  assert.equal(income.length, 5);
  db.close();
});

test('повторная доставка сообщения не создаёт вторую операцию (NFR-13)', () => {
  const { repos, db } = freshRepos();

  const first = repos.incoming.claim(42, 1001, 'text');
  assert.ok(first, 'первая доставка принимается');

  const duplicate = repos.incoming.claim(42, 1001, 'text');
  assert.equal(duplicate, null, 'повторная доставка того же сообщения отбрасывается');

  const otherChat = repos.incoming.claim(43, 1001, 'text');
  assert.ok(otherChat, 'то же message_id в другом чате — другое сообщение');

  db.close();
});

test('категории архивируются, а не удаляются — прошлые периоды не рассыпаются', () => {
  const { repos, db } = freshRepos();

  const operation = repos.operations.create({
    kind: 'expense',
    amountMinor: 35000,
    currency: 'RUB',
    occurredOn: '2026-07-28',
    categoryId: 'dining',
    description: 'кофе',
    merchant: '',
    source: 'text',
    parseConfidence: 0.9,
    requiredConfirmation: false,
  });

  repos.categories.archive('dining');

  assert.equal(
    repos.categories.listActive('expense').some((category) => category.id === 'dining'),
    false,
    'заархивированная категория не предлагается для новых операций',
  );
  assert.equal(
    repos.operations.get(operation.id)?.categoryId,
    'dining',
    'историческая операция сохраняет категорию',
  );
  assert.equal(repos.categories.find('dining')?.name, 'Кафе и рестораны');

  db.close();
});

test('правка ставит признак ручного вмешательства — он нужен метрикам', () => {
  const { repos, db } = freshRepos();

  const operation = repos.operations.create({
    kind: 'expense',
    amountMinor: 35000,
    currency: 'RUB',
    occurredOn: '2026-07-28',
    categoryId: 'dining',
    description: 'кофе',
    merchant: '',
    source: 'text',
    parseConfidence: 0.9,
    requiredConfirmation: false,
  });
  assert.equal(operation.editedManually, false);

  const updated = repos.operations.update(operation.id, { amountMinor: 40000 });
  assert.equal(updated?.amountMinor, 40000);
  assert.equal(updated?.editedManually, true);
  assert.equal(updated?.categoryId, 'dining', 'непереданные поля не затираются');

  db.close();
});

test('правило «магазин → категория» перезаписывается правкой пользователя', () => {
  const { repos, db } = freshRepos();

  repos.merchantRules.remember('Пятёрочка', 'groceries');
  assert.equal(repos.merchantRules.lookup('пятёрочка'), 'groceries', 'регистр не важен');
  assert.equal(repos.merchantRules.lookup('  Пятёрочка  '), 'groceries', 'пробелы не важны');

  repos.merchantRules.remember('Пятёрочка', 'household');
  assert.equal(repos.merchantRules.lookup('Пятёрочка'), 'household', 'исправление применяется');

  assert.equal(repos.merchantRules.lookup('Магнит'), null);

  db.close();
});

test('метрики считают долю операций без правки и с подтверждением', () => {
  const { repos, db } = freshRepos();

  const base = {
    kind: 'expense' as const,
    currency: 'RUB',
    occurredOn: '2026-07-28',
    categoryId: 'dining',
    description: '',
    merchant: '',
    source: 'text' as const,
    parseConfidence: 0.9,
  };

  repos.operations.create({ ...base, amountMinor: 10000, requiredConfirmation: false });
  repos.operations.create({ ...base, amountMinor: 20000, requiredConfirmation: true });
  const third = repos.operations.create({ ...base, amountMinor: 30000, requiredConfirmation: false });
  repos.operations.update(third.id, { amountMinor: 35000 });

  const metrics = repos.operations.metrics();
  assert.equal(metrics.total, 3);
  assert.equal(metrics.withoutManualEdit, 2);
  assert.equal(metrics.requiredConfirmation, 1);
  assert.equal(metrics.lastOperationOn, '2026-07-28');

  db.close();
});

test('черновик переживает перезагрузку: он хранится в базе, а не в памяти', () => {
  const { repos, db } = freshRepos();

  const message = repos.incoming.claim(42, 2002, 'text');
  assert.ok(message);

  const pending = repos.pending.create(
    message.id,
    {
      kind: 'expense',
      amountMinor: null,
      occurredOn: '2026-07-28',
      categoryId: 'dining',
      categoryCandidates: ['dining'],
      merchant: '',
      description: 'кофе',
      amountCandidates: [],
      amountConfidence: 0.2,
      categoryConfidence: 0.9,
    },
    'Не понял сумму',
  );

  const restored = repos.pending.get(pending.id);
  assert.equal(restored?.reason, 'Не понял сумму');
  assert.equal(restored?.draft.amountMinor, null);

  repos.pending.updateDraft(pending.id, { ...pending.draft, amountMinor: 35000 });
  assert.equal(repos.pending.get(pending.id)?.draft.amountMinor, 35000);

  db.close();
});
