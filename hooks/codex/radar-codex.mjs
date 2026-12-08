#!/usr/bin/env node
// Codex CLI → Agent Radar. Works two ways:
//  1. As a Codex hook (hooks.json): JSON on stdin, same shape as Claude Code, so the shared mapper handles it.
//  2. As the legacy `notify` program (config.toml `notify = [...]`): JSON as the last argument, turn complete only.
// Prints nothing, always exits 0, gives up after 1s.
import { pathToFileURL } from "node:url";
import { oneLine, post, runHook } from "../claude-code/radar-hook.mjs";

/** Maps a legacy notify payload (agent-turn-complete) to a hub event, or null. */
export function mapNotify(n) {
  if (!n || n.type !== "agent-turn-complete" || !n["thread-id"]) return null;
  const prompts = Array.isArray(n["input-messages"]) ? n["input-messages"] : [];
  return {
    agent: `codex:${n["thread-id"]}`,
    source: "codex",
    status: "done",
    title: oneLine(prompts.at(-1)),
    detail: oneLine(n["last-assistant-message"]),
    ts: Date.now(),
  };
}

async function main() {
  const arg = process.argv[2];
  if (arg) {
    try {
      await post(mapNotify(JSON.parse(arg)));
    } catch {}
  } else {
    await runHook("codex");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().finally(() => process.exit(0));
