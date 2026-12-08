import { describe, expect, it } from "vitest";
import { mapEvent } from "./radar-hook.mjs";
import { addHooks, EVENTS, removeHooks } from "./install.mjs";

const common = { session_id: "s1", cwd: "/home/me/projects/shop" };

describe("mapEvent", () => {
  it("prompt submit -> working with first line as title", () => {
    expect(mapEvent({ ...common, hook_event_name: "UserPromptSubmit", prompt: "Fix login\nmore details" }))
      .toMatchObject({ agent: "claude-code:s1", source: "claude-code", status: "working", title: "Fix login", detail: "shop" });
  });
  it("prefers the session title and falls back to project name", () => {
    expect(mapEvent({ ...common, hook_event_name: "UserPromptSubmit", prompt: "x", session_title: "Auth work" }).title).toBe("Auth work");
    expect(mapEvent({ ...common, hook_event_name: "UserPromptSubmit", prompt: "  " }).title).toBe("shop");
  });
  it("truncates long titles", () => {
    expect(mapEvent({ ...common, hook_event_name: "UserPromptSubmit", prompt: "a".repeat(500) }).title).toHaveLength(120);
  });
  it("tool use -> working with a short detail and no title", () => {
    const e = mapEvent({ ...common, hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: "C:\\x\\src\\app.ts" } });
    expect(e).toMatchObject({ status: "working", detail: "Edit: app.ts" });
    expect(e.title).toBeUndefined();
    expect(mapEvent({ ...common, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm test\nnpm run x" } }).detail).toBe("Bash: npm test");
    expect(mapEvent({ ...common, hook_event_name: "PreToolUse", tool_name: "TodoWrite", tool_input: {} }).detail).toBe("TodoWrite");
  });
  it("permission notification -> waiting, idle notification ignored", () => {
    expect(mapEvent({ ...common, hook_event_name: "Notification", notification_type: "permission_prompt", message: "Claude needs your permission to use Bash" }))
      .toMatchObject({ status: "waiting", detail: "Claude needs your permission to use Bash" });
    expect(mapEvent({ ...common, hook_event_name: "Notification", notification_type: "idle_prompt", message: "waiting" })).toBeNull();
  });
  it("stop -> done, stop failure -> error", () => {
    expect(mapEvent({ ...common, hook_event_name: "Stop" }).status).toBe("done");
    expect(mapEvent({ ...common, hook_event_name: "StopFailure", error_type: "rate_limit" })).toMatchObject({ status: "error", detail: "rate_limit" });
  });
  it("includes the Claude Code pid only when known", () => {
    expect(mapEvent({ ...common, hook_event_name: "Stop" }, 4242).pid).toBe(4242);
    expect("pid" in mapEvent({ ...common, hook_event_name: "Stop" })).toBe(false);
  });
  it("ignores unknown events and junk", () => {
    expect(mapEvent({ ...common, hook_event_name: "SessionStart" })).toBeNull();
    expect(mapEvent({ hook_event_name: "Stop" })).toBeNull();
    expect(mapEvent(null)).toBeNull();
  });
});

describe("settings merge", () => {
  const cmd = 'node "D:/x/hooks/claude-code/radar-hook.mjs"';
  const existing = {
    model: "opus",
    hooks: {
      PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "my-guard.sh" }] }],
      Stop: [{ hooks: [{ type: "command", command: "say done" }] }],
    },
  };

  it("adds our hooks to every event without touching existing ones", () => {
    const out = addHooks(existing, cmd);
    expect(out.model).toBe("opus");
    expect(out.hooks.PreToolUse[0]).toEqual(existing.hooks.PreToolUse[0]);
    expect(out.hooks.Stop[0]).toEqual(existing.hooks.Stop[0]);
    for (const e of EVENTS) expect(out.hooks[e].filter((g) => g.hooks.some((h) => h.command === cmd))).toHaveLength(1);
    expect(existing.hooks.Stop).toHaveLength(1); // input not mutated
  });

  it("is idempotent and refreshes a moved path", () => {
    const twice = addHooks(addHooks(existing, cmd), cmd);
    expect(twice).toEqual(addHooks(existing, cmd));
    const moved = addHooks(addHooks(existing, 'node "C:/old/radar-hook.mjs"'), cmd);
    expect(JSON.stringify(moved)).not.toContain("C:/old");
  });

  it("uninstall restores the original", () => {
    expect(removeHooks(addHooks(existing, cmd))).toEqual(existing);
    expect(removeHooks(addHooks({}, cmd))).toEqual({});
  });
});
