// Agent Radar icon set: one place for every icon in the widget and the extension popup.
// UI and agent-type glyphs are from Lucide (https://lucide.dev, ISC license), drawn on a 24px grid, stroked with currentColor.
// Agent types are shown with generic glyphs (terminal / app window / globe / bot), not vendor logos.

const LUCIDE = {
  terminal: '<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>',
  window: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 4v4"/><path d="M2 8h20"/><path d="M6 4v4"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  minus: '<path d="M5 12h14"/>',
};

/** The Agent Radar mark (same geometry as design/logo.svg), single colour plus a blip. 24px grid. */
const MARK = `
  <circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" stroke-width="1.75" opacity=".35"/>
  <circle cx="12" cy="12" r="5.25" fill="none" stroke="currentColor" stroke-width="1.75" opacity=".6"/>
  <path d="M12 12V2.75A9.25 9.25 0 0 1 20.01 7.38Z" fill="currentColor" opacity=".28"/>
  <path d="M12 12 20.01 7.38" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/>
  <circle cx="12" cy="12" r="1.9" fill="currentColor"/>
  <circle cx="16.95" cy="6.35" r="1.6" class="mark-blip"/>`;

/** Returns an inline <svg> string for a named icon. */
export function icon(name, className = "icon") {
  if (name === "mark") return `<svg class="${className}" viewBox="0 0 24 24" aria-hidden="true">${MARK}</svg>`;
  const body = LUCIDE[name];
  if (!body) return "";
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** Picks the glyph for an agent's source: CLI agents get a terminal, desktop apps a window, browser tabs a globe. */
export function sourceIcon(source = "") {
  if (["claude-code", "codex"].includes(source)) return "terminal";
  if (source.endsWith("-desktop")) return "window";
  if (source.endsWith("-web")) return "globe";
  return "bot";
}

/** Fills every <span data-icon="name"> under root with its svg. */
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.dataset.icon, el.dataset.iconClass || "icon");
}
