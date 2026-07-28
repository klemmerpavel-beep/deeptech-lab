import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findAmountCandidates, formatAmount, parseAmount, toMinor } from './money.ts';

test('parseAmount: целые числа', () => {
  assert.equal(parseAmount('350'), 35000);
  assert.equal(parseAmount('0'), 0);
  assert.equal(parseAmount('120000'), 12000000);
});

test('parseAmount: десятичные разделители', () => {
  assert.equal(parseAmount('1250,50'), 125050);
  assert.equal(parseAmount('1250.5'), 125050);
  assert.equal(parseAmount('99,9'), 9990);
});

test('parseAmount: разделители разрядов не путаются с десятичными', () => {
  assert.equal(parseAmount('1 250'), 125000);
  assert.equal(parseAmount('1.250'), 125000, 'три цифры после точки — это разряды, а не копейки');
  assert.equal(parseAmount('12 500,75'), 1250075);
});

test('parseAmount: тысячи словом', () => {
  assert.equal(parseAmount('2тыс'), 200000);
  assert.equal(parseAmount('2 тысячи'), 200000);
  assert.equal(parseAmount('1,5к'), 150000);
});

test('parseAmount: мусор отвергается', () => {
  assert.equal(parseAmount(''), null);
  assert.equal(parseAmount('кофе'), null);
  assert.equal(parseAmount('   '), null);
});

test('toMinor округляет единожды, при вводе', () => {
  assert.equal(toMinor(10.005), 1001);
  assert.equal(toMinor(0.1 + 0.2), 30, 'плавающая точка не должна протекать в сумму');
});

test('formatAmount опускает копейки у круглых сумм', () => {
  assert.match(formatAmount(35000, 'RUB'), /^350\s?₽$/u);
  assert.match(formatAmount(125050, 'RUB'), /1\s?250,50/u);
});

test('findAmountCandidates находит все числа — на этом держится вопрос о сумме', () => {
  assert.deepEqual(findAmountCandidates('кофе 350'), [35000]);
  const many = findAmountCandidates('заказал 2 кофе по 175');
  assert.ok(many.length > 1, 'два числа означают, что бот обязан спросить');
});
