/**
 * X-ray event model — the contract between instrumentation (collector,
 * instrumented fetch) and the panel UI. `meta` holds per-call detail (the
 * request path today) without changing this shape.
 */
export type XRayEventKind = "rest" | "rpc" | "auth" | "storage" | "functions"

export interface XRayEvent {
  id: string
  kind: XRayEventKind
  /** Human target: table name, rpc name, auth action… */
  target: string
  method: string
  /** The app route the call was made from (the Calls tab filters on it). */
  page: string
  startedAt: number
  durationMs: number
  /** HTTP status, or -1 for network failure */
  status: number
  meta?: Record<string, unknown>
}
