// Prints the gzip size of the JavaScript the landing page loads before it can
// render: the entry script and every module preloaded by dist/index.html.
// Run after `npm run build`.
import { readFileSync } from "node:fs"
import { gzipSync } from "node:zlib"
import { join } from "node:path"

const dist = join(import.meta.dirname, "..", "dist")
const html = readFileSync(join(dist, "index.html"), "utf8")
const files = [
  ...html.matchAll(/<(?:script[^>]+src|link[^>]+rel="modulepreload"[^>]+href)="\/([^"]+\.js)"/g),
].map((m) => m[1])

let total = 0
for (const file of new Set(files)) {
  const kb = gzipSync(readFileSync(join(dist, file))).length / 1024
  total += kb
  console.log(`${kb.toFixed(1).padStart(7)} KB  ${file}`)
}
console.log(`${total.toFixed(1).padStart(7)} KB  total (gzip)`)
