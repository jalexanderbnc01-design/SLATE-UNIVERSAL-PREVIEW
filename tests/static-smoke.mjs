import { existsSync, readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { createServer } from "vite";

console.log("Running Slate Universal Preview static and Phase 8 + Phase 9 verification suite…");

// 1. Static source checks
const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const mainTs = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
const slateCss = readFileSync(new URL("../src/styles/slate.css", import.meta.url), "utf8");
const builderYml = readFileSync(new URL("../electron-builder.yml", import.meta.url), "utf8");

assert.ok(indexHtml.includes("/src/main.ts"), "index.html must load /src/main.ts");
assert.ok(indexHtml.includes("Studio Precision"), "index.html must carry Variation 4 title");
assert.ok(mainTs.includes("filePicker"), "Missing filePicker input wiring in src/main.ts");
assert.ok(mainTs.includes("ambient-canvas"), "Missing Variation 4 ambient-canvas orbs in src/main.ts");
assert.ok(mainTs.includes("QUICK PREVIEW"), "Missing Quick Preview mode markup in src/main.ts");
assert.ok(slateCss.includes("--accent: #38bdf8"), "Missing Studio Precision cyan accent token in slate.css");
assert.ok(builderYml.includes("com.slate.universalpreview"), "electron-builder.yml must declare Windows appId");
assert.ok(existsSync(new URL("../build/icons/icon.ico", import.meta.url)), "Windows icon.ico must exist");

const allSource = [indexHtml, mainTs].join("\n");
assert.ok(!/Bohemian Rhapsody|\bQueen\b|A Night at the Opera/.test(allSource), "Copyrighted demo metadata must not ship.");

// 2. Runtime Phase 8 & Phase 9 integration & security tests via Vite SSR module loader (no port bound)
const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
  appType: "custom",
  logLevel: "error"
});

try {
  const mod8 = await vite.ssrLoadModule("/tests/phase8-verify.ts");
  await mod8.runTests();
  const mod9 = await vite.ssrLoadModule("/tests/phase9-verify.ts");
  await mod9.runPhase9Tests();
} finally {
  await vite.close();
}

console.log("Static smoke, Phase 8, and Phase 9 runtime tests passed successfully.");
