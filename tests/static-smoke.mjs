import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";

const source = readFileSync(new URL("../src/index.html", import.meta.url), "utf8");
for (const marker of ["function renderPreview", "function renderRetroMedia", "function parseCSV", "filePicker", "Slate_Test_Tone.mp3"]) {
  assert.ok(source.includes(marker), `Missing portable preview capability: ${marker}`);
}
assert.ok(!/Bohemian Rhapsody|\bQueen\b|A Night at the Opera/.test(source), "Copyrighted demo metadata must not ship.");
console.log("Static smoke checks passed.");
