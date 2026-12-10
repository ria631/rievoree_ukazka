import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Module workers, so the code highlighter (src/lib/highlight.worker.ts) can
  // lazy-load its grammars off the main thread.
  worker: { format: "es" },
  // The chunks over Vite's 500 kB default are single libraries, each loaded
  // only when it's used: Shiki's regex engine (wasm, the code view) and
  // exceljs (an Excel export). The entry chunk stays far under the limit;
  // anything new and bigger than these still warns.
  build: { chunkSizeWarningLimit: 950 },
  // Unit tests for the reporting maths (src/lib/**/*.test.ts) — plain Node, no DOM.
  test: { include: ["src/**/*.test.ts"], environment: "node" },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
