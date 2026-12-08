// Agent Radar: pure detection rules for chat sites (classic script: MV3 content scripts can't be modules).
// Rule: a visible "stop generating" button means the assistant is working; once it's gone, it's done.
/* exported RadarDetect */
var RadarDetect = (() => {
  const SITES = {
    "claude.ai": {
      source: "claude-web",
      stop: ['button[aria-label="Stop response"]', 'button[aria-label^="Stop" i][data-testid*="stop" i]'],
      titleSuffix: /\s*[-–|]\s*Claude\s*$/,
      genericTitles: ["claude", "new chat", "claude.ai"],
    },
    "chatgpt.com": {
      source: "chatgpt-web",
      stop: ['[data-testid="stop-button"]', 'button[aria-label="Stop streaming"]', 'button[aria-label="Stop generating"]'],
      titleSuffix: /\s*[-–|]\s*ChatGPT\s*$/,
      genericTitles: ["chatgpt", "new chat"],
    },
  };

  function siteFor(hostname) {
    const host = hostname.replace(/^www\./, "");
    return SITES[host] ? { host, ...SITES[host] } : null;
  }

  const isVisible = (el) => !!el && el.getClientRects().length > 0 && !el.disabled;

  function isGenerating(root, site) {
    return site.stop.some((sel) => isVisible(root.querySelector(sel)));
  }

  function chatTitle(rawTitle, site) {
    const t = String(rawTitle || "").replace(site.titleSuffix, "").trim();
    return site.genericTitles.includes(t.toLowerCase()) ? "" : t;
  }

  /**
   * Turns samples of (generating, title, now) into hub statuses.
   * doneDelayMs: the stop button flickers while the page re-renders, so it must stay gone this long.
   * heartbeatMs: long answers re-send "working" so the hub doesn't expire the card.
   */
  function createTracker({ doneDelayMs = 1500, heartbeatMs = 60_000 } = {}) {
    let working = false;
    let goneSince = null;
    let lastSent = 0;
    let lastTitle = "";
    return function update(generating, title, now) {
      if (generating) {
        goneSince = null;
        const titleChanged = title && title !== lastTitle;
        if (!working || titleChanged || now - lastSent >= heartbeatMs) {
          working = true;
          lastSent = now;
          if (title) lastTitle = title;
          return { status: "working", title: lastTitle };
        }
        return null;
      }
      if (!working) return null;
      goneSince ??= now;
      if (now - goneSince < doneDelayMs) return null;
      working = false;
      goneSince = null;
      lastSent = now;
      if (title) lastTitle = title;
      return { status: "done", title: lastTitle };
    };
  }

  return { SITES, siteFor, isGenerating, chatTitle, createTracker };
})();

if (typeof module !== "undefined") module.exports = RadarDetect;
