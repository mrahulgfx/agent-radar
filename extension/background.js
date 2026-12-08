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

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.kind !== "radar-status" || !sender.tab?.id) return;
  if (!["working", "done"].includes(msg.status) || !["claude-web", "chatgpt-web"].includes(msg.source)) return;
  const tabId = sender.tab.id;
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
