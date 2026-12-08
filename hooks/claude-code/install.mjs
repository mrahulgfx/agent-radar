#!/usr/bin/env node
// Adds (or with --uninstall removes) the Agent Radar hooks in ~/.claude/settings.json.
// Merges into existing hooks; never touches entries it didn't create. Backs up the file first.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const EVENTS = ["UserPromptSubmit", "PreToolUse", "Notification", "Stop", "StopFailure"];
const MARKER = "radar-hook.mjs";

const isOurs = (h) => typeof h?.command === "string" && h.command.includes(MARKER);

export function addHooks(settings, command) {
  const out = removeHooks(settings); // re-adding refreshes the path if the repo moved
  out.hooks ??= {};
  for (const event of EVENTS) {
    const groups = (out.hooks[event] ??= []);
    // timeout in seconds; the script itself gives up after 1s
    groups.push({ ...(event === "PreToolUse" ? { matcher: "*" } : {}), hooks: [{ type: "command", command, timeout: 5 }] });
  }
  return out;
}

export function removeHooks(settings) {
  const out = structuredClone(settings);
  for (const event of Object.keys(out.hooks ?? {})) {
    const groups = out.hooks[event]
      .map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !isOurs(h)) }))
      .filter((g) => g.hooks.length);
    if (groups.length) out.hooks[event] = groups;
    else delete out.hooks[event];
  }
  if (out.hooks && !Object.keys(out.hooks).length) delete out.hooks;
  return out;
}

function main() {
  const uninstall = process.argv.includes("--uninstall");
  const settingsPath = process.env.CLAUDE_SETTINGS ?? join(homedir(), ".claude", "settings.json");
  const hookPath = join(dirname(fileURLToPath(import.meta.url)), MARKER).replace(/\\/g, "/");

  let settings = {};
  if (existsSync(settingsPath)) {
    try {
      settings = JSON.parse(readFileSync(settingsPath, "utf8"));
    } catch (err) {
      console.error(`Could not parse ${settingsPath}: ${err.message}\nFix the file and try again. Nothing was changed.`);
      process.exit(1);
    }
    copyFileSync(settingsPath, `${settingsPath}.agent-radar.bak`);
  }

  const next = uninstall ? removeHooks(settings) : addHooks(settings, `node "${hookPath}"`);
  mkdirSync(dirname(settingsPath), { recursive: true });
  writeFileSync(settingsPath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`${uninstall ? "Removed" : "Installed"} Agent Radar hooks in ${settingsPath}`);
  if (existsSync(`${settingsPath}.agent-radar.bak`)) console.log(`Backup: ${settingsPath}.agent-radar.bak`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
