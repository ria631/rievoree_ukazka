import { Link } from "@tanstack/react-router"
import { Check, AlertTriangle, ArrowRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { type SheetSyncResult } from "@/lib/data/useConnectors"
import { mLong } from "@/lib/data/period"

const money = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const num = (v: string | number | null | undefined) =>
  v == null || v === "" || Number(v) === 0 ? "" : money.format(Number(v))

/** "2026-10" → "Oct 2026". */
const monthLabel = (p: string) => mLong(p.slice(0, 7))

/** "Oct 2026", or "Oct 2026 – Dec 2026 (3 months)" for a sheet spanning several. */
function monthSpan(r: SheetSyncResult): string {
  const ms = r.months ?? []
  if (ms.length <= 1) return r.period ? monthLabel(r.period) : "—"
  return `${monthLabel(ms[0].period)} – ${monthLabel(ms[ms.length - 1].period)} (${ms.length} months)`
}

/** Every month this sync imported was loaded by auto-approval. */
function allLoaded(r: SheetSyncResult): boolean {
  const imported = (r.batches ?? []).filter((b) => b.status === "created" || b.status === "loaded")
  return imported.length > 0 && imported.every((b) => b.status === "loaded")
}

/** Fetch → parse → ingest, lit as it happens, then what the sheet contained. */
export function SyncResult({
  pending,
  result,
  error,
}: {
  pending: boolean
  result: SheetSyncResult | null
  error: string | null
}) {
  const failed = !!error || result?.status === "error"
  const done = !pending && !failed
  const stages = [
    { label: "Database fetches the link", on: true },
    { label: "CSV parsed in SQL", on: done },
    { label: result?.status === "preview" ? "Preview (demo: no write)" : "Validate → review", on: done },
  ]
  const balanced =
    result?.debit != null && result.credit != null && Math.abs(result.debit - result.credit) < 0.005

  return (
    <div className="mt-4 rounded-xl border border-border bg-background/40 p-4">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1.5 font-mono text-[11.5px] tracking-widest uppercase">
        {stages.map((s, i) => (
          <li key={s.label} className="flex items-center gap-2">
            {i > 0 && <ArrowRight className="size-3 text-muted-foreground" />}
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2 py-1 ring-1",
                failed && i === 0
                  ? "bg-destructive/10 text-destructive ring-destructive/30"
                  : s.on
                    ? "bg-accent/10 text-accent ring-accent/30"
                    : "text-muted-foreground ring-border",
              )}
            >
              {pending && i === 0 ? (
                <span className="size-1.5 animate-pulse rounded-full bg-accent" />
              ) : s.on && !failed ? (
                <Check className="size-3" />
              ) : null}
              {s.label}
            </span>
          </li>
        ))}
      </ol>

      {failed && (
        <p className="mt-3 flex items-start gap-2 font-mono text-[12.5px] text-destructive">
          <AlertTriangle className="mt-px size-3.5 shrink-0" /> {error ?? result?.message}
        </p>
      )}

      {done && result && (
        <>
          <p className="mt-3 text-sm text-muted-foreground">
            {result.status === "preview" && (
              <>
                Read <span className="text-foreground">{result.rows} rows</span> for {monthSpan(result)}. The
                shared demo stops here — on your own account each month becomes a batch waiting for review.
              </>
            )}
            {result.status === "created" &&
              (allLoaded(result) ? (
                <>
                  Every changed month passed all checks and went straight into the reports (auto-approval is
                  on for this company).
                </>
              ) : (
                <>
                  Changed months are on{" "}
                  <Link to="/ingest" className="text-accent underline-offset-4 hover:underline">
                    Upload data
                  </Link>{" "}
                  — one batch per month; those waiting need a review.
                </>
              ))}
            {result.status === "scheduled" && (
              <>
                The hourly sync read the link at the same moment — its result is on{" "}
                <Link to="/ingest" className="text-accent underline-offset-4 hover:underline">
                  Upload data
                </Link>{" "}
                and in this connector's last sync time.
              </>
            )}
            {result.status === "duplicate" && (
              <>This exact content was already imported for this company — nothing new.</>
            )}
            {result.status === "unchanged" && (
              <>
                No change since the last sync{result.message ? ` (${result.message})` : ""} — nothing imported
                twice.
              </>
            )}
          </p>
          {(result.batches?.length ?? 0) > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5 font-mono text-[12.5px]">
              {result.batches!.map((b) => (
                <li
                  key={b.period}
                  title={b.message}
                  className={cn(
                    "rounded-md px-2 py-1 ring-1",
                    b.status === "created" || b.status === "loaded"
                      ? "bg-accent/10 text-accent ring-accent/30"
                      : b.status === "error"
                        ? "bg-destructive/10 text-destructive ring-destructive/30"
                        : "text-muted-foreground ring-border",
                  )}
                >
                  {monthLabel(b.period)} ·{" "}
                  {b.status === "created"
                    ? `new version, ${b.rows} rows → review`
                    : b.status === "loaded"
                      ? `new version, ${b.rows} rows · loaded automatically`
                      : b.status === "error"
                        ? `error: ${b.message}`
                        : "unchanged"}
                </li>
              ))}
            </ul>
          )}
          {result.rows != null && (
            <div className="mt-3 flex flex-wrap gap-2 font-mono text-[12.5px]">
              <span className="rounded-md bg-secondary px-2 py-1">
                debit {money.format(result.debit ?? 0)}
              </span>
              <span className="rounded-md bg-secondary px-2 py-1">
                credit {money.format(result.credit ?? 0)}
              </span>
              <span
                className={cn(
                  "rounded-md px-2 py-1",
                  balanced ? "bg-accent/10 text-accent" : "bg-destructive/10 text-destructive",
                )}
              >
                {balanced ? "balanced ✓" : "debits ≠ credits"}
              </span>
              {(result.unknown_accounts?.length ?? 0) > 0 && (
                <span className="rounded-md bg-destructive/10 px-2 py-1 text-destructive">
                  unknown accounts: {result.unknown_accounts!.join(", ")}
                </span>
              )}
              {(result.missing_dates ?? 0) > 0 && (
                <span className="rounded-md bg-destructive/10 px-2 py-1 text-destructive">
                  {result.missing_dates} rows without a date
                </span>
              )}
            </div>
          )}
          {(result.sample?.length ?? 0) > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[34rem] font-mono text-[12.5px] whitespace-nowrap">
                <thead>
                  <tr className="text-left text-[11.5px] tracking-widest text-muted-foreground uppercase">
                    <th className="py-1.5 pr-3 font-normal">Date</th>
                    <th className="py-1.5 pr-3 font-normal">Account</th>
                    <th className="py-1.5 pr-3 font-normal">Description</th>
                    <th className="py-1.5 pr-3 text-right font-normal">Debit</th>
                    <th className="py-1.5 text-right font-normal">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {result.sample!.map((r, i) => (
                    <tr key={i} className="border-t border-border/60">
                      <td className="py-1.5 pr-3 tabular-nums">{r.txn_date ?? "—"}</td>
                      <td className="py-1.5 pr-3">{r.account_code ?? "—"}</td>
                      <td className="max-w-[18rem] truncate py-1.5 pr-3 text-foreground/80">
                        {r.description ?? ""}
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{num(r.debit)}</td>
                      <td className="py-1.5 text-right tabular-nums">{num(r.credit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {(result.rows ?? 0) > (result.sample?.length ?? 0) && (
                <p className="mt-1.5 font-mono text-[11.5px] text-muted-foreground">
                  first {result.sample!.length} of {result.rows} rows
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
