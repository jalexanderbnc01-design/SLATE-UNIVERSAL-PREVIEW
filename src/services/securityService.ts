import DOMPurify from "dompurify";

export const ARCHIVE_LIMITS = {
  maxEntries: 2500,
  maxPreviewBytes: 8 * 1024 * 1024,
  maxTotalUncompressedBytes: 250 * 1024 * 1024
};

export function escapeHTML(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return ch;
    }
  });
}

export function sanitizeHtml(rawHtml: string): string {
  return DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "input", "button", "link", "meta"],
    FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover", "onfocus", "formaction"]
  });
}

export function sanitizeSvg(rawSvg: string): string {
  return DOMPurify.sanitize(rawSvg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ["script", "foreignObject"],
    FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover"]
  });
}

export function buildSandboxedHtmlSrcDoc(rawHtml: string): string {
  const clean = DOMPurify.sanitize(rawHtml, {
    WHOLE_DOCUMENT: true,
    FORBID_TAGS: ["script", "object", "embed", "applet"],
    FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover", "onfocus"]
  });
  return clean;
}

export function createSandboxedIframe(rawHtml: string, title = "Sandboxed HTML Preview"): HTMLIFrameElement {
  const iframe = document.createElement("iframe");
  iframe.title = title;
  iframe.className = "sandbox-frame";
  // Empty sandbox attribute disables scripts, forms, popups, same-origin access.
  iframe.setAttribute("sandbox", "");
  iframe.referrerPolicy = "no-referrer";
  iframe.srcdoc = buildSandboxedHtmlSrcDoc(rawHtml);
  return iframe;
}

export function checkMemoryBudget(sizeBytes: number, memoryLimitMb: number): { allowed: boolean; reason?: string } {
  const limitBytes = Math.max(16, memoryLimitMb) * 1024 * 1024;
  if (sizeBytes > limitBytes) {
    return {
      allowed: false,
      reason: `File size (${(sizeBytes / 1048576).toFixed(1)} MB) exceeds configured local memory limit (${memoryLimitMb} MB).`
    };
  }
  return { allowed: true };
}
