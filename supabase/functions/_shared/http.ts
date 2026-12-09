// ============================================================================
// HTTP helpers shared by the edge functions: CORS headers, JSON responses,
// one structured log line per event (read in the function logs) and the
// uuid check for ids taken from a request.
// ============================================================================

export type HeaderMap = Record<string, string>

/** Browser callers authenticate with a JWT, never cookies, so a wildcard origin is safe. */
export const CORS: HeaderMap = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-HeaderMap": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

export function json(status: number, body: unknown, headers: HeaderMap = CORS): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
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
