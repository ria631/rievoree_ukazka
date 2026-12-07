import { useMemo, useState } from "react"
import { X, Check, AlertTriangle, Ban, Scale, Wand2, Info } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { SimpleSelect } from "@/components/ui/select"
import { useBatchRows, useReprocessBatch, useRecheckBatch, type StagingRowView } from "@/lib/data/useBatches"
import { useEntityAccounts, useUpsertAccounts, type Account } from "@/lib/data/useAccounts"
import { ClassifyAccounts } from "@/components/ClassifyAccounts"
import { LoadingNote, ErrorNote } from "@/components/StateNote"
import { explainAnomaly } from "@/lib/data/anomaly"
import { useDemoGuard } from "@/lib/demoReadOnly"

const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 })

type RowState = "ok" | "flagged" | "error"
function rowState(r: StagingRowView): RowState {
  if (r.validation_errors && r.validation_errors.length) return "error"
  if (r.is_anomaly) return "flagged"
  return "ok"
}

/** The batch status in plain words (the raw value stays in the X-ray). */
function plainStatus(status: string): string {
  switch (status) {
    case "loaded": return "Done — in the reports"
    case "awaiting_review": return "Waiting for your approval"
    case "rejected": return "Rejected"
    case "failed": return "Failed"
    case "received": case "queued": return "Waiting"
    default: return "Being checked"
  }
}

/**
 * Batch detail — opens when you click a batch. Shows WHY each row will or won't
 * load: validation errors, anomaly (z-score) reasons, and the debit=credit
 * balance check. Makes "Approve" meaningful — you see exactly what gets promoted.
 */
