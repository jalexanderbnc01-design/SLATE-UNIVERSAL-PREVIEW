import { getFormatDefinition } from "./compatibilityRegistry";
import { rendererRegistry } from "./rendererRegistry";
import type { FileSessionItem, RendererDescriptor, RendererInstance, RendererMountContext } from "./types";

export function resolveRendererForFile(item: FileSessionItem, preferredRendererId?: string): RendererDescriptor {
  if (preferredRendererId) {
    const preferred = rendererRegistry.get(preferredRendererId);
    if (preferred && preferred.enabled) return preferred;
  }

  // Handle demo items directly
  if (item.demo) {
    switch (item.demoKind) {
      case "atrium":
        return rendererRegistry.get("model")!;
      case "portfolio":
        return rendererRegistry.get("pdf")!;
      case "video":
      case "audio":
        return rendererRegistry.get("media")!;
      case "schedule":
        return rendererRegistry.get("spreadsheet")!;
      case "code":
        return rendererRegistry.get("structured")!;
      case "render":
        return rendererRegistry.get("image")!;
    }
  }

  const customPlugin = rendererRegistry.findByExtension(item.ext, true);
  if (customPlugin && customPlugin.enabled) return customPlugin;

  const def = getFormatDefinition(item.ext);
  const candidate = rendererRegistry.get(def.rendererId);
  if (candidate && candidate.enabled) return candidate;

  const extMatch = rendererRegistry.findByExtension(item.ext, false);
  if (extMatch && extMatch.enabled) return extMatch;

  // Fallback cascade: if signature is text-like and code renderer is enabled, use code; otherwise hex
  if (item.signature?.isTextLikely) {
    const codeDesc = rendererRegistry.get("code");
    if (codeDesc && codeDesc.enabled) return codeDesc;
  }

  return rendererRegistry.get("hex")!;
}

export async function mountWithFallback(
  descriptor: RendererDescriptor,
  ctx: RendererMountContext
): Promise<{ descriptor: RendererDescriptor; instance: RendererInstance }> {
  const t0 = performance.now();
  try {
    const mountFn = await descriptor.load();
    if (ctx.signal.aborted) {
      throw new DOMException("Preview aborted", "AbortError");
    }
    const instance = await mountFn(ctx);
    descriptor.lastLoadMs = Math.round(performance.now() - t0);
    descriptor.lastError = null;
    ctx.onActivity("Renderer mounted", `${descriptor.name} (${descriptor.lastLoadMs} ms)`, "info");
    return { descriptor, instance };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    descriptor.lastError = message;
    ctx.onActivity("Renderer error", `${descriptor.name}: ${message}`, "error");

    // If primary failed and wasn't already hex, cascade cleanly to hex inspector
    if (descriptor.id !== "hex") {
      ctx.container.replaceChildren();
      const hexDesc = rendererRegistry.get("hex")!;
      ctx.onToast(`${descriptor.name} failed (${message}). Falling back to Hex & Metadata inspector.`, true);
      const mountHex = await hexDesc.load();
      const instance = await mountHex(ctx);
      return { descriptor: hexDesc, instance };
    }
    throw err;
  }
}
