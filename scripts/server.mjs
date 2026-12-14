import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const distRoot = fileURLToPath(new URL("../dist/", import.meta.url));
const fallbackRoot = fileURLToPath(new URL("../src/", import.meta.url));
const publicRoot = fileURLToPath(new URL("../public/", import.meta.url));
const port = Number(process.env.PORT || 3000);
const host = "0.0.0.0";

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".csv": "text/csv; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".wav": "audio/wav",
  ".wasm": "application/wasm",
  ".ico": "image/x-icon"
};

createServer((request, response) => {
  const cleanUrl = (request.url || "/").split("?")[0];
  const urlPath = cleanUrl === "/" ? "index.html" : decodeURIComponent(cleanUrl).replace(/^\/+/, "");

  const root = existsSync(distRoot) ? distRoot : fallbackRoot;
  let targetRoot = root;
  if (!existsSync(distRoot) && (urlPath.startsWith("samples/") || urlPath.startsWith("wasm/"))) {
    targetRoot = publicRoot;
  }

  let file = normalize(join(targetRoot, urlPath));
  if (!file.startsWith(normalize(targetRoot)) || !existsSync(file) || !statSync(file).isFile()) {
    const indexFallback = normalize(join(root, "index.html"));
    if (existsSync(indexFallback) && !urlPath.includes(".")) {
      file = indexFallback;
    } else {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }
  }

  response.writeHead(200, {
    "content-type": mime[extname(file)] || "application/octet-stream",
    "cache-control": "no-store"
  });
  createReadStream(file).pipe(response);
}).listen(port, host, () => {
  console.log(`Slate Universal Preview server running at http://${host}:${port}`);
});
