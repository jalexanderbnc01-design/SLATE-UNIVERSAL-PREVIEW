import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, resolve } from "node:path";

// Generates a crisp 256x256 PNG and matching Windows ICO container (PNG-inside-ICO)
// with zero external native image tooling required.
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function renderIconPng(size) {
  const raw = Buffer.alloc((1 + size * 4) * size);
  const half = size / 2;
  const radius = size * 0.44;
  const corner = size * 0.2;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const dx = Math.max(0, Math.abs(x - half) - (radius - corner));
      const dy = Math.max(0, Math.abs(y - half) - (radius - corner));
      const dist = Math.hypot(dx, dy);

      if (dist > corner) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      // Rounded obsidian backdrop with subtle cyan rim & geometric S bars
      let r = 13;
      let g = 17;
      let b = 23;
      const a = 255;

      if (dist > corner - size * 0.028) {
        r = 56;
        g = 189;
        b = 248;
      } else {
        const nx = (x - half) / size;
        const ny = (y - half) / size;
        const inTopBar = ny > -0.24 && ny < -0.14 && nx > -0.2 && nx < 0.2;
        const inMidBar = ny > -0.05 && ny < 0.05 && nx > -0.2 && nx < 0.2;
        const inBotBar = ny > 0.14 && ny < 0.24 && nx > -0.2 && nx < 0.2;
        const inLeftStem = nx > -0.2 && nx < -0.1 && ny > -0.24 && ny < 0.05;
        const inRightStem = nx > 0.1 && nx < 0.2 && ny > -0.05 && ny < 0.24;

        if (inTopBar || inMidBar || inBotBar || inLeftStem || inRightStem) {
          r = 56;
          g = 189;
          b = 248;
        }
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", deflateSync(raw)), pngChunk("IEND", Buffer.alloc(0))]);
}

function buildIcoFromPng(png256) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(1, 4); // 1 image

  const entry = Buffer.alloc(16);
  entry[0] = 0; // 256px
  entry[1] = 0; // 256px
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(png256.length, 8);
  entry.writeUInt32LE(22, 12);

  return Buffer.concat([header, entry, png256]);
}

export function ensureDesktopIcons(baseDir = process.cwd()) {
  const pngPath = resolve(baseDir, "build/icons/icon.png");
  const icoPath = resolve(baseDir, "build/icons/icon.ico");
  mkdirSync(dirname(pngPath), { recursive: true });
  const png = renderIconPng(256);
  writeFileSync(pngPath, png);
  writeFileSync(icoPath, buildIcoFromPng(png));
  return { pngPath, icoPath };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("generate-icons.mjs")) {
  const res = ensureDesktopIcons();
  console.log("Generated icons:", res.pngPath, res.icoPath);
}
