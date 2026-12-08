import { applyMessage, countByStatus, formatElapsed, sortAgents, sourceLabel, STATUS_LABELS } from "./lib.js";
import { hydrateIcons, icon, sourceIcon } from "../../design/icons.js";

// Bridge from preload.cjs; absent when the page is opened in a plain browser for design work.
const radar = window.radar ?? { focus: async () => false, hide() {}, resize() {} };
const hubUrl = `ws://127.0.0.1:${Number(new URLSearchParams(location.search).get("port")) || 7777}`;

const $ = (id) => document.getElementById(id);
const list = $("list");
const tpl = $("card-tpl");
hydrateIcons(document);
hydrateIcons(tpl.content);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

const agents = new Map(); // id -> hub state
const cards = new Map(); // id -> <li>
let everConnected = false;

// ---------- hub connection ----------
let retry = 0;
function connect() {
  const ws = new WebSocket(hubUrl);
  ws.onopen = () => {
    retry = 0;
    everConnected = true;
    document.body.dataset.conn = "open";
  };
  ws.onmessage = (e) => {
    applyMessage(agents, JSON.parse(e.data));
    render();
  };
  ws.onclose = () => {
    document.body.dataset.conn = everConnected || retry > 0 ? "offline" : "connecting";
    retry++;
    setTimeout(connect, Math.min(5000, 500 * 2 ** retry));
    render();
  };
}

// ---------- rendering (keyed, so cards can animate in, out and between positions) ----------
function render() {
  const sorted = sortAgents([...agents.values()]);
  const before = new Map([...cards].map(([id, el]) => [id, el.getBoundingClientRect().top]));

  sorted.forEach((a, i) => {
    let el = cards.get(a.agent);
    if (!el) {
      el = createCard(a.agent);
      cards.set(a.agent, el);
      el.classList.add("entering");
      el.addEventListener("animationend", () => el.classList.remove("entering"), { once: true });
    }
    fill(el, a);
    const live = [...list.children].filter((c) => !c.classList.contains("leaving"));
    if (live[i] !== el) list.insertBefore(el, live[i] ?? null);
  });

  for (const [id, el] of cards) {
    if (agents.has(id)) continue;
    cards.delete(id);
    leave(el);
  }

  // FLIP: slide cards that changed position instead of letting them jump
  if (!reducedMotion.matches) {
    for (const [id, el] of cards) {
      const top = before.get(id);
      const dy = top === undefined ? 0 : top - el.getBoundingClientRect().top;
      if (dy) el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 220, easing: EASE });
    }
  }

  const conn = document.body.dataset.conn;
  $("skeleton").hidden = conn !== "connecting" || agents.size > 0;
  $("empty").hidden = conn !== "open" || agents.size > 0;
  renderSummary(sorted);
}

function renderSummary(sorted) {
  const c = countByStatus(sorted);
  const parts = [];
  if (c.waiting) parts.push(`<span class="needs"><b>${c.waiting}</b> need${c.waiting === 1 ? "s" : ""} you</span>`);
  if (c.working) parts.push(`<b>${c.working}</b> working`);
  if (c.error) parts.push(`<b>${c.error}</b> error`);
  if (!parts.length && c.done) parts.push(`<b>${c.done}</b> done`);
  $("summary").innerHTML = parts.join(" · "); // numbers and fixed words only
}

function createCard(id) {
  const el = tpl.content.firstElementChild.cloneNode(true);
  el.dataset.id = id;
  el.querySelector(".card-main").addEventListener("click", () => focusAgent(el));
  const expand = el.querySelector(".expand");
  expand.addEventListener("click", () => {
    const open = el.classList.toggle("open");
    expand.setAttribute("aria-expanded", String(open));
    expand.setAttribute("aria-label", open ? "Hide details" : "Show details");
  });
  return el;
}

