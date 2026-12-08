import { describe, expect, it } from "vitest";
import { applyMessage, countByStatus, formatElapsed, sortAgents, sourceLabel } from "./lib.js";

const a = (agent, status, since, source = "claude-code") => ({ agent, status, since, source });

describe("widget lib", () => {
  it("formats elapsed time compactly", () => {
    expect([0, 8_000, 59_999, 60_000, 3_599_000, 3_660_000, 90_000_000].map(formatElapsed))
      .toEqual(["0s", "8s", "59s", "1m", "59m", "1h 01m", "1d"]);
    expect(formatElapsed(-5)).toBe("0s");
  });

  it("puts agents that need you first, newest first within a status", () => {
    const sorted = sortAgents([a("d", "done", 5), a("w1", "working", 1), a("q", "waiting", 0), a("w2", "working", 9), a("e", "error", 0)]);
    expect(sorted.map((x) => x.agent)).toEqual(["q", "w2", "w1", "e", "d"]);
  });

  it("labels sources", () => {
    expect(sourceLabel(a("x", "done", 0, "chatgpt-web"))).toBe("ChatGPT · Web");
    expect(sourceLabel({ agent: "custom:1", source: "" })).toBe("custom");
    expect(sourceLabel({ agent: "x", source: "aider" })).toBe("aider");
  });

  it("counts and applies hub messages", () => {
    const m = applyMessage(new Map(), { type: "snapshot", agents: [a("x", "working", 0), a("y", "done", 0)] });
    applyMessage(m, { type: "update", agent: a("x", "waiting", 1) });
    applyMessage(m, { type: "remove", agent: "y" });
    expect([...m.values()]).toEqual([a("x", "waiting", 1)]);
    expect(countByStatus([...m.values()])).toEqual({ working: 0, waiting: 1, done: 0, error: 0 });
  });
});
