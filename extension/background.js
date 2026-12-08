// Agent Radar background worker: forwards tab statuses to the local hub and remembers them for the popup.
const HUB = "http://127.0.0.1:7777";

async function post(event) {
  try {
    const r = await fetch(`${HUB}/event`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(2000),
    });
    return r.ok;
  } catch {
    return false; // hub not running
  }
}

async function remember(tabId, entry) {
  const { tabs = {} } = await chrome.storage.session.get("tabs");
  if (entry) tabs[tabId] = entry;
  else delete tabs[tabId];
  await chrome.storage.session.set({ tabs });
}

const SOURCES = ["claude-web", "chatgpt-web"];

chrome.runtime.onMessage.addListener((msg, sender) => {
  const tabId = sender.tab?.id;
  if (!tabId || !SOURCES.includes(msg?.source)) return;
  if (msg.kind === "radar-seen") {
    // Popup-only: the hub hears about the tab once an answer actually starts.
    chrome.storage.session.get("tabs").then(({ tabs = {} }) => {
      if (!tabs[tabId]) remember(tabId, { source: msg.source, status: "idle", title: String(msg.title ?? "").slice(0, 300), ts: Date.now() });
    });
    return;
  }
  if (msg.kind !== "radar-status" || !["working", "done"].includes(msg.status)) return;
  const event = {
    agent: `${msg.source}:tab-${tabId}`, // one card per tab; switching chats in a tab updates its title
    source: msg.source,
    status: msg.status,
    title: String(msg.title ?? "").slice(0, 300),
    detail: String(msg.detail ?? "").slice(0, 300),
    ts: Date.now(),
  };
  remember(tabId, { ...event, since: Date.now() });
  post(event);
});

// A tab closed mid-answer would otherwise stay "working" until the hub expires it.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { tabs = {} } = await chrome.storage.session.get("tabs");
  const last = tabs[tabId];
  if (!last) return;
  if (last.status === "working") await post({ ...last, status: "done", detail: "Tab closed", ts: Date.now(), since: undefined });
  remember(tabId, null);
});
