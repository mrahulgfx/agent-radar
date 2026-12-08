# Agent Radar

An open-source desktop widget that shows, live, what each of your AI agents is doing: Claude Code, Codex CLI, Claude Desktop, ChatGPT Desktop and browser chat tabs.

**No AI inside.** Agent Radar uses plain rules (hooks, DOM observers, UI Automation). It makes no LLM calls.

## Status

| Part | Folder | State |
|---|---|---|
| Hub (local server) | `hub/` | ✅ done |
| Claude Code hooks | `hooks/claude-code/` | ✅ done |
| Widget (Electron) | `widget/` | ✅ done (Windows) |
| Codex CLI hooks | `hooks/codex/` | ✅ done |
| Chrome extension | `extension/` | ✅ done |
| Generic CLI (any agent) | `hooks/generic/` | ✅ done |
| Desktop watchers (Windows) | `desktop-watchers/` | ✅ Claude app · ChatGPT app not supported (see below) |

## Requirements

- Node.js 22.18 or newer (the hub runs TypeScript directly, with no build step)

## Install and run the hub

```sh
npm install
npm run hub
```

The hub listens on `http://127.0.0.1:7777` (localhost only).

| Env var | Default |
|---|---|
| `AGENT_RADAR_PORT` | `7777` |
| `AGENT_RADAR_STATE` | `~/.agent-radar/state.json` |

## Widget

![Agent Radar widget on the desktop](docs/widget-desktop.png)

```sh
npm install
npm run widget
```

**Windows app (.exe):** `npm run build:exe` writes `dist/Agent Radar-win32-x64/Agent Radar.exe`. Copy that folder anywhere, for example `%LOCALAPPDATA%\Programs\Agent Radar`, and run the exe. It starts its own hub and desktop watcher using its built-in Node, so it doesn't need Node on PATH. It also registers itself to start on login (you can untick this in the tray menu). Running it a second time just shows the existing widget.

The Claude Code and Codex hooks still run with your system `node` from this repo, so keep the repo where the hooks were installed.

- **Liquid-glass panel, always on top and draggable.** On Windows 11, Windows blurs whatever is behind the window with no tint of its own. The CSS then adds the glass layers: a clear tint, a light sheen, a specular rim that's bright where light lands, inner depth, and lens-like rows that swell on a spring when hovered. Drag it from any empty spot.
- **Starts the hub for you.** If nothing is listening on port 7777, the widget runs `node hub/src/index.ts` and stops it again when you quit.
- **One card per agent.** It shows the app, the status and the task title. Green means working, yellow means it needs you, grey means done, red means error. Agents that need you sort to the top. The timer shows how long the agent has been in its current status.
- **Click a card** to bring that agent's window to the front (Windows). Claude Code cards find their own terminal or editor window. Desktop-app and browser cards fall back to the app's process name.
- **Chevron** (shown on hover): opens the latest detail, such as the current tool or the permission request.
- **Tray icon:** click to show or hide. The menu has **Start on login** (on by default) and **Quit**.
- **Window position** is remembered between launches.

| Connecting | Empty | Expanded | Hub offline |
|---|---|---|---|
| ![](docs/state-connecting-dark.png) | ![](docs/state-empty-dark.png) | ![](docs/state-expanded-dark.png) | ![](docs/state-offline-light.png) |

### Design

All colors, type, spacing, radii and motion values live in one file, [`design/tokens.css`](design/tokens.css). The widget and the extension popup both use it.

- **Glass:** the glass is built from layered tokens (`--glass-bg`, `--glass-sheen`, `--glass-rim`, `--glass-depth`, `--glass-lens`). Web liquid-glass libraries bend the page behind them with WebGL. A desktop widget can't read the pixels behind its window, so it relies on the Windows blur plus these layers.
- **Color split:** 60/30/10, meaning a neutral glass base, slate for text, and one indigo accent. The status colors only mark status.
- **Grouping:** cards are grouped by spacing, not borders. Hover and the expanded card are the only surfaces inside the panel.
- **Motion:** transitions run 150–250 ms with easing. Cards fade and slide in and out, and slide when they reorder. Working dots pulse. Everything respects `prefers-reduced-motion`.
- **Iterating on the look:** to work on it in any browser without a hub, serve the repo (for example `python -m http.server 8765`) and open `http://127.0.0.1:8765/widget/src/index.html?demo`. Use `?demo=empty` for the empty state.

> The spec allowed Tauri with an Electron fallback. The widget uses Electron.

## Claude Code hooks

```sh
npm run install-hooks -w hooks/claude-code     # adds hooks to ~/.claude/settings.json
npm run uninstall-hooks -w hooks/claude-code   # removes only Agent Radar's entries
```

The installer merges into your existing hooks and never changes entries it didn't add. It saves a backup to `settings.json.agent-radar.bak` first. If your settings file isn't valid JSON, it stops without changing anything. Running it again is safe, and it updates the hook path if you move the repo. Restart Claude Code afterwards.

| Claude Code event | Card |
|---|---|
| `UserPromptSubmit` | 🟢 working. The title is the session title, or else the first line of your prompt. |
| `PreToolUse` | 🟢 working. The detail shows the tool, e.g. `Bash: npm test` or `Edit: app.ts`. |
| `Notification` (permission or input needed) | 🟡 waiting on you |
| `Stop` | ⚪ done |
| `StopFailure` (rate limit, API error) | 🔴 error |

