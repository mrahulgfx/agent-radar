# Agent Radar

An open-source desktop widget that shows, live, what each of your AI agents is doing: Claude Code, Codex CLI, Claude Desktop, ChatGPT Desktop and browser chat tabs.

**No AI inside.** Agent Radar uses plain rules (hooks, DOM observers, UI Automation). It makes no LLM calls.

## Status

| Part | Folder | State |
|---|---|---|
| Hub (local server) | `hub/` | ✅ done |
| Claude Code hooks | `hooks/claude-code/` | planned |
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

## Hub API

### `POST /event`

Send `Content-Type: application/json`:

```json
{ "agent": "claude-code:abc123", "source": "claude-code", "title": "Fix login bug",
  "status": "working", "detail": "Running tests", "ts": 1765000000000 }
```

- `agent` (required): a unique id. One card is shown per id, holding the latest event.
- `status` (required): `working` | `waiting` | `done` | `error`.
- `source`, `title`, `detail` (optional): strings, each capped at 2000 characters.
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
