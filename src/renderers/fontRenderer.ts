import opentype, { type Font } from "opentype.js";
import type { RendererInstance, RendererMountContext } from "../core/types";
import { escapeHTML } from "../services/securityService";

export async function mountFontRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  const faceName = `SlatePreviewFont_${Date.now()}`;
  const blobUrl = ctx.createObjectUrl(new Blob([bytes.slice().buffer]));
  const fontFace = new FontFace(faceName, `url(${blobUrl})`);
  await fontFace.load();
  document.fonts.add(fontFace);

  let parsedFont: Font | null = null;
  if (ext !== "WOFF2") {
    try {
      parsedFont = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    } catch {
      parsedFont = null;
    }
  }

  let sampleText = "The quick brown fox jumps over the lazy dog 0123456789";
  let fontSize = 36;
  let fontWeight = 400;

  const wrap = document.createElement("div");
  wrap.className = "font-shell";

  const specimen = document.createElement("div");
  specimen.className = "font-specimen";

  const sampleInput = document.createElement("textarea");
  sampleInput.className = "font-sample-input";
  sampleInput.value = sampleText;
  sampleInput.style.fontFamily = `"${faceName}", sans-serif`;
  sampleInput.style.fontSize = `${fontSize}px`;
  sampleInput.style.fontWeight = String(fontWeight);
  sampleInput.setAttribute("aria-label", "Font sample text");

  const waterfall = document.createElement("div");
  waterfall.className = "font-waterfall";
  waterfall.style.fontFamily = `"${faceName}", sans-serif`;
  waterfall.innerHTML = [14, 18, 24, 36, 48]
    .map((sz) => `<div class="wf-row"><span class="wf-sz">${sz}px</span><span style="font-size:${sz}px">${escapeHTML(sampleText)}</span></div>`)
    .join("");

  sampleInput.addEventListener("input", () => {
    sampleText = sampleInput.value;
    waterfall.innerHTML = [14, 18, 24, 36, 48]
      .map((sz) => `<div class="wf-row"><span class="wf-sz">${sz}px</span><span style="font-size:${sz}px">${escapeHTML(sampleText)}</span></div>`)
      .join("");
  });

  specimen.append(sampleInput, waterfall);

  const glyphSection = document.createElement("div");
  glyphSection.className = "font-glyph-map";
  const glyphsHead = document.createElement("div");
  glyphsHead.className = "font-glyph-head";
  glyphsHead.textContent = parsedFont
    ? `Character & Glyph Map (${parsedFont.numGlyphs} glyphs · UPM ${parsedFont.unitsPerEm})`
    : "Basic Character Map (WOFF2 CSS FontFace)";
  const glyphGrid = document.createElement("div");
  glyphGrid.className = "font-glyph-grid";

  if (parsedFont) {
    const limit = Math.min(parsedFont.glyphs.length, 160);
    for (let i = 0; i < limit; i++) {
      const g = parsedFont.glyphs.get(i);
      const cell = document.createElement("div");
      cell.className = "font-glyph-cell";
      const ch = g.unicode ? String.fromCodePoint(g.unicode) : "";
      cell.innerHTML = `<span class="gc-char" style="font-family:'${faceName}'">${escapeHTML(ch || g.name || "·")}</span><small>${g.unicode ? `U+${g.unicode.toString(16).toUpperCase()}` : `#${i}`}</small>`;
      glyphGrid.appendChild(cell);
    }
  } else {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+[]{}";
    for (const ch of chars) {
      const cell = document.createElement("div");
      cell.className = "font-glyph-cell";
      cell.innerHTML = `<span class="gc-char" style="font-family:'${faceName}'">${escapeHTML(ch)}</span><small>U+${ch.charCodeAt(0).toString(16).toUpperCase()}</small>`;
      glyphGrid.appendChild(cell);
    }
  }

  glyphSection.append(glyphsHead, glyphGrid);
  wrap.append(specimen, glyphSection);
  ctx.container.appendChild(wrap);

  if (parsedFont) {
    const names = parsedFont.names as unknown as Record<string, Record<string, string>>;
    ctx.onMetadataUpdate({
      technical: {
        ...(ctx.fileItem.metadata?.technical || {}),
        "Font Family": names?.fontFamily?.en || ctx.fileItem.name,
        "Subfamily": names?.fontSubfamily?.en || "Regular",
        "Glyph Count": String(parsedFont.numGlyphs),
        "Units / EM": String(parsedFont.unitsPerEm),
        "Ascender / Descender": `${parsedFont.ascender} / ${parsedFont.descender}`
      }
    });
  }

  function pushControls() {
    ctx.onControlsChange([
      { id: "font-size", kind: "range", label: `Size (${fontSize}px)`, value: fontSize, min: 14, max: 96, step: 2 },
      {
        id: "font-weight",
        kind: "select",
        label: "Weight",
        value: String(fontWeight),
        options: [
          { value: "300", label: "300 Light" },
          { value: "400", label: "400 Regular" },
          { value: "600", label: "600 SemiBold" },
          { value: "700", label: "700 Bold" }
        ]
      }
    ]);
  }
  pushControls();
  ctx.onStatusChange(parsedFont ? `${parsedFont.numGlyphs} glyphs` : "FontFace Ready", "OpenType.js Font Inspector");

  return {
    onControlAction: (id, value) => {
      if (id === "font-size") {
        fontSize = Number(value) || 36;
        sampleInput.style.fontSize = `${fontSize}px`;
        pushControls();
      } else if (id === "font-weight") {
        fontWeight = Number(value) || 400;
        sampleInput.style.fontWeight = String(fontWeight);
        pushControls();
      }
    },
    dispose: () => {
      document.fonts.delete(fontFace);
      ctx.container.replaceChildren();
    }
  };
}
