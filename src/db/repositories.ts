import type { IsoDate } from '../domain/dates.ts';
import type {
  Category,
  IncomingMessage,
  MessageState,
  Operation,
  OperationDraft,
  OperationKind,
  PendingConfirmation,
} from '../domain/types.ts';
import { newId, nowIso, type Db } from './index.ts';

/* ── Категории ─────────────────────────────────────────────────────────── */

interface CategoryRow {
  id: string;
  name: string;
  kind: OperationKind;
  is_builtin: number;
  sort_order: number;
  archived_at: string | null;
}

function toCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    isBuiltin: row.is_builtin === 1,
    sortOrder: row.sort_order,
    archivedAt: row.archived_at,
  };
}

export class CategoryRepository {
  constructor(private readonly db: Db) {}

  listActive(kind?: OperationKind): Category[] {
    const rows = kind
      ? (this.db
          .prepare(
            `SELECT * FROM categories WHERE archived_at IS NULL AND kind = ? ORDER BY sort_order`,
          )
          .all(kind) as CategoryRow[])
      : (this.db
          .prepare(`SELECT * FROM categories WHERE archived_at IS NULL ORDER BY sort_order`)
          .all() as CategoryRow[]);
    return rows.map(toCategory);
  }

  find(id: string): Category | null {
    const row = this.db.prepare(`SELECT * FROM categories WHERE id = ?`).get(id) as
      | CategoryRow
      | undefined;
    return row ? toCategory(row) : null;
  }

  rename(id: string, name: string): void {
    this.db.prepare(`UPDATE categories SET name = ? WHERE id = ?`).run(name, id);
  }

  /** Категории архивируются, а не удаляются — иначе прошлые периоды рассыпаются. */
  archive(id: string): void {
    this.db.prepare(`UPDATE categories SET archived_at = ? WHERE id = ?`).run(nowIso(), id);
  }

  create(name: string, kind: OperationKind): Category {
    const id = newId('cat');
    const nextOrder =
      (this.db.prepare(`SELECT MAX(sort_order) AS m FROM categories`).get() as { m: number | null })
        .m ?? 0;
    this.db
      .prepare(
        `INSERT INTO categories (id, name, kind, is_builtin, sort_order) VALUES (?, ?, ?, 0, ?)`,
      )
      .run(id, name, kind, nextOrder + 1);
    return { id, name, kind, isBuiltin: false, sortOrder: nextOrder + 1, archivedAt: null };
  }
}

/* ── Операции ──────────────────────────────────────────────────────────── */

interface OperationRow {
  id: string;
  kind: OperationKind;
  amount_minor: number;
  currency: string;
  occurred_on: string;
  category_id: string;
  description: string;
  merchant: string;
  recognized_text: string;
  source: Operation['source'];
  parse_confidence: number;
  required_confirmation: number;
  edited_manually: number;
  created_at: string;
  updated_at: string;
}

