import { expect, it } from "vitest";
import { createWatcher, readSample } from "./watch.mjs";

it("reads stop buttons and Code sessions from a sample", () => {
  expect(readSample({ buttons: ["Send", "Stop response"] })).toEqual({ generating: true, codeMode: false });
  expect(readSample({ buttons: ["Stop", "Hello, rename session"] })).toEqual({ generating: true, codeMode: true });
  expect(readSample({ buttons: "Stop" })).toEqual({ generating: true, codeMode: false }); // single-item JSON from PowerShell
  expect(readSample({})).toEqual({ generating: false, codeMode: false });
});

it("emits working, then done once the stop button has been gone long enough", () => {
  let t = 0;
  const sent = [];
  const onLine = createWatcher({ send: (e) => sent.push(e), now: () => t });
  const line = (buttons, extra = {}) => JSON.stringify({ app: "claude", pid: 7, buttons, ...extra });

  onLine(line(["Stop response"]));
  t = 1500; onLine(line(["Send"]));
  t = 3100; onLine(line(["Send"]));
  expect(sent.map((e) => e.status)).toEqual(["working", "done"]);
  expect(sent[0]).toMatchObject({ agent: "claude-desktop:main", source: "claude-desktop", pid: 7 });
});

it("ignores Claude Code sessions in the desktop app, unknown apps and junk lines", () => {
  const sent = [];
  const onLine = createWatcher({ send: (e) => sent.push(e), now: () => 0 });
  onLine(JSON.stringify({ app: "claude", buttons: ["Stop", "Fix bug, rename session"] }));
  onLine(JSON.stringify({ app: "notepad", buttons: ["Stop"] }));
  onLine("not json");
  expect(sent).toEqual([]);
});
