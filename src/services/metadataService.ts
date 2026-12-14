import type { DependencyItem, ExtractedMetadata, FileSessionItem, StructureNode } from "../core/types";

export async function computeSha256(bytes: Uint8Array): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) return "Unavailable in this context";
  const maxHashBytes = 64 * 1024 * 1024;
  const slice = bytes.byteLength > maxHashBytes ? bytes.subarray(0, maxHashBytes) : bytes;
  const copy = new Uint8Array(slice.byteLength);
  copy.set(slice);
  const hashBuf = await crypto.subtle.digest("SHA-256", copy.buffer);
  const hex = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return bytes.byteLength > maxHashBytes ? `${hex.slice(0, 16)}… (first 64 MB)` : hex;
}

function readU16BE(b: Uint8Array, off: number): number {
  return (b[off] << 8) | b[off + 1];
}

function readU32BE(b: Uint8Array, off: number): number {
  return ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
}

function readU32LE(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

export function extractBinaryMetadata(item: FileSessionItem, bytes: Uint8Array): Partial<ExtractedMetadata> {
  const technical: Record<string, string> = {};
  const structure: StructureNode[] = [];
  const dependencies: DependencyItem[] = [];
  const ext = item.ext.toUpperCase();

  if (item.signature) {
    technical["Detected Signature"] = item.signature.detectedType;
    technical["Magic Bytes"] = item.signature.magicHex;
  }

  // PNG IHDR
  if (ext === "PNG" && bytes.length >= 26 && bytes[12] === 0x49 && bytes[13] === 0x48) {
    const width = readU32BE(bytes, 16);
    const height = readU32BE(bytes, 20);
    const bitDepth = bytes[24];
    const colorType = bytes[25];
    const colorModes: Record<number, string> = {
      0: "Grayscale",
      2: "RGB",
      3: "Indexed Palette",
      4: "Grayscale + Alpha",
      6: "RGBA"
    };
    technical["Dimensions"] = `${width} × ${height} px`;
    technical["Bit Depth"] = `${bitDepth}-bit`;
    technical["Color Mode"] = colorModes[colorType] || `Type ${colorType}`;
    technical["Compression"] = "Deflate / PNG";
  }

  // GIF
  if (ext === "GIF" && bytes.length >= 10) {
    const w = bytes[6] | (bytes[7] << 8);
    const h = bytes[8] | (bytes[9] << 8);
    technical["Dimensions"] = `${w} × ${h} px`;
    technical["Format Version"] = String.fromCharCode(...bytes.subarray(0, 6));
  }

  // PDF version header
  if (ext === "PDF" && bytes.length >= 8) {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 16));
    const match = head.match(/%PDF-(\d+\.\d+)/);
    if (match) technical["Format Version"] = `PDF ${match[1]}`;
  }

  // GLB header
  if (ext === "GLB" && bytes.length >= 20) {
    const version = readU32LE(bytes, 4);
    const totalLen = readU32LE(bytes, 8);
    technical["Format Version"] = `glTF ${version}.0 Binary`;
    technical["Declared Byte Length"] = `${totalLen.toLocaleString()} bytes`;
    const jsonChunkLen = readU32LE(bytes, 12);
    if (20 + jsonChunkLen <= bytes.length) {
      try {
        const jsonStr = new TextDecoder().decode(bytes.subarray(20, 20 + jsonChunkLen));
        const gltf = JSON.parse(jsonStr) as {
          asset?: { generator?: string; version?: string };
          meshes?: Array<{ name?: string }>;
          materials?: Array<{ name?: string }>;
          images?: Array<{ uri?: string; mimeType?: string }>;
        };
        if (gltf.asset?.generator) technical["Generator"] = gltf.asset.generator;
        if (gltf.meshes) {
          structure.push({
            label: `Meshes (${gltf.meshes.length})`,
            children: gltf.meshes.slice(0, 25).map((m, idx) => ({ label: m.name || `Mesh ${idx}` }))
          });
        }
        if (gltf.materials) {
          structure.push({
            label: `Materials (${gltf.materials.length})`,
            children: gltf.materials.slice(0, 25).map((m, idx) => ({ label: m.name || `Material ${idx}` }))
          });
        }
        if (gltf.images) {
          gltf.images.forEach((img, idx) => {
            dependencies.push({
              name: img.uri || `Embedded Texture #${idx + 1}`,
              kind: img.mimeType || "Texture",
              status: img.uri && !img.uri.startsWith("data:") ? "Linked" : "Embedded"
            });
          });
        }
      } catch {
        // Ignore malformed GLB JSON chunk
      }
    }
  }

  // PSD / PSB header
  if ((ext === "PSD" || ext === "PSB") && bytes.length >= 26) {
    const ver = readU16BE(bytes, 4);
    const channels = readU16BE(bytes, 12);
    const height = readU32BE(bytes, 14);
    const width = readU32BE(bytes, 18);
    const depth = readU16BE(bytes, 22);
    const mode = readU16BE(bytes, 24);
    const modes: Record<number, string> = {
      0: "Bitmap",
      1: "Grayscale",
      2: "Indexed",
      3: "RGB",
      4: "CMYK",
      7: "Multichannel",
      8: "Duotone",
      9: "Lab"
    };
    technical["Format Version"] = ver === 2 ? "PSB (Large Document)" : "PSD v1";
    technical["Dimensions"] = `${width} × ${height} px`;
    technical["Channels"] = String(channels);
    technical["Bit Depth"] = `${depth}-bit`;
    technical["Color Mode"] = modes[mode] || `Mode ${mode}`;
  }

  // Windows PE/COFF (EXE, DLL)
  if ((ext === "EXE" || ext === "DLL") && bytes.length >= 64 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
    const peOffset = readU32LE(bytes, 60);
    if (peOffset + 24 < bytes.length && bytes[peOffset] === 0x50 && bytes[peOffset + 1] === 0x45) {
      const machine = bytes[peOffset + 4] | (bytes[peOffset + 5] << 8);
      const sections = bytes[peOffset + 6] | (bytes[peOffset + 7] << 8);
      const archMap: Record<number, string> = {
        0x014c: "x86 (32-bit)",
        0x8664: "x64 (AMD64)",
        0xaa64: "ARM64",
        0x01c4: "ARM Thumb-2"
      };
      technical["Architecture"] = archMap[machine] || `0x${machine.toString(16)}`;
      technical["PE Sections"] = String(sections);
      technical["Execution Policy"] = "Blocked (Read-only inspection)";
    }
  }

  return { technical, structure, dependencies };
}

export function formatGeneralMetadata(item: FileSessionItem): Record<string, string> {
  return {
    "File name": item.name,
    "Extension": item.ext,
    "MIME type": item.mime || "application/octet-stream",
    "File size": `${item.sizeLabel} (${item.sizeBytes.toLocaleString()} B)`,
    "Modified date": item.modifiedLabel,
    "Location": item.relativePath || item.sourceLabel,
    "SHA-256": item.hashSha256 || "Pending",
    "Compatibility": `${item.compatibilityLevel} · ${item.supportStatus}`
  };
}
