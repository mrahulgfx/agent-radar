import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { Hub, parseEvent, type ServerMessage } from "../src/hub.ts";

let hub: Hub | undefined;
afterEach(async () => {
  await hub?.close();
  hub = undefined;
});

async function start(opts: ConstructorParameters<typeof Hub>[0] = {}) {
  hub = new Hub({ port: 0, ...opts });
  const port = await hub.listen();
  return `127.0.0.1:${port}`;
}

const post = (base: string, body: unknown, contentType = "application/json") =>
  fetch(`http://${base}/event`, {
    method: "POST",
    headers: { "content-type": contentType },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const ev = { agent: "claude-code:abc", source: "claude-code", title: "Fix bug", status: "working" };

describe("parseEvent", () => {
  it("fills defaults and trims", () => {
    expect(parseEvent({ agent: " a ", status: "done" }, 5)).toEqual({
      agent: "a", source: "", title: "", status: "done", detail: "", ts: 5,
    });
  });
  it.each([
    [null, "object"],
    [[], "object"],
    [{ status: "done" }, "agent"],
    [{ agent: "a", status: "busy" }, "status"],
    [{ agent: "a", status: "done", title: 3 }, "title"],
    [{ agent: "a", status: "done", ts: "now" }, "ts"],
  ])("rejects %j", (raw, word) => {
    expect(parseEvent(raw, 0)).toContain(word);
  });
  it("caps long fields", () => {
    const r = parseEvent({ agent: "a", status: "done", detail: "x".repeat(5000) }, 0);
    expect(typeof r !== "string" && r.detail.length).toBe(2000);
  });
});

describe("HTTP", () => {
  it("stores the latest event per agent", async () => {
    const base = await start();
    expect((await post(base, ev)).status).toBe(200);
    await post(base, { ...ev, status: "waiting" });
    await post(base, { ...ev, agent: "codex" });
    const { agents } = await (await fetch(`http://${base}/state`)).json();
    expect(agents).toHaveLength(2);
    expect(agents.find((a: { agent: string }) => a.agent === ev.agent).status).toBe("waiting");
  });

  it("keeps the previous title and source when an event omits them", async () => {
    const base = await start();
    await post(base, ev);
    await post(base, { agent: ev.agent, status: "working", detail: "Bash: npm test" });
    expect(hub!.agents.get(ev.agent)).toMatchObject({ title: "Fix bug", source: "claude-code", detail: "Bash: npm test" });
  });

  it("tracks when the status started and keeps the pid", async () => {
    let now = 1000;
    const base = await start({ now: () => now });
    await post(base, { ...ev, pid: 42 });
    now = 2000;
    await post(base, { ...ev, detail: "still working" });
    expect(hub!.agents.get(ev.agent)).toMatchObject({ since: 1000, pid: 42 });
    now = 3000;
    await post(base, { ...ev, status: "done" });
    expect(hub!.agents.get(ev.agent)!.since).toBe(3000);
    expect((await post(base, { ...ev, pid: -1 })).status).toBe(400);
  });

  it("rejects bad input", async () => {
    const base = await start();
    expect((await post(base, "{nope")).status).toBe(400);
    expect((await post(base, { agent: "a", status: "nah" })).status).toBe(400);
    expect((await post(base, ev, "text/plain")).status).toBe(415);
    expect((await post(base, { ...ev, detail: "x".repeat(70_000) })).status).toBe(413);
    expect((await fetch(`http://${base}/event`)).status).toBe(405);
    expect((await fetch(`http://${base}/nope`)).status).toBe(404);
    expect(hub!.agents.size).toBe(0);
  });

  it("blocks web-page origins from reading state", async () => {
    const base = await start();
    const r = await fetch(`http://${base}/state`, { headers: { origin: "https://evil.example" } });
    expect(r.status).toBe(403);
  });
});

describe("WebSocket", () => {
  function connect(base: string, origin?: string) {
    const ws = new WebSocket(`ws://${base}`, origin ? { origin } : {});
    const messages: ServerMessage[] = [];
    ws.on("message", (d) => messages.push(JSON.parse(String(d))));
    const next = async (n: number) => {
      for (let i = 0; i < 100 && messages.length < n; i++) await new Promise((r) => setTimeout(r, 10));
      return messages;
    };
    return { ws, next };
  }

  it("sends a snapshot then live updates", async () => {
    const base = await start();
    await post(base, ev);
    const { ws, next } = connect(base);
    await next(1);
    await post(base, { ...ev, status: "done" });
    const msgs = await next(2);
    expect(msgs[0]).toMatchObject({ type: "snapshot", agents: [{ agent: ev.agent, status: "working" }] });
    expect(msgs[1]).toMatchObject({ type: "update", agent: { agent: ev.agent, status: "done" } });
    ws.close();
  });

  it("accepts the extension origin and refuses web origins", async () => {
    const base = await start();
    const ok = connect(base, "chrome-extension://abcdef");
    expect((await ok.next(1))[0].type).toBe("snapshot");
    ok.ws.close();
    const bad = new WebSocket(`ws://${base}`, { origin: "https://evil.example" });
    await expect(new Promise((res, rej) => { bad.on("open", res); bad.on("error", rej); })).rejects.toThrow();
  });
});

describe("expiry and persistence", () => {
  it("expires agents after the ttl and broadcasts removal", async () => {
    let now = 1_000_000;
    const base = await start({ ttlMs: 600_000, now: () => now });
    await post(base, ev);
    now += 599_000;
    expect(hub!.sweep()).toEqual([]);
    now += 2_000;
    expect(hub!.sweep()).toEqual([ev.agent]);
    expect(hub!.agents.size).toBe(0);
  });

  it("saves to disk and reloads, dropping stale entries", async () => {
    const statePath = join(mkdtempSync(join(tmpdir(), "radar-")), "sub", "state.json");
    let now = 1_000_000;
    const base = await start({ statePath, now: () => now });
    await post(base, ev);
    expect(JSON.parse(readFileSync(statePath, "utf8")).agents[0].agent).toBe(ev.agent);
    await hub!.close();

    hub = new Hub({ port: 0, statePath, now: () => now });
    expect(hub.agents.get(ev.agent)?.title).toBe("Fix bug");

    now += 11 * 60_000;
    hub = new Hub({ port: 0, statePath, now: () => now });
    expect(hub.agents.size).toBe(0);
  });

  it("survives a corrupt state file", () => {
    const statePath = join(mkdtempSync(join(tmpdir(), "radar-")), "state.json");
    writeFileSync(statePath, "{garbage");
    hub = new Hub({ port: 0, statePath });
    expect(hub.agents.size).toBe(0);
  });
});
