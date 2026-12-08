import { hydrateIcons, icon } from "./icons.js";

const LABELS = { "claude-web": "Claude", "chatgpt-web": "ChatGPT" };
hydrateIcons(document);

async function checkHub() {
  const hub = document.getElementById("hub");
  let up = false;
  try {
    up = (await fetch("http://127.0.0.1:7777/health", { signal: AbortSignal.timeout(1500) })).ok;
  } catch {}
  hub.dataset.state = up ? "up" : "down";
  document.getElementById("hub-text").textContent = up ? "Hub connected" : "Hub not running";
}

async function render() {
  const { tabs = {} } = await chrome.storage.session.get("tabs");
  const list = document.getElementById("list");
  const entries = Object.entries(tabs).sort(([, a], [, b]) => b.ts - a.ts);
  document.getElementById("empty").hidden = entries.length > 0;
  list.replaceChildren(
    ...entries.map(([tabId, t]) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.className = "row";
      b.dataset.status = t.status;
      b.innerHTML = `<span class="dot"></span><span class="text"><span class="title"></span><span class="meta"></span></span>${icon("globe")}`;
      b.querySelector(".title").textContent = t.title || "Untitled chat";
      b.querySelector(".meta").textContent = `${LABELS[t.source] ?? t.source} · ${{ working: "Working", done: "Done" }[t.status] ?? "Watching"}`;
      b.addEventListener("click", async () => {
        const tab = await chrome.tabs.update(Number(tabId), { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
        window.close();
      });
      li.append(b);
      return li;
    }),
  );
}

checkHub();
render();
chrome.storage.session.onChanged.addListener(render);
