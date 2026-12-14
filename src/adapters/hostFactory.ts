import { BrowserHostAdapter } from "./browserHostAdapter";
import { ElectronHostAdapter } from "./electronHostAdapter";
import type { UniversalPreviewHost } from "./universalHost";

let cachedHost: UniversalPreviewHost | null = null;

export function getUniversalHost(): UniversalPreviewHost {
  if (!cachedHost) {
    if (typeof window !== "undefined" && window.SlateElectronAPI) {
      cachedHost = new ElectronHostAdapter();
    } else {
      cachedHost = new BrowserHostAdapter();
    }
  }
  return cachedHost;
}

export function resetHostCacheForTesting(): void {
  cachedHost = null;
}
