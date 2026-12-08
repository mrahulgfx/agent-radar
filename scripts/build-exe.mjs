// Builds the Windows app: dist/Agent Radar-win32-x64/Agent Radar.exe  (npm run build:exe)
// The widget, hub, desktop watcher and their shared files ship as plain files (no asar), because the
// hub and watcher run as child processes from disk, through the exe's own Node.
import * as pkg from "@electron/packager";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const packager = pkg.packager ?? pkg.default;

// Windows wants an .ico for the exe; one 256px PNG inside an ICO container is enough on Windows 10+.
const png = readFileSync(`${root}widget/assets/icon.png`);
const ico = Buffer.alloc(22);
ico.writeUInt16LE(1, 2); // type: icon
ico.writeUInt16LE(1, 4); // one image
ico.writeUInt16LE(32, 12); // bits per pixel (bytes 8-11: planes/colors stay 0 except planes below)
ico.writeUInt16LE(1, 10); // planes
ico.writeUInt32LE(png.length, 14);
ico.writeUInt32LE(22, 18); // image data offset
writeFileSync(`${root}widget/assets/icon.ico`, Buffer.concat([ico, png]));

// Ship only what runs: app code + the one runtime dependency (ws). Paths are relative to the repo, with a leading /.
const KEEP_MODULES = /^\/node_modules(\/ws(\/|$)|$)/;
const ignore = (p) =>
  (p.startsWith("/node_modules") && !KEEP_MODULES.test(p)) ||
  /^\/(\.git|\.claude|docs|dist|scripts)(\/|$)/.test(p) ||
  /\.test\.(m?js|ts)$|\/test\/|^\/package-lock\.json$|\.bak$/.test(p);

const [out] = await packager({
  dir: root,
  out: `${root}dist`,
  name: "Agent Radar",
  executableName: "Agent Radar",
  electronVersion: JSON.parse(readFileSync(`${root}node_modules/electron/package.json`, "utf8")).version,
  appVersion:JSON.parse(readFileSync(`${root}package.json`, "utf8")).version,
  icon: `${root}widget/assets/icon.ico`,
  platform: "win32",
  arch: "x64",
  asar: false,
  prune: false,
  ignore,
  overwrite: true,
  win32metadata: { CompanyName: "Agent Radar contributors", FileDescription: "Agent Radar", ProductName: "Agent Radar" },
});
console.log(out);
