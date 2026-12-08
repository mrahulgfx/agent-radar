import { describe, expect, it } from "vitest";
import { mapNotify } from "./radar-codex.mjs";
import { CODEX_EVENTS, CODEX_OPTS } from "./install.mjs";
import { mapEvent } from "../claude-code/radar-hook.mjs";
import { addHooks, removeHooks } from "../claude-code/install.mjs";

const common = { session_id: "t1", turn_id: "u1", cwd: "/w/shop", model: "gpt-5", permission_mode: "default" };
const map = (h) => mapEvent({ ...common, ...h }, undefined, "codex");

describe("codex hooks", () => {
  it("maps the hook lifecycle to card states", () => {
    expect(map({ hook_event_name: "UserPromptSubmit", prompt: "Add tests" })).toMatchObject({ agent: "codex:t1", source: "codex", status: "working", title: "Add tests" });
    expect(map({ hook_event_name: "PreToolUse", tool_name: "shell", tool_input: { command: "cargo test" } })).toMatchObject({ status: "working", detail: "shell: cargo test" });
    expect(map({ hook_event_name: "PermissionRequest", tool_name: "shell", tool_input: { command: "rm -rf build" } })).toMatchObject({ status: "waiting", detail: "Approve shell: rm -rf build" });
    expect(map({ hook_event_name: "Stop", stop_hook_active: false })).toMatchObject({ status: "done" });
    expect(map({ hook_event_name: "Interrupt" })).toMatchObject({ status: "done", detail: "Interrupted" });
    expect(map({ hook_event_name: "PreCompact" })).toBeNull();
  });
});

describe("codex legacy notify", () => {
  it("maps agent-turn-complete to done", () => {
    expect(mapNotify({
      type: "agent-turn-complete", "thread-id": "t1", "turn-id": "u1", cwd: "/w",
      "input-messages": ["first", "Rename the API"], "last-assistant-message": "Renamed 4 files.\nDetails…",
    })).toMatchObject({ agent: "codex:t1", source: "codex", status: "done", title: "Rename the API", detail: "Renamed 4 files." });
  });
  it("ignores other payloads", () => {
    expect(mapNotify({ type: "something-else", "thread-id": "t1" })).toBeNull();
    expect(mapNotify({ type: "agent-turn-complete" })).toBeNull();
    expect(mapNotify(null)).toBeNull();
  });
});

describe("codex hooks.json merge", () => {
  const cmd = 'node "D:/x/hooks/codex/radar-codex.mjs"';
  const existing = { hooks: { PreToolUse: [{ matcher: "^Bash$", hooks: [{ type: "command", command: "guard.py" }] }] } };

  it("adds every Codex event with no PreToolUse matcher, keeps the user's hooks", () => {
    const out = addHooks(existing, cmd, CODEX_OPTS);
    expect(Object.keys(out.hooks).sort()).toEqual([...CODEX_EVENTS].sort());
    expect(out.hooks.PreToolUse[0]).toEqual(existing.hooks.PreToolUse[0]);
    expect(out.hooks.PreToolUse[1]).toEqual({ hooks: [{ type: "command", command: cmd, timeout: 5 }] });
  });

  it("uninstall restores the original and leaves Claude Code hooks alone", () => {
    expect(removeHooks(addHooks(existing, cmd, CODEX_OPTS), CODEX_OPTS.marker)).toEqual(existing);
    const claude = { hooks: { Stop: [{ hooks: [{ type: "command", command: 'node "/r/radar-hook.mjs"' }] }] } };
    expect(removeHooks(claude, CODEX_OPTS.marker)).toEqual(claude);
  });
});
