import { Fragment, useState } from "react"
import { Check, AlertTriangle, Ban } from "lucide-react"
import { cn } from "@/lib/utils"
import type { StagingRowView } from "@/lib/data/useBatches"
import { explainAnomaly } from "@/lib/data/anomaly"
import { eur, rowState, type BatchSummary, type RowState } from "./rows"

/** The file's rows behind tabs, the stopped rows first so the reviewer sees what needs a look. */
export function BatchRows({
  rows,
  summary,
  accountName,
}: {
  rows: StagingRowView[]
  summary: BatchSummary
  accountName: Map<string, string>
}) {
  const [filter, setFilter] = useState<"auto" | RowState | "all">("auto")
  const active = filter === "auto" ? (summary.flagged ? "flagged" : summary.errors ? "error" : "all") : filter
  const picked = active === "all" ? rows : rows.filter((r) => rowState(r) === active)
  // The check judges an account's total for the month, not one row — so in the
  // stopped view an account's rows sit together and the reason is said once.
  const shown =
    active === "flagged"
      ? [...picked].sort(
          (a, b) =>
            (a.account_code ?? "").localeCompare(b.account_code ?? "", undefined, { numeric: true }) ||
            a.row_num - b.row_num,
        )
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
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={active === t.key}
            onClick={() => setFilter(t.key)}
            disabled={t.n === 0 && t.key !== "all"}
            className={cn(
              "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40",
              active === t.key
                ? "border-accent bg-accent text-accent-foreground"
                : "border-border text-foreground hover:border-accent/60",
            )}
          >
            {t.label}
            <span
              className={cn(
                "rounded-full px-1.5 text-[12px] tabular-nums",
                active === t.key ? "bg-accent-foreground/15" : "bg-secondary",
              )}
            >
              {t.n}
            </span>
          </button>
        ))}
      </div>
      <div
        data-tour="batch-rows"
        tabIndex={0}
        role="region"
        aria-label="The file's rows"
        className="@container mt-3 max-h-[52vh] overflow-auto rounded-xl border border-border"
      >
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
              const sameAccount =
                st === "flagged" &&
                i > 0 &&
                rowState(shown[i - 1]) === "flagged" &&
                shown[i - 1].account_code === r.account_code
              const tint = cn(
                st === "flagged" && "bg-gold/[0.06] shadow-[inset_3px_0_0_var(--gold)]",
                st === "error" && "bg-destructive/[0.06] shadow-[inset_3px_0_0_var(--destructive)]",
              )
              const result = sameAccount ? (
                <span className="text-[13px] text-muted-foreground">↑ same account — see above</span>
              ) : (
                <RowStatus
                  state={st}
                  row={r}
                  account={
                    r.account_code
                      ? `${r.account_code}${accountName.get(r.account_code) ? ` ${accountName.get(r.account_code)}` : ""}`
                      : null
                  }
                />
              )
              return (
                <Fragment key={r.id}>
                  <tr
                    title={`Row ${r.row_num} of the file`}
                    className={cn("border-t border-border align-top", tint)}
                  >
                    <td className="px-4 py-2.5">
                      <span className="font-mono text-foreground tabular-nums">{r.account_code ?? "—"}</span>
                      {r.account_code && accountName.get(r.account_code) && (
                        <span className="block text-[13px] text-muted-foreground">
                          {accountName.get(r.account_code)}
                        </span>
                      )}
                    </td>
                    <td
                      className="hidden max-w-[260px] truncate px-4 py-2.5 text-muted-foreground @2xl:table-cell"
                      title={r.description ?? undefined}
                    >
                      {r.description || "—"}
                    </td>
                    <td className="hidden px-4 py-2.5 font-mono whitespace-nowrap tabular-nums @2xl:table-cell">
                      {r.txn_date ?? "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap tabular-nums">
                      {r.debit ? eur.format(Number(r.debit)) : "·"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap tabular-nums">
                      {r.credit ? eur.format(Number(r.credit)) : "·"}
                    </td>
                    <td className="hidden px-4 py-2.5 @2xl:table-cell">{result}</td>
                  </tr>
                  {/* Narrow card: description and result on a full-width second line. */}
                  <tr className={cn("@2xl:hidden", tint)}>
                    <td colSpan={3} className="px-4 pt-0 pb-3 text-sm">
                      <span className="mb-1 block truncate text-[13px] text-muted-foreground">
                        <span className="font-mono tabular-nums">{r.txn_date ?? "—"}</span>
                        {r.description && <> · {r.description}</>}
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
}

function RowStatus({
  state,
  row,
  account,
}: {
  state: RowState
  row: StagingRowView
  account?: string | null
}) {
  if (state === "error") {
    return (
      <span className="inline-flex items-start gap-1.5 text-destructive">
        <Ban className="mt-0.5 size-3.5 shrink-0" />
        <span className="not-italic">
          {(row.validation_errors ?? []).map((e) => `${e.field}: ${e.error}`).join("; ")}
        </span>
      </span>
    )
  }
  if (state === "flagged") {
    const why = explainAnomaly(row.anomaly_reason)
    return (
      <span
        className="inline-flex items-start gap-1.5 text-gold"
        title={why.stats ?? row.anomaly_reason ?? undefined}
      >
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <span>
          {account && (
            <span className="block text-[13px] font-normal text-muted-foreground">
              Account {account} — its total for the month:
            </span>
          )}
          <span className="font-medium">{why.plain}</span>
        </span>
      </span>
    )
  }
  if (row.anomaly_reason && row.reviewed_by) {
    return (
      <span
        className="inline-flex items-start gap-1.5 text-accent"
        title={explainAnomaly(row.anomaly_reason).plain}
      >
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
