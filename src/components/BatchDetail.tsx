import { useMemo, useState } from "react"
import { X, Check, Scale, Wand2, Info } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { SimpleSelect } from "@/components/ui/select"
import {
  useBatchRows,
  useReprocessBatch,
  useRecheckBatch,
  useLoadPreview,
  useAcceptAccount,
  type StagingRowView,
} from "@/lib/data/useBatches"
import { useEntityRuleset } from "@/lib/data/useRuleset"
import { useEntityAccounts, useUpsertAccounts, type Account } from "@/lib/data/useAccounts"
import { ClassifyAccounts } from "@/components/ClassifyAccounts"
import { LoadingNote, ErrorNote } from "@/components/StateNote"
import { useDemoGuard } from "@/lib/demoReadOnly"
import { eur, plural, summarizeRows } from "@/components/batch/rows"
import { BatchRows } from "@/components/batch/BatchRows"
import { ApprovePanel } from "@/components/batch/ApprovePanel"

/** The batch status in plain words (the raw value stays in the X-ray). */
function plainStatus(status: string): string {
  switch (status) {
    case "loaded":
      return "Done — in the reports"
    case "awaiting_review":
      return "Waiting for your approval"
    case "rejected":
      return "Rejected"
    case "failed":
      return "Failed"
    case "received":
    case "queued":
      return "Waiting"
    default:
      return "Being checked"
  }
}

/**
 * Batch detail — opens when you click a batch. Shows WHY each row will or won't
 * load: validation errors, anomaly (z-score) reasons, and the debit=credit
 * balance check. Makes "Approve" meaningful — you see exactly what gets promoted.
 */
