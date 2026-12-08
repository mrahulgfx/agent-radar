#!/usr/bin/env node
// Adds (or with --uninstall removes) the Agent Radar hooks in ~/.codex/hooks.json.
// Codex treats new user hooks as untrusted: approve them once in Codex with /hooks.
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runInstall } from "../claude-code/install.mjs";

export const CODEX_EVENTS = ["UserPromptSubmit", "PreToolUse", "PermissionRequest", "Stop", "Interrupt"];
export const CODEX_OPTS = { events: CODEX_EVENTS, marker: "radar-codex.mjs", toolMatcher: null };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const uninstall = process.argv.includes("--uninstall");
  runInstall({
    file: process.env.CODEX_HOOKS ?? join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "hooks.json"),
    hookPath: join(dirname(fileURLToPath(import.meta.url)), "radar-codex.mjs"),
    label: "Codex",
    uninstall,
    ...CODEX_OPTS,
  });
  if (!uninstall) console.log("Next: open Codex and run /hooks to trust the new hooks.");
}
