# deeptech-lab

## Онлайн Кошелёк — персональный финансовый помощник в Telegram

Пользователь пишет боту «кофе 350», наговаривает голосом или фотографирует чек — система
сама разбирает сообщение, определяет категорию и превращает его в финансовую операцию.
На ПК открывается дашборд: структура расходов, динамика относительно прошлого периода и
выводы AI-ассистента.

Ключевое решение: **система не спрашивает подтверждения, когда уверена.** Барьер ввода
стремится к нулю — именно в нём, а не в аналитике, состоит проблема существующих
приложений.

**Текущая стадия:** Discovery завершён, понимание продукта — **96%**. Кода пока нет.
Работа идёт по методологии «интервью до 95% понимания → документация → разработка».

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
разработчик.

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