export function BatchDetail({
  batchId,
  entityId,
  fileName,
  period,
  status,
  canApprove,
  approving,
  onApprove,
  onReject,
  rejecting,
  onClose,
}: {
  batchId: string
  entityId: string
  fileName: string
  period: string
  status: string
  canApprove: boolean
  approving: boolean
  /** `replaces`: the loaded upload of the month this file replaces, or null to add. */
  onApprove: (replaces: string | null) => void
  onReject: () => void
  rejecting: boolean
  onClose: () => void
}) {
  const { data: rows, isLoading, error } = useBatchRows(batchId)
  const { data: chart } = useEntityAccounts(entityId || undefined)
  const accountName = useMemo(() => new Map((chart ?? []).map((a) => [a.code, a.name])), [chart])
  const reviewing = canApprove && status === "awaiting_review"
  const preview = useLoadPreview(batchId, reviewing)
  const { data: ruleset } = useEntityRuleset(entityId || undefined)
  const autoApprove = Boolean(ruleset?.rules.auto_approve)
  const summary = useMemo(() => summarizeRows(rows ?? []), [rows])

  return (
    <div data-tour="batch-detail" className="shadow-soft mt-4 rounded-xl border border-border bg-card p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="font-mono text-sm font-semibold">{fileName}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {period.slice(0, 7)} ·{" "}
            <span className="font-semibold text-foreground">{plainStatus(status)}</span>
          </p>
        </div>
        <button
          onClick={onClose}
          aria-label="Close"
          className="rounded-md p-2 text-muted-foreground hover:bg-foreground/[0.05]"
        >
          <X className="size-4" />
        </button>
      </div>

      {isLoading ? (
        <LoadingNote label="loading rows…" />
      ) : error ? (
        <ErrorNote message={error.message} />
      ) : !rows || rows.length === 0 ? (
        <p className="mt-4 font-mono text-xs text-muted-foreground">
          No rows staged for this batch yet (still processing, or it failed before parsing).
        </p>
      ) : (
        <>
          {/* Summary + the checks that make approval mean something */}
          <div data-tour="batch-summary">
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <Stat label="Go into the reports" value={summary.ok} tone="ok" />
              <Stat
                label="Stopped — check these"
                value={summary.flagged}
                tone={summary.flagged ? "flagged" : "muted"}
              />
              <Stat
                label="Errors — fix these"
                value={summary.errors}
                tone={summary.errors ? "error" : "muted"}
              />
            </div>

            <div
              data-live={summary.balanced ? "Debits = credits ✓" : "Debits ≠ credits ✗"}
              className={cn(
                "mt-3 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm",
                summary.balanced
                  ? "border-accent/40 bg-accent/10 text-accent"
                  : "border-destructive/40 bg-destructive/10 text-destructive",
              )}
            >
              <Scale className="size-4" />
              {summary.balanced ? (
                <span>
                  {summary.total} rows · balanced — debits {eur.format(summary.debit)} = credits{" "}
                  {eur.format(summary.credit)}.
                </span>
              ) : (
                <span>
                  {summary.total} rows · unbalanced — debits {eur.format(summary.debit)} vs credits{" "}
                  {eur.format(summary.credit)} (off by {eur.format(Math.abs(summary.debit - summary.credit))}
                  ).
                </span>
              )}
            </div>

            {/* Why nothing (or not everything) was flagged: too little history to compare with. */}
            {summary.valid > 0 && summary.unscored > 0 && (
              <div className="mt-3 flex items-start gap-3 rounded-xl border border-border bg-secondary/40 p-4 text-sm leading-relaxed">
                <Info className="mt-0.5 size-4 flex-none text-accent" />
                <p className="text-muted-foreground">
                  {summary.unscored === summary.valid ? (
                    <>
                      <b className="text-foreground">
                        The unusual-number check couldn't judge this file yet.
                      </b>{" "}
                      It compares each account with at least{" "}
                      <b className="text-foreground">3 earlier months</b> of this company, and this company
                      doesn't have that much history yet. Once three months are in, unusual numbers are
                      stopped automatically.
                    </>
                  ) : (
                    <>
                      <b className="text-foreground">
                        {summary.unscored} of {summary.valid} rows couldn't be judged
                      </b>{" "}
                      — their accounts have fewer than 3 earlier months to compare with. The rest were
                      checked.
                    </>
                  )}{" "}
                  {autoApprove
                    ? "Auto-approval only loads files where every account could be judged, so this one waits for you."
                    : "Every file waits for you to approve it."}
                </p>
              </div>
            )}
          </div>

          <BatchRows rows={rows} summary={summary} accountName={accountName} />

          {/* Review-time column remap — fix mis-mapped source columns (common with
              connector/webhook data whose headers we don't control) and re-run the
              real validation + z-score without re-uploading. */}
          {reviewing && <RemapPanel batchId={batchId} rows={rows} />}

          {/* Review-time account mapping — add the codes this batch uses to the
              entity's chart (auto-classified or by hand), then re-check so they
              resolve. Mirrors the upload-time ClassifyAccounts step. */}
          {reviewing && <AccountMapPanel batchId={batchId} entityId={entityId} rows={rows} />}

          {reviewing && summary.stopped.length > 0 && (
            <StoppedAccounts batchId={batchId} accounts={summary.stopped} accountName={accountName} />
          )}

          {reviewing && (
            <ApprovePanel
              batchId={batchId}
              period={period}
              summary={summary}
              preview={preview.data}
              approving={approving}
              rejecting={rejecting}
              onApprove={onApprove}
              onReject={onReject}
            />
          )}
        </>
      )}
    </div>
  )
}

/** Review-time account mapping: add the batch's account codes that aren't yet in
 *  the entity's chart (auto-classified or by hand), then re-check the batch. */
function AccountMapPanel({
  batchId,
  entityId,
  rows,
}: {
  batchId: string
  entityId: string
  rows: StagingRowView[]
}) {
  const { guard } = useDemoGuard()
  const { data: chart } = useEntityAccounts(entityId || undefined)
  const upsert = useUpsertAccounts(entityId || undefined)
  const recheck = useRecheckBatch()

  // Distinct account codes present on the rows but missing from the chart.
  const unknown = useMemo(() => {
    const have = new Set((chart ?? []).map((a) => a.code))
    const codes = new Set<string>()
    for (const r of rows) if (r.account_code && !have.has(r.account_code)) codes.add(r.account_code)
    return [...codes]
  }, [rows, chart])

  const anyCode = rows.some((r) => r.account_code)

  async function confirm(accounts: Account[]) {
    try {
      await upsert.mutateAsync(accounts)
      await recheck.mutateAsync(batchId)
    } catch {
      /* surfaced below */
    }
  }

  // No account codes yet → the columns still need mapping (do that first).
  if (!anyCode) {
    return (
      <div className="mt-4 rounded-xl border border-border bg-background/40 p-4 font-mono text-[12.5px] text-muted-foreground">
        No account numbers read yet — match the Account column in “Columns read wrong?” above first.
      </div>
    )
  }
  // All codes already in the chart → nothing to map.
  if (!unknown.length) {
    return (
      <div className="mt-4 inline-flex items-center gap-2 rounded-xl border border-accent/30 bg-accent/[0.06] px-4 py-2.5 text-sm font-semibold text-accent">
        <Check className="size-3.5" /> All account numbers are known.
      </div>
    )
  }

  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center gap-2 font-mono text-[12.5px] tracking-widest text-muted-foreground uppercase">
        <Wand2 className="size-3.5 text-accent" /> Map accounts — {unknown.length} new code
        {unknown.length === 1 ? "" : "s"} not in the chart
      </div>
      <ClassifyAccounts
        codes={unknown}
        busy={upsert.isPending || recheck.isPending}
        onConfirm={guard(confirm)}
        onCancel={() => {
          /* nothing to cancel — panel just reflects current state */
        }}
      />
      {(upsert.isError || recheck.isError) && (
        <p role="alert" className="mt-2 font-mono text-[12.5px] text-destructive">
          {((upsert.error || recheck.error) as Error)?.message}
        </p>
      )}
      {recheck.isSuccess && (
        <p className="mt-2 font-mono text-[12.5px] text-accent">
          ✓ Accounts added &amp; re-checked — see updated rows above.
        </p>
      )}
    </div>
  )
}

