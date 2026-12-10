// Serves the production build (dist/) the way Vercel does, for the e2e tests:
// the SPA rewrite and the security headers from vercel.json, so the tests run
// under the real Content-Security-Policy. Only the Supabase origin changes to
// the local stack's (VITE_SUPABASE_URL), and upgrade-insecure-requests is
// dropped because the local stack speaks plain http. A missing /assets/ file
// is a 404, as on Vercel, not the index page. Text is sent brotli-compressed,
// as Vercel sends it, so Lighthouse measures the bytes a visitor downloads.
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs"
import { createServer } from "node:http"
import { extname, join, normalize } from "node:path"
import { brotliCompressSync, constants } from "node:zlib"

const PORT = Number(process.env.PORT ?? 4173)
const DIST = join(import.meta.dirname, "..", "dist")
const vercel = JSON.parse(readFileSync(join(import.meta.dirname, "..", "vercel.json"), "utf8"))
const supabase = new URL(process.env.VITE_SUPABASE_URL ?? "http://127.0.0.1:54321")

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
}

function localCsp(value) {
  return value
    .replace("https://*.supabase.co wss://*.supabase.co", `${supabase.origin} ws://${supabase.host}`)
    .replace(/;\s*upgrade-insecure-requests/, "")
}

// vercel.json sources are path patterns like "/(.*)" or "/assets/(.*)": anchored regexes.
const rules = vercel.headers.map((h) => ({ re: new RegExp(`^${h.source}$`), headers: h.headers }))
function headersFor(path) {
  const out = {}
  for (const r of rules) {
    if (!r.re.test(path)) continue
    for (const { key, value } of r.headers)
      out[key] = key === "Content-Security-Policy" ? localCsp(value) : value
  }
  return out
}

const COMPRESSIBLE = /^(text\/|application\/(json|manifest\+json|wasm)|image\/svg)/
const compressed = new Map()
function brotli(file) {
  const key = `${file}:${statSync(file).mtimeMs}`
  let body = compressed.get(key)
  if (!body) {
    body = brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } })
    compressed.set(key, body)
  }
  return body
}

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)
  let file = normalize(join(DIST, path))
  if (!file.startsWith(DIST)) {
    res.writeHead(400).end()
    return
  }
  const isFile = existsSync(file) && statSync(file).isFile()
  if (!isFile) {
    if (path.startsWith("/assets/")) {
      res.writeHead(404, headersFor(path)).end("not found")
      return
    }
    file = join(DIST, "index.html")
  }
  const type = TYPES[extname(file)] ?? "application/octet-stream"
  if (COMPRESSIBLE.test(type) && /\bbr\b/.test(req.headers["accept-encoding"] ?? "")) {
    res.writeHead(200, {
      ...headersFor(path),
      "Content-Type": type,
      "Content-Encoding": "br",
      Vary: "Accept-Encoding",
    })
    res.end(brotli(file))
    return
  }
  res.writeHead(200, { ...headersFor(path), "Content-Type": type })
  createReadStream(file).pipe(res)
}).listen(PORT, () => console.log(`e2e: dist/ on http://localhost:${PORT} (Supabase ${supabase.origin})`))
