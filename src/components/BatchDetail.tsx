import { Fragment, useMemo, useState } from "react"
import { X, Check, AlertTriangle, Ban, Scale, Wand2, Info, Replace } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { SimpleSelect } from "@/components/ui/select"
import { useBatchRows, useReprocessBatch, useRecheckBatch, useLoadPreview, useAcceptAccount, type StagingRowView } from "@/lib/data/useBatches"
import { useEntityRuleset } from "@/lib/data/useRuleset"
import { useEntityAccounts, useUpsertAccounts, type Account } from "@/lib/data/useAccounts"
import { ClassifyAccounts } from "@/components/ClassifyAccounts"
import { LoadingNote, ErrorNote } from "@/components/StateNote"
import { explainAnomaly } from "@/lib/data/anomaly"
import { useDemoGuard } from "@/lib/demoReadOnly"

const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 })
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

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
  /** `replaces`: the loaded upload of the month this file replaces, or null to add. */
  onApprove: (replaces: string | null) => void
  onReject: () => void
  rejecting: boolean
  onClose: () => void
}) {
  const { data: rows, isLoading, error } = useBatchRows(batchId)
  const { data: chart } = useEntityAccounts(entityId || undefined)
  const accountName = useMemo(() => new Map((chart ?? []).map((a) => [a.code, a.name])), [chart])
  const [filter, setFilter] = useState<"auto" | RowState | "all">("auto")
  const reviewing = canApprove && status === "awaiting_review"
  const preview = useLoadPreview(batchId, reviewing)
  const { data: ruleset } = useEntityRuleset(entityId || undefined)
  const autoApprove = Boolean(ruleset?.rules.auto_approve)
  const [replaces, setReplaces] = useState<string | null>(null)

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
    // Stopped rows grouped by account: the check judges an account's month, so
    // the reviewer accepts (or not) an account, not a single row.
    const stopped = new Map<string, { rows: number; net: number }>()
    for (const r of rs) {
      if (rowState(r) !== "flagged" || !r.account_code) continue
      const cur = stopped.get(r.account_code) ?? { rows: 0, net: 0 }
      cur.rows++
      cur.net += Number(r.debit ?? 0) - Number(r.credit ?? 0)
      stopped.set(r.account_code, cur)
    }
    return {
      total: rs.length, debit, credit, ok, flagged, errors, balanced: Math.abs(debit - credit) < 0.01,
      unscored: valid.length - scored, valid: valid.length, stopped: [...stopped.entries()],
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
            <Stat label="Errors — fix these" value={summary.errors} tone={summary.errors ? "error" : "muted"} />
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
                {" "}{autoApprove
                  ? "Auto-approval only loads files where every account could be judged, so this one waits for you."
                  : "Every file waits for you to approve it."}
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
                <div data-tour="batch-rows" tabIndex={0} role="region" aria-label="The file's rows" className="@container mt-3 max-h-[52vh] overflow-auto rounded-xl border border-border">
                  <table className="w-full border-collapse text-sm">
                    <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]">
                      <tr className="text-left text-[13px] font-semibold text-muted-foreground">
                        <th className="px-4 py-2.5">Account</th>
                        <th className="hidden px-4 py-2.5 @2xl:table-cell">Description</th>
                        <th className="hidden px-4 py-2.5 @2xl:table-cell">Date</th>
                        <th className="px-4 py-2.5 text-right">Debit</th>
                        <th className="px-4 py-2.5 text-right">Credit</th>
                        <th className="hidden px-4 py-2.5 @2xl:table-cell">Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((r, i) => {
                        const st = rowState(r)
                        const sameAccount = st === "flagged" && i > 0 && rowState(shown[i - 1]) === "flagged" && shown[i - 1].account_code === r.account_code
                        const tint = cn(
                          st === "flagged" && "bg-gold/[0.06] shadow-[inset_3px_0_0_var(--gold)]",
                          st === "error" && "bg-destructive/[0.06] shadow-[inset_3px_0_0_var(--destructive)]")
                        const result = sameAccount
                          ? <span className="text-[13px] text-muted-foreground">↑ same account — see above</span>
                          : <RowStatus state={st} row={r} account={r.account_code ? `${r.account_code}${accountName.get(r.account_code) ? ` ${accountName.get(r.account_code)}` : ""}` : null} />
                        return (
                          <Fragment key={r.id}>
                          <tr title={`Row ${r.row_num} of the file`} className={cn("border-t border-border align-top", tint)}>
                            <td className="px-4 py-2.5">
                              <span className="font-mono tabular-nums text-foreground">{r.account_code ?? "—"}</span>
                              {r.account_code && accountName.get(r.account_code) && (
                                <span className="block text-[13px] text-muted-foreground">{accountName.get(r.account_code)}</span>
                              )}
                            </td>
                            <td className="hidden max-w-[260px] truncate px-4 py-2.5 text-muted-foreground @2xl:table-cell" title={r.description ?? undefined}>{r.description || "—"}</td>
                            <td className="hidden whitespace-nowrap px-4 py-2.5 font-mono tabular-nums @2xl:table-cell">{r.txn_date ?? "—"}</td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">{r.debit ? eur.format(Number(r.debit)) : "·"}</td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">{r.credit ? eur.format(Number(r.credit)) : "·"}</td>
                            <td className="hidden px-4 py-2.5 @2xl:table-cell">{result}</td>
                          </tr>
                          {/* Narrow card: description and result on a full-width second line. */}
                          <tr className={cn("@2xl:hidden", tint)}>
                            <td colSpan={3} className="px-4 pb-3 pt-0 text-sm">
                              <span className="mb-1 block truncate text-[13px] text-muted-foreground">
                                <span className="font-mono tabular-nums">{r.txn_date ?? "—"}</span>{r.description && <> · {r.description}</>}
                              </span>
                              {result}
                            </td>
                          </tr>
                          </Fragment>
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
          {reviewing && <RemapPanel batchId={batchId} rows={rows!} />}

          {/* Review-time account mapping — add the codes this batch uses to the
              entity's chart (auto-classified or by hand), then re-check so they
              resolve. Mirrors the upload-time ClassifyAccounts step. */}
          {reviewing && (
            <AccountMapPanel batchId={batchId} entityId={entityId} rows={rows!} />
          )}

          {reviewing && summary.stopped.length > 0 && (
            <StoppedAccounts batchId={batchId} accounts={summary.stopped} accountName={accountName} />
          )}

          {reviewing && (() => {
            const blocker = summary.errors > 0
              ? `Fix the ${plural(summary.errors, "row")} with errors first, or reject the file.`
              : summary.flagged > 0
                ? `Accept the stopped ${summary.stopped.length === 1 ? "account" : "accounts"} above, or reject the file.`
                : !summary.balanced
                  ? `Debits and credits differ by ${eur.format(Math.abs(summary.debit - summary.credit))}. Fix the file and upload it again, or reject it.`
                  : null
            const automatic = preview.data?.replaces ?? []
            const candidates = preview.data?.candidates ?? []
            const month = new Date(`${period.slice(0, 7)}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })
            return (
              <div className="mt-5">
                {candidates.length > 0 && (
                  <fieldset data-tour="add-or-replace" className="mb-4 rounded-xl border border-border p-4">
                    <legend className="px-1 text-sm font-semibold">{month} already has {candidates.length === 1 ? "an upload" : "uploads"} in the reports</legend>
                    <label className="mt-1 flex cursor-pointer items-start gap-2.5 py-1.5 text-sm">
                      <input type="radio" name={`replace-${batchId}`} checked={replaces === null} onChange={() => setReplaces(null)} className="mt-1 accent-[var(--accent)]" />
                      <span><b>Add to {month}</b> <span className="text-muted-foreground">— this is a different file; keep what is there.</span></span>
                    </label>
                    {candidates.map((c) => (
                      <label key={c.batch_id} className="flex cursor-pointer items-start gap-2.5 py-1.5 text-sm">
                        <input type="radio" name={`replace-${batchId}`} checked={replaces === c.batch_id} onChange={() => setReplaces(c.batch_id)} className="mt-1 accent-[var(--accent)]" />
                        <span><b>Replace <span className="font-mono text-[13px]">{c.file_name}</span></b>{" "}
                          <span className="text-muted-foreground">— this is a corrected version; its {plural(c.rows, "row")} leave the reports.</span></span>
                      </label>
                    ))}
                  </fieldset>
                )}
                {automatic.length > 0 && (
                  <p data-live={`replaces ${preview.data?.replaced_rows ?? 0} rows`} className="mb-3 flex items-start gap-2 text-sm text-muted-foreground">
                    <Replace className="mt-0.5 size-4 flex-none text-accent" />
                    <span>
                      A newer version of the same connector month: approving replaces {plural(preview.data?.replaced_rows ?? 0, "row")} from{" "}
                      {automatic.map((r, i) => (
                        <span key={r.batch_id}>{i > 0 && ", "}<b className="font-mono text-[13px] text-foreground">{r.file_name}</b></span>
                      ))}.
                    </span>
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <Button onClick={() => onApprove(replaces)} disabled={approving || rejecting || blocker !== null} size="lg" className="font-semibold">
                    {approving ? "Approving…" : `Approve — add ${plural(summary.total, "row")} to the reports`}
                  </Button>
                  <Button variant="outline" size="lg" onClick={onReject} disabled={approving || rejecting}
                    className="font-semibold text-destructive hover:bg-destructive/10">
                    {rejecting ? "Rejecting…" : "Reject"}
                  </Button>
                  <span className="text-sm text-muted-foreground">
                    {blocker ?? "The whole file goes into the reports: every row passed and debits equal credits."}
                  </span>
                </div>
              </div>
            )
          })()}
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
        <span className="text-muted-foreground">match them again and re-check</span>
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
  if (row.anomaly_reason && row.reviewed_by) {
    return (
      <span className="inline-flex items-start gap-1.5 text-accent" title={explainAnomaly(row.anomaly_reason).plain}>
        <Check className="mt-0.5 size-4 shrink-0" /> goes in — accepted after review
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-accent">
      <Check className="size-4" /> goes in
    </span>
  )
}

/** Stopped accounts, one line each, with the reviewer's way out: accept it. */
function StoppedAccounts({ batchId, accounts, accountName }: {
  batchId: string
  accounts: [string, { rows: number; net: number }][]
  accountName: Map<string, string>
}) {
  const { guard } = useDemoGuard()
  const accept = useAcceptAccount()
  return (
    <div data-tour="stopped-accounts" className="mt-4 rounded-xl border border-gold/40 bg-gold/[0.06] p-4">
      <p className="text-sm leading-relaxed text-foreground">
        <b>{accounts.length === 1 ? "One account is stopped." : `${accounts.length} accounts are stopped.`}</b>{" "}
        <span className="text-muted-foreground">
          Check the reason in the rows above. If the number is right, accept it and it goes in with the rest.
          If it isn't, reject the file and upload a corrected one.
        </span>
      </p>
      <ul className="mt-3 space-y-2">
        {accounts.map(([code, a]) => (
          <li key={code} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card px-3 py-2">
            <span className="text-sm">
              <span className="font-mono font-semibold tabular-nums">{code}</span>
              {accountName.get(code) && <span className="text-muted-foreground"> {accountName.get(code)}</span>}
              <span className="text-muted-foreground"> · {plural(a.rows, "row")} · {eur.format(Math.abs(a.net))}</span>
            </span>
            <Button size="sm" variant="outline" disabled={accept.isPending}
              onClick={guard(() => accept.mutate({ batchId, accountCode: code }))}
              className="font-semibold">
              {accept.isPending && accept.variables?.accountCode === code ? "Accepting…" : "Accept — the number is right"}
            </Button>
          </li>
        ))}
      </ul>
      {accept.error && <p role="alert" className="mt-2 text-sm text-destructive">{accept.error.message}</p>}
    </div>
  )
}
