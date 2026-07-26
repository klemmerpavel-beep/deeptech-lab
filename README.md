# deeptech-lab

## Claude Code plugin: UI/UX Pro Max

This repository is configured to use the [**ui-ux-pro-max**](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill)
Claude Code plugin — a UI/UX design-intelligence skill (84 styles, 192 palettes,
74 font pairings, 25 charts, and stack guidelines for React, Next.js, Vue, Svelte,
SwiftUI, Flutter, Tailwind, shadcn/ui, and more).

The configuration lives in [`.claude/settings.json`](.claude/settings.json) at
**project scope**, so it is shared with everyone who works in this repo:

```json
{
  "extraKnownMarketplaces": {
    "ui-ux-pro-max-skill": {
      "source": { "source": "github", "repo": "nextlevelbuilder/ui-ux-pro-max-skill" }
    }
  },
  "enabledPlugins": {
    "ui-ux-pro-max@ui-ux-pro-max-skill": true
  }
}
```

- `extraKnownMarketplaces` registers the marketplace that hosts the plugin.
- `enabledPlugins` marks the plugin as enabled for this project.

### Activating it

Because the plugin comes from an external GitHub source, Claude Code does not run
third-party code silently. The first time you open this repo and trust the folder,
Claude Code prompts you to install the plugin. To install it explicitly:

```
/plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill
/plugin install ui-ux-pro-max@ui-ux-pro-max-skill
```

Then run `/reload-plugins` (or restart Claude Code) to activate it.

### Managing it

```
/plugin list                                 # see installed plugins
/plugin disable ui-ux-pro-max@ui-ux-pro-max-skill
/plugin marketplace update ui-ux-pro-max-skill
```

> Plugins can execute code with your privileges — only install from sources you trust.
> See the [Claude Code plugin docs](https://code.claude.com/docs/en/discover-plugins) for details.
