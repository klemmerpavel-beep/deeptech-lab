import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  formatHuman,
  isValidIsoDate,
  isoWeekday,
  parseRelativeDate,
  shiftDays,
  todayIn,
} from './dates.ts';

test('todayIn считает день в часовом поясе пользователя, а не в UTC', () => {
  // 22:30 UTC 31 декабря — в Москве уже 1 января следующего года.
  const moment = new Date('2025-12-31T22:30:00Z');
  assert.equal(todayIn('Europe/Moscow', moment), '2026-01-01');
  assert.equal(todayIn('UTC', moment), '2025-12-31');
});

test('todayIn: трата поздним вечером не уезжает в следующий день', () => {
  const moment = new Date('2026-03-10T20:30:00Z'); // 23:30 по Москве
  assert.equal(todayIn('Europe/Moscow', moment), '2026-03-10');
});

test('shiftDays корректно переходит через границу месяца и года', () => {
  assert.equal(shiftDays('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftDays('2026-01-01', -1), '2025-12-31');
  assert.equal(shiftDays('2024-03-01', -1), '2024-02-29', 'високосный год');
});

test('isValidIsoDate отсекает несуществующие даты', () => {
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(isValidIsoDate('2026-13-01'), false);
  assert.equal(isValidIsoDate('2026-02-28'), true);
  assert.equal(isValidIsoDate('28.02.2026'), false);
});

test('isoWeekday: понедельник = 1, воскресенье = 7', () => {
  assert.equal(isoWeekday('2026-07-27'), 1);
  assert.equal(isoWeekday('2026-08-02'), 7);
});

test('parseRelativeDate понимает вчера и позавчера', () => {
  const today = '2026-07-28';
  assert.equal(parseRelativeDate('кофе 350 вчера', today), '2026-07-27');
  assert.equal(parseRelativeDate('обед позавчера', today), '2026-07-26');
  assert.equal(parseRelativeDate('такси сегодня', today), today);
});

test('parseRelativeDate понимает «N дней назад»', () => {
  assert.equal(parseRelativeDate('заправка 3 дня назад', '2026-07-28'), '2026-07-25');
  assert.equal(parseRelativeDate('покупка 2 недели назад', '2026-07-28'), '2026-07-14');
});

test('parseRelativeDate: день недели — ближайший прошедший', () => {
  // 2026-07-28 — вторник; ближайшая прошедшая пятница это 24 июля.
  assert.equal(parseRelativeDate('в пятницу ужин', '2026-07-28'), '2026-07-24');
});

test('parseRelativeDate возвращает null, когда даты нет', () => {
  assert.equal(parseRelativeDate('кофе 350', '2026-07-28'), null);
});

test('formatHuman называет вчера вчерашним днём', () => {
  assert.equal(formatHuman('2026-07-28', '2026-07-28'), 'сегодня');
  assert.equal(formatHuman('2026-07-27', '2026-07-28'), 'вчера');
  assert.equal(formatHuman('2026-07-20', '2026-07-28'), '20 июля');
  assert.equal(formatHuman('2025-07-20', '2026-07-28'), '20 июля 2025');
});
