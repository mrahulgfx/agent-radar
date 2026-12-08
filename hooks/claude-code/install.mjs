#!/usr/bin/env node
// Adds (or with --uninstall removes) the Agent Radar hooks in ~/.claude/settings.json.
// Merges into existing hooks; never touches entries it didn't create. Backs up the file first.
// hooks/codex/install.mjs reuses this with Codex's file, script and events.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const EVENTS = ["UserPromptSubmit", "PreToolUse", "Notification", "Stop", "StopFailure"];
const MARKER = "radar-hook.mjs";

const isOurs = (h, marker) => typeof h?.command === "string" && h.command.includes(marker);

/**
 * @param toolMatcher matcher for PreToolUse ("*" in Claude Code; Codex matches all when it is omitted)
 */
export function addHooks(settings, command, { events = EVENTS, marker = MARKER, toolMatcher = "*" } = {}) {
  const out = removeHooks(settings, marker); // re-adding refreshes the path if the repo moved
  out.hooks ??= {};
  for (const event of events) {
    const groups = (out.hooks[event] ??= []);
    // timeout in seconds; the script itself gives up after 1s
    groups.push({ ...(event === "PreToolUse" && toolMatcher ? { matcher: toolMatcher } : {}), hooks: [{ type: "command", command, timeout: 5 }] });
  }
  return out;
}

export function removeHooks(settings, marker = MARKER) {
  const out = structuredClone(settings);
  for (const event of Object.keys(out.hooks ?? {})) {
    const groups = out.hooks[event]
      .map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !isOurs(h, marker)) }))
      .filter((g) => g.hooks.length);
    if (groups.length) out.hooks[event] = groups;
    else delete out.hooks[event];
  }
  if (out.hooks && !Object.keys(out.hooks).length) delete out.hooks;
  return out;
}

/** Reads, merges and writes a hooks file with a backup. Exits 1 without writing if the file isn't valid JSON. */
export function runInstall({ file, hookPath, label, uninstall, ...opts }) {
  let settings = {};
  if (existsSync(file)) {
    try {
      settings = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, ""));
    } catch (err) {
      console.error(`Could not parse ${file}: ${err.message}\nFix the file and try again. Nothing was changed.`);
      process.exit(1);
    }
    copyFileSync(file, `${file}.agent-radar.bak`);
  }
  const command = `node "${hookPath.replace(/\\/g, "/")}"`;
  const next = uninstall ? removeHooks(settings, opts.marker) : addHooks(settings, command, opts);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`${uninstall ? "Removed" : "Installed"} Agent Radar ${label} hooks in ${file}`);
  if (existsSync(`${file}.agent-radar.bak`)) console.log(`Backup: ${file}.agent-radar.bak`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runInstall({
    file: process.env.CLAUDE_SETTINGS ?? join(homedir(), ".claude", "settings.json"),
    hookPath: join(dirname(fileURLToPath(import.meta.url)), MARKER),
    label: "Claude Code",
    uninstall: process.argv.includes("--uninstall"),
  });
}
