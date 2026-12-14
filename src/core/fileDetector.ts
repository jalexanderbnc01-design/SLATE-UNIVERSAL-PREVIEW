import type { SignatureDetection } from "./types";

interface MagicRule {
  label: string;
  extHint: string;
  match: (b: Uint8Array) => boolean;
}

const startsWith = (b: Uint8Array, sig: number[], offset = 0): boolean => {
  if (b.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (b[offset + i] !== sig[i]) return false;
  }
  return true;
};

const asciiAt = (b: Uint8Array, str: string, offset = 0): boolean => {
  if (b.length < offset + str.length) return false;
  for (let i = 0; i < str.length; i++) {
    if (b[offset + i] !== str.charCodeAt(i)) return false;
  }
  return true;
};

const MAGIC_RULES: MagicRule[] = [
  { label: "PNG Image", extHint: "PNG", match: (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  { label: "JPEG Image", extHint: "JPG", match: (b) => startsWith(b, [0xff, 0xd8, 0xff]) },
  { label: "GIF Image", extHint: "GIF", match: (b) => asciiAt(b, "GIF87a") || asciiAt(b, "GIF89a") },
  { label: "WebP Image", extHint: "WEBP", match: (b) => asciiAt(b, "RIFF") && asciiAt(b, "WEBP", 8) },
  { label: "BMP Image", extHint: "BMP", match: (b) => asciiAt(b, "BM") },
  { label: "ICO Icon", extHint: "ICO", match: (b) => startsWith(b, [0x00, 0x00, 0x01, 0x00]) },
  { label: "PDF Document", extHint: "PDF", match: (b) => asciiAt(b, "%PDF-") },
  { label: "glTF Binary (GLB)", extHint: "GLB", match: (b) => asciiAt(b, "glTF") },
  { label: "FBX Binary", extHint: "FBX", match: (b) => asciiAt(b, "Kaydara FBX Binary") },
  { label: "PLY Mesh/Cloud", extHint: "PLY", match: (b) => asciiAt(b, "ply\n") || asciiAt(b, "ply\r\n") },
  { label: "OpenEXR Image", extHint: "EXR", match: (b) => startsWith(b, [0x76, 0x2f, 0x31, 0x01]) },
  { label: "Radiance HDR", extHint: "HDR", match: (b) => asciiAt(b, "#?RADIANCE") || asciiAt(b, "#?RGBE") },
  { label: "Photoshop Document (PSD/PSB)", extHint: "PSD", match: (b) => asciiAt(b, "8BPS") },
  { label: "SQLite 3 Database", extHint: "SQLITE", match: (b) => asciiAt(b, "SQLite format 3\0") },
  { label: "ZIP / OOXML Container", extHint: "ZIP", match: (b) => startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06]) },
  { label: "GZIP Archive", extHint: "GZ", match: (b) => startsWith(b, [0x1f, 0x8b, 0x08]) },
  { label: "7-Zip Archive", extHint: "7Z", match: (b) => startsWith(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]) },
  { label: "RAR Archive", extHint: "RAR", match: (b) => asciiAt(b, "Rar!\x1a\x07") },
  { label: "TrueType / OpenType Font", extHint: "TTF", match: (b) => startsWith(b, [0x00, 0x01, 0x00, 0x00]) || asciiAt(b, "OTTO") },
  { label: "WOFF Font", extHint: "WOFF", match: (b) => asciiAt(b, "wOFF") },
  { label: "WOFF2 Font", extHint: "WOFF2", match: (b) => asciiAt(b, "wOF2") },
  { label: "MP3 Audio (ID3 / Frame)", extHint: "MP3", match: (b) => asciiAt(b, "ID3") || (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
  { label: "WAV Audio", extHint: "WAV", match: (b) => asciiAt(b, "RIFF") && asciiAt(b, "WAVE", 8) },
  { label: "FLAC Audio", extHint: "FLAC", match: (b) => asciiAt(b, "fLaC") },
  { label: "OGG Container", extHint: "OGG", match: (b) => asciiAt(b, "OggS") },
  { label: "ISO Base Media (MP4/MOV/M4A/AVIF)", extHint: "MP4", match: (b) => asciiAt(b, "ftyp", 4) },
  { label: "Matroska / WebM", extHint: "MKV", match: (b) => startsWith(b, [0x1a, 0x45, 0xdf, 0xa3]) },
  { label: "Windows PE Executable (EXE/DLL)", extHint: "EXE", match: (b) => asciiAt(b, "MZ") },
  { label: "ELF Executable", extHint: "ELF", match: (b) => startsWith(b, [0x7f, 0x45, 0x4c, 0x46]) },
  { label: "AutoCAD DWG", extHint: "DWG", match: (b) => asciiAt(b, "AC10") },
  { label: "LAS Point Cloud", extHint: "LAS", match: (b) => asciiAt(b, "LASF") }
];

const ZIP_BASED_EXTS = new Set(["ZIP", "DOCX", "XLSX", "PPTX", "ODS", "ODT", "ODP", "3MF", "APK", "KMZ", "SKETCH", "XD", "FIG"]);

export function detectFileSignature(bytes: Uint8Array, declaredExt: string, mime: string): SignatureDetection {
  const head = bytes.subarray(0, 64);
  const magicHex = Array.from(head.subarray(0, 8))
    .map((v) => v.toString(16).padStart(2, "0").toUpperCase())
    .join(" ");

  let detectedType = "Unknown / Raw Stream";
  let detectedExtHint: string | null = null;

  for (const rule of MAGIC_RULES) {
    if (rule.match(head)) {
      detectedType = rule.label;
      detectedExtHint = rule.extHint;
      break;
    }
  }

  // Check if mostly UTF-8 printable text
  const sampleLen = Math.min(bytes.length, 2048);
  let nonText = 0;
  for (let i = 0; i < sampleLen; i++) {
    const c = bytes[i];
    if (c === 0) {
      nonText += 10;
      break;
    }
    if (c < 7 || (c > 14 && c < 32 && c !== 27)) nonText++;
  }
  const isTextLikely = sampleLen > 0 && nonText / sampleLen < 0.03;

  if (!detectedExtHint && isTextLikely) {
    detectedType = "UTF-8 / ASCII Text Stream";
  }

  const upperExt = declaredExt.toUpperCase();
  let mismatchWarning: string | null = null;
  let mimeMatch = true;

  if (detectedExtHint) {
    const zipAliasOk = detectedExtHint === "ZIP" && ZIP_BASED_EXTS.has(upperExt);
    const jpegAliasOk = detectedExtHint === "JPG" && (upperExt === "JPEG" || upperExt === "JPG");
    const fontAliasOk = detectedExtHint === "TTF" && (upperExt === "TTF" || upperExt === "OTF");
    const mp4AliasOk = detectedExtHint === "MP4" && ["MP4", "MOV", "M4A", "M4V", "AVIF", "HEIC"].includes(upperExt);
    const mkvAliasOk = detectedExtHint === "MKV" && ["MKV", "WEBM"].includes(upperExt);
    const exeAliasOk = detectedExtHint === "EXE" && ["EXE", "DLL", "SYS"].includes(upperExt);

    if (
      detectedExtHint !== upperExt &&
      !zipAliasOk &&
      !jpegAliasOk &&
      !fontAliasOk &&
      !mp4AliasOk &&
      !mkvAliasOk &&
      !exeAliasOk
    ) {
      mimeMatch = false;
      mismatchWarning = `File header matches ${detectedType} (.${detectedExtHint}), but file extension is .${upperExt}`;
    }
  }

  if (mime && mime.startsWith("text/") && !isTextLikely && detectedExtHint) {
    mimeMatch = false;
    mismatchWarning = `Declared MIME (${mime}) conflicts with binary signature (${detectedType})`;
  }

  return {
    detectedType,
    detectedExtHint,
    mimeMatch,
    mismatchWarning,
    isTextLikely,
    magicHex: magicHex || "EMPTY"
  };
}
