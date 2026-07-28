# deeptech-lab

## Онлайн Кошелёк — персональный финансовый помощник в Telegram

Пользователь пишет боту «кофе 350», наговаривает голосом или фотографирует чек — система
сама разбирает сообщение, определяет категорию и превращает его в финансовую операцию.
На ПК открывается дашборд: структура расходов, динамика относительно прошлого периода и
выводы AI-ассистента.

Ключевое решение: **система не спрашивает подтверждения, когда уверена.** Барьер ввода
стремится к нулю — именно в нём, а не в аналитике, состоит проблема существующих
приложений.

**Текущая стадия:** Discovery завершён (понимание продукта — **96%**), идёт **очередь 1 —
ядро ввода**: бот принимает текст и голос, разбирает сообщение, категоризирует и сохраняет
операцию, спрашивая кнопками только когда не уверен.

📖 **Документация: [`docs/00-index.md`](docs/00-index.md)**

| Что | Где |
|---|---|
| Продуктовое описание, User Stories, MVP scope, этапность | [`docs/01-product-description.md`](docs/01-product-description.md) |
| Архитектура, жизненный цикл сообщения, модель данных, риски | [`docs/02-technical-description.md`](docs/02-technical-description.md) |
| Журнал интервью, требования, противоречия | [`docs/discovery/`](docs/discovery/) |
| Исходные `.docx` в неизменном виде | [`source-docs/`](source-docs/) |

### Границы MVP кратко

**Входит:** Telegram-бот (текст, голос, фото чеков на русском), автоматическая
категоризация, расходы и доходы, дашборд для ПК, поиск по операциям и тексту чеков,
повторяющиеся платежи, аномалии, прогноз до конца месяца, еженедельная сводка,
выгрузка CSV/Excel.

**Не входит:** многопользовательский режим, мобильное приложение и Mini App, разбор PDF и
документов, архив вложений, бюджеты и лимиты, мультивалютность, банковские интеграции.

Техническое описание намеренно **не привязано к стеку** — инструменты выбирает
разработчик. Реализация ниже — один из возможных вариантов этого выбора.

---

## Запуск

📖 **Подробная пошаговая инструкция: [`docs/03-getting-started.md`](docs/03-getting-started.md)** —
получение каждого ключа, команды для Windows и macOS, проверка работоспособности,
резервное копирование и разбор типовых ошибок.

Коротко, если всё привычно. Требуется Node.js 22+; компилятор C++ не нужен.

```bash
npm install
cp .env.example .env      # заполните TELEGRAM_BOT_TOKEN, TELEGRAM_OWNER_ID, ANTHROPIC_API_KEY
npm start
```

Полезные команды:

```bash
npm test        # 45 тестов: деньги, даты, правила уверенности, конвейер, идемпотентность
npm run typecheck
npm run dev     # автоперезапуск при правках
```

Что нужно получить перед первым запуском:

| Переменная | Где взять |
|---|---|
| `TELEGRAM_BOT_TOKEN` | [@BotFather](https://t.me/BotFather) → `/newbot` |
| `TELEGRAM_OWNER_ID` | [@userinfobot](https://t.me/userinfobot). Бот принимает сообщения **только** от этого ID |
| `ANTHROPIC_API_KEY` | [console.anthropic.com](https://console.anthropic.com) |
| `STT_API_KEY` | Необязательно. Любой Whisper-совместимый сервис. Без него бот принимает текст, но не голос |

### Что уже работает (очередь 1)

| Возможность | Как проверить |
|---|---|
| Ввод текстом | «кофе 350» → карточка `✓ 350 ₽ · Кафе и рестораны · сегодня` |
| Относительные даты | «заправка 2 тысячи вчера» |
| Доходы | «зарплата 120000» |
| Подтверждение только сомнительного | «заказал доставку 1200» → кнопки с категориями |
| Выбор суммы | «2 кофе по 175» → бот спросит, какое число сумма |
| Защита от опечатки в разряде | сумма в 10 раз выше обычной для категории → подтверждение |
| Правка из чата | кнопка «Исправить»: сумма, категория, дата, описание, удаление |
| Обучение на правках | исправили категорию магазина — в следующий раз применится она |
| Метрики критерия успеха | `/metrics` |
| Справочник категорий | `/categories` — 18 расходных, 5 доходных |

Фото чеков, дашборд и еженедельная сводка — очереди 2 и 3
(см. [`docs/01-product-description.md`](docs/01-product-description.md) §12).

> ⚠️ Автоматического резервного копирования в очереди 1 нет, хотя в файле №2 §16 оно
> помечено обязательным. До его реализации копии делаются вручную — порядок описан
> в [`docs/03-getting-started.md`](docs/03-getting-started.md) §12. Копировать нужно
> **всю папку `data/`**, а не файл `wallet.db`: база работает в режиме WAL, и свежие
> операции лежат в соседнем файле.

### Устройство кода

```
src/
  domain/      деньги в минорных единицах, даты в часовом поясе, категории, типы
  db/          схема SQLite и репозитории
  ai/          порты провайдеров + реализации (разбор — Claude, речь — Whisper-совместимый API)
  core/        правила уверенности, жизненный цикл сообщения, очередь фоновых задач
  bot/         карточки, клавиатуры, обработчики Telegram
```

Слой `ai/ports.ts` — тот самый шлюз из файла №2 §5: бизнес-логика не знает,
какой провайдер используется, и смена провайдера не затрагивает `core/`.

---

## Claude Code plugins

This repository is configured to use several Claude Code plugins at **project
scope**, so the setup is shared with everyone who works in the repo. The
configuration lives in [`.claude/settings.json`](.claude/settings.json):
`extraKnownMarketplaces` registers each marketplace, and `enabledPlugins` marks
each plugin as enabled for the project.

| Plugin | Marketplace | Source repo | What it provides |
|---|---|---|---|
| `ui-ux-pro-max` | `ui-ux-pro-max-skill` | [`nextlevelbuilder/ui-ux-pro-max-skill`](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | UI/UX design intelligence: 84 styles, 192 palettes, 74 font pairings, charts, and stack guidelines (React, Next.js, Vue, Svelte, SwiftUI, Flutter, Tailwind, shadcn/ui, …) |
| `document-skills` | `anthropic-agent-skills` | [`anthropics/skills`](https://github.com/anthropics/skills) | Document processing suite: Word (docx), Excel (xlsx), PowerPoint (pptx), and PDF |
| `example-skills` | `anthropic-agent-skills` | [`anthropics/skills`](https://github.com/anthropics/skills) | Example skills: skill creation, MCP building, visual/canvas design, artifact building, web testing, and more |

### Activating them

Because these plugins come from external GitHub sources, Claude Code does not run
third-party code silently. The first time you open this repo and trust the folder,
Claude Code prompts you to install them. To install everything explicitly:

```
# UI/UX Pro Max
/plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill
/plugin install ui-ux-pro-max@ui-ux-pro-max-skill

# Anthropic agent skills
/plugin marketplace add anthropics/skills
/plugin install document-skills@anthropic-agent-skills
/plugin install example-skills@anthropic-agent-skills
```

Then run `/reload-plugins` (or restart Claude Code) to activate them.

### Managing them

```
/plugin list                                  # see installed plugins
/plugin disable <plugin>@<marketplace>        # disable without uninstalling
/plugin marketplace update <marketplace>      # refresh a marketplace
```

> Plugins can execute code with your privileges — only install from sources you trust.
> See the [Claude Code plugin docs](https://code.claude.com/docs/en/discover-plugins) for details.
