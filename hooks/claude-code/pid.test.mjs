import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { agentPid } from "./radar-hook.mjs";

const file = (id) => join(tmpdir(), "agent-radar", `${id}.pid`);
const cache = (id, pid) => (mkdirSync(join(tmpdir(), "agent-radar"), { recursive: true }), writeFileSync(file(id), String(pid)));

describe.runIf(process.platform === "win32")("agentPid", () => {
  it("returns a cached pid while that process is alive", () => {
    cache("test-alive", 4242);
    expect(agentPid("test-alive", { alive: () => true })).toBe(4242);
  });

  it("looks the agent up again when the cached process has gone, skipping shells", () => {
    cache("test-stale", 999_999);
    const pid = agentPid("test-stale", { alive: (p) => p !== 999_999 });
    expect(pid).toBeGreaterThan(0);
    expect(pid).not.toBe(999_999);
    expect(Number(readFileSync(file("test-stale"), "utf8"))).toBe(pid); // re-cached
  }, 10_000);

  it("does nothing before the first prompt has cached a pid", () => {
    expect(agentPid("test-none-yet")).toBeUndefined();
  });
});
