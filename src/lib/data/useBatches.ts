import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { supabase, asJson, fromJson } from "@/lib/supabase"
import { assertNotDemo } from "@/lib/demoReadOnly"
import { useAuth } from "@/lib/auth/useAuth"

export interface Batch {
  id: string
  entity_id: string
  file_name: string
  source: string
  period: string
  status: string
  stats: Record<string, unknown>
  error_summary: string | null
  created_at: string
}

const BUCKET = "ingest"

/** Statuses the worker or the approve flow will move on by themselves. */
const IN_FLIGHT = new Set(["received", "queued", "validating", "transforming", "approved", "loading"])

/** Poll every 2 s while a recent batch is still moving; a batch waiting for a
 *  person, or one stuck for over 10 minutes, doesn't keep the page polling. */
export function batchPollInterval(
  batches: Pick<Batch, "status" | "created_at">[] | undefined,
  now = Date.now(),
): number | false {
  return (batches ?? []).some(
    (b) => IN_FLIGHT.has(b.status) && now - new Date(b.created_at).getTime() < 10 * 60_000,
  )
    ? 2000
    : false
}

/**
 * The caller's ingest batches (RLS: manager+ of the entity). Polls while a batch
 * is in flight, so it can be watched moving queued → processing →
 * awaiting_review → loaded as the worker and approve flow act on it. An upload
 * invalidates the list, which starts the polling.
 */
export function useBatches() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ["ingest_batches", user?.id ?? "anon"],
    enabled: Boolean(user),
    refetchInterval: (query) => batchPollInterval(query.state.data),
    queryFn: async (): Promise<Batch[]> => {
      const { data, error } = await supabase
        .from("ingest_batches")
        .select("id,entity_id,file_name,source,period,status,stats,error_summary,created_at")
        .order("created_at", { ascending: false })
      if (error) throw error
      return (data ?? []) as Batch[]
    },
  })
}

/**
 * The hybrid upload flow, all through the one supabase factory (→ seam):
 *   1) ingest-submit `create`  → signed upload URL (server owns the path)
 *   2) Storage uploadToSignedUrl → the file bytes go straight to Storage
 *   3) ingest-submit `finalize` → server hashes + calls submit_batch (the gate)
 *   4) process_uploaded_rows     → stage the client-parsed rows + run the real
 *      transform/z-score so the batch reaches awaiting_review with no worker.
 *      (The page reads CSV and Excel in the browser and always passes `rows`.)
 */
export function useUploadBatch() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (args: {
      entityId: string
      period: string
      file: File
      rows?: unknown[] | null
    }): Promise<UploadResult> => {
      await assertNotDemo()
      const fileName = args.file.name

      const created = await supabase.functions.invoke("ingest-submit", {
        body: { action: "create", entity_id: args.entityId, file_name: fileName },
      })
      if (created.error) throw new Error(await humanize(created.error))
      const { object_key, storage_path, token } = created.data as {
        object_key: string
        storage_path: string
        token: string
      }

      const up = await supabase.storage.from(BUCKET).uploadToSignedUrl(object_key, token, args.file)
      if (up.error) throw new Error(up.error.message)

      const finalized = await supabase.functions.invoke("ingest-submit", {
        body: {
          action: "finalize",
          entity_id: args.entityId,
          storage_path,
          file_name: fileName,
          period: args.period,
        },
      })
      if (finalized.error) {
        // A 409 "duplicate" is a non-2xx, so it lands here — but it's not a crash.
        // Read the body and surface it as a normal duplicate result.
        const body = await readBody(finalized.error)
        if (body?.status === "duplicate") {
          return {
            status: "duplicate",
            batch_id: body.batch_id as string | undefined,
            existing: await describeBatch(body.batch_id),
          }
        }
        throw new Error(body?.error ? String(body.error) : await humanize(finalized.error))
      }
      const result = finalized.data as UploadResult
      if (result?.status === "duplicate") return { ...result, existing: await describeBatch(result.batch_id) }

      // Stage + validate + z-score the parsed rows right away (no worker needed).
      // One retry; if the rows still can't be stored, the batch is withdrawn so
      // it doesn't sit in "Waiting" and block the same file.
      if (result?.batch_id && args.rows && args.rows.length) {
        let failure: string | null = null
        for (let attempt = 0; attempt < 2; attempt++) {
          const { error } = await supabase.rpc("process_uploaded_rows", {
            p_batch_id: result.batch_id,
            p_rows: asJson(args.rows),
          })
          failure = error ? error.message : null
          if (!failure) break
        }
        if (failure) {
          await supabase.rpc("reject_batch", { p_batch_id: result.batch_id })
          throw new Error(
            `The rows could not be stored (${failure}). Nothing was kept — upload the file again.`,
          )
        }
      }
      return result
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ingest_batches"] })
    },
  })
}

export interface UploadResult {
  status?: string
  batch_id?: string
  /** For a duplicate: the earlier upload of the same file. */
  existing?: { file_name: string; status: string; created_at: string } | null
}

async function describeBatch(id: unknown): Promise<UploadResult["existing"]> {
  if (typeof id !== "string") return null
  const { data } = await supabase
    .from("ingest_batches")
    .select("file_name,status,created_at")
    .eq("id", id)
    .maybeSingle()
  return (data as UploadResult["existing"]) ?? null
}

/** What Approve will do: totals, what blocks it, and which upload it replaces. */
export interface LoadPreview {
  rows: number
  errors: number
  stopped: number
  debit: number
  credit: number
  balanced: boolean
  replaces: { batch_id: string; file_name: string; rows: number }[]
  replaced_rows: number
  /** Manual upload: the month's loaded uploads a reviewer may choose to replace. */
  candidates: { batch_id: string; file_name: string; rows: number; loaded_at: string }[]
}

