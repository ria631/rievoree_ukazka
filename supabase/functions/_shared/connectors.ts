// ============================================================================
// Shared helpers for the connector edge functions.
//
//   * Payload → typed staging rows (the shape ingest_connector_rows expects),
//     read by _shared/csv.ts like an upload, with formula cells defused.
//   * HMAC-SHA256 + constant-time compare (webhook signature).
//
// Dependency-free (Web Crypto only) so it runs in the Deno edge runtime.
// ============================================================================
import { parseAmount, parseCsvRows, parseDate, type ParsedRow } from "./csv.ts"

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-signature, x-delivery-id",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
}

export function json(status: number, body: unknown, extraHeaders?: HeadersInit): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", ...(extraHeaders ?? {}) },
  })
}

export function log(component: string, level: "info" | "warn" | "error", msg: string, extra?: unknown) {
  console.log(JSON.stringify({
    ts: new Date().toISOString(), level, component, msg,
    ...(extra ? { extra } : {}),
  }))
}

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ---- Crypto ----------------------------------------------------------------

const enc = new TextEncoder()

async function hmacKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw", enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  )
}

/** Lowercase hex HMAC-SHA256 of `message` under `secret`. */
export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await hmacKey(secret)
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message))
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** Constant-time string compare (avoids leaking length/content via timing). */
export function timingSafeEqual(a: string, b: string): boolean {
  const ab = enc.encode(a)
  const bb = enc.encode(b)
  // Always compare a fixed number of bytes; fold the length difference in.
  let diff = ab.length ^ bb.length
  const n = Math.max(ab.length, bb.length)
  for (let i = 0; i < n; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0)
  }
  return diff === 0
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text))
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("")
}

// ---- Payload → typed rows --------------------------------------------------

/** The row shape ingest_connector_rows stages. */
export type StagingRow = Omit<ParsedRow, "row_num">

/** A system posting files reads dates its own way; ISO and the European styles. */
const WEBHOOK_DATE_FORMATS = ["YYYY-MM-DD", "DD.MM.YYYY", "DD/MM/YYYY", "YYYY/MM/DD"]

/** A leading formula trigger is defused, so a cell can never run in a spreadsheet. */
function sanitizeCell(v: string): string {
  const t = v.trim()
  return /^[=+\-@\t\r]/.test(t) ? "'" + t : t
}

function sanitizeRaw(raw: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) out[k] = sanitizeCell(String(v ?? ""))
  return out
}

/** CSV text → typed rows, read exactly as the upload page reads a file
 *  (_shared/csv.ts). Unreadable values become null and the database flags them. */
export function parseCsv(text: string): StagingRow[] {
  return parseCsvRows(text, { dateFormats: WEBHOOK_DATE_FORMATS, amountMode: "auto" }).rows
    .map(({ row_num: _n, raw, ...r }) => ({ ...r, raw: sanitizeRaw(raw) }))
}

const asText = (v: unknown): string => (v == null ? "" : typeof v === "string" ? v : String(v))

/** Pre-typed JSON rows → the same shape, each value read with the CSV rules
 *  (so "1 234,50" and 2.10.2026 work there too). Anything that is not an
 *  object becomes an empty row, which the database reports as an error. */
export function normalizeJsonRows(rows: unknown[]): StagingRow[] {
  return rows.map((item) => {
    const o = (item && typeof item === "object" && !Array.isArray(item) ? item : {}) as Record<string, unknown>
    const amount = parseAmount(asText(o.amount))
    let debit = parseAmount(asText(o.debit))
    let credit = parseAmount(asText(o.credit))
    if (debit == null && credit == null && amount != null) {
      debit = amount >= 0 ? amount : 0
      credit = amount >= 0 ? 0 : -amount
    }
    const raw: Record<string, string> = {}
    for (const [k, v] of Object.entries(o)) if (k !== "raw") raw[k] = asText(v)
    return {
      account_code: asText(o.account_code).trim() || null,
      txn_date: parseDate(asText(o.txn_date), WEBHOOK_DATE_FORMATS),
      description: asText(o.description).trim() || null,
      debit,
      credit,
      currency: asText(o.currency).trim().toUpperCase().slice(0, 3) || null,
      raw: sanitizeRaw(raw),
    }
  })
}

/** The most common YYYY-MM across rows' dates → the batch period (first of month). */
export function dominantPeriod(rows: StagingRow[]): string | null {
  const counts = new Map<string, number>()
  for (const r of rows) if (r.txn_date) {
    const m = r.txn_date.slice(0, 7)
    counts.set(m, (counts.get(m) ?? 0) + 1)
  }
  let best: string | null = null, bestN = 0
  for (const [m, n] of counts) if (n > bestN) { best = m; bestN = n }
  return best ? `${best}-01` : null
}
