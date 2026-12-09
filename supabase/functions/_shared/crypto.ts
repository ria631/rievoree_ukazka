// ============================================================================
// Hashing and signature checks for the edge functions (Web Crypto only).
// ============================================================================

const enc = new TextEncoder()

const hex = (buf: ArrayBuffer) =>
  Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("")

/** Lowercase hex HMAC-SHA256 of `message` under `secret`. */
export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  )
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(message)))
}

/** Constant-time string compare (avoids leaking length/content via timing). */
export function timingSafeEqual(a: string, b: string): boolean {
  const ab = enc.encode(a)
  const bb = enc.encode(b)
  // Always compare a fixed number of bytes; fold the length difference in.
  let diff = ab.length ^ bb.length
  const n = Math.max(ab.length, bb.length)
  for (let i = 0; i < n; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0)
  return diff === 0
}

/** Lowercase hex SHA-256 of a text or of raw bytes. */
export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? enc.encode(data) : data
  return hex(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>))
}
