/**
 * Деньги. Все суммы хранятся в минорных единицах целым числом (файл №2 §10).
 * Дробные типы к деньгам не применяются — округление происходит единожды,
 * при вводе.
 */

/** Сумма в минорных единицах (копейках). */
export type Minor = number;

const MAJOR_IN_MINOR = 100;

export function toMinor(major: number): Minor {
  return Math.round(major * MAJOR_IN_MINOR);
}

export function toMajor(minor: Minor): number {
  return minor / MAJOR_IN_MINOR;
}

/**
 * Разбирает написанную человеком сумму: «350», «1 250,50», «1250.5», «2тыс».
 * Возвращает null, если распознать однозначно не удалось.
 */
export function parseAmount(input: string): Minor | null {
  const normalized = input
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!normalized) return null;

  const multiplierMatch = normalized.match(
    /^(\d+(?:[.,]\d+)?)\s*(тыс|тысяч[аи]?|к|k|тр)\.?$/,
  );
  if (multiplierMatch?.[1]) {
    const base = Number(multiplierMatch[1].replace(',', '.'));
    if (!Number.isFinite(base)) return null;
    return toMinor(base * 1000);
  }

  const digitsOnly = normalized.replace(/[^\d.,]/g, '');
  if (!digitsOnly) return null;

  // Последний разделитель считаем десятичным, только если после него 1–2 цифры.
  const lastSeparator = Math.max(digitsOnly.lastIndexOf(','), digitsOnly.lastIndexOf('.'));
  let cleaned: string;
  if (lastSeparator !== -1 && digitsOnly.length - lastSeparator - 1 <= 2) {
    const integerPart = digitsOnly.slice(0, lastSeparator).replace(/[.,]/g, '');
    const fractionPart = digitsOnly.slice(lastSeparator + 1);
    cleaned = `${integerPart}.${fractionPart}`;
  } else {
    cleaned = digitsOnly.replace(/[.,]/g, '');
  }

  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  return toMinor(value);
}

/** Форматирует сумму для карточки операции: «1 250,50 ₽». */
export function formatAmount(minor: Minor, currency = 'RUB'): string {
  const formatter = new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    minimumFractionDigits: minor % MAJOR_IN_MINOR === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return formatter.format(toMajor(minor));
}

/**
 * Находит все числа в тексте, которые могут быть суммой. Используется правилами
 * уверенности: несколько кандидатов означают, что спросить придётся (файл №2 §7).
 */
export function findAmountCandidates(text: string): Minor[] {
  const matches = text.matchAll(/\d[\d\s .,]*/g);
  const found: Minor[] = [];
  for (const match of matches) {
    const parsed = parseAmount(match[0]);
    if (parsed !== null && parsed > 0) found.push(parsed);
  }
  return [...new Set(found)];
}
