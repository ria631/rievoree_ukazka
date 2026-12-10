// ============================================================================
// Edge function: notify-review
//
// Review notice: logs "batch X awaiting review, N anomalies" and emits the
// pipeline_events row `review_notified`. Called by the database, never a
// browser: when detect_anomalies stamps a batch as review-ready, the
// private.notify_review() trigger POSTs here through pg_net. The trigger has
// already emitted review_notify_requested, so the X-ray timeline reads
// request → delivered (as refresh_enqueued → mv_refreshed does).
//
// Auth: verify_jwt is on (see config.toml), exactly like ingest-submit. The
// platform rejects anything without a valid project JWT before this code runs;
// pg_net sends the service_role JWT as the bearer, which passes. We then use a
// service-role client purely to insert the event (service_role is an intended
// writer of pipeline_events — see 20260610000004_pipeline_events_and_refresh_queue).
// ============================================================================
import { createClient } from "jsr:@supabase/supabase-js@2"
import { timingSafeEqual } from "../_shared/crypto.ts"
import { CORS, json, log, UUID_RE } from "../_shared/http.ts"

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!

const COMPONENT = "notify-review"

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS })
  if (req.method !== "POST") return json(405, { error: "method not allowed" })

  // Only the database (pg_net, bearing the service-role key) may call this.
  // verify_jwt only proves the token is a VALID project JWT, and the public
  // anon key is one too, so without this check anyone could forge
  // pipeline_events here. The compare is constant-time.
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "")
  if (!bearer || !timingSafeEqual(bearer, SERVICE_ROLE_KEY)) {
    return json(401, { error: "service role required" })
  }

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== "object") {
    return json(400, { error: "invalid json body" })
  }
  const {
    batch_id: batchId,
    entity_id: entityId,
    period,
    status,
    flagged_accounts: flaggedRaw,
    rows_total: rowsTotal,
    rows_invalid: rowsInvalid,
  } = body as Record<string, unknown>

  if (typeof batchId !== "string" || !UUID_RE.test(batchId)) {
    return json(400, { error: "batch_id must be a uuid" })
  }
  if (typeof entityId !== "string" || !UUID_RE.test(entityId)) {
    return json(400, { error: "entity_id must be a uuid" })
  }
  const flagged = typeof flaggedRaw === "number" ? flaggedRaw : 0

  // The notice itself: one structured log line, readable in the function logs.
  log(COMPONENT, "info", `batch ${batchId} awaiting review, ${flagged} anomalies`, {
    batchId, entityId, period, status,
    flaggedAccounts: flagged, rowsTotal, rowsInvalid,
  })

  // Emit review_notified so the X-ray panel shows the round-trip completed.
  // service_role bypasses RLS and is an intended writer of pipeline_events
  // (20260610000004_pipeline_events_and_refresh_queue). entity_id is NOT NULL — carried straight from the payload.
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await admin.from("pipeline_events").insert({
    entity_id: entityId,
    batch_id: batchId,
    stage: "review_notified",
    detail: {
      flagged_accounts: flagged,
      channel: "stub-log", // real channel (slack/email) later
      delivered_via: "pg_net",
    },
  })
  if (error) {
    // Don't 500 the caller into a pg_net retry loop over a logging-side failure;
    // the notification itself (the log above) already happened. Surface it.
    log(COMPONENT, "error", "could not emit review_notified", {
      batchId, entityId, error: error.message,
    })
    return json(200, { status: "notified", event_emitted: false })
  }

  return json(200, { status: "notified", event_emitted: true })
})