export function BatchDetail({
  batchId, entityId, fileName, period, status, canApprove, approving, onApprove, onReject, rejecting, onClose,
}: {
  batchId: string
  entityId: string
  fileName: string
  period: string
  status: string
  canApprove: boolean
  approving: boolean
  onApprove: () => void
  onReject: () => void
  rejecting: boolean
  onClose: () => void
}) {
  const { data: rows, isLoading, error } = useBatchRows(batchId)
  const { data: chart } = useEntityAccounts(entityId || undefined)
  const accountName = useMemo(() => new Map((chart ?? []).map((a) => [a.code, a.name])), [chart])
  const [filter, setFilter] = useState<"auto" | RowState | "all">("auto")

  const summary = useMemo(() => {
    const rs = rows ?? []
    let debit = 0, credit = 0, ok = 0, flagged = 0, errors = 0
    for (const r of rs) {
      debit += Number(r.debit ?? 0)
      credit += Number(r.credit ?? 0)
      const s = rowState(r)
      if (s === "ok") ok++; else if (s === "flagged") flagged++; else errors++
    }
    // Rows the unusual-number check could score: it needs enough earlier months
    // of the same account (min_history_periods, 3 by default) to judge.
    const valid = rs.filter((r) => !(r.validation_errors && r.validation_errors.length))
    const scored = valid.filter((r) => r.z_score !== null || r.is_anomaly).length
    return {
      total: rs.length, debit, credit, ok, flagged, errors, balanced: Math.abs(debit - credit) < 0.01,
      unscored: valid.length - scored, valid: valid.length,
    }
  }, [rows])

  return (
    <div data-tour="batch-detail" className="mt-4 rounded-xl border border-border bg-card p-6 shadow-soft">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="font-mono text-sm font-semibold">{fileName}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {period.slice(0, 7)} · <span className="font-semibold text-foreground">{plainStatus(status)}</span>
          </p>
        </div>
        <button onClick={onClose} aria-label="Close" className="rounded-md p-2 text-muted-foreground hover:bg-foreground/[0.05]">
          <X className="size-4" />
        </button>
      </div>

      {isLoading ? (
        <LoadingNote label="loading rows…" />
      ) : error ? (
        <ErrorNote message={error.message} />
      ) : (rows?.length ?? 0) === 0 ? (
        <p className="mt-4 font-mono text-xs text-muted-foreground">
          No rows staged for this batch yet (still processing, or it failed before parsing).
        </p>
      ) : (
        <>
          {/* Summary + the checks that make approval mean something */}
          <div data-tour="batch-summary">
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <Stat label="Go into the reports" value={summary.ok} tone="ok" />
            <Stat label="Stopped — check these" value={summary.flagged} tone={summary.flagged ? "flagged" : "muted"} />
            <Stat label="Errors — left out" value={summary.errors} tone={summary.errors ? "error" : "muted"} />
          </div>

          <div data-live={summary.balanced ? "Debits = credits ✓" : "Debits ≠ credits ✗"} className={cn(
            "mt-3 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm",
            summary.balanced ? "border-accent/40 bg-accent/10 text-accent" : "border-destructive/40 bg-destructive/10 text-destructive",
          )}>
            <Scale className="size-4" />
            {summary.balanced ? (
              <span>{summary.total} rows · balanced — debits {eur.format(summary.debit)} = credits {eur.format(summary.credit)}.</span>
            ) : (
              <span>{summary.total} rows · unbalanced — debits {eur.format(summary.debit)} vs credits {eur.format(summary.credit)} (off by {eur.format(Math.abs(summary.debit - summary.credit))}).</span>
            )}
          </div>

          {/* Why nothing (or not everything) was flagged: too little history to compare with. */}
          {summary.valid > 0 && summary.unscored > 0 && (
            <div className="mt-3 flex items-start gap-3 rounded-xl border border-border bg-secondary/40 p-4 text-sm leading-relaxed">
              <Info className="mt-0.5 size-4 flex-none text-accent" />
              <p className="text-muted-foreground">
                {summary.unscored === summary.valid ? (
                  <><b className="text-foreground">The unusual-number check couldn't judge this file yet.</b>{" "}
                    It compares each account with at least <b className="text-foreground">3 earlier months</b> of this
                    company, and this company doesn't have that much history yet. Once three months are in, unusual
                    numbers are stopped automatically.</>
                ) : (
                  <><b className="text-foreground">{summary.unscored} of {summary.valid} rows couldn't be judged</b> —
                    their accounts have fewer than 3 earlier months to compare with. The rest were checked.</>
                )}
                {" "}Every upload still waits for your approval.
              </p>
            </div>
          )}
          </div>

          {/* Per-row detail — the stopped rows first, so the reviewer sees what needs a look */}
          {(() => {
            const active = filter === "auto" ? (summary.flagged ? "flagged" : summary.errors ? "error" : "all") : filter
            const picked = active === "all" ? rows! : rows!.filter((r) => rowState(r) === active)
            // The check judges an account's total for the month, not one row — so in the
            // stopped view an account's rows sit together and the reason is said once.
            const shown = active === "flagged"
              ? [...picked].sort((a, b) => (a.account_code ?? "").localeCompare(b.account_code ?? "", undefined, { numeric: true }) || a.row_num - b.row_num)
              : picked
            const tabs: { key: "all" | RowState; label: string; n: number }[] = [
              { key: "flagged", label: "Stopped", n: summary.flagged },
              { key: "error", label: "Errors", n: summary.errors },
              { key: "ok", label: "Go in", n: summary.ok },
              { key: "all", label: "All rows", n: summary.total },
            ]
            return (
              <>
                <div role="tablist" aria-label="Show rows" className="mt-5 flex flex-wrap gap-2">
                  {tabs.map((t) => (
                    <button key={t.key} type="button" role="tab" aria-selected={active === t.key} onClick={() => setFilter(t.key)}
                      disabled={t.n === 0 && t.key !== "all"}
                      className={cn("inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40",
                        active === t.key ? "border-accent bg-accent text-accent-foreground" : "border-border text-foreground hover:border-accent/60")}>
                      {t.label}
                      <span className={cn("rounded-full px-1.5 text-[12px] tabular-nums", active === t.key ? "bg-accent-foreground/15" : "bg-secondary")}>{t.n}</span>
                    </button>
                  ))}
                </div>
                <div data-tour="batch-rows" className="mt-3 max-h-[52vh] overflow-auto rounded-xl border border-border">
                  <table className="w-full border-collapse text-sm">
                    <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]">
                      <tr className="text-left text-[13px] font-semibold text-muted-foreground">
                        <th className="px-4 py-2.5">Account</th>
                        <th className="px-4 py-2.5">Description</th>
                        <th className="px-4 py-2.5">Date</th>
                        <th className="px-4 py-2.5 text-right">Debit</th>
                        <th className="px-4 py-2.5 text-right">Credit</th>
                        <th className="px-4 py-2.5">Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((r, i) => {
                        const st = rowState(r)
                        const sameAccount = st === "flagged" && i > 0 && rowState(shown[i - 1]) === "flagged" && shown[i - 1].account_code === r.account_code
                        return (
                          <tr key={r.id} title={`Row ${r.row_num} of the file`}
                            className={cn("border-t border-border align-top",
                              st === "flagged" && "bg-gold/[0.06] shadow-[inset_3px_0_0_var(--gold)]",
                              st === "error" && "bg-destructive/[0.06] shadow-[inset_3px_0_0_var(--destructive)]")}>
                            <td className="px-4 py-2.5">
                              <span className="font-mono tabular-nums text-foreground">{r.account_code ?? "—"}</span>
                              {r.account_code && accountName.get(r.account_code) && (
                                <span className="block text-[13px] text-muted-foreground">{accountName.get(r.account_code)}</span>
                              )}
                            </td>
                            <td className="max-w-[260px] truncate px-4 py-2.5 text-muted-foreground" title={r.description ?? undefined}>{r.description || "—"}</td>
                            <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums">{r.txn_date ?? "—"}</td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">{r.debit ? eur.format(Number(r.debit)) : "·"}</td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">{r.credit ? eur.format(Number(r.credit)) : "·"}</td>
                            <td className="px-4 py-2.5">
                              {sameAccount
                                ? <span className="text-[13px] text-muted-foreground">↑ same account — see above</span>
                                : <RowStatus state={st} row={r} account={r.account_code ? `${r.account_code}${accountName.get(r.account_code) ? ` ${accountName.get(r.account_code)}` : ""}` : null} />}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )
          })()}

          {/* Review-time column remap — fix mis-mapped source columns (common with
              connector/webhook data whose headers we don't control) and re-run the
              real validation + z-score without re-uploading. */}
          {canApprove && status === "awaiting_review" && <RemapPanel batchId={batchId} rows={rows!} />}

          {/* Review-time account mapping — add the codes this batch uses to the
              entity's chart (auto-classified or by hand), then re-check so they
              resolve. Mirrors the upload-time ClassifyAccounts step. */}
          {canApprove && status === "awaiting_review" && (
            <AccountMapPanel batchId={batchId} entityId={entityId} rows={rows!} />
          )}

          {canApprove && status === "awaiting_review" && (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button onClick={onApprove} disabled={approving || rejecting} size="lg" className="font-semibold">
                {approving ? "Approving…" : `Approve — add ${summary.ok} row${summary.ok === 1 ? "" : "s"} to the reports`}
              </Button>
              <Button variant="outline" size="lg" onClick={onReject} disabled={approving || rejecting}
                className="font-semibold text-destructive hover:bg-destructive/10">
                {rejecting ? "Rejecting…" : "Reject"}
              </Button>
              <span className="text-sm text-muted-foreground">
                {summary.flagged + summary.errors > 0
                  ? <>The {summary.flagged + summary.errors} stopped or wrong rows stay out — only the {summary.ok} good rows go into the reports.</>
                  : <>All {summary.ok} rows go into the reports.</>}
              </span>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** Review-time account mapping: add the batch's account codes that aren't yet in
 *  the entity's chart (auto-classified or by hand), then re-check the batch. */
function AccountMapPanel({ batchId, entityId, rows }: { batchId: string; entityId: string; rows: StagingRowView[] }) {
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
    } catch { /* surfaced below */ }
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
      <div className="mb-2 flex items-center gap-2 font-mono text-[12.5px] uppercase tracking-widest text-muted-foreground">
        <Wand2 className="size-3.5 text-accent" /> Map accounts — {unknown.length} new code{unknown.length === 1 ? "" : "s"} not in the chart
      </div>
      <ClassifyAccounts
        codes={unknown}
        busy={upsert.isPending || recheck.isPending}
        onConfirm={guard(confirm)}
        onCancel={() => { /* nothing to cancel — panel just reflects current state */ }}
      />
      {(upsert.isError || recheck.isError) && (
        <p role="alert" className="mt-2 font-mono text-[12.5px] text-destructive">
          {((upsert.error || recheck.error) as Error)?.message}
        </p>
      )}
      {recheck.isSuccess && (
        <p className="mt-2 font-mono text-[12.5px] text-accent">✓ Accounts added &amp; re-checked — see updated rows above.</p>
      )}
    </div>
  )
}

// Sentinel for "no column" — Radix Select items can't have an empty value.
const NONE = "__none__"

// The fields we can map a source column onto. txn_date + account_code are the
// ones that, missing, error every row — so they lead.
const REMAP_FIELDS: { key: string; label: string; aliases: string[] }[] = [
  { key: "account_code", label: "Account code", aliases: ["account code", "account_code", "account", "code", "acct"] },
  { key: "txn_date", label: "Date", aliases: ["txn date", "txn_date", "date", "posting date", "datum"] },
  { key: "debit", label: "Debit", aliases: ["debit", "dr", "md"] },
  { key: "credit", label: "Credit", aliases: ["credit", "cr", "dal"] },
  { key: "currency", label: "Currency", aliases: ["currency", "ccy", "mena"] },
  { key: "description", label: "Description", aliases: ["description", "desc", "memo", "popis"] },
]

function parseNumLoose(v: string): number | null {
  const t = v.trim().replace(/\s/g, "").replace(/,(?=\d{3}\b)/g, "")
  if (!t) return null
  const cleaned = t.includes(",") && !t.includes(".") ? t.replace(",", ".") : t
  return /^-?\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : null
}

function parseDateLoose(v: string): string | null {
  const t = v.trim()
  if (!t) return null
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`
  m = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/)        // dd.mm.yyyy or dd/mm/yyyy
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
      <summary className="flex cursor-pointer select-none items-center gap-2 text-sm font-semibold  text-muted-foreground">
        <Wand2 className="size-3.5 text-accent" /> Columns read wrong?
        <span className="text-foreground/50">match them again and re-check</span>
      </summary>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        Pick which source column feeds each field, then re-run validation — no re-upload.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {REMAP_FIELDS.map((f) => (
          <label key={f.key} className="flex flex-col gap-1.5">
            <span className="font-mono text-[11.5px] uppercase tracking-widest text-muted-foreground">{f.label}</span>
            <SimpleSelect size="sm" className="w-full" aria-label={f.label}
              value={map[f.key] ?? NONE} onValueChange={(v) => setMap((m) => ({ ...m, [f.key]: v }))}
              options={options} />
            {map[f.key] && map[f.key] !== NONE && (
              <span className="truncate font-mono text-[11.5px] text-foreground/50">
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
        {reprocess.isError && <span className="font-mono text-[12.5px] text-destructive">{(reprocess.error as Error).message}</span>}
        {reprocess.isSuccess && <span className="font-mono text-[12.5px] text-accent">✓ Re-checked — see updated rows above.</span>}
      </div>
    </details>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone: "ok" | "flagged" | "error" | "muted" }) {
  const toneClass = {
    ok: "text-accent",
    flagged: "text-gold",
    error: "text-destructive",
    muted: "text-muted-foreground",
  }[tone]
  return (
    <div data-live={`${label}: ${value}`} className="rounded-xl border border-border bg-background/40 px-4 py-3.5">
      <div className={cn("font-display text-4xl font-extrabold leading-none tabular-nums", toneClass)}>{value}</div>
      <div className="mt-1.5 text-sm font-semibold text-foreground">{label}</div>
      <div className="text-[13px] text-muted-foreground">{value === 1 ? "row" : "rows"}</div>
    </div>
  )
}

function RowStatus({ state, row, account }: { state: RowState; row: StagingRowView; account?: string | null }) {
  if (state === "error") {
    return (
      <span className="inline-flex items-start gap-1.5 text-destructive">
        <Ban className="mt-0.5 size-3.5 shrink-0" />
        <span className="not-italic">{(row.validation_errors ?? []).map((e) => `${e.field}: ${e.error}`).join("; ")}</span>
      </span>
    )
  }
  if (state === "flagged") {
    const why = explainAnomaly(row.anomaly_reason)
    return (
      <span className="inline-flex items-start gap-1.5 text-gold" title={why.stats ?? row.anomaly_reason ?? undefined}>
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <span>
          {account && <span className="block text-[13px] font-normal text-muted-foreground">Account {account} — its total for the month:</span>}
          <span className="font-medium">{why.plain}</span>
        </span>
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-accent">
      <Check className="size-4" /> goes in
    </span>
  )
}
