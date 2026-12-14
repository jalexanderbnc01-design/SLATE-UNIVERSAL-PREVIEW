import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ensureDesktopIcons } from "./generate-icons.mjs";

const root = process.cwd();

ensureDesktopIcons(root);

execFileSync(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["tsc", "-p", "electron/tsconfig.json"],
  { stdio: "inherit", cwd: root }
);

const outPkg = resolve(root, "dist-electron/package.json");
mkdirSync(resolve(root, "dist-electron"), { recursive: true });
writeFileSync(outPkg, JSON.stringify({ type: "commonjs" }, null, 2));
console.log("Built Electron main/preload bundle to dist-electron/");
