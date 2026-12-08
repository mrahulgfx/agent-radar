import { createServer, type IncomingMessage, type Server } from "node:http";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { WebSocketServer, WebSocket } from "ws";

export const STATUSES = ["working", "waiting", "done", "error"] as const;
export type Status = (typeof STATUSES)[number];

export interface AgentEvent {
  agent: string;
  source: string;
  title: string;
  status: Status;
  detail: string;
  ts: number;
  /** Process id near the agent's window, so the widget can focus it. */
  pid?: number;
}

/** Stored state: the last event plus hub-side times (hub clock, so client clocks don't matter). */
export interface AgentState extends AgentEvent {
  updatedAt: number;
  /** When the current status started; drives the widget's elapsed timer. */
  since: number;
}

export type ServerMessage =
  | { type: "snapshot"; agents: AgentState[] }
  | { type: "update"; agent: AgentState }
  | { type: "remove"; agent: string };

export interface HubOptions {
  port?: number;
  host?: string;
  statePath?: string;
  ttlMs?: number;
  sweepMs?: number;
  now?: () => number;
}

const MAX_BODY = 64 * 1024;
const MAX_FIELD = 2000;

/** Returns a clean event or an error string. This is the trust boundary: anything local can POST here. */
export function parseEvent(raw: unknown, now: number): AgentEvent | string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "body must be a JSON object";
  const r = raw as Record<string, unknown>;
  if (typeof r.agent !== "string" || !r.agent.trim()) return "agent must be a non-empty string";
  if (!STATUSES.includes(r.status as Status)) return `status must be one of ${STATUSES.join(", ")}`;
  for (const k of ["source", "title", "detail"]) {
    if (r[k] !== undefined && typeof r[k] !== "string") return `${k} must be a string`;
  }
  if (r.ts !== undefined && (typeof r.ts !== "number" || !Number.isFinite(r.ts))) return "ts must be a number";
  if (r.pid !== undefined && !(Number.isInteger(r.pid) && (r.pid as number) > 0)) return "pid must be a positive integer";
  const s = (v: unknown) => ((v as string | undefined) ?? "").slice(0, MAX_FIELD);
  return {
    ...(r.pid !== undefined ? { pid: r.pid as number } : {}),
    agent: r.agent.trim().slice(0, 200),
    source: s(r.source),
    title: s(r.title),
    status: r.status as Status,
    detail: s(r.detail),
    ts: (r.ts as number | undefined) ?? now,
  };
}

// Browsers attach an Origin header; web pages must not read agent titles over the socket.
// Allowed: non-browser clients (no Origin), the Tauri/Electron widget, and our own extension.
function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  return /^(tauri:\/\/|https?:\/\/tauri\.localhost|chrome-extension:\/\/|file:\/\/)/.test(origin) || origin === "null";
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size <= MAX_BODY) chunks.push(c); // past the cap: keep draining so the client still gets a 413
    });
    req.on("end", () => (size > MAX_BODY ? reject(new Error("too large")) : resolve(Buffer.concat(chunks).toString("utf8"))));
    req.on("error", reject);
  });
}

export class Hub {
  readonly agents = new Map<string, AgentState>();
  readonly server: Server;
  private readonly wss: WebSocketServer;
  private readonly opts: Required<Omit<HubOptions, "statePath">> & { statePath?: string };
  private sweepTimer?: NodeJS.Timeout;

  constructor(options: HubOptions = {}) {
    this.opts = {
      port: 7777,
      host: "127.0.0.1",
      ttlMs: 10 * 60 * 1000,
      sweepMs: 30 * 1000,
      now: Date.now,
      ...options,
    };
    this.load();
    this.server = createServer((req, res) => void this.handle(req, res));
    this.wss = new WebSocketServer({
      server: this.server,
      verifyClient: (info: { origin?: string }) => originAllowed(info.origin),
    });
    this.wss.on("connection", (ws) => this.send(ws, { type: "snapshot", agents: this.list() }));
  }

