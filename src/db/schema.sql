-- Модель данных очереди 1 (файл №2 §9).
-- Система однопользовательская, поэтому владельца в таблицах нет (C-01).
-- Суммы — только целые минорные единицы (NFR-18).

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS categories (
  id           TEXT PRIMARY KEY,
  name         TEXT    NOT NULL,
  kind         TEXT    NOT NULL CHECK (kind IN ('expense', 'income')),
  is_builtin   INTEGER NOT NULL DEFAULT 0,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  -- Категории архивируются, а не удаляются: физическое удаление обнуляет
  -- категорию у исторических операций и ломает сравнение периодов.
  archived_at  TEXT
);

CREATE TABLE IF NOT EXISTS operations (
  id                    TEXT PRIMARY KEY,
  kind                  TEXT    NOT NULL CHECK (kind IN ('expense', 'income')),
  amount_minor          INTEGER NOT NULL CHECK (amount_minor > 0),
  currency              TEXT    NOT NULL,
  occurred_on           TEXT    NOT NULL,           -- YYYY-MM-DD в часовом поясе пользователя
  category_id           TEXT    NOT NULL REFERENCES categories (id),
  description           TEXT    NOT NULL DEFAULT '',
  merchant              TEXT    NOT NULL DEFAULT '',
  recognized_text       TEXT    NOT NULL DEFAULT '', -- текст чека, очередь 2
  source                TEXT    NOT NULL CHECK (source IN ('text', 'voice', 'photo', 'manual')),
  parse_confidence      REAL    NOT NULL DEFAULT 1,
  required_confirmation INTEGER NOT NULL DEFAULT 0,
  edited_manually       INTEGER NOT NULL DEFAULT 0,
  created_at            TEXT    NOT NULL,
  updated_at            TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_operations_occurred_on ON operations (occurred_on DESC);
CREATE INDEX IF NOT EXISTS idx_operations_category    ON operations (category_id, occurred_on DESC);

-- Защита от повторной обработки (NFR-13): Telegram может доставить одно
-- сообщение несколько раз, а при автосохранении это означает лишнюю трату.
CREATE TABLE IF NOT EXISTS incoming_messages (
  id                  TEXT PRIMARY KEY,
  telegram_message_id INTEGER NOT NULL,
  telegram_chat_id    INTEGER NOT NULL,
  type                TEXT    NOT NULL,
  state               TEXT    NOT NULL CHECK (
                        state IN ('received', 'processing', 'awaiting', 'done', 'failed', 'ignored')
                      ),
  operation_id        TEXT REFERENCES operations (id) ON DELETE SET NULL,
  error               TEXT    NOT NULL DEFAULT '',
  received_at         TEXT    NOT NULL,
  UNIQUE (telegram_chat_id, telegram_message_id)
);

CREATE TABLE IF NOT EXISTS pending_confirmations (
  id                  TEXT PRIMARY KEY,
  incoming_message_id TEXT    NOT NULL REFERENCES incoming_messages (id) ON DELETE CASCADE,
  draft_json          TEXT    NOT NULL,
  reason              TEXT    NOT NULL DEFAULT '',
  telegram_message_id INTEGER,
  created_at          TEXT    NOT NULL
);

-- Накопленное знание «магазин → категория» (файл №2 §8). Самый дешёвый и
-- надёжный путь категоризации; со временем покрывает большую часть трат.
CREATE TABLE IF NOT EXISTS merchant_category_rules (
  merchant     TEXT PRIMARY KEY,          -- нормализованное название
  category_id  TEXT    NOT NULL REFERENCES categories (id),
  hit_count    INTEGER NOT NULL DEFAULT 1,
  updated_at   TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