Each Claude Code session gets its own card (`claude-code:<session_id>`). The hook never prints anything, always exits 0, and gives up after 1 second, so it can't slow down or break Claude Code when the hub isn't running. To point it at another hub, set `AGENT_RADAR_URL`.

## Codex CLI

Codex supports two integrations. Use hooks if you can: they report the full lifecycle.

**Hooks (recommended):**

```sh
npm run install-hooks -w hooks/codex      # adds hooks to ~/.codex/hooks.json (respects CODEX_HOME)
npm run uninstall-hooks -w hooks/codex
```

Codex treats new user hooks as untrusted, so **open Codex once and run `/hooks` to trust them**. The installer behaves like the Claude Code one: it merges into existing hooks, saves a backup, and is safe to run again.

| Codex hook | Card |
|---|---|
| `UserPromptSubmit` | 🟢 working, with your prompt as the title |
| `PreToolUse` | 🟢 working, e.g. `shell: cargo test` |
| `PermissionRequest` | 🟡 waiting, e.g. `Approve shell: npm run migrate` |
| `Stop` / `Interrupt` | ⚪ done |

**Legacy `notify`:** this only fires when a turn completes, so cards go straight to done. If `~/.codex/config.toml` has no `notify` line yet, add one near the top, above any `[section]`:

```toml
notify = ["node", "D:/path/to/AgentRadar/hooks/codex/radar-codex.mjs"]
```

The same script handles both: hook payloads arrive on stdin, notify payloads as the last argument.

## Browser chats (Chrome extension)

The extension tracks claude.ai and chatgpt.com tabs with one rule: if the "stop" button is visible, the assistant is working. When the button goes away, the answer is done.

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick the `extension/` folder.
3. Keep the hub running. Each chat tab gets a card (globe icon), titled with the chat's name.

Click the toolbar icon to see whether the hub is reachable and which tabs are tracked. Click a tab there to switch to it. The extension only talks to `127.0.0.1`. It reads the page title and whether the stop button exists, never the messages.

## Desktop apps (Windows)

The widget starts `desktop-watchers/watch.mjs` for you. Every 1.5 s, a PowerShell poller reads the button names in the Claude desktop app through Windows UI Automation. It uses the same rule as the extension: a visible **Stop** button means Claude is answering, so the app gets a "Claude desktop" card (window icon). Clicking the card brings the app to the front.

- **Claude Code sessions in the Claude app's Code tab are skipped.** The hooks already report them with their session titles, and counting them twice would duplicate the card.
- **The ChatGPT desktop app shows no card.** Its window doesn't expose its content to UI Automation, even when restored. If you run Codex in it, the Codex hooks cover that work.
- **Side effect:** reading Claude's buttons switches on the app's accessibility tree, as a screen reader would. That costs a little memory in the Claude app.

To run the watcher without the widget: `npm start -w desktop-watchers`.

## Any other agent (`agent-radar` CLI)

For tools with no hooks (Aider, Gemini CLI, your own scripts, long builds), use the CLI in `hooks/generic/`.

Wrap a command. Its card shows working while the command runs, then done on exit 0 or error on any other exit code:

```sh
node hooks/generic/agent-radar.mjs run --name aider -- aider --yes
```

Or report status yourself from any script:

```sh
node hooks/generic/agent-radar.mjs status --agent my-bot --status waiting --title "Needs approval"
```

After `npm link -w hooks/generic`, the command is available as plain `agent-radar`. Agents the widget doesn't know get a generic bot icon, labelled with their `source`. You can also skip the CLI and `POST /event` yourself (see below).

## Hub API

### `POST /event`

Send `Content-Type: application/json`:

```json
{ "agent": "claude-code:abc123", "source": "claude-code", "title": "Fix login bug",
  "status": "working", "detail": "Running tests", "ts": 1765000000000 }
```

- `agent` (required): a unique id. One card is shown per id, holding the latest event.
- `status` (required): `working` | `waiting` | `done` | `error`.
- `source`, `title`, `detail` (optional): strings, each capped at 2000 characters. If `title` or `source` is missing, the agent's previous value is kept.
- `ts` (optional): epoch milliseconds. Defaults to now.
- `pid` (optional): a process id at or below the agent's window. The widget walks up the process tree from it to focus that window.

Each stored agent also gets `updatedAt` (when the hub last heard from it) and `since` (when its current status started).

An agent that sends no event for 10 minutes is dropped.

### `GET /state`

Returns `{ "agents": [...] }`, newest first.

### WebSocket `ws://127.0.0.1:7777`

On connect you get `{ "type": "snapshot", "agents": [...] }`. After that you get:

- `{ "type": "update", "agent": {...} }`
- `{ "type": "remove", "agent": "<id>" }`

### Security

- The hub binds to `127.0.0.1` only.
- `POST /event` requires a JSON content type. Web pages can't send that cross-origin without a CORS preflight, which the hub never approves.
- The WebSocket and `/state` refuse browser origins other than the widget (`tauri://`, `tauri.localhost`) and extensions (`chrome-extension://`). This stops a random web page from reading your agents' task titles.

## Development

```sh
npm test         # Vitest
npm run typecheck
npm run design   # after editing design/logo.svg, tokens.css or icons.js: renders icons, syncs copies into extension/
```

## License

MIT
