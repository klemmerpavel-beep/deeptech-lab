import Database from 'better-sqlite3';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SEED_CATEGORIES } from '../domain/categories.ts';

export type Db = Database.Database;

const here = dirname(fileURLToPath(import.meta.url));

export function openDatabase(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });

  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  const schema = readFileSync(resolve(here, 'schema.sql'), 'utf8');
  db.exec(schema);

  seedCategories(db);
  return db;
}

/**
 * Заполняет справочник при первом запуске. Повторные запуски ничего не меняют —
 * если пользователь переименовал или заархивировал категорию, его правка
 * остаётся (файл №1 §8).
 */
function seedCategories(db: Db): void {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO categories (id, name, kind, is_builtin, sort_order)
     VALUES (?, ?, ?, 1, ?)`,
  );
  const seedAll = db.transaction(() => {
    SEED_CATEGORIES.forEach((category, index) => {
      insert.run(category.id, category.name, category.kind, index);
    });
  });
  seedAll();
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Идентификаторы читаемы в логах: op_2026… удобнее, чем голый UUID. */
export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}
