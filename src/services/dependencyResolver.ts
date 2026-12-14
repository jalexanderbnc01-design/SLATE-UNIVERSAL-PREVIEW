import type { FileSessionItem, ResolvedDependency } from "../core/types";

export interface LocalReplacementResource {
  parentFileId: string;
  relativePath: string;
  file: File;
  assignedAt: string;
}

export function isSafeRelativeDependencyPath(rawPath: string): { safe: boolean; reason?: string } {
  const trimmed = rawPath.trim();
  if (!trimmed) return { safe: false, reason: "Empty reference path" };
  if (/[\0\r\n]/.test(trimmed)) return { safe: false, reason: "Control character in path" };
  if (/^(javascript|vbscript|file):/i.test(trimmed)) {
    return { safe: false, reason: "Disallowed URI scheme" };
  }
  // Traversal or system root checks
  const normalized = trimmed.replace(/\\/g, "/");
  if (/(^|\/)\.\.(\/|$)/.test(normalized)) {
    return { safe: false, reason: "Parent directory traversal (..) blocked" };
  }
  if (/^[a-zA-Z]:\//.test(normalized) || normalized.startsWith("//") || normalized.startsWith("/")) {
    return { safe: false, reason: "Absolute filesystem escape blocked" };
  }
  return { safe: true };
}

function baseName(p: string): string {
  const norm = p.replace(/\\/g, "/").split("?")[0].split("#")[0];
  const parts = norm.split("/");
  return parts[parts.length - 1] || norm;
}

class FileDependencyResolverService {
  // Key: `${parentFileId}::${relativePath}`
  private manualReplacements = new Map<string, LocalReplacementResource>();

  associateLocalResource(parentFileId: string, relativePath: string, file: File): ResolvedDependency["availability"] {
    const check = isSafeRelativeDependencyPath(relativePath);
    if (!check.safe) {
      return "Blocked (Unsafe Path)";
    }
    this.manualReplacements.set(`${parentFileId}::${relativePath}`, {
      parentFileId,
      relativePath,
      file,
      assignedAt: new Date().toLocaleTimeString()
    });
    return "Resolved Locally";
  }

  getReplacementFile(parentFileId: string, relativePath: string): File | null {
    return this.manualReplacements.get(`${parentFileId}::${relativePath}`)?.file || null;
  }

  clearReplacement(parentFileId: string, relativePath: string): void {
    this.manualReplacements.delete(`${parentFileId}::${relativePath}`);
  }

