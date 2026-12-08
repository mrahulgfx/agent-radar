import { describe, expect, it } from "vitest";
import { exitStatus, runCommand, statusEvent } from "./agent-radar.mjs";

describe("statusEvent", () => {
  it("builds an event and prefixes the source", () => {
    expect(statusEvent({ agent: "bot", status: "working", title: "Indexing" }, 5)).toEqual({
      agent: "bot:bot", source: "bot", status: "working", title: "Indexing", detail: "", ts: 5,
    });
    expect(statusEvent({ agent: "x", status: "done", source: "aider" }, 1).agent).toBe("aider:x");
  });
  it("rejects missing agent or bad status", () => {
    expect(statusEvent({ status: "done" })).toMatch(/--agent/);
    expect(statusEvent({ agent: "a", status: "busy" })).toMatch(/--status/);
  });
});

describe("run", () => {
  it("maps exit codes", () => {
    expect(exitStatus(0, null)).toBe("done");
    expect(exitStatus(1, null)).toBe("error");
    expect(exitStatus(null, "SIGTERM")).toBe("error");
  });

  it("reports working then done/error around a real command", async () => {
    const sent = [];
    const ok = await runCommand([process.execPath, "-e", "0"], { name: "job", send: async (e) => sent.push(e), pid: 42 });
    expect(ok).toBe(0);
    expect(sent.map((e) => e.status)).toEqual(["working", "done"]);
    expect(sent[0]).toMatchObject({ agent: "job:run-42", source: "job", pid: 42 });

    sent.length = 0;
    const bad = await runCommand([process.execPath, "-e", "(()=>process.exit(3))()"], { name: "job", send: async (e) => sent.push(e) });
    expect(bad).toBe(3);
    expect(sent.at(-1)).toMatchObject({ status: "error", detail: expect.stringMatching(/^Exit 3/) });
  });
});
