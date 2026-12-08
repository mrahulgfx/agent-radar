#!/usr/bin/env node
// agent-radar: report any agent or long-running command to the Agent Radar hub.
//   agent-radar status --agent my-bot --status working --title "Indexing repo" [--detail ...] [--source my-bot]
//   agent-radar run [--name aider] [--title "Fix tests"] -- <command> [args...]
// `run` shows the command as working while it runs, then done (exit 0) or error (anything else).
import { spawn } from "node:child_process";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { post } from "../claude-code/radar-hook.mjs";

const STATUSES = ["working", "waiting", "done", "error"];
const HEARTBEAT_MS = 4 * 60_000; // the hub expires agents after 10 minutes of silence

const USAGE = `Usage:
  agent-radar status --agent <id> --status <working|waiting|done|error> [--title t] [--detail d] [--source s]
  agent-radar run [--name n] [--title t] -- <command> [args...]`;

/** Builds the event for `status`; returns an error string for bad input. */
export function statusEvent(values, now = Date.now()) {
  if (!values.agent) return "--agent is required";
  if (!STATUSES.includes(values.status)) return `--status must be one of ${STATUSES.join(", ")}`;
  const source = values.source || values.agent.split(":")[0];
  return {
    agent: values.agent.includes(":") ? values.agent : `${source}:${values.agent}`,
    source,
    status: values.status,
    title: values.title ?? "",
    detail: values.detail ?? "",
    ts: now,
  };
}

/** Status for a finished command. */
export const exitStatus = (code, signal) => (code === 0 && !signal ? "done" : "error");

export async function runCommand(cmd, { name, title, send = post, pid = process.pid } = {}) {
  const source = name || basename(cmd[0]).replace(/\.(exe|cmd|bat)$/i, "");
  const base = { agent: `${source}:run-${pid}`, source, title: title || cmd.join(" ").slice(0, 200), pid };
  const started = Date.now();
  await send({ ...base, status: "working", detail: `Running in ${process.cwd()}`, ts: started });
  const beat = setInterval(() => send({ ...base, status: "working", detail: "Still running", ts: Date.now() }), HEARTBEAT_MS);

  // shortcut: on Windows the line goes through cmd.exe so .cmd shims (npm, npx) resolve. Quoting stops & | < > ^ ( ); %VAR% still expands.
  const win = process.platform === "win32";
  const line = cmd.map((a) => (/[\s"&|<>^()%!]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(" ");
  const child = win ? spawn(line, { stdio: "inherit", shell: true }) : spawn(cmd[0], cmd.slice(1), { stdio: "inherit" });
  const [code, signal] = await new Promise((resolve) => {
    child.on("error", (err) => {
      console.error(`agent-radar: ${err.message}`);
      resolve([127, null]);
    });
    child.on("exit", (c, s) => resolve([c, s]));
  });
  clearInterval(beat);
  const secs = Math.round((Date.now() - started) / 1000);
  await send({ ...base, status: exitStatus(code, signal), detail: signal ? `Killed by ${signal} after ${secs}s` : `Exit ${code} after ${secs}s`, ts: Date.now() });
  return code ?? 1;
}

async function main(argv) {
  const [command, ...rest] = argv;
  if (command === "run") {
    const split = rest.indexOf("--");
    const own = split === -1 ? [] : rest.slice(0, split);
    const cmd = split === -1 ? rest : rest.slice(split + 1);
    if (!cmd.length) return console.error(USAGE), 2;
    const { values } = parseArgs({ args: own, options: { name: { type: "string" }, title: { type: "string" } } });
    return runCommand(cmd, values);
  }
  if (command === "status") {
    const opts = Object.fromEntries(["agent", "status", "title", "detail", "source"].map((k) => [k, { type: "string" }]));
    const { values } = parseArgs({ args: rest, options: opts });
    const event = statusEvent(values);
    if (typeof event === "string") return console.error(`agent-radar: ${event}\n${USAGE}`), 2;
    await post(event);
    return 0;
  }
  console.error(USAGE);
  return command ? 2 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await main(process.argv.slice(2));
