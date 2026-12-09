import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1"

// Importing index.ts must not start a server.
Deno.serve = (() => ({})) as unknown as typeof Deno.serve
const { addressHash, clientAddress, corsFor } = await import("./index.ts")

const req = (headers: Record<string, string>) => new Request("https://fn.local/demo-session", { method: "POST", headers })

Deno.test("CORS: the site and localhost are allowed, anything else gets no allow-origin", () => {
  assertEquals(corsFor(req({ origin: "https://rievoree-ukazka.vercel.app" }))["Access-Control-Allow-Origin"], "https://rievoree-ukazka.vercel.app")
  assertEquals(corsFor(req({ origin: "http://localhost:5173" }))["Access-Control-Allow-Origin"], "http://localhost:5173")
  assertEquals(corsFor(req({ origin: "http://127.0.0.1" }))["Access-Control-Allow-Origin"], "http://127.0.0.1")
  assertEquals(corsFor(req({ origin: "https://evil.example" }))["Access-Control-Allow-Origin"], undefined)
  assertEquals(corsFor(req({ origin: "http://localhost.evil.example" }))["Access-Control-Allow-Origin"], undefined)
  assertEquals(corsFor(req({}))["Vary"], "Origin")
})

Deno.test("address: Cloudflare's header wins, then the first forwarded hop, else unknown", () => {
  assertEquals(clientAddress(req({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" })), { ip: "203.0.113.7", source: "cf" })
  assertEquals(clientAddress(req({ "x-forwarded-for": " 198.51.100.1 , 10.0.0.1" })), { ip: "198.51.100.1", source: "forwarded" })
  assertEquals(clientAddress(req({})), { ip: "unknown", source: "none" })
})

Deno.test("address hash: stable, 32 hex characters, never the address itself", async () => {
  const a = await addressHash("203.0.113.7")
  assertEquals(a, await addressHash("203.0.113.7"))
  assert(/^[0-9a-f]{32}$/.test(a))
  assertNotEquals(a, await addressHash("203.0.113.8"))
  assertNotEquals(a, "203.0.113.7")
})
