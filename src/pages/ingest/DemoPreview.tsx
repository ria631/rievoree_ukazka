import { useLeaveDemo } from "@/components/OwnWorkspacePrompt"
import type { StagingRow } from "@/lib/data/parseCsv"

export type DemoPreviewData = { rows: StagingRow[]; period: string; unknown: number }

const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 2 })

/** What the demo shows instead of uploading: the file as the database would receive it. */
export function DemoPreview({ data }: { data: DemoPreviewData }) {
  const leaveTo = useLeaveDemo()
  const debit = data.rows.reduce((n, r) => n + (r.debit ?? 0), 0)
  const credit = data.rows.reduce((n, r) => n + (r.credit ?? 0), 0)
  const balanced = Math.abs(debit - credit) < 0.005
  const month = new Date(`${data.period}-01T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
  const rowWord = data.rows.length === 1 ? "row" : "rows"
  return (
    <div role="status" className="mt-4 rounded-xl border border-accent/30 bg-accent/[0.06] p-4 sm:p-5">
      <p className="text-[15px] font-semibold text-foreground">
        Read in your browser: {data.rows.length} {rowWord} for {month}. Nothing was sent.
      </p>
      <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
        <li>
          Debits {eur.format(debit)} · credits {eur.format(credit)} ·{" "}
          {balanced ? "balanced" : "not balanced, so it would wait for review"}
        </li>
        {data.unknown > 0 && (
          <li>
            {data.unknown} account {data.unknown === 1 ? "code is" : "codes are"} new to this company and
            would be added to its chart first.
          </li>
        )}
      </ul>
      <div className="mt-3 overflow-x-auto rounded-lg bg-card ring-1 ring-border">
        <table className="w-full min-w-[520px] text-left text-[13px]">
          <thead className="bg-secondary/50 font-mono text-[11.5px] tracking-wider text-muted-foreground uppercase">
            <tr>
              <th className="px-3 py-2">Account</th>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Description</th>
              <th className="px-3 py-2 text-right">Debit</th>
              <th className="px-3 py-2 text-right">Credit</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.slice(0, 5).map((r) => (
              <tr key={r.row_num} className="border-t border-border">
                <td className="px-3 py-1.5 font-mono">{r.account_code ?? "–"}</td>
                <td className="px-3 py-1.5 font-mono">{r.txn_date ?? "–"}</td>
                <td className="max-w-[260px] truncate px-3 py-1.5">{r.description ?? ""}</td>
                <td className="px-3 py-1.5 text-right font-mono">{r.debit ? eur.format(r.debit) : ""}</td>
                <td className="px-3 py-1.5 text-right font-mono">{r.credit ? eur.format(r.credit) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.rows.length > 5 && (
        <p className="mt-1.5 text-xs text-muted-foreground">First 5 of {data.rows.length} rows.</p>
      )}
      <p className="mt-3 text-sm text-muted-foreground">
        In your own workspace this file would now be checked row by row and either load or wait for your
        approval.{" "}
        <button
          type="button"
          onClick={() => void leaveTo("/register")}
          className="font-semibold text-accent underline-offset-4 hover:underline"
        >
          Create account
        </button>
      </p>
    </div>
  )
}