export function useLoadPreview(batchId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["batch_load_preview", batchId ?? "none"],
    enabled: Boolean(batchId) && enabled,
    queryFn: async (): Promise<LoadPreview | null> => {
      if (!batchId) return null
      const { data, error } = await supabase.rpc("batch_load_preview", { p_batch_id: batchId })
      if (error) throw new Error(error.message)
      return fromJson<LoadPreview>(data)
    },
  })
}

/** The reviewer accepts a stopped account: its rows load with the rest. */
export function useAcceptAccount() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { batchId: string; accountCode: string }) => {
      await assertNotDemo()
      const { error } = await supabase.rpc("accept_flagged_account", {
        p_batch_id: v.batchId,
        p_account_code: v.accountCode,
      })
      if (error) throw new Error(error.message)
    },
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ["batch_rows", v.batchId] })
      void qc.invalidateQueries({ queryKey: ["batch_load_preview", v.batchId] })
    },
  })
}

/**
 * approve_batch RPC — manager/admin only. The SECURITY DEFINER coalesce gate is
 * the authoritative barrier; the UI also hides the button from viewers. On
 * success the report MV will refresh (pg_cron), so we invalidate report queries.
 */
export function useApproveBatch() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { batchId: string; replaces?: string | null }) => {
      await assertNotDemo()
      const { data, error } = await supabase.rpc(
        "approve_batch",
        v.replaces ? { p_batch_id: v.batchId, p_replaces: v.replaces } : { p_batch_id: v.batchId },
      )
      if (error) throw new Error(error.message)
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ingest_batches"] })
      void qc.invalidateQueries({ queryKey: ["report_account_monthly"] })
    },
  })
}

/** Read the JSON body of a FunctionsHttpError's Response (the edge fn's payload),
 *  e.g. { status: "duplicate", batch_id } or { error: "..." }. */
async function readBody(error: unknown): Promise<Record<string, unknown> | null> {
  const ctx = (error as { context?: Response })?.context
  if (ctx && typeof ctx.json === "function") {
    try {
      return await ctx.json()
    } catch {
      /* not JSON */
    }
  }
  return null
}

/** Human message from a FunctionsHttpError, preferring the server's JSON `error`. */
async function humanize(error: unknown): Promise<string> {
  const body = await readBody(error)
  if (body?.error) return String(body.error)
  return error instanceof Error ? error.message : "upload failed"
}

// ---- Batch detail: the staging rows behind a batch (why it did/didn't pass) ---
export interface StagingRowView {
  id: number
  row_num: number
  account_code: string | null
  txn_date: string | null
  description: string | null
  debit: number | null
  credit: number | null
  currency: string | null
  validation_errors: { field: string; error: string }[] | null
  is_anomaly: boolean
  anomaly_reason: string | null
  z_score: number | null
  /** Set when a reviewer accepted the row's stopped account (or approved the batch). */
  reviewed_by: string | null
  /** Original row as received (keyed by source column) — drives review-time remap. */
  raw: Record<string, unknown> | null
}

/** Rows of one batch (RLS: manager/admin of the entity can read journal_staging). */
export function useBatchRows(batchId: string | null) {
  return useQuery({
    queryKey: ["batch_rows", batchId ?? "none"],
    enabled: Boolean(batchId),
    queryFn: async (): Promise<StagingRowView[]> => {
      if (!batchId) return []
      const { data, error } = await supabase
        .from("journal_staging")
        .select(
          "id,row_num,account_code,txn_date,description,debit,credit,currency,validation_errors,is_anomaly,anomaly_reason,z_score,reviewed_by,raw",
        )
        .eq("batch_id", batchId)
        .order("row_num")
      if (error) throw error
      return (data ?? []) as StagingRowView[]
    },
  })
}

/** Re-stage a batch's rows with a corrected column mapping, then re-run the real
 *  transform + z-score (process_uploaded_rows). Used by the review-time remap. */
export function useReprocessBatch() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { batchId: string; rows: unknown[] }) => {
      await assertNotDemo()
      const { error } = await supabase.rpc("process_uploaded_rows", {
        p_batch_id: v.batchId,
        p_rows: asJson(v.rows),
      })
      if (error) throw new Error(error.message)
    },
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ["batch_rows", v.batchId] })
      void qc.invalidateQueries({ queryKey: ["batch_load_preview", v.batchId] })
      void qc.invalidateQueries({ queryKey: ["ingest_batches"] })
    },
  })
}

/** Re-run transform + z-score on a batch's existing staging rows (no re-stage).
 *  Used after adding the missing accounts to the chart during review. */
export function useRecheckBatch() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (batchId: string) => {
      await assertNotDemo()
      const { error } = await supabase.rpc("recheck_batch", { p_batch_id: batchId })
      if (error) throw new Error(error.message)
    },
    onSuccess: (_d, batchId) => {
      void qc.invalidateQueries({ queryKey: ["batch_rows", batchId] })
      void qc.invalidateQueries({ queryKey: ["batch_load_preview", batchId] })
      void qc.invalidateQueries({ queryKey: ["ingest_batches"] })
    },
  })
}

/** Reject a batch (manager/admin) — frees its file hash so it can be re-sent. */
export function useRejectBatch() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (batchId: string) => {
      await assertNotDemo()
      const { error } = await supabase.rpc("reject_batch", { p_batch_id: batchId })
      if (error) throw new Error(error.message)
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ingest_batches"] })
    },
  })
}
