import { getFormatDefinition } from "../core/compatibilityRegistry";
import type { BatchJobItem, BatchOperation, FileSessionItem } from "../core/types";
import { conversionEngine, getAvailableConversions } from "./conversionEngine";
import { downloadBlob } from "./exportService";
import { computeSha256, extractBinaryMetadata, formatGeneralMetadata } from "./metadataService";
import { generateThumbnail } from "./thumbnailService";

class BatchProcessingManager {
  private jobs: BatchJobItem[] = [];
  private controller: AbortController | null = null;
  private running = false;
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  isRunning(): boolean {
    return this.running;
  }

  listJobs(): BatchJobItem[] {
    return this.jobs.map((j) => ({ ...j }));
  }

  cancelAll(): void {
    this.controller?.abort();
    for (const j of this.jobs) {
      if (j.status === "Queued" || j.status === "Running") {
        j.status = "Cancelled";
        j.resultSummary = "Cancelled by user";
      }
    }
    this.running = false;
    this.emit();
  }

  async runBatch(
    items: FileSessionItem[],
    operation: BatchOperation,
    options?: { targetFormat?: string; onConvertedArtifact?: (blob: Blob, name: string, source: FileSessionItem) => void }
  ): Promise<BatchJobItem[]> {
    if (this.running) {
      this.cancelAll();
    }
    this.controller = new AbortController();
    const signal = this.controller.signal;
    this.running = true;

    this.jobs = items.map((item) => ({
      fileId: item.id,
      fileName: item.name,
      ext: item.ext,
      operation,
      status: "Queued",
      progress: 0,
      resultSummary: "Waiting"
    }));
    this.emit();

    const reportItems: Array<Record<string, unknown>> = [];

    for (let i = 0; i < items.length; i++) {
      if (signal.aborted) break;
      const item = items[i];
      const job = this.jobs[i];
      job.status = "Running";
      job.progress = 20;
      this.emit();

      try {
        if (operation === "thumbnails") {
          const thumb = await generateThumbnail(item);
          job.progress = 100;
          if (thumb) {
            job.status = "Completed";
            job.resultSummary = "Thumbnail generated & cached";
          } else {
            job.status = "Skipped";
            job.resultSummary = item.demo ? "Demo item skipped" : "Raster thumbnail unsupported for format";
          }
        } else if (operation === "hashes") {
          if (!item.file) {
            job.status = "Skipped";
            job.resultSummary = "No local file buffer (demo item)";
          } else {
            const bytes = new Uint8Array(await item.file.slice(0, 32 * 1024 * 1024).arrayBuffer());
            if (signal.aborted) throw new DOMException("Aborted", "AbortError");
            item.hashSha256 = await computeSha256(bytes);
            if (item.metadata) item.metadata.general["SHA-256"] = item.hashSha256;
            job.status = "Completed";
            job.progress = 100;
            job.resultSummary = `${item.hashSha256.slice(0, 16)}…`;
          }
        } else if (operation === "metadata") {
          if (item.file) {
            const bytes = new Uint8Array(await item.file.slice(0, 8 * 1024 * 1024).arrayBuffer());
            const bin = extractBinaryMetadata(item, bytes);
            item.metadata = {
              general: formatGeneralMetadata(item),
              technical: { ...(item.metadata?.technical || {}), ...(bin.technical || {}) },
              structure: bin.structure?.length ? bin.structure : item.metadata?.structure || [],
              dependencies: bin.dependencies?.length ? bin.dependencies : item.metadata?.dependencies || [],
              extractedText: item.metadata?.extractedText
            };
          }
          job.status = "Completed";
          job.progress = 100;
          job.resultSummary = `${Object.keys(item.metadata?.technical || {}).length} technical metrics`;
        } else if (operation === "extract-text") {
          if (item.metadata?.extractedText) {
            job.status = "Completed";
            job.progress = 100;
            job.resultSummary = `${item.metadata.extractedText.length.toLocaleString()} chars extracted`;
          } else if (item.file && item.signature?.isTextLikely) {
            const text = await item.file.slice(0, 2 * 1024 * 1024).text();
            if (!item.metadata) item.metadata = { general: formatGeneralMetadata(item), technical: {}, structure: [], dependencies: [] };
            item.metadata.extractedText = text;
            job.status = "Completed";
            job.progress = 100;
            job.resultSummary = `${text.length.toLocaleString()} chars extracted`;
          } else {
            job.status = "Skipped";
            job.resultSummary = "Open document/PDF to run deep parser extraction or binary format";
          }
        } else if (operation === "validate-compat") {
          const def = getFormatDefinition(item.ext);
          const mismatch = item.signature?.mismatchWarning;
          job.status = "Completed";
          job.progress = 100;
          job.resultSummary = mismatch
            ? `${def.compatibilityLevel} · Signature mismatch!`
            : `${def.compatibilityLevel} · ${def.supportStatus} (${def.library})`;
        } else if (operation === "convert") {
          const routes = getAvailableConversions(item.ext).filter((r) => r.available);
          const chosen = options?.targetFormat
            ? routes.find((r) => r.targetFormat === options.targetFormat?.toUpperCase())
            : routes[0];
          if (!chosen) {
            job.status = "Skipped";
            job.resultSummary = `No available local converter for ${item.ext}`;
          } else {
            const conv = await conversionEngine.runConversion(item, chosen);
            if (conv.status === "Completed" && conv.outputBlob && conv.outputFileName) {
              options?.onConvertedArtifact?.(conv.outputBlob, conv.outputFileName, item);
              job.status = "Completed";
              job.progress = 100;
              job.resultSummary = `Converted -> ${conv.targetFormat} (${conv.outputFileName})`;
            } else {
              job.status = "Failed";
              job.error = conv.error || "Conversion failed";
              job.resultSummary = job.error;
            }
          }
        } else if (operation === "export-report") {
          const def = getFormatDefinition(item.ext);
          reportItems.push({
            name: item.name,
            ext: item.ext,
            category: item.category,
            sizeBytes: item.sizeBytes,
            sha256: item.hashSha256 || "Not hashed",
            compatibilityLevel: def.compatibilityLevel,
            supportStatus: def.supportStatus,
            parser: def.library,
            signature: item.signature || null,
            technical: item.metadata?.technical || {}
          });
          job.status = "Completed";
          job.progress = 100;
          job.resultSummary = "Added to JSON inspection report";
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          job.status = "Cancelled";
          job.resultSummary = "Cancelled";
          break;
        }
        job.status = "Failed";
        job.error = err instanceof Error ? err.message : String(err);
        job.resultSummary = job.error;
      }
      this.emit();
    }

    if (operation === "export-report" && reportItems.length > 0 && !signal.aborted) {
      const reportBlob = new Blob(
        [
          JSON.stringify(
            {
              generatedAt: new Date().toISOString(),
              application: "Slate Universal Preview",
              fileCount: reportItems.length,
              files: reportItems
            },
            null,
            2
          )
        ],
        { type: "application/json" }
      );
      downloadBlob(reportBlob, `slate-batch-inspection-report-${Date.now()}.json`);
    }

    this.running = false;
    this.emit();
    return this.listJobs();
  }
}

export const batchService = new BatchProcessingManager();
