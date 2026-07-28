import { AnthropicTextParser } from './ai/anthropic-parser.ts';
import type { AiGateway } from './ai/ports.ts';
import { WhisperCompatibleSpeech } from './ai/speech.ts';
import { createBot } from './bot/bot.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db/index.ts';
import { createRepositories } from './db/repositories.ts';

async function main(): Promise<void> {
  const config = loadConfig();

  const db = openDatabase(config.databasePath);
  const repos = createRepositories(db);

  const ai: AiGateway = {
    parser: new AnthropicTextParser(config.anthropic.apiKey, config.anthropic.model),
    speech: config.stt
      ? new WhisperCompatibleSpeech(config.stt.url, config.stt.apiKey, config.stt.model)
      : null,
  };

  const bot = createBot({ config, repos, ai });

  const shutdown = (signal: string) => {
    console.log(`\n[app] получен ${signal} — останавливаюсь`);
    void bot.stop().finally(() => {
      db.close();
      process.exit(0);
    });
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  const me = await bot.api.getMe();
  console.log(`[app] бот @${me.username} запущен`);
  console.log(`[app] база: ${config.databasePath}`);
  console.log(`[app] модель разбора: ${config.anthropic.model}`);
  console.log(`[app] распознавание речи: ${ai.speech ? 'настроено' : 'не настроено'}`);
  console.log(`[app] порог уверенности: ${config.confidenceThreshold}`);

  await bot.start();
}

main().catch((error) => {
  console.error('[app] не удалось запустить:', error instanceof Error ? error.message : error);
  process.exit(1);
});