function fill(el, a) {
  const source = sourceLabel(a);
  const title = a.title || (a.status === "working" ? "Starting…" : "Untitled session");
  el.dataset.status = a.status;
  el.querySelector(".source").textContent = source;
  const glyph = sourceIcon(a.source);
  const srcIcon = el.querySelector(".src-icon");
  if (srcIcon.dataset.glyph !== glyph) srcIcon.innerHTML = icon((srcIcon.dataset.glyph = glyph));
  if (!el.classList.contains("opening") && !el.classList.contains("focus-failed")) {
    el.querySelector(".status-label").textContent = STATUS_LABELS[a.status] ?? a.status;
  }
  const t = el.querySelector(".title");
  t.textContent = title;
  t.title = title;
  el.querySelector(".detail").textContent = a.detail;
  el.querySelector(".card-main").setAttribute("aria-label", `${source}, ${STATUS_LABELS[a.status]}: ${title}. Open the app.`);
  tickCard(el, a);
}

function tickCard(el, a) {
  const now = Date.now();
  el.querySelector(".time").textContent = formatElapsed(now - a.since);
  const at = new Date(a.since).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  el.querySelector(".facts").textContent = `${STATUS_LABELS[a.status]} since ${at} · last signal ${formatElapsed(now - a.updatedAt)} ago`;
}

function leave(el) {
  el.style.height = `${el.offsetHeight}px`;
  el.style.overflow = "hidden";
  void el.offsetHeight; // commit the start height before transitioning
  el.classList.add("leaving");
  el.style.height = "0px";
  setTimeout(() => el.remove(), reducedMotion.matches ? 0 : 260);
}

// ---------- optimistic focus ----------
async function focusAgent(el) {
  const a = agents.get(el.dataset.id);
  if (!a || el.classList.contains("opening")) return;
  const label = el.querySelector(".status-label");
  el.classList.remove("focus-failed");
  el.classList.add("opening");
  label.textContent = "Opening…";
  let ok = false;
  try {
    ok = await radar.focus({ pid: a.pid, source: a.source });
  } catch {}
  el.classList.remove("opening");
  if (ok) {
    label.textContent = STATUS_LABELS[a.status];
    return;
  }
  el.classList.add("focus-failed");
  label.textContent = "Its window isn't open"; // a hint, not an error: the agent itself is fine
  setTimeout(() => {
    el.classList.remove("focus-failed");
    const cur = agents.get(el.dataset.id);
    if (cur) label.textContent = STATUS_LABELS[cur.status];
  }, 2200);
}

// ---------- chrome ----------
$("hide").addEventListener("click", () => radar.hide());
new ResizeObserver(() => radar.resize(Math.ceil(document.querySelector(".panel").getBoundingClientRect().height))).observe(
  document.querySelector(".panel"),
);
setInterval(() => {
  for (const [id, el] of cards) {
    const a = agents.get(id);
    if (a) tickCard(el, a);
  }
}, 1000);

// ?demo shows sample agents and ?demo=empty the empty state, with no hub: for design work in any browser.
const demo = new URLSearchParams(location.search).get("demo");
if (demo !== null) {
  document.body.dataset.conn = "open";
  document.body.classList.add("demo", "no-native-glass");
  const t = Date.now();
  const sample = [
    ["codex", "Migrate billing to Stripe API v2", "waiting", "Codex wants to run: npm run db:migrate", 95e3],
    ["chatgpt-desktop", "Draft the launch announcement email", "working", "Generating response", 42e3],
    ["claude-code", "Refactor auth middleware into a plugin", "working", "Bash: npm test -- auth", 754e3],
    ["aider", "Nightly dependency upgrade", "working", "agent-radar run --name aider -- aider --yes", 380e3],
    ["claude-code", "Fix flaky checkout e2e test", "error", "API rate limit reached (429). Retry in a few minutes.", 31e3],
    ["claude-web", "Summarize Q3 user research interviews", "done", "", 3_900e3],
  ];
  const rows = demo === "empty" ? [] : sample.map(([source, title, status, detail, ago], i) => ({
    agent: `demo:${i}`, source, title, status, detail, since: t - ago, updatedAt: t - 4e3, ts: t,
  }));
  applyMessage(agents, { type: "snapshot", agents: rows });
  render();
} else {
  render();
  connect();
}
