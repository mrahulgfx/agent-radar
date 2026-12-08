#!/usr/bin/env node
// Claude Code hook: turns a hook event (JSON on stdin) into an Agent Radar status and POSTs it to the hub.
// Codex CLI hooks send the same payload shape, so hooks/codex reuses this with source "codex".
// Must never slow down or break the agent: prints nothing, always exits 0, gives up after 1s.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

const HUB = process.env.AGENT_RADAR_URL ?? "http://127.0.0.1:7777";
const WAITING_NOTIFICATIONS = new Set(["permission_prompt", "elicitation_dialog", "elicitation_url_dialog", "agent_needs_input"]);

export const oneLine = (s, max = 120) => {
  const line = String(s ?? "").trim().split(/\r?\n/)[0];
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

function describeTool(name, input = {}) {
  const file = input.file_path ?? input.notebook_path;
  const arg = file ? basename(file) : (input.command ?? input.pattern ?? input.url ?? input.query ?? input.description);
  return oneLine(typeof arg === "string" && arg ? `${name}: ${arg}` : name);
}

/**
 * pid of the agent process (Claude Code / Codex), so the widget can walk up from it to the terminal/editor window.
 * We run under one or more throwaway shells (cmd, bash...) that exit right after the hook, so walk up past them.
 * Windows needs one PowerShell call (~0.5s) for that: done on the first prompt, cached, and redone if the
 * cached process has gone (the agent restarted).
 */
const SHELLS = "cmd,bash,sh,dash,zsh,powershell,pwsh,conhost,wsl,env";
const isAlive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch (e) {
    return e.code === "EPERM";
  }
};

export function agentPid(sessionId, { lookup = false, alive = isAlive } = {}) {
  if (process.platform !== "win32") return undefined; // shortcut: macOS/Linux focus comes with the macOS watcher work
  const file = join(tmpdir(), "agent-radar", `${String(sessionId).replace(/[^\w-]/g, "")}.pid`);
  let cached;
  try {
    cached = Number(readFileSync(file, "utf8")) || undefined;
  } catch {}
  if (cached && alive(cached)) return cached;
  if (!lookup && !cached) return undefined; // nothing cached yet: wait for the first prompt to pay for the lookup
  try {
    const script = `$s='${SHELLS}'.Split(','); $id=${process.ppid}; for($i=0;$i -lt 8;$i++){ $p=Get-CimInstance Win32_Process -Filter "ProcessId=$id"; if(-not $p){break}; if($s -notcontains [IO.Path]::GetFileNameWithoutExtension($p.Name).ToLower()){ $id; exit }; $id=$p.ParentProcessId }`;
    const out = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { encoding: "utf8", timeout: 3000, windowsHide: true },
    );
    const pid = parseInt(out, 10);
    if (pid > 0) {
      mkdirSync(join(tmpdir(), "agent-radar"), { recursive: true });
      writeFileSync(file, String(pid));
      return pid;
    }
  } catch {}
  return undefined;
}

/** Maps a Claude Code / Codex hook payload to a hub event, or null when the event should not change the card. */
export function mapEvent(h, pid, source = "claude-code") {
  if (!h || typeof h !== "object" || !h.session_id) return null;
  const base = {
    agent: `${source}:${h.session_id}`,
    source,
    ts: Date.now(),
    ...(pid ? { pid } : {}),
  };
  const project = h.cwd ? basename(h.cwd) : "";
  switch (h.hook_event_name) {
    case "UserPromptSubmit":
      return { ...base, status: "working", title: oneLine(h.session_title || h.prompt) || project, detail: project };
    case "PreToolUse":
      return { ...base, status: "working", detail: describeTool(h.tool_name ?? "tool", h.tool_input) };
    case "Notification":
      if (!WAITING_NOTIFICATIONS.has(h.notification_type)) return null; // idle_prompt etc.: the card already says done
      return { ...base, status: "waiting", detail: oneLine(h.message) };
    case "PermissionRequest": // Codex's (and Claude Code's) approval prompt
      return { ...base, status: "waiting", detail: `Approve ${describeTool(h.tool_name ?? "tool", h.tool_input)}` };
    case "Stop":
      return { ...base, status: "done", detail: project };
    case "Interrupt": // Codex: the user stopped the turn
      return { ...base, status: "done", detail: "Interrupted" };
    case "StopFailure":
      return { ...base, status: "error", detail: oneLine(h.error ?? h.message ?? h.error_type ?? "Turn failed") };
    default:
      return null;
  }
}

async function readStdin() {
  let s = "";
  for await (const chunk of process.stdin) s += chunk;
  return s.replace(/^﻿/, ""); // Windows shells may prepend a BOM
}

/** POSTs one event to the hub; silent on any failure (hub not running, timeout). */
export async function post(event) {
  if (!event) return;
  try {
    await fetch(`${HUB}/event`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(1000),
    });
  } catch {}
}

/** Entry point for a hook command: read stdin, map, post. */
export async function runHook(source) {
  try {
    const h = JSON.parse(await readStdin());
    await post(mapEvent(h, h?.session_id && agentPid(h.session_id, { lookup: h.hook_event_name === "UserPromptSubmit" }), source));
  } catch {
    // bad input: stay silent
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) runHook("claude-code").finally(() => process.exit(0));
