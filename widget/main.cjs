// Agent Radar widget: Electron main process (Tauri fallback; see README).
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage } = require("electron");
const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const PORT = Number(process.env.AGENT_RADAR_PORT) || 7777;
const WIDTH = 340;
const MARGIN = 16;
const HUB_ENTRY = path.join(__dirname, "..", "hub", "src", "index.ts");
// Electron's own Node (24.x, runs .ts directly) starts the hub and watcher, so the exe needs no Node install.
const nodeEnv = (extra) => ({ ...process.env, ELECTRON_RUN_AS_NODE: "1", ...extra });
const SETTINGS_FILE = path.join(app.getPath("userData"), "widget.json");

// Which process names to try when an agent has no pid we can walk up from.
const FOCUS_NAMES = {
  // CLI agents also run inside the desktop apps (Claude's Code tab, the Codex app, which ships as ChatGPT.exe).
  "claude-code": "WindowsTerminal,Code,Cursor,Claude",
  codex: "WindowsTerminal,Code,Cursor,ChatGPT,Codex",
  "claude-desktop": "Claude",
  "chatgpt-desktop": "ChatGPT",
  "claude-web": "chrome,msedge,brave,firefox",
  "chatgpt-web": "chrome,msedge,brave,firefox",
};

// Windows 11 gets real blur-behind with rounded corners (glass.ps1); other systems get a CSS-only glass look.
const nativeGlass = process.platform === "win32" && Number(os.release().split(".")[2]) >= 22000;

let win, tray, hubProcess, watcherProcess;

if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => showWindow());

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
  } catch {
    return {};
  }
}
function writeSettings(patch) {
  const next = { ...readSettings(), ...patch };
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  } catch (err) {
    console.error("[agent-radar] could not save widget settings:", err.message);
  }
}

async function ensureHub() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(800) });
    if (r.ok) return; // already running (started by hand or another widget)
  } catch {}
  hubProcess = spawn(process.execPath, [HUB_ENTRY], {
    stdio: "ignore",
    windowsHide: true,
    env: nodeEnv({ AGENT_RADAR_PORT: String(PORT) }),
  });
  hubProcess.on("error", (err) => console.error("[agent-radar] could not start hub:", err.message));
}

// Watches the Claude / ChatGPT desktop apps (Windows UI Automation). Lives and dies with the widget.
function startDesktopWatcher() {
  if (process.platform !== "win32") return;
  watcherProcess = spawn(process.execPath, [path.join(__dirname, "..", "desktop-watchers", "watch.mjs")], {
    stdio: "ignore",
    windowsHide: true,
    env: nodeEnv({ AGENT_RADAR_URL: `http://127.0.0.1:${PORT}` }),
  });
  watcherProcess.on("error", (err) => console.error("[agent-radar] could not start desktop watcher:", err.message));
}

function initialBounds() {
  const saved = readSettings().bounds;
  const area = screen.getPrimaryDisplay().workArea;
  if (saved && screen.getAllDisplays().some((d) => pointIn(d.workArea, saved.x, saved.y))) return { x: saved.x, y: saved.y };
  return { x: area.x + area.width - WIDTH - MARGIN, y: area.y + MARGIN };
}
const pointIn = (r, x, y) => x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height;

function createWindow() {
  const { x, y } = initialBounds();
  win = new BrowserWindow({
    x, y, width: WIDTH, height: 180,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    transparent: true,
    title: "Agent Radar",
    icon: path.join(__dirname, "assets", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), sandbox: true, contextIsolation: true },
  });
  win.loadFile(path.join(__dirname, "src", "index.html"), { query: { port: String(PORT) } });
  if (!nativeGlass) win.webContents.on("dom-ready", () => win.webContents.executeJavaScript("document.body.classList.add('no-native-glass')"));
  win.once("ready-to-show", () => {
    win.showInactive();
    if (nativeGlass) applyGlass();
  });
  // Windows brings the accent-colored border back when the window is shown or activated, so re-apply then.
  let lastGlass = 0;
  const reglass = () => {
    if (!nativeGlass || Date.now() - lastGlass < 2000) return;
    lastGlass = Date.now();
    applyGlass();
  };
  win.on("focus", reglass);
  win.on("show", reglass);

  let saveTimer;
  win.on("moved", () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const [bx, by] = win.getPosition();
      writeSettings({ bounds: { x: bx, y: by } });
    }, 400);
  });
  win.on("close", (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });
}

// Electron has no API for tint-free blur-behind or corner/border preferences, so one PowerShell call at startup.
function applyGlass() {
  const hwnd = win.getNativeWindowHandle().readBigUInt64LE(0).toString();
  execFile(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "glass.ps1"), "-Hwnd", hwnd],
    { windowsHide: true },
    (err) => err && console.error("[agent-radar] glass effect unavailable:", err.message),
  );
}

function showWindow() {
  if (!win) return;
  win.show();
  win.focus();
}

function setOpenAtLogin(openAtLogin) {
  // Only the installed exe registers itself; a dev run must never take over the login entry.
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin });
  writeSettings({ openAtLogin });
  buildTrayMenu();
}

function buildTrayMenu() {
  const openAtLogin = readSettings().openAtLogin !== false;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: win?.isVisible() ? "Hide widget" : "Show widget", click: () => (win.isVisible() ? win.hide() : showWindow()) },
      { type: "separator" },
      { label: "Start on login", type: "checkbox", checked: openAtLogin, click: (item) => setOpenAtLogin(item.checked) },
      { type: "separator" },
      { label: "Quit Agent Radar", click: () => { app.isQuitting = true; app.quit(); } },
    ]),
  );
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, "assets", "tray.png")));
  tray.setToolTip("Agent Radar");
  tray.on("click", () => (win.isVisible() ? win.hide() : showWindow()));
  win.on("show", buildTrayMenu);
  win.on("hide", buildTrayMenu);
  buildTrayMenu();
}

ipcMain.on("hide", () => win?.hide());
ipcMain.on("resize", (_e, height) => {
  const h = Math.max(60, Math.min(560, Math.round(Number(height) || 0)));
  const [x, y] = win.getPosition();
  win.setBounds({ x, y, width: WIDTH, height: h });
});
ipcMain.handle("focus-agent", (_e, target = {}) => {
  const pid = Number.isInteger(target.pid) && target.pid > 0 ? target.pid : 0;
  const names = FOCUS_NAMES[target.source] ?? "";
  if (process.platform !== "win32" || (!pid && !names)) return false;
  // shortcut: one PowerShell per click (~0.5-1s, covered by optimistic UI); keep a resident helper if that feels slow.
  return new Promise((resolve) =>
    execFile(
      "powershell.exe",
      // PowerShell drops empty-string args, so -Names goes in only when there is one
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "focus.ps1"), "-TargetPid", String(pid), ...(names ? ["-Names", names] : [])],
      { windowsHide: true, timeout: 5000 },
      (err) => resolve(!err),
    ),
  );
});

app.whenReady().then(async () => {
  await ensureHub();
  startDesktopWatcher();
  createWindow();
  createTray();
  // On by default; re-registered each launch so the entry follows the exe if it moves.
  setOpenAtLogin(readSettings().openAtLogin !== false);
});

app.on("before-quit", () => {
  app.isQuitting = true;
  hubProcess?.kill();
  watcherProcess?.kill();
});
app.on("window-all-closed", (e) => e.preventDefault()); // live in the tray
