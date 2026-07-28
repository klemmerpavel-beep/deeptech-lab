/**
 * Даты и периоды. Все границы считаются в часовом поясе пользователя (NFR-19):
 * трата в 23:30 не должна уезжать в другой день, а трата «вчера», внесённая
 * сегодня, должна попадать во вчерашний день (файл №2 §10).
 *
 * Дата операции хранится как строка YYYY-MM-DD — она обозначает календарный
 * день, а не момент времени, поэтому UTC-смещения к ней неприменимы.
 */

/** Календарная дата в формате YYYY-MM-DD. */
export type IsoDate = string;

export function todayIn(timezone: string, now = new Date()): IsoDate {
  // en-CA даёт формат YYYY-MM-DD без ручной сборки строки.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function shiftDays(date: IsoDate, days: number): IsoDate {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

/** День недели: 1 = понедельник … 7 = воскресенье. */
export function isoWeekday(date: IsoDate): number {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/**
 * Порядок важен: «позавчера» содержит «вчера» как подстроку, поэтому длинные
 * слова обязаны проверяться первыми.
 */
const RELATIVE_DAYS: [word: string, offset: number][] = [
  ['позавчера', -2],
  ['сегодня', 0],
  ['вчера', -1],
];

const WEEKDAY_NAMES: Record<string, number> = {
  понедельник: 1,
  вторник: 2,
  среда: 3,
  среду: 3,
  четверг: 4,
  пятница: 5,
  пятницу: 5,
  суббота: 6,
  субботу: 6,
  воскресенье: 7,
};

/**
 * Понимает относительные даты в русском тексте: «вчера», «3 дня назад»,
 * «в пятницу», «15 марта». Возвращает null, если явного указания нет —
 * тогда вызывающий код подставляет сегодняшний день.
 */
export function parseRelativeDate(text: string, today: IsoDate): IsoDate | null {
  const lower = text.toLowerCase();

  for (const [word, offset] of RELATIVE_DAYS) {
    if (lower.includes(word)) return shiftDays(today, offset);
  }

  const daysAgo = lower.match(/(\d+)\s*(?:дн[ейяь]|сут(?:ок|ки)?)\s*назад/);
  if (daysAgo?.[1]) return shiftDays(today, -Number(daysAgo[1]));

  const weeksAgo = lower.match(/(\d+)\s*недел[ьию]\s*назад/);
  if (weeksAgo?.[1]) return shiftDays(today, -7 * Number(weeksAgo[1]));

  // «в пятницу» — ближайшая прошедшая пятница (включая сегодня).
  for (const [name, weekday] of Object.entries(WEEKDAY_NAMES)) {
    if (!lower.includes(name)) continue;
    const currentWeekday = isoWeekday(today);
    const delta = (currentWeekday - weekday + 7) % 7;
    return shiftDays(today, -delta);
  }

  const MONTHS: Record<string, number> = {
    январ: 1, феврал: 2, март: 3, апрел: 4, ма: 5, июн: 6,
    июл: 7, август: 8, сентябр: 9, октябр: 10, ноябр: 11, декабр: 12,
  };
  const dayMonth = lower.match(/(\d{1,2})\s+([а-я]+)/);
  if (dayMonth?.[1] && dayMonth[2]) {
    const day = Number(dayMonth[1]);
    const monthWord = dayMonth[2];
    for (const [stem, month] of Object.entries(MONTHS)) {
      if (!monthWord.startsWith(stem)) continue;
      const year = Number(today.slice(0, 4));
      const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (!isValidIsoDate(candidate)) return null;
      // Дата в будущем почти наверняка означает прошлый год.
      return candidate > today ? `${year - 1}${candidate.slice(4)}` : candidate;
    }
  }

  return null;
}

export function formatHuman(date: IsoDate, today: IsoDate): string {
  if (date === today) return 'сегодня';
  if (date === shiftDays(today, -1)) return 'вчера';
  const [year, month, day] = date.split('-') as [string, string, string];
  const MONTHS_GENITIVE = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
  ];
  const monthName = MONTHS_GENITIVE[Number(month) - 1] ?? month;
  const sameYear = year === today.slice(0, 4);
  return sameYear
    ? `${Number(day)} ${monthName}`
    : `${Number(day)} ${monthName} ${year}`;
}
