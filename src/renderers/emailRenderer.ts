import type { DependencyItem, RendererInstance, RendererMountContext, StructureNode } from "../core/types";
import { createSandboxedIframe, escapeHTML, sanitizeHtml } from "../services/securityService";

interface ParsedEmail {
  headers: Record<string, string>;
  textBody: string;
  htmlBody: string;
  attachments: Array<{ name: string; contentType: string; sizeHint: number }>;
}

function decodeQuotedPrintable(input: string): string {
  const joined = input.replace(/=\r?\n/g, "");
  return joined.replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

function decodeBody(raw: string, encoding: string): string {
  const enc = encoding.trim().toLowerCase();
  if (enc === "quoted-printable") return decodeQuotedPrintable(raw);
  if (enc === "base64") {
    try {
      const cleaned = raw.replace(/\s+/g, "");
      const bin = atob(cleaned);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    } catch {
      return raw;
    }
  }
  return raw;
}

function splitHeadersAndBody(raw: string): { headers: Record<string, string>; body: string } {
  const sep = raw.search(/\r?\n\r?\n/);
  const headText = sep === -1 ? raw : raw.slice(0, sep);
  const body = sep === -1 ? "" : raw.slice(sep).replace(/^\r?\n\r?\n/, "");
  const headers: Record<string, string> = {};
  let lastKey = "";
  for (const line of headText.split(/\r?\n/)) {
    if (/^\s+/.test(line) && lastKey) {
      headers[lastKey] += ` ${line.trim()}`;
      continue;
    }
    const colon = line.indexOf(":");
    if (colon > 0) {
      lastKey = line.slice(0, colon).trim().toLowerCase();
      headers[lastKey] = line.slice(colon + 1).trim();
    }
  }
  return { headers, body };
}

function parseRfc822(raw: string): ParsedEmail {
  const { headers, body } = splitHeadersAndBody(raw);
  const ctype = headers["content-type"] || "text/plain";
  const boundaryMatch = ctype.match(/boundary="?([^";\s]+)"?/i);
  const attachments: ParsedEmail["attachments"] = [];
  let textBody = "";
  let htmlBody = "";

  const walkPart = (partRaw: string) => {
    const { headers: ph, body: pb } = splitHeadersAndBody(partRaw);
    const pct = (ph["content-type"] || "text/plain").toLowerCase();
    const disp = (ph["content-disposition"] || "").toLowerCase();
    const enc = ph["content-transfer-encoding"] || "";
    const subBoundary = pct.match(/boundary="?([^";\s]+)"?/i);

    if (subBoundary) {
      const chunks = pb.split(`--${subBoundary[1]}`);
      for (const ch of chunks.slice(1)) {
        if (ch.startsWith("--")) break;
        walkPart(ch.replace(/^\r?\n/, ""));
      }
      return;
    }

    const nameMatch = disp.match(/filename="?([^";\r\n]+)"?/i) || pct.match(/name="?([^";\r\n]+)"?/i);
    if (disp.includes("attachment") || (nameMatch && !pct.includes("text/"))) {
      attachments.push({
        name: nameMatch?.[1] || "attachment.bin",
        contentType: pct.split(";")[0],
        sizeHint: pb.length
      });
      return;
    }

    if (pct.includes("text/html") && !htmlBody) {
      htmlBody = decodeBody(pb, enc);
    } else if (pct.includes("text/plain") && !textBody) {
      textBody = decodeBody(pb, enc);
    }
  };

  if (boundaryMatch) {
    const parts = body.split(`--${boundaryMatch[1]}`);
    for (const p of parts.slice(1)) {
      if (p.startsWith("--")) break;
      walkPart(p.replace(/^\r?\n/, ""));
    }
  } else if (ctype.toLowerCase().includes("text/html")) {
    htmlBody = decodeBody(body, headers["content-transfer-encoding"] || "");
  } else {
    textBody = decodeBody(body, headers["content-transfer-encoding"] || "");
  }

  return { headers, textBody, htmlBody, attachments };
}

