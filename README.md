# Wox.Plugin.Zen

A native [Wox](https://github.com/Wox-launcher/Wox) v2 plugin for **Zen Browser** — zero browser extension required.

Built for users migrating from Arc to Zen Browser who want fast, keyboard-first navigation across Spaces, Essentials, Pinned Tabs, Folders, Open Tabs, Bookmarks, and History.

## Screenshots

| Overview | Spaces & Tab Preview |
| --- | --- |
| ![Overview](./screenshots/overview.png) | ![Spaces](./screenshots/spaces.png) |

| Pinned & History | Quick Search |
| --- | --- |
| ![Pinned](./screenshots/pinned.png) | ![Search](./screenshots/search.png) |

## Features

- **Zen Spaces (`zen space` / `zen s`)**: Lists all Spaces with live theme-gradient badges (or custom emojis), active indicator, tab list previews, and native switching via `zen --space <uuid>`.
- **Essentials, Pinned Tabs & Folders (`zen pin` / `zen p`)**: Searches Essentials, Pinned Tabs, and nested Zen Folders directly from `zen-sessions.jsonlz4` and `recovery.jsonlz4`.
- **Open Tabs (`zen tab` / `zen t`)**: Searches currently open tabs across Zen windows and spaces.
- **Bookmarks & History (`zen bm` / `zen hist`)**: Reads `places.sqlite` (including `zen_bookmarks_workspaces`) and `favicons.sqlite` safely via WAL-aware temp copies with frecency ranking and real site favicons.
- **Quick Actions (`zen new`, `zen search`)**: New Tab, New Window, Private Window, Blank Window, Preferences, Direct URL launch, and Default Engine search (auto-detected from `search.json.mozlz4`, opening in a new tab inside your existing Zen window).
- **Refinement Filter Chips**: Press `Cmd+Shift+T` / `Ctrl+Shift+T` to filter by Type, or `Cmd+Shift+S` / `Ctrl+Shift+S` to filter by Space inside `zen`.
- **Rich Actions**: Open in Space (`Enter`), Open in Background (`Cmd/Ctrl+Enter`), Open in Private Window (`Cmd/Ctrl+Shift+P`), Open in New Window (`Cmd/Ctrl+Shift+N`), Copy URL (`Cmd/Ctrl+C`), Copy Markdown Link (`Cmd/Ctrl+Shift+C`).
- **Native i18n (All 7 Wox Languages)**: Automatically follows Wox's selected language (`en_US`, `zh_CN`, `ja_JP`, `ko_KR`, `ru_RU`, `pt_BR`, `es_ES`) via `lang/*.json` and Wox native `i18n:` keys — switching languages in Wox takes effect immediately without restarting.

## Installation

### From Wox Plugin Store (once published)
```text
wpm install Zen Browser
```

### Manual Installation
1. Download `wox.plugin.zen.wox` from the [Latest Release](https://github.com/Autumn-Whisper/Wox.Plugin.Zen/releases/latest).
2. Drag and drop `wox.plugin.zen.wox` into Wox (or open it with Wox).

## Commands

| Query | Description |
| --- | --- |
| `zen <query>` | Unified search across Spaces, Essentials, Pinned Tabs, Folders, Open Tabs, Bookmarks, History |
| `zen space [query]` (`s`) | Switch Zen Spaces & preview their tabs |
| `zen pin [query]` (`p`) | Search Essentials, Pinned Tabs, and Folders |
| `zen tab [query]` (`t`) | Search open tabs |
| `zen bm [query]` (`b`) | Search bookmarks |
| `zen hist [query]` (`h`) | Search browsing history |
| `zen search <query>` (`q`) | Search in a new tab using Zen's default search engine |
| `zen new` (`n`) | Quick actions (New Tab, New Window, Private Window, Blank Window, Settings) |

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build          # Bundles to dist/
pnpm install:wox    # Builds & installs to ~/.wox/wox-user/plugins/wox.plugin.zen
pnpm package        # Builds distributable wox.plugin.zen.wox archive
```

## License

[GNU AGPL-3.0](./LICENSE)
