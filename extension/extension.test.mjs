import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import RadarDetect from "./detect.js";

const { siteFor, isGenerating, chatTitle, createTracker } = RadarDetect;
const claude = siteFor("claude.ai");
const gpt = siteFor("www.chatgpt.com");

const fakeRoot = (bySelector, buttons = []) => ({ querySelector: (sel) => bySelector[sel] ?? null, querySelectorAll: () => buttons });
const button = ({ shown = true, disabled = false, attrs = {} } = {}) => ({
  disabled, getClientRects: () => (shown ? [{}] : []), getAttribute: (k) => attrs[k] ?? null,
});

describe("site rules", () => {
  it("matches only the supported hosts", () => {
    expect(claude.source).toBe("claude-web");
    expect(gpt.source).toBe("chatgpt-web");
    expect(siteFor("example.com")).toBeNull();
  });

  it("treats only a visible, enabled stop button as generating", () => {
    const sel = gpt.stop[0];
    expect(isGenerating(fakeRoot({ [sel]: button() }), gpt)).toBe(true);
    expect(isGenerating(fakeRoot({ [sel]: button({ shown: false }) }), gpt)).toBe(false);
    expect(isGenerating(fakeRoot({ [sel]: button({ disabled: true }) }), gpt)).toBe(false);
    expect(isGenerating(fakeRoot({}), gpt)).toBe(false);
  });

  it("falls back to any visible stop-labelled button when a site renames it", () => {
    const stop = (attrs, opts) => fakeRoot({}, [button({ attrs, ...opts })]);
    expect(isGenerating(stop({ "aria-label": "Stop Claude" }), claude)).toBe(false);
    expect(isGenerating(stop({ "aria-label": "Stop generating" }), claude)).toBe(true);
    expect(isGenerating(stop({ "aria-label": "Stop" }), claude)).toBe(true);
    expect(isGenerating(stop({ "data-testid": "composer-stop-button" }), gpt)).toBe(true);
    expect(isGenerating(stop({ "aria-label": "Stop" }, { shown: false }), claude)).toBe(false);
    expect(isGenerating(stop({ "aria-label": "Stop sharing" }), claude)).toBe(false);
  });

  it("cleans chat titles and drops generic ones", () => {
    expect(chatTitle("Refactor the parser - Claude", claude)).toBe("Refactor the parser");
    expect(chatTitle("Claude", claude)).toBe("");
    expect(chatTitle("ChatGPT", gpt)).toBe("");
    expect(chatTitle("Trip ideas | ChatGPT", gpt)).toBe("Trip ideas");
  });
});

describe("tracker", () => {
  it("emits working once, ignores flicker, then done after the delay", () => {
    const t = createTracker({ doneDelayMs: 1000, heartbeatMs: 60_000 });
    expect(t(true, "A", 0)).toEqual({ status: "working", title: "A" });
    expect(t(true, "A", 100)).toBeNull();
    expect(t(false, "A", 200)).toBeNull(); // button flickered away
    expect(t(true, "A", 300)).toBeNull(); // ...and back: still one working
    expect(t(false, "A", 400)).toBeNull();
    expect(t(false, "A", 1400)).toEqual({ status: "done", title: "A" });
    expect(t(false, "A", 5000)).toBeNull();
  });

  it("re-sends working on title change and heartbeat", () => {
    const t = createTracker({ heartbeatMs: 1000 });
    t(true, "", 0);
    expect(t(true, "Named later", 10)).toEqual({ status: "working", title: "Named later" });
    expect(t(true, "Named later", 1010)).toEqual({ status: "working", title: "Named later" });
  });
});

describe("shared design files", () => {
  it.each(["tokens.css", "icons.js"])("extension/%s matches design/ (run `npm run design` after editing)", (f) => {
    const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(read(`./${f}`)).toBe(read(`../design/${f}`));
  });
});
