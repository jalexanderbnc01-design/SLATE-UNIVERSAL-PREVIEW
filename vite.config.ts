import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true
  },
  preview: {
    host: "0.0.0.0",
    port: 3000
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    chunkSizeWarningLimit: 1800
  },
  optimizeDeps: {
    include: ["pdfjs-dist", "three", "jszip", "marked", "dompurify", "mammoth", "xlsx", "js-yaml", "opentype.js"]
  }
});
