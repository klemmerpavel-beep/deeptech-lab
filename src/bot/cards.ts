import { InlineKeyboard } from 'grammy';

import { formatHuman, todayIn } from '../domain/dates.ts';
import { formatAmount } from '../domain/money.ts';
import type { Category, Operation, PendingConfirmation } from '../domain/types.ts';
import type { Question } from '../core/confidence.ts';

/**
 * Карточки и клавиатуры. Поскольку на телефоне единственный интерфейс — бот,
 * вся правка операций живёт здесь, в кнопках (файл №1, US-05).
 */

export function operationCard(
  operation: Operation,
  categoryName: string,
  timezone: string,
): { text: string; keyboard: InlineKeyboard } {
  const sign = operation.kind === 'income' ? '+' : '';
  const when = formatHuman(operation.occurredOn, todayIn(timezone));
  const merchant = operation.merchant ? ` · ${operation.merchant}` : '';

  const text =
    `✓ ${sign}${formatAmount(operation.amountMinor, operation.currency)} · ${categoryName} · ${when}${merchant}` +
    (operation.description ? `\n<i>${escapeHtml(operation.description)}</i>` : '');

  const keyboard = new InlineKeyboard().text('Исправить', `fix:${operation.id}`);
  return { text, keyboard };
}

export function editMenu(operation: Operation): { text: string; keyboard: InlineKeyboard } {
  const keyboard = new InlineKeyboard()
    .text('Сумма', `fixamt:${operation.id}`)
    .text('Категория', `fixcat:${operation.id}`)
    .row()
    .text('Дата', `fixdate:${operation.id}`)
    .text('Описание', `fixdesc:${operation.id}`)
    .row()
    .text('Удалить', `del:${operation.id}`)
    .text('Готово', `close:${operation.id}`);
  return { text: 'Что поправить?', keyboard };
}

export function categoryPicker(
  operationId: string,
  categories: Category[],
): { text: string; keyboard: InlineKeyboard } {
  const keyboard = new InlineKeyboard();
  categories.forEach((category, index) => {
    keyboard.text(category.name, `setcat:${operationId}:${category.id}`);
    if (index % 2 === 1) keyboard.row();
  });
  keyboard.row().text('← Назад', `fix:${operationId}`);
  return { text: 'Выберите категорию:', keyboard };
}

export function datePicker(operationId: string): { text: string; keyboard: InlineKeyboard } {
  const keyboard = new InlineKeyboard()
    .text('Сегодня', `setdate:${operationId}:0`)
    .text('Вчера', `setdate:${operationId}:1`)
    .row()
    .text('Позавчера', `setdate:${operationId}:2`)
    .text('3 дня назад', `setdate:${operationId}:3`)
    .row()
    .text('← Назад', `fix:${operationId}`);
  return { text: 'Когда была операция?', keyboard };
}

/**
 * Карточка-вопрос. Операция ещё НЕ сохранена — она создаётся только после
 * ответа пользователя (файл №1, US-06).
 */
export function questionCard(
  pending: PendingConfirmation,
  question: Question,
  currency: string,
  timezone: string,
): { text: string; keyboard: InlineKeyboard } {
  const keyboard = new InlineKeyboard();
  const lines: string[] = [`🤔 ${pending.reason}`];

  switch (question.type) {
    case 'choose_amount': {
      question.options.forEach((amount, index) => {
        keyboard.text(formatAmount(amount, currency), `pamt:${pending.id}:${index}`);
        if (index % 2 === 1) keyboard.row();
      });
      if (question.options.length === 1) {
        lines.push('Подтвердите сумму или пришлите правильную сообщением.');
      } else {
        lines.push('Выберите сумму или пришлите правильную сообщением.');
      }
      break;
    }
    case 'choose_category': {
      const draft = pending.draft;
      if (draft.amountMinor) {
        lines[0] = `🤔 ${formatAmount(draft.amountMinor, currency)} · ${formatHuman(draft.occurredOn, todayIn(timezone))}`;
        lines.push(pending.reason + '. Куда отнести?');
      }
      question.options.forEach((category, index) => {
        keyboard.text(category.name, `pcat:${pending.id}:${category.id}`);
        if (index % 2 === 1) keyboard.row();
      });
      keyboard.row().text('Другая категория', `pcatall:${pending.id}`);
      break;
    }
    case 'clarify_amount':
      lines.push('Пришлите сумму сообщением — например «350».');
      break;
    case 'not_financial':
      lines.push('Если это была трата, напишите её с суммой — например «кофе 350».');
      break;
  }

  keyboard.row().text('Отменить', `pdrop:${pending.id}`);
  return { text: lines.join('\n'), keyboard };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
