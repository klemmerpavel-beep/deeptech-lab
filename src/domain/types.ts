import type { IsoDate } from './dates.ts';
import type { Minor } from './money.ts';

/** Расход и доход — одна сущность с признаком типа (файл №2 §9). */
export type OperationKind = 'expense' | 'income';

/** Откуда пришла операция. Фото войдёт в очередь 2. */
export type OperationSource = 'text' | 'voice' | 'photo' | 'manual';

export interface Category {
  id: string;
  name: string;
  kind: OperationKind;
  isBuiltin: boolean;
  sortOrder: number;
  archivedAt: string | null;
}

export interface Operation {
  id: string;
  kind: OperationKind;
  /** Всегда в минорных единицах целым числом. */
  amountMinor: Minor;
  currency: string;
  occurredOn: IsoDate;
  categoryId: string;
  description: string;
  merchant: string;
  /** Распознанный текст чека. Заполняется в очереди 2. */
  recognizedText: string;
  source: OperationSource;
  parseConfidence: number;
  requiredConfirmation: boolean;
  editedManually: boolean;
  createdAt: string;
  updatedAt: string;
}

export type MessageState = 'received' | 'processing' | 'awaiting' | 'done' | 'failed' | 'ignored';

export interface IncomingMessage {
  id: string;
  telegramMessageId: number;
  telegramChatId: number;
  type: string;
  state: MessageState;
  operationId: string | null;
  error: string;
  receivedAt: string;
}

/** Черновик операции, полученный от разборщика. */
export interface OperationDraft {
  kind: OperationKind;
  amountMinor: Minor | null;
  occurredOn: IsoDate;
  categoryId: string | null;
  categoryCandidates: string[];
  merchant: string;
  description: string;
  amountCandidates: Minor[];
  amountConfidence: number;
  categoryConfidence: number;
}

export interface PendingConfirmation {
  id: string;
  incomingMessageId: string;
  draft: OperationDraft;
  /** Почему бот решил спросить — показывается пользователю. */
  reason: string;
  telegramMessageId: number | null;
  createdAt: string;
}