  listen(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(this.opts.port, this.opts.host, () => {
        this.sweepTimer = setInterval(() => this.sweep(), this.opts.sweepMs);
        this.sweepTimer.unref();
        const addr = this.server.address();
        resolve(typeof addr === "object" && addr ? addr.port : this.opts.port);
      });
    });
  }

  async close(): Promise<void> {
    clearInterval(this.sweepTimer);
    for (const c of this.wss.clients) c.terminate();
    await new Promise<void>((r) => this.wss.close(() => r()));
    await new Promise<void>((r) => this.server.close(() => r()));
  }

  list(): AgentState[] {
    return [...this.agents.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  ingest(event: AgentEvent): AgentState {
    // Tool-level events don't know the task title; keep the one the agent last reported.
    const prev = this.agents.get(event.agent);
    const now = this.opts.now();
    const state: AgentState = {
      ...event,
      title: event.title || prev?.title || "",
      source: event.source || prev?.source || "",
      pid: event.pid ?? prev?.pid,
      updatedAt: now,
      since: prev?.status === event.status ? prev.since : now,
    };
    this.agents.set(state.agent, state);
    this.save();
    this.broadcast({ type: "update", agent: state });
    return state;
  }

  /** Drops agents not heard from within ttlMs. Returns removed agent ids. */
  sweep(): string[] {
    const cutoff = this.opts.now() - this.opts.ttlMs;
    const removed = [...this.agents.values()].filter((a) => a.updatedAt < cutoff).map((a) => a.agent);
    if (!removed.length) return removed;
    for (const id of removed) {
      this.agents.delete(id);
      this.broadcast({ type: "remove", agent: id });
    }
    this.save();
    return removed;
  }

  private async handle(req: IncomingMessage, res: import("node:http").ServerResponse) {
    const json = (code: number, body: unknown) => {
      res.writeHead(code, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(body));
    };
    const path = (req.url ?? "/").split("?")[0];

    if (req.method === "GET" && path === "/health") return json(200, { ok: true });
    if (req.method === "GET" && path === "/state") {
      if (!originAllowed(req.headers.origin)) return json(403, { error: "origin not allowed" });
      return json(200, { agents: this.list() });
    }
    if (path !== "/event") return json(404, { error: "not found" });
    if (req.method !== "POST") return json(405, { error: "use POST" });
    // Requiring JSON forces a CORS preflight (which we never approve), so random web pages can't post "simple" requests.
    if (!(req.headers["content-type"] ?? "").startsWith("application/json")) {
      return json(415, { error: "content-type must be application/json" });
    }

    let body: string;
    try {
      body = await readBody(req);
    } catch {
      return json(413, { error: "body too large" });
    }
    let raw: unknown;
    try {
      raw = JSON.parse(body);
    } catch {
      return json(400, { error: "invalid JSON" });
    }
    const event = parseEvent(raw, this.opts.now());
    if (typeof event === "string") return json(400, { error: event });
    json(200, { ok: true, agent: this.ingest(event) });
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }

  private broadcast(msg: ServerMessage) {
    for (const c of this.wss.clients) this.send(c, msg);
  }

  private load() {
    const p = this.opts.statePath;
    if (!p) return;
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(p, "utf8"));
    } catch {
      return; // missing or corrupt file: start empty
    }
    const cutoff = this.opts.now() - this.opts.ttlMs;
    for (const a of (data as { agents?: AgentState[] })?.agents ?? []) {
      const ev = parseEvent(a, this.opts.now());
      if (typeof ev === "string" || typeof a.updatedAt !== "number" || a.updatedAt < cutoff) continue;
      this.agents.set(ev.agent, { ...ev, updatedAt: a.updatedAt, since: typeof a.since === "number" ? a.since : a.updatedAt });
    }
  }

  private save() {
    const p = this.opts.statePath;
    if (!p) return;
    try {
      mkdirSync(dirname(p), { recursive: true });
      const tmp = `${p}.tmp`;
      writeFileSync(tmp, JSON.stringify({ agents: this.list() }, null, 2));
      renameSync(tmp, p); // atomic replace so a crash never leaves half a file
    } catch (err) {
      console.error("[agent-radar] could not save state:", (err as Error).message);
    }
  }
}