function blockRemoteImages(html: string): string {
  const sanitized = sanitizeHtml(html);
  // Neutralize remote tracking pixel URLs so local inspection stays offline-safe
  return sanitized.replace(/(<img\b[^>]*\bsrc=)(["'])https?:\/\/[^"']*\2/gi, '$1"" data-blocked-remote="true"');
}

export async function mountEmailRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  if (ext === "MSG") {
    // Outlook binary OLE2 .msg — extract readable UTF-16LE / ASCII metadata strings safely
    const readable: string[] = [];
    let cur = "";
    const limit = Math.min(bytes.length, 512 * 1024);
    for (let i = 0; i + 1 < limit; i += 2) {
      const ch = bytes[i] | (bytes[i + 1] << 8);
      if ((ch >= 32 && ch <= 126) || ch === 10) cur += String.fromCharCode(ch);
      else {
        if (cur.trim().length >= 8) readable.push(cur.trim());
        cur = "";
      }
    }
    const host = document.createElement("div");
    host.className = "prose-document";
    host.innerHTML = `
      <div class="prose-paper">
        <div class="extract-banner">Outlook Binary .MSG Container — Extracted Unicode Strings (No remote content loaded)</div>
        <pre class="extract-pre">${escapeHTML(readable.slice(0, 80).join("\n") || "No readable Unicode message strings found.")}</pre>
      </div>
    `;
    ctx.container.appendChild(host);
    ctx.onControlsChange([]);
    ctx.onStatusChange(`${readable.length} extracted fields`, "MSG Container Extractor");
    return {
      extractText: async () => readable.join("\n"),
      dispose: () => ctx.container.replaceChildren()
    };
  }

  const rawText = new TextDecoder().decode(bytes);
  // For MBOX, split into first up to 25 messages
  const rawMessages = ext === "MBOX" ? rawText.split(/^From [^\r\n]+\r?\n/m).filter((m) => m.trim()).slice(0, 25) : [rawText];
  const parsedList = rawMessages.map(parseRfc822);
  let msgIdx = 0;
  let viewMode: "html" | "text" | "raw" = parsedList[0]?.htmlBody ? "html" : "text";

  const shell = document.createElement("div");
  shell.className = "code-shell";
  const headerBar = document.createElement("div");
  headerBar.className = "structured-banner";
  const bodyHost = document.createElement("div");
  bodyHost.style.cssText = "flex:1;min-height:0;display:flex;flex-direction:column;overflow:auto;";
  shell.append(headerBar, bodyHost);
  ctx.container.appendChild(shell);

  function renderCurrent() {
    const email = parsedList[msgIdx];
    if (!email) return;

    const subject = email.headers.subject || "(No Subject)";
    const from = email.headers.from || "—";
    const to = email.headers.to || "—";
    const date = email.headers.date || "—";

    const deps: DependencyItem[] = email.attachments.map((a) => ({
      name: a.name,
      kind: a.contentType,
      status: "Embedded"
    }));
    const structure: StructureNode[] = [
      { label: `Subject: ${subject}` },
      { label: `From: ${from}` },
      { label: `To: ${to}` },
      ...email.attachments.map((a) => ({ label: `Attachment: ${a.name}`, detail: a.contentType }))
    ];

    ctx.onMetadataUpdate({
      technical: {
        ...(ctx.fileItem.metadata?.technical || {}),
        "Messages": String(parsedList.length),
        "Subject": subject,
        "From": from,
        "Date": date,
        "Attachments": String(email.attachments.length)
      },
      structure,
      dependencies: deps,
      extractedText: email.textBody || email.htmlBody
    });

    headerBar.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center">
        <span><strong>Subject:</strong> ${escapeHTML(subject)}</span>
        <span><strong>From:</strong> ${escapeHTML(from)}</span>
        <span><strong>To:</strong> ${escapeHTML(to)}</span>
        <span><strong>Date:</strong> ${escapeHTML(date)}</span>
        ${email.attachments.length ? `<span><strong>Attachments:</strong> ${email.attachments.map((a) => escapeHTML(a.name)).join(", ")}</span>` : ""}
      </div>
    `;

    bodyHost.replaceChildren();
    if (viewMode === "html" && email.htmlBody) {
      const banner = document.createElement("div");
      banner.className = "sandbox-banner";
      banner.textContent = "Sandboxed Email HTML — Scripts and remote tracking images disabled";
      const safeDoc = `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:system-ui,sans-serif;padding:20px;line-height:1.6;color:#1b1d22;background:#fff;margin:0;}</style></head><body>${blockRemoteImages(
        email.htmlBody
      )}</body></html>`;
      const iframe = createSandboxedIframe(safeDoc, `Email ${subject}`);
      bodyHost.append(banner, iframe);
    } else if (viewMode === "raw") {
      const pre = document.createElement("pre");
      pre.className = "code-view";
      pre.style.whiteSpace = "pre-wrap";
      pre.textContent = rawMessages[msgIdx].slice(0, 120_000);
      bodyHost.appendChild(pre);
    } else {
      const wrap = document.createElement("div");
      wrap.className = "prose-document";
      wrap.innerHTML = `<div class="prose-paper"><pre class="extract-pre">${escapeHTML(email.textBody || "(No plain text body)")}</pre></div>`;
      bodyHost.appendChild(wrap);
    }

    ctx.onControlsChange([
      ...(parsedList.length > 1
        ? [
            { id: "eml-prev", kind: "button" as const, label: "Prev Msg" },
            { id: "eml-lbl", kind: "label" as const, label: `${msgIdx + 1} / ${parsedList.length}` },
            { id: "eml-next", kind: "button" as const, label: "Next Msg" }
          ]
        : []),
      ...(email.htmlBody ? [{ id: "eml-html", kind: "toggle" as const, label: "HTML Body", active: viewMode === "html" }] : []),
      { id: "eml-text", kind: "toggle", label: "Plain Text", active: viewMode === "text" },
      { id: "eml-raw", kind: "toggle", label: "Raw RFC822", active: viewMode === "raw" }
    ]);
    ctx.onStatusChange(`${subject.slice(0, 36)}`, `${ext} Email Inspector`);
  }

  renderCurrent();

  return {
    onControlAction: (id) => {
      if (id === "eml-prev" && msgIdx > 0) {
        msgIdx--;
        renderCurrent();
      } else if (id === "eml-next" && msgIdx + 1 < parsedList.length) {
        msgIdx++;
        renderCurrent();
      } else if (id === "eml-html") {
        viewMode = "html";
        renderCurrent();
      } else if (id === "eml-text") {
        viewMode = "text";
        renderCurrent();
      } else if (id === "eml-raw") {
        viewMode = "raw";
        renderCurrent();
      }
    },
    extractText: async () => parsedList.map((e) => `Subject: ${e.headers.subject || ""}\n\n${e.textBody}`).join("\n\n---\n\n"),
    dispose: () => ctx.container.replaceChildren()
  };
}