// Sentinel for "no column" — Radix Select items can't have an empty value.
const NONE = "__none__"

// The fields we can map a source column onto. txn_date + account_code are the
// ones that, missing, error every row — so they lead.
const REMAP_FIELDS: { key: string; label: string; aliases: string[] }[] = [
  {
    key: "account_code",
    label: "Account code",
    aliases: ["account code", "account_code", "account", "code", "acct"],
  },
  { key: "txn_date", label: "Date", aliases: ["txn date", "txn_date", "date", "posting date", "datum"] },
  { key: "debit", label: "Debit", aliases: ["debit", "dr", "md"] },
  { key: "credit", label: "Credit", aliases: ["credit", "cr", "dal"] },
  { key: "currency", label: "Currency", aliases: ["currency", "ccy", "mena"] },
  { key: "description", label: "Description", aliases: ["description", "desc", "memo", "popis"] },
]

function parseNumLoose(v: string): number | null {
  const t = v
    .trim()
    .replace(/\s/g, "")
    .replace(/,(?=\d{3}\b)/g, "")
  if (!t) return null
  const cleaned = t.includes(",") && !t.includes(".") ? t.replace(",", ".") : t
  return /^-?\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : null
}

function parseDateLoose(v: string): string | null {
  const t = v.trim()
  if (!t) return null
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`
  m = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/) // dd.mm.yyyy or dd/mm/yyyy
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`
  m = t.match(/^(\d{4})[./](\d{1,2})[./](\d{1,2})$/)
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`
  return null
}

/** Map source columns (from each row's `raw`) onto the canonical fields and
 *  re-stage via process_uploaded_rows — the same server path a CSV upload uses. */
function RemapPanel({ batchId, rows }: { batchId: string; rows: StagingRowView[] }) {
  const { guard } = useDemoGuard()
  const reprocess = useReprocessBatch()

  // All source columns present across the batch's raw rows.
  const columns = useMemo(() => {
    const set = new Set<string>()
    for (const r of rows) if (r.raw) for (const k of Object.keys(r.raw)) set.add(k)
    return [...set]
  }, [rows])

  // Initial guess: match each field's aliases against the available columns.
  const initial = useMemo(() => {
    const map: Record<string, string> = {}
    for (const f of REMAP_FIELDS) {
      const hit = columns.find((c) => f.aliases.includes(c.trim().toLowerCase()))
      if (hit) map[f.key] = hit
    }
    return map
  }, [columns])

  const [map, setMap] = useState<Record<string, string>>(initial)
  const sample = rows.find((r) => r.raw)?.raw ?? {}

  if (!columns.length) return null

  function apply() {
    const built = rows.map((r) => {
      const raw = (r.raw ?? {}) as Record<string, unknown>
      const pick = (key: string) => {
        const col = map[key]
        return col && col !== NONE ? String(raw[col] ?? "") : ""
      }
      return {
        account_code: pick("account_code").trim() || null,
        txn_date: parseDateLoose(pick("txn_date")),
        description: pick("description").trim() || null,
        debit: parseNumLoose(pick("debit")),
        credit: parseNumLoose(pick("credit")),
        currency: pick("currency").trim().toUpperCase() || null,
        raw,
      }
    })
    reprocess.mutate({ batchId, rows: built })
  }

  // Radix Select forbids an empty-string item value, so "none" uses a sentinel.
  const options = [{ value: NONE, label: "— none —" }, ...columns.map((c) => ({ value: c, label: c }))]

  return (
    <details className="mt-4 rounded-xl border border-border bg-background/40 p-4 open:bg-background/60">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-muted-foreground  select-none">
        <Wand2 className="size-3.5 text-accent" /> Columns read wrong?
        <span className="text-muted-foreground">match them again and re-check</span>
      </summary>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        Pick which source column feeds each field, then re-run validation — no re-upload.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {REMAP_FIELDS.map((f) => (
          <label key={f.key} className="flex flex-col gap-1.5">
            <span className="font-mono text-[11.5px] tracking-widest text-muted-foreground uppercase">
              {f.label}
            </span>
            <SimpleSelect
              size="sm"
              className="w-full"
              aria-label={f.label}
              value={map[f.key] ?? NONE}
              onValueChange={(v) => setMap((m) => ({ ...m, [f.key]: v }))}
              options={options}
            />
            {map[f.key] && map[f.key] !== NONE && (
              <span className="truncate font-mono text-[11.5px] text-muted-foreground">
                e.g. {String((sample as Record<string, unknown>)[map[f.key]] ?? "—")}
              </span>
            )}
          </label>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button size="sm" className="font-mono" disabled={reprocess.isPending} onClick={guard(apply)}>
          {reprocess.isPending ? "Re-checking…" : "Apply mapping & re-check"}
        </Button>
        {reprocess.isError && (
          <span className="font-mono text-[12.5px] text-destructive">
            {(reprocess.error as Error).message}
          </span>
        )}
        {reprocess.isSuccess && (
          <span className="font-mono text-[12.5px] text-accent">✓ Re-checked — see updated rows above.</span>
        )}
      </div>
    </details>
  )
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone: "ok" | "flagged" | "error" | "muted"
}) {
  const toneClass = {
    ok: "text-accent",
    flagged: "text-gold",
    error: "text-destructive",
    muted: "text-muted-foreground",
  }[tone]
  return (
    <div
      data-live={`${label}: ${value}`}
      className="rounded-xl border border-border bg-background/40 px-4 py-3.5"
    >
      <div className={cn("font-display text-4xl leading-none font-extrabold tabular-nums", toneClass)}>
        {value}
      </div>
      <div className="mt-1.5 text-sm font-semibold text-foreground">{label}</div>
      <div className="text-[13px] text-muted-foreground">{value === 1 ? "row" : "rows"}</div>
    </div>
  )
}

/** Stopped accounts, one line each, with the reviewer's way out: accept it. */
function StoppedAccounts({
  batchId,
  accounts,
  accountName,
}: {
  batchId: string
  accounts: [string, { rows: number; net: number }][]
  accountName: Map<string, string>
}) {
  const { guard } = useDemoGuard()
  const accept = useAcceptAccount()
  return (
    <div data-tour="stopped-accounts" className="mt-4 rounded-xl border border-gold/40 bg-gold/[0.06] p-4">
      <p className="text-sm leading-relaxed text-foreground">
        <b>
          {accounts.length === 1 ? "One account is stopped." : `${accounts.length} accounts are stopped.`}
        </b>{" "}
        <span className="text-muted-foreground">
          Check the reason in the rows above. If the number is right, accept it and it goes in with the rest.
          If it isn't, reject the file and upload a corrected one.
        </span>
      </p>
      <ul className="mt-3 space-y-2">
        {accounts.map(([code, a]) => (
          <li
            key={code}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card px-3 py-2"
          >
            <span className="text-sm">
              <span className="font-mono font-semibold tabular-nums">{code}</span>
              {accountName.get(code) && (
                <span className="text-muted-foreground"> {accountName.get(code)}</span>
              )}
              <span className="text-muted-foreground">
                {" "}
                · {plural(a.rows, "row")} · {eur.format(Math.abs(a.net))}
              </span>
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={accept.isPending}
              onClick={guard(() => accept.mutate({ batchId, accountCode: code }))}
              className="font-semibold"
            >
              {accept.isPending && accept.variables?.accountCode === code
                ? "Accepting…"
                : "Accept — the number is right"}
            </Button>
          </li>
        ))}
      </ul>
      {accept.error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {accept.error.message}
        </p>
      )}
    </div>
  )
}
