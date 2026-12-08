// Agent Radar content script for claude.ai and chatgpt.com.
// Watches the page for the stop-generating button and reports working/done to the background worker,
// which posts to the hub (content scripts can't, because of the page's CORS rules).
(() => {
  const site = RadarDetect.siteFor(location.hostname);
  if (!site) return;
  const update = RadarDetect.createTracker();

  function check() {
    const event = update(RadarDetect.isGenerating(document, site), RadarDetect.chatTitle(document.title, site), Date.now());
    if (!event) return;
    chrome.runtime
      .sendMessage({ kind: "radar-status", source: site.source, ...event, detail: event.status === "working" ? "Generating response" : "" })
      .catch(() => {}); // extension reloaded: nothing to do
  }

  // Coalesce DOM bursts (streaming tokens mutate constantly) into one check per 300ms.
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      check();
    }, 300);
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-label", "data-testid", "disabled"] });

  setInterval(check, 1000); // drives the done-delay and heartbeat even when the DOM is quiet
  // Lets the popup list this tab as "Watching" before any answer starts, so you can see the script is loaded.
  chrome.runtime.sendMessage({ kind: "radar-seen", source: site.source, title: RadarDetect.chatTitle(document.title, site) }).catch(() => {});
  check();
})();
