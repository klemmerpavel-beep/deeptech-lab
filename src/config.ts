import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Загрузка .env без внешних зависимостей. Переменные, уже выставленные
 * в окружении, имеют приоритет над файлом — так деплой переопределяет локальные
 * значения, не трогая файл.
 */
function loadDotEnv(path = '.env'): void {
  let raw: string;
  try {
    raw = readFileSync(resolve(process.cwd(), path), 'utf8');
  } catch {
    return; // .env необязателен — в продакшене переменные приходят из окружения
  }
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv();

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Не задана переменная окружения ${name}. Скопируйте .env.example в .env и заполните её.`,
    );
  }
  return value;
}

function optional(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

export interface Config {
  telegram: { token: string; ownerId: number };
  anthropic: { apiKey: string; model: string };
  /** null — распознавание речи не настроено; бот honestly сообщает об этом. */
  stt: { url: string; apiKey: string; model: string } | null;
  databasePath: string;
  timezone: string;
  currency: string;
  confidenceThreshold: number;
}

export function loadConfig(): Config {
  const ownerIdRaw = required('TELEGRAM_OWNER_ID');
  const ownerId = Number(ownerIdRaw);
  if (!Number.isInteger(ownerId) || ownerId <= 0) {
    throw new Error(`TELEGRAM_OWNER_ID должен быть положительным числом, получено: ${ownerIdRaw}`);
  }

  const threshold = Number(optional('CONFIDENCE_THRESHOLD', '0.75'));
  if (!(threshold > 0 && threshold <= 1)) {
    throw new Error(`CONFIDENCE_THRESHOLD должен быть в диапазоне (0, 1], получено: ${threshold}`);
  }

  const sttKey = process.env['STT_API_KEY'];

  return {
    telegram: { token: required('TELEGRAM_BOT_TOKEN'), ownerId },
    anthropic: {
      apiKey: required('ANTHROPIC_API_KEY'),
      model: optional('ANTHROPIC_MODEL', 'claude-opus-5'),
    },
    stt: sttKey
      ? {
          url: optional('STT_API_URL', 'https://api.openai.com/v1/audio/transcriptions'),
          apiKey: sttKey,
          model: optional('STT_MODEL', 'whisper-1'),
        }
      : null,
    databasePath: optional('DATABASE_PATH', './data/wallet.db'),
    timezone: optional('TIMEZONE', 'Europe/Moscow'),
    currency: optional('CURRENCY', 'RUB'),
    confidenceThreshold: threshold,
  };
}
