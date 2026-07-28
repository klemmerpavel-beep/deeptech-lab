import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { AiGateway, ParseContext, ParseResult } from '../ai/ports.ts';
import { openDatabase } from '../db/index.ts';
import { createRepositories, type Repositories } from '../db/repositories.ts';
import { todayIn } from '../domain/dates.ts';
import { Pipeline } from './pipeline.ts';

/** Подставной разборщик: возвращает заранее заданный результат, без сети. */
function stubGateway(result: Partial<ParseResult>): AiGateway & { lastContext: ParseContext | null } {
  const gateway = {
    lastContext: null as ParseContext | null,
    parser: {
      async parse(_text: string, context: ParseContext): Promise<ParseResult> {
        gateway.lastContext = context;
        return {
          kind: 'expense',
          amountMinor: 35000,
          amountCandidates: [35000],
          date: '',
          categoryId: 'dining',
          categoryCandidates: ['dining', 'groceries'],
          merchant: '',
          description: 'кофе',
          amountConfidence: 0.95,
          categoryConfidence: 0.95,
          ...result,
        };
      },
    },
    speech: null,
  };
  return gateway;
}

function setup(result: Partial<ParseResult> = {}) {
  const db = openDatabase(':memory:');
  const repos: Repositories = createRepositories(db);
  const ai = stubGateway(result);
  const pipeline = new Pipeline({
    repos,
    ai,
    timezone: 'Europe/Moscow',
    currency: 'RUB',
    confidenceThreshold: 0.75,
  });
  const message = repos.incoming.claim(1, 100, 'text');
  assert.ok(message);
  return { db, repos, ai, pipeline, messageId: message.id };
}

test('уверенное сообщение превращается в операцию без вопросов', async () => {
  const { pipeline, repos, messageId, db } = setup();

  const outcome = await pipeline.handleText(messageId, 'кофе 350', 'text');

  assert.equal(outcome.type, 'saved');
  if (outcome.type !== 'saved') return;
  assert.equal(outcome.operation.amountMinor, 35000);
  assert.equal(outcome.operation.categoryId, 'dining');
  assert.equal(outcome.operation.requiredConfirmation, false);
  assert.equal(repos.incoming.get(messageId)?.state, 'done');
  assert.equal(repos.incoming.get(messageId)?.operationId, outcome.operation.id);

  db.close();
});

test('дата по умолчанию — сегодня в часовом поясе пользователя', async () => {
  const { pipeline, messageId, db } = setup();
  const outcome = await pipeline.handleText(messageId, 'кофе 350', 'text');
  assert.equal(outcome.type === 'saved' && outcome.operation.occurredOn, todayIn('Europe/Moscow'));
  db.close();
});

test('относительная дата из текста разбирается, даже если модель её не вернула', async () => {
  const { pipeline, messageId, db } = setup({ date: '' });
  const outcome = await pipeline.handleText(messageId, 'кофе 350 вчера', 'text');
  assert.equal(outcome.type, 'saved');
  if (outcome.type !== 'saved') return;
  assert.notEqual(outcome.operation.occurredOn, todayIn('Europe/Moscow'));
  db.close();
});

test('низкая уверенность не создаёт операцию до ответа пользователя', async () => {
  const { pipeline, repos, messageId, db } = setup({ categoryConfidence: 0.3 });

  const outcome = await pipeline.handleText(messageId, 'заказал доставку 1200', 'text');

  assert.equal(outcome.type, 'question');
  assert.equal(repos.operations.metrics().total, 0, 'операции ещё нет');
  assert.equal(repos.incoming.get(messageId)?.state, 'awaiting');
  if (outcome.type === 'question') {
    assert.ok(repos.pending.get(outcome.pending.id), 'черновик сохранён и не потеряется');
  }

  db.close();
});

test('правило «магазин → категория» перебивает догадку модели', async () => {
  const { pipeline, repos, messageId, db } = setup({
    merchant: 'Пятёрочка',
    categoryId: 'dining',
    categoryConfidence: 0.9,
  });

  repos.merchantRules.remember('Пятёрочка', 'groceries');
  const outcome = await pipeline.handleText(messageId, 'Пятёрочка 1250', 'text');

  assert.equal(outcome.type, 'saved');
  assert.equal(
    outcome.type === 'saved' && outcome.operation.categoryId,
    'groceries',
    'подтверждённое пользователем соответствие важнее догадки',
  );

  db.close();
});

test('сохранение операции с магазином пополняет правило', async () => {
  const { pipeline, repos, messageId, db } = setup({ merchant: 'Магнит', categoryId: 'groceries' });
  await pipeline.handleText(messageId, 'Магнит 800', 'text');
  assert.equal(repos.merchantRules.lookup('Магнит'), 'groceries');
  db.close();
});

test('правка категории обновляет правило для этого магазина', async () => {
  const { pipeline, repos, messageId, db } = setup({ merchant: 'Магнит', categoryId: 'groceries' });
  const outcome = await pipeline.handleText(messageId, 'Магнит 800', 'text');
  assert.equal(outcome.type, 'saved');
  if (outcome.type !== 'saved') return;

  pipeline.edit(outcome.operation.id, { categoryId: 'household' });

  assert.equal(repos.merchantRules.lookup('Магнит'), 'household');
  assert.equal(repos.operations.get(outcome.operation.id)?.editedManually, true);

  db.close();
});

test('сбой разборщика оставляет сообщение в состоянии ошибки, а не теряет его', async () => {
  const db = openDatabase(':memory:');
  const repos = createRepositories(db);
  const pipeline = new Pipeline({
    repos,
    ai: {
      parser: {
        async parse(): Promise<ParseResult> {
          throw new Error('провайдер недоступен');
        },
      },
      speech: null,
    },
    timezone: 'Europe/Moscow',
    currency: 'RUB',
    confidenceThreshold: 0.75,
  });

  const message = repos.incoming.claim(1, 200, 'text');
  assert.ok(message);
  const outcome = await pipeline.handleText(message.id, 'кофе 350', 'text');

  assert.equal(outcome.type, 'error');
  assert.equal(repos.incoming.get(message.id)?.state, 'failed');
  assert.match(repos.incoming.get(message.id)?.error ?? '', /провайдер недоступен/);

  db.close();
});

test('разборщик получает только активные категории пользователя', async () => {
  const { pipeline, repos, ai, messageId, db } = setup();
  repos.categories.archive('dining');
  repos.categories.rename('groceries', 'Еда домой');

  await pipeline.handleText(messageId, 'что-то 100', 'text');

  const names = ai.lastContext?.categories.map((category) => category.name) ?? [];
  assert.ok(names.includes('Еда домой'), 'переименование видно разборщику');
  assert.ok(!names.includes('Кафе и рестораны'), 'архивная категория не предлагается');

  db.close();
});

test('черновик без суммы нельзя превратить в операцию', () => {
  const { pipeline, db } = setup();
  assert.throws(
    () =>
      pipeline.commit(
        {
          kind: 'expense',
          amountMinor: null,
          occurredOn: '2026-07-28',
          categoryId: 'dining',
          categoryCandidates: [],
          merchant: '',
          description: '',
          amountCandidates: [],
          amountConfidence: 0,
          categoryConfidence: 1,
        },
        'text',
        true,
      ),
    /без суммы или категории/,
  );
  db.close();
});
