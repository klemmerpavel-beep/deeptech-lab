/**
 * Порты AI-слоя (NFR-09, NFR-10). Бизнес-логика не должна знать, какой
 * провайдер используется — смена провайдера затрагивает только реализацию
 * за этим интерфейсом.
 */

import type { Category } from '../domain/types.ts';

export interface ParseContext {
  /** Активные категории пользователя — разбор выбирает только из них. */
  categories: Category[];
  /** Подсказки «магазин → категория», накопленные правками пользователя. */
  merchantHints: { merchant: string; categoryName: string }[];
  /** Сегодняшняя дата в часовом поясе пользователя. */
  today: string;
  currency: string;
}

/** Сырой результат разбора. Интерпретируется правилами уверенности. */
export interface ParseResult {
  kind: 'expense' | 'income' | 'unclear';
  /** Минорные единицы. 0 означает «сумма не найдена». */
  amountMinor: number;
  /** Все числа, которые могли быть суммой. Больше одного — надо спросить. */
  amountCandidates: number[];
  /** YYYY-MM-DD либо пустая строка, если дата не указана явно. */
  date: string;
  /** Идентификатор категории либо пустая строка. */
  categoryId: string;
  /** 2–3 наиболее вероятные категории — для кнопок при низкой уверенности. */
  categoryCandidates: string[];
  merchant: string;
  description: string;
  amountConfidence: number;
  categoryConfidence: number;
}

export interface TextParser {
  parse(text: string, context: ParseContext): Promise<ParseResult>;
}

export interface SpeechToText {
  /** Возвращает распознанный текст. Бросает исключение при сбое. */
  transcribe(audio: Uint8Array, filename: string): Promise<string>;
}

/** Единый шлюз: бизнес-логика зависит только от него. */
export interface AiGateway {
  parser: TextParser;
  /** null — распознавание речи не настроено. */
  speech: SpeechToText | null;
}
