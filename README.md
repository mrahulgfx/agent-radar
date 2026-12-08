# Agent Radar

An open-source desktop widget that shows, live, what each of your AI agents is doing: Claude Code, Codex CLI, Claude Desktop, ChatGPT Desktop and browser chat tabs.

**No AI inside.** Agent Radar uses plain rules (hooks, DOM observers, UI Automation). It makes no LLM calls.

## Status

| Part | Folder | State |
|---|---|---|
| Hub (local server) | `hub/` | ✅ done |
| Claude Code hooks | `hooks/claude-code/` | ✅ done |
| Widget (Tauri) | `widget/` | planned |
| Codex CLI hook | `hooks/codex/` | planned |
| Chrome extension | `extension/` | planned |
| Desktop watchers (Windows) | `desktop-watchers/` | planned |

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
```

## License

MIT
