#!/usr/bin/env node
// Agent Radar desktop watcher (Windows): reads button names from uia-poll.ps1 and applies the same rule as the
// browser extension: a visible "Stop" button means the app is answering; once it's gone, it's done.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { post } from "../hooks/claude-code/radar-hook.mjs";

const { createTracker, isStopLabel } = createRequire(import.meta.url)("../extension/detect.js");

export const APPS = {
  claude: { source: "claude-desktop", name: "Claude" },
  ChatGPT: { source: "chatgpt-desktop", name: "ChatGPT" },
};

// Claude's Code tab runs Claude Code, which the hooks already report; counting it here would double the card.
const CODE_SESSION = /, rename session$/;

/** Pure rule: one poll sample -> { generating, codeMode }. */
export function readSample(sample) {
  const buttons = [].concat(sample.buttons ?? []);
  return { generating: buttons.some(isStopLabel), codeMode: buttons.some((b) => CODE_SESSION.test(b)) };
}

/** Turns poll lines into hub events, one tracker per app. */
export function createWatcher({ send = post, now = Date.now } = {}) {
  const trackers = {};
  return function onLine(line) {
    let s;
    try {
      s = JSON.parse(line);
    } catch {
      return;
    }
    const app = APPS[s.app];
    if (!app) return;
    const track = (trackers[s.app] ??= createTracker());
    const { generating, codeMode } = s.gone ? { generating: false, codeMode: false } : readSample(s);
    const event = track(generating && !codeMode, "", now());
    if (!event) return;
    send({
      agent: `${app.source}:main`,
      source: app.source,
      status: event.status,
      title: `${app.name} desktop`,
      detail: event.status === "working" ? "Generating response" : s.gone ? "App closed" : "",
      ...(s.pid ? { pid: s.pid } : {}),
      ts: now(),
    });
  };
}

function run() {
  const poller = fileURLToPath(new URL("./uia-poll.ps1", import.meta.url));
  const onLine = createWatcher();
  let delay = 1000;
  const start = () => {
    const ps = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", poller, "-ParentPid", String(process.pid)], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
    createInterface({ input: ps.stdout }).on("line", (l) => {
      delay = 1000;
      onLine(l);
    });
    ps.on("exit", () => setTimeout(start, (delay = Math.min(delay * 2, 30_000))));
  };
  start();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.platform !== "win32") console.error("agent-radar desktop watcher: Windows only for now"), (process.exitCode = 1);
  else run();
}
