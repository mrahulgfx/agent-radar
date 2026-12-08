// Renders design/logo.svg to every PNG the apps need, and copies shared design files into the extension
// (Chrome only loads files inside the extension folder). Run: npm run design  (uses the widget's Electron).
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const svg = fs.readFileSync(path.join(__dirname, "logo.svg"), "utf8");
const TARGETS = [
  ["widget/assets/icon.png", 256],
  ["widget/assets/tray.png", 16],
  ["widget/assets/tray@2x.png", 32],
  ["extension/icons/icon-16.png", 16],
  ["extension/icons/icon-32.png", 32],
  ["extension/icons/icon-48.png", 48],
  ["extension/icons/icon-128.png", 128],
];
const COPIES = [
  ["design/tokens.css", "extension/tokens.css"],
  ["design/icons.js", "extension/icons.js"],
];

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL("data:text/html,<body></body>");
  const url = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  for (const [file, size] of TARGETS) {
    // Draw through a canvas so the PNG keeps exact size and real transparency.
    const dataUrl = await win.webContents.executeJavaScript(`new Promise((res, rej) => {
      const img = new Image(); img.onerror = rej;
      img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${size};
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, ${size}, ${size}); res(c.toDataURL('image/png')); };
      img.src = ${JSON.stringify(url)};
    })`);
    const out = path.join(ROOT, file);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, Buffer.from(dataUrl.split(",")[1], "base64"));
    console.log(`${file} (${size}px)`);
  }
  for (const [from, to] of COPIES) {
    fs.copyFileSync(path.join(ROOT, from), path.join(ROOT, to));
    console.log(`${to} (copy of ${from})`);
  }
  app.quit();
});