function toOperation(row: OperationRow): Operation {
  return {
    id: row.id,
    kind: row.kind,
    amountMinor: row.amount_minor,
    currency: row.currency,
    occurredOn: row.occurred_on,
    categoryId: row.category_id,
    description: row.description,
    merchant: row.merchant,
    recognizedText: row.recognized_text,
    source: row.source,
    parseConfidence: row.parse_confidence,
    requiredConfirmation: row.required_confirmation === 1,
    editedManually: row.edited_manually === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface NewOperation {
  kind: OperationKind;
  amountMinor: number;
  currency: string;
  occurredOn: IsoDate;
  categoryId: string;
  description: string;
  merchant: string;
  source: Operation['source'];
  parseConfidence: number;
  requiredConfirmation: boolean;
}

export class OperationRepository {
  constructor(private readonly db: Db) {}

  create(input: NewOperation): Operation {
    const id = newId('op');
    const timestamp = nowIso();
    this.db
      .prepare(
        `INSERT INTO operations (
           id, kind, amount_minor, currency, occurred_on, category_id,
           description, merchant, recognized_text, source, parse_confidence,
           required_confirmation, edited_manually, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        id,
        input.kind,
        input.amountMinor,
        input.currency,
        input.occurredOn,
        input.categoryId,
        input.description,
        input.merchant,
        input.source,
        input.parseConfidence,
        input.requiredConfirmation ? 1 : 0,
        timestamp,
        timestamp,
      );
    return this.get(id)!;
  }

  get(id: string): Operation | null {
    const row = this.db.prepare(`SELECT * FROM operations WHERE id = ?`).get(id) as
      | OperationRow
      | undefined;
    return row ? toOperation(row) : null;
  }

  /** Любая правка ставит признак ручного вмешательства — он нужен метрикам. */
  update(
    id: string,
    patch: Partial<Pick<Operation, 'amountMinor' | 'categoryId' | 'occurredOn' | 'description'>>,
  ): Operation | null {
    const current = this.get(id);
    if (!current) return null;
    this.db
      .prepare(
        `UPDATE operations
            SET amount_minor = ?, category_id = ?, occurred_on = ?, description = ?,
                edited_manually = 1, updated_at = ?
          WHERE id = ?`,
      )
      .run(
        patch.amountMinor ?? current.amountMinor,
        patch.categoryId ?? current.categoryId,
        patch.occurredOn ?? current.occurredOn,
        patch.description ?? current.description,
        nowIso(),
        id,
      );
    return this.get(id);
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM operations WHERE id = ?`).run(id);
  }

  recentInCategory(categoryId: string, limit: number): Operation[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM operations WHERE category_id = ? ORDER BY occurred_on DESC, created_at DESC LIMIT ?`,
      )
      .all(categoryId, limit) as OperationRow[];
    return rows.map(toOperation);
  }

  listRecent(limit: number): Operation[] {
    const rows = this.db
      .prepare(`SELECT * FROM operations ORDER BY occurred_on DESC, created_at DESC LIMIT ?`)
      .all(limit) as OperationRow[];
    return rows.map(toOperation);
  }

  /**
   * Метрики критерия успеха (файл №1 §11). Система считает их сама, чтобы
   * «не бросил через месяц» можно было проверить, а не оценить на глаз.
   */
  metrics(): {
    total: number;
    lastOperationOn: IsoDate | null;
    withoutManualEdit: number;
    requiredConfirmation: number;
  } {
    const row = this.db
      .prepare(
        `SELECT COUNT(*)                                    AS total,
                MAX(occurred_on)                            AS last_on,
                SUM(CASE WHEN edited_manually = 0 THEN 1 ELSE 0 END)       AS clean,
                SUM(CASE WHEN required_confirmation = 1 THEN 1 ELSE 0 END) AS asked
           FROM operations`,
      )
      .get() as { total: number; last_on: string | null; clean: number | null; asked: number | null };
    return {
      total: row.total,
      lastOperationOn: row.last_on,
      withoutManualEdit: row.clean ?? 0,
      requiredConfirmation: row.asked ?? 0,
    };
  }

  /** Операций по неделям за последние N недель — для метрики регулярности. */
  weeklyCounts(weeks: number): { weekStart: string; count: number }[] {
    return this.db
      .prepare(
        `SELECT DATE(occurred_on, 'weekday 0', '-6 days') AS week_start, COUNT(*) AS count
           FROM operations
          GROUP BY week_start
          ORDER BY week_start DESC
          LIMIT ?`,
      )
      .all(weeks) as { weekStart: string; count: number }[];
  }
}

/* ── Входящие сообщения (идемпотентность) ──────────────────────────────── */

interface IncomingRow {
  id: string;
  telegram_message_id: number;
  telegram_chat_id: number;
  type: string;
  state: MessageState;
  operation_id: string | null;
  error: string;
  received_at: string;
}

export class IncomingMessageRepository {
  constructor(private readonly db: Db) {}

  /**
   * Записывает факт получения ДО начала обработки. Возвращает null, если
   * сообщение с таким идентификатором уже обрабатывалось — это и есть защита
   * от повторной доставки (NFR-13).
   */
  claim(chatId: number, messageId: number, type: string): IncomingMessage | null {
    const id = newId('msg');
    const receivedAt = nowIso();
    try {
      this.db
        .prepare(
          `INSERT INTO incoming_messages
             (id, telegram_message_id, telegram_chat_id, type, state, operation_id, error, received_at)
           VALUES (?, ?, ?, ?, 'received', NULL, '', ?)`,
        )
        .run(id, messageId, chatId, type, receivedAt);
    } catch (error) {
      if (error instanceof Error && error.message.includes('UNIQUE')) return null;
      throw error;
    }
    return {
      id,
      telegramMessageId: messageId,
      telegramChatId: chatId,
      type,
      state: 'received',
      operationId: null,
      error: '',
      receivedAt,
    };
  }

  setState(id: string, state: MessageState, extra: { operationId?: string; error?: string } = {}): void {
    this.db
      .prepare(
        `UPDATE incoming_messages
            SET state = ?,
                operation_id = COALESCE(?, operation_id),
                error = COALESCE(?, error)
          WHERE id = ?`,
      )
      .run(state, extra.operationId ?? null, extra.error ?? null, id);
  }

  get(id: string): IncomingMessage | null {
    const row = this.db.prepare(`SELECT * FROM incoming_messages WHERE id = ?`).get(id) as
      | IncomingRow
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      telegramMessageId: row.telegram_message_id,
      telegramChatId: row.telegram_chat_id,
      type: row.type,
      state: row.state,
      operationId: row.operation_id,
      error: row.error,
      receivedAt: row.received_at,
    };
  }
}

/* ── Ожидающие подтверждения ───────────────────────────────────────────── */

export class PendingRepository {
  constructor(private readonly db: Db) {}

  create(incomingMessageId: string, draft: OperationDraft, reason: string): PendingConfirmation {
    const id = newId('pend');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO pending_confirmations
           (id, incoming_message_id, draft_json, reason, telegram_message_id, created_at)
         VALUES (?, ?, ?, ?, NULL, ?)`,
      )
      .run(id, incomingMessageId, JSON.stringify(draft), reason, createdAt);
    return { id, incomingMessageId, draft, reason, telegramMessageId: null, createdAt };
  }

  get(id: string): PendingConfirmation | null {
    const row = this.db.prepare(`SELECT * FROM pending_confirmations WHERE id = ?`).get(id) as
      | {
          id: string;
          incoming_message_id: string;
          draft_json: string;
          reason: string;
          telegram_message_id: number | null;
          created_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      incomingMessageId: row.incoming_message_id,
      draft: JSON.parse(row.draft_json) as OperationDraft,
      reason: row.reason,
      telegramMessageId: row.telegram_message_id,
      createdAt: row.created_at,
    };
  }

  updateDraft(id: string, draft: OperationDraft): void {
    this.db
      .prepare(`UPDATE pending_confirmations SET draft_json = ? WHERE id = ?`)
      .run(JSON.stringify(draft), id);
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM pending_confirmations WHERE id = ?`).run(id);
  }
}

/* ── Правило «магазин → категория» ─────────────────────────────────────── */

export function normalizeMerchant(merchant: string): string {
  return merchant.trim().toLowerCase().replace(/\s+/g, ' ');
}

export class MerchantRuleRepository {
  constructor(private readonly db: Db) {}

  lookup(merchant: string): string | null {
    const key = normalizeMerchant(merchant);
    if (!key) return null;
    const row = this.db
      .prepare(`SELECT category_id FROM merchant_category_rules WHERE merchant = ?`)
      .get(key) as { category_id: string } | undefined;
    return row?.category_id ?? null;
  }

  /** Ручная правка категории — сигнал: при следующей встрече применяем её. */
  remember(merchant: string, categoryId: string): void {
    const key = normalizeMerchant(merchant);
    if (!key) return;
    this.db
      .prepare(
        `INSERT INTO merchant_category_rules (merchant, category_id, hit_count, updated_at)
              VALUES (?, ?, 1, ?)
         ON CONFLICT (merchant) DO UPDATE
              SET category_id = excluded.category_id,
                  hit_count   = CASE WHEN merchant_category_rules.category_id = excluded.category_id
                                     THEN merchant_category_rules.hit_count + 1
                                     ELSE 1 END,
                  updated_at  = excluded.updated_at`,
      )
      .run(key, categoryId, nowIso());
  }
}

/* ── Настройки ─────────────────────────────────────────────────────────── */

export class SettingsRepository {
  constructor(private readonly db: Db) {}

  get(key: string): string | null {
    const row = this.db.prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  set(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value);
  }
}

export interface Repositories {
  categories: CategoryRepository;
  operations: OperationRepository;
  incoming: IncomingMessageRepository;
  pending: PendingRepository;
  merchantRules: MerchantRuleRepository;
  settings: SettingsRepository;
}

export function createRepositories(db: Db): Repositories {
  return {
    categories: new CategoryRepository(db),
    operations: new OperationRepository(db),
    incoming: new IncomingMessageRepository(db),
    pending: new PendingRepository(db),
    merchantRules: new MerchantRuleRepository(db),
    settings: new SettingsRepository(db),
  };
}
