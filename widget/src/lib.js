// Pure helpers for the widget UI (no DOM), so they can be unit-tested.

export const SOURCE_LABELS = {
  "claude-code": "Claude Code",
  codex: "Codex",
  "claude-desktop": "Claude",
  "chatgpt-desktop": "ChatGPT",
  "claude-web": "Claude · Web",
  "chatgpt-web": "ChatGPT · Web",
};

export const STATUS_LABELS = { working: "Working", waiting: "Needs you", done: "Done", error: "Error" };

// What needs the user comes first, then live work, then problems, then finished.
const STATUS_RANK = { waiting: 0, working: 1, error: 2, done: 3 };

export function sourceLabel(agent) {
  return SOURCE_LABELS[agent.source] ?? (agent.source || agent.agent.split(":")[0]);
}

export function sortAgents(agents) {
  return [...agents].sort(
    (a, b) => (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9) || b.since - a.since,
  );
}

/** Compact elapsed time: 8s, 4m, 1h 05m, 2d. */
export function formatElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(h / 24)}d`;
}

export function countByStatus(agents) {
  const c = { working: 0, waiting: 0, done: 0, error: 0 };
  for (const a of agents) if (a.status in c) c[a.status]++;
  return c;
}

/** Applies one hub WebSocket message to a Map of agents (mutates and returns it). */
export function applyMessage(map, msg) {
  if (msg.type === "snapshot") {
    map.clear();
    for (const a of msg.agents) map.set(a.agent, a);
  } else if (msg.type === "update") map.set(msg.agent.agent, msg.agent);
  else if (msg.type === "remove") map.delete(msg.agent);
  return map;
}
