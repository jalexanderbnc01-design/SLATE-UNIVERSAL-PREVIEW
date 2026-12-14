import JSZip from "jszip";
import type { RendererInstance, RendererMountContext } from "../core/types";
import { escapeHTML } from "../services/securityService";

interface SlideData {
  index: number;
  title: string;
  paragraphs: string[];
  notes: string;
}

export async function mountPresentationRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  if (ext === "PPT") {
    throw new Error("Legacy binary .PPT requires external LibreOffice conversion; .PPTX and .ODP are supported locally.");
  }

  const zip = await JSZip.loadAsync(bytes);
  const slides: SlideData[] = [];

  if (ext === "PPTX") {
    const slideEntries = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
        return na - nb;
      });

    for (let i = 0; i < slideEntries.length; i++) {
      const xml = await zip.files[slideEntries[i]].async("string");
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      const textNodes = Array.from(doc.getElementsByTagName("a:t")).map((n) => n.textContent?.trim() || "").filter(Boolean);
      const title = textNodes[0] || `Slide ${i + 1}`;
      const paragraphs = textNodes.slice(1);

      let notes = "";
      const noteFile = zip.file(`ppt/notesSlides/notesSlide${i + 1}.xml`);
      if (noteFile) {
        const nXml = await noteFile.async("string");
        const nDoc = new DOMParser().parseFromString(nXml, "application/xml");
        notes = Array.from(nDoc.getElementsByTagName("a:t"))
          .map((n) => n.textContent?.trim() || "")
          .filter(Boolean)
          .join(" ");
      }

      slides.push({ index: i + 1, title, paragraphs, notes });
    }
  } else if (ext === "ODP") {
    const contentFile = zip.file("content.xml");
    if (contentFile) {
      const xml = await contentFile.async("string");
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      const pages = Array.from(doc.getElementsByTagName("draw:page"));
      pages.forEach((page, i) => {
        const texts = Array.from(page.getElementsByTagName("text:p")).map((p) => p.textContent?.trim() || "").filter(Boolean);
        slides.push({
          index: i + 1,
          title: texts[0] || `Slide ${i + 1}`,
          paragraphs: texts.slice(1),
          notes: ""
        });
      });
    }
  }

  if (!slides.length) {
    throw new Error("No readable XML slides found inside presentation container.");
  }

  let current = 0;
  let showThumbs = true;

  const shell = document.createElement("div");
  shell.className = "deck-shell";

  const thumbRail = document.createElement("div");
  thumbRail.className = "deck-thumbs";

  const stageWrap = document.createElement("div");
  stageWrap.className = "deck-stage";

  const slideCard = document.createElement("article");
  slideCard.className = "deck-slide-card";

  const notesBox = document.createElement("div");
  notesBox.className = "deck-notes";

  stageWrap.append(slideCard, notesBox);
  shell.append(thumbRail, stageWrap);
  ctx.container.appendChild(shell);

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Slides": String(slides.length),
      "Container": `${ext} OpenXML/ODF`
    },
    structure: slides.map((s) => ({ label: `Slide ${s.index}: ${s.title}` }))
  });

  function render() {
    const s = slides[current];
    slideCard.innerHTML = `
      <div class="deck-slide-kicker">SLIDE ${s.index} OF ${slides.length}</div>
      <h2>${escapeHTML(s.title)}</h2>
      <ul class="deck-bullets">
        ${s.paragraphs.length ? s.paragraphs.map((p) => `<li>${escapeHTML(p)}</li>`).join("") : "<li>(No body text extracted on this slide)</li>"}
      </ul>
    `;
    notesBox.innerHTML = s.notes
      ? `<strong>Speaker Notes:</strong> ${escapeHTML(s.notes)}`
      : `<span>No speaker notes on this slide.</span>`;

    thumbRail.replaceChildren();
    for (let i = 0; i < slides.length; i++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `deck-thumb-item${i === current ? " active" : ""}`;
      btn.innerHTML = `<small>${slides[i].index}</small><span>${escapeHTML(slides[i].title)}</span>`;
      btn.onclick = () => {
        current = i;
        render();
      };
      thumbRail.appendChild(btn);
    }

    ctx.onControlsChange([
      { id: "deck-prev", kind: "button", label: "Prev Slide" },
      { id: "deck-pos", kind: "label", label: `${current + 1} / ${slides.length}` },
      { id: "deck-next", kind: "button", label: "Next Slide" },
      { id: "deck-thumbs", kind: "toggle", label: "Thumbnails", active: showThumbs },
      { id: "deck-full", kind: "button", label: "Fullscreen" }
    ]);
    ctx.onStatusChange(`Slide ${current + 1} / ${slides.length}`, "Presentation Slide Inspector");
  }

  render();

  return {
    onControlAction: async (id) => {
      if (id === "deck-prev" && current > 0) {
        current--;
        render();
      } else if (id === "deck-next" && current < slides.length - 1) {
        current++;
        render();
      } else if (id === "deck-thumbs") {
        showThumbs = !showThumbs;
        thumbRail.hidden = !showThumbs;
        render();
      } else if (id === "deck-full") {
        try {
          if (!document.fullscreenElement) await stageWrap.requestFullscreen();
          else await document.exitFullscreen();
        } catch {
          ctx.onToast("Fullscreen is unavailable.", true);
        }
      }
    },
    extractText: async () => slides.map((s) => `# Slide ${s.index}: ${s.title}\n${s.paragraphs.join("\n")}\n${s.notes ? `Notes: ${s.notes}` : ""}`).join("\n\n"),
    dispose: () => ctx.container.replaceChildren()
  };
}