  async resolveDependenciesForFile(
    item: FileSessionItem,
    workspaceFiles: FileSessionItem[]
  ): Promise<ResolvedDependency[]> {
    const rawRefs: Array<{ refPath: string; depType: string; embedded?: boolean }> = [];
    const ext = item.ext.toUpperCase();

    // Seed from already extracted metadata dependencies
    if (item.metadata?.dependencies) {
      for (const d of item.metadata.dependencies) {
        rawRefs.push({
          refPath: d.name,
          depType: d.kind,
          embedded: d.status === "Embedded"
        });
      }
    }

    // Parse text/binary references directly if local file present
    if (item.file && item.file.size <= 16 * 1024 * 1024) {
      try {
        if (ext === "GLTF") {
          const text = await item.file.text();
          const json = JSON.parse(text) as {
            buffers?: Array<{ uri?: string }>;
            images?: Array<{ uri?: string; mimeType?: string }>;
          };
          json.buffers?.forEach((b, idx) => {
            if (b.uri) {
              rawRefs.push({
                refPath: b.uri,
                depType: "glTF Binary Buffer",
                embedded: b.uri.startsWith("data:")
              });
            } else {
              rawRefs.push({ refPath: `buffer_${idx}`, depType: "glTF Buffer", embedded: true });
            }
          });
          json.images?.forEach((img, idx) => {
            if (img.uri) {
              rawRefs.push({
                refPath: img.uri,
                depType: img.mimeType || "Texture Image",
                embedded: img.uri.startsWith("data:")
              });
            } else {
              rawRefs.push({ refPath: `image_${idx}`, depType: "Texture Image", embedded: true });
            }
          });
        } else if (ext === "OBJ") {
          const text = await item.file.slice(0, 512 * 1024).text();
          for (const line of text.split(/\r?\n/)) {
            const mtl = line.match(/^\s*mtllib\s+(.+)$/i);
            if (mtl) rawRefs.push({ refPath: mtl[1].trim(), depType: "Material Library (.MTL)" });
          }
        } else if (ext === "HTML" || ext === "HTM" || ext === "SVG") {
          const text = await item.file.slice(0, 1024 * 1024).text();
          const attrMatches = text.matchAll(/(?:src|href|xlink:href)\s*=\s*["']([^"']+)["']/gi);
          for (const m of attrMatches) {
            const val = m[1].trim();
            if (!val.startsWith("#")) {
              rawRefs.push({
                refPath: val,
                depType: /\.(png|jpe?g|webp|gif|svg)$/i.test(val) ? "Image Asset" : /\.css$/i.test(val) ? "Stylesheet" : "Linked Resource",
                embedded: val.startsWith("data:")
              });
            }
          }
        } else if (ext === "CSS") {
          const text = await item.file.slice(0, 512 * 1024).text();
          for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) {
            const val = m[1].trim();
            rawRefs.push({ refPath: val, depType: "CSS Asset", embedded: val.startsWith("data:") });
          }
        } else if (ext === "DXF") {
          const text = await item.file.slice(0, 2 * 1024 * 1024).text();
          const lines = text.split(/\r?\n/);
          for (let i = 0; i + 1 < lines.length; i++) {
            if (lines[i].trim() === "1" && /\.(png|jpg|jpeg|tif|bmp|dwg|dxf)$/i.test(lines[i + 1].trim())) {
              rawRefs.push({ refPath: lines[i + 1].trim(), depType: "CAD XREF / Raster Image" });
            }
          }
        } else if (ext === "IFC") {
          const text = await item.file.slice(0, 2 * 1024 * 1024).text();
          for (const m of text.matchAll(/IFCDOCUMENTREFERENCE\s*\([^)]*'([^']+\.[a-z0-9]{2,6})'/gi)) {
            rawRefs.push({ refPath: m[1], depType: "BIM Document Reference" });
          }
        } else if (ext === "UPROJECT" || ext === "UNITY" || ext === "PRPROJ" || ext === "AEP") {
          const text = await item.file.slice(0, 1024 * 1024).text();
          for (const m of text.matchAll(/(?:PathUrl|ActualMediaFilePath|guid)\s*[:=]\s*["']?([^"'\r\n<>]{3,120})["']?/gi)) {
            if (/[./\\]/.test(m[1])) rawRefs.push({ refPath: m[1].trim(), depType: "Project Media / Asset" });
          }
        }
      } catch {
        // Ignore non-UTF8 / parse anomalies gracefully
      }
    }

    // Deduplicate and resolve each reference
    const seen = new Set<string>();
    const resolved: ResolvedDependency[] = [];

    for (const ref of rawRefs) {
      if (!ref.refPath || seen.has(ref.refPath)) continue;
      seen.add(ref.refPath);

      const id = `${item.id}::${ref.refPath}`;
      const name = ref.embedded ? ref.refPath.slice(0, 48) : baseName(ref.refPath);

      if (ref.embedded) {
        resolved.push({
          id,
          parentFileId: item.id,
          parentFileName: item.name,
          referencedName: name,
          relativePath: ref.refPath.startsWith("data:") ? "(Embedded Data URI)" : ref.refPath,
          dependencyType: ref.depType,
          availability: "Embedded"
        });
        continue;
      }

      if (/^https?:\/\//i.test(ref.refPath)) {
        resolved.push({
          id,
          parentFileId: item.id,
          parentFileName: item.name,
          referencedName: name,
          relativePath: ref.refPath,
          dependencyType: ref.depType,
          availability: "External"
        });
        continue;
      }

      const pathCheck = isSafeRelativeDependencyPath(ref.refPath);
      if (!pathCheck.safe) {
        resolved.push({
          id,
          parentFileId: item.id,
          parentFileName: item.name,
          referencedName: name,
          relativePath: `${ref.refPath} (${pathCheck.reason})`,
          dependencyType: ref.depType,
          availability: "Blocked (Unsafe Path)"
        });
        continue;
      }

      const manual = this.manualReplacements.get(id);
      if (manual) {
        resolved.push({
          id,
          parentFileId: item.id,
          parentFileName: item.name,
          referencedName: name,
          relativePath: ref.refPath,
          dependencyType: ref.depType,
          availability: "Resolved Locally",
          replacementFileName: manual.file.name,
          replacementSizeLabel: `${Math.max(1, Math.round(manual.file.size / 1024))} KB`
        });
        continue;
      }

      // Check workspace loaded files
      const match = workspaceFiles.find(
        (wf) =>
          wf.id !== item.id &&
          (wf.relativePath.replace(/\\/g, "/").endsWith(ref.refPath.replace(/\\/g, "/")) ||
            wf.name.toLowerCase() === name.toLowerCase())
      );
      if (match) {
        resolved.push({
          id,
          parentFileId: item.id,
          parentFileName: item.name,
          referencedName: name,
          relativePath: ref.refPath,
          dependencyType: ref.depType,
          availability: "Resolved Locally",
          replacementFileName: match.name,
          replacementSizeLabel: match.sizeLabel
        });
      } else {
        resolved.push({
          id,
          parentFileId: item.id,
          parentFileName: item.name,
          referencedName: name,
          relativePath: ref.refPath,
          dependencyType: ref.depType,
          availability: "Missing"
        });
      }
    }

    return resolved;
  }
}

export const dependencyResolver = new FileDependencyResolverService();
