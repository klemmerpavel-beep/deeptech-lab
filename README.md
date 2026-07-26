# deeptech-lab

## Онлайн Кошелёк — Telegram AI Finance Assistant

Интеллектуальная система персонального управления финансами. Пользователь отправляет в
Telegram текстовые сообщения, голосовые, фотографии чеков, PDF и документы — система сама
распознаёт данные, категоризирует расходы, строит аналитику и даёт персональные
финансовые рекомендации. Второй интерфейс — веб-дашборд SaaS.

**Текущая стадия:** Discovery. Кода пока нет — идёт проектирование по методологии
«интервью до 95% понимания → документация → разработка».

📖 **Документация: [`docs/00-index.md`](docs/00-index.md)**

| Что | Где |
|---|---|
| Продуктовое описание, user stories, MVP scope | [`docs/01-product-description.md`](docs/01-product-description.md) |
| Архитектура, потоки данных, сущности | [`docs/02-technical-description.md`](docs/02-technical-description.md) |
| Журнал интервью и реестр требований | [`docs/discovery/`](docs/discovery/) |
| Архитектурные решения (ADR) | [`docs/adr/`](docs/adr/) |
| Исходные `.docx` в неизменном виде | [`source-docs/`](source-docs/) |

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
