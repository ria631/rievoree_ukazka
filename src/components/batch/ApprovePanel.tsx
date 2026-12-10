import { useState } from "react"
import { Replace } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { LoadPreview } from "@/lib/data/useBatches"
import { eur, plural, type BatchSummary } from "./rows"

/**
 * Approve or reject the whole file. Approve stays off until every row can go in;
 * when the month already has uploads the reviewer says whether this file adds
 * to them or replaces one.
 */
export function ApprovePanel({
  batchId,
  period,
  summary,
  preview,
  approving,
  rejecting,
  onApprove,
  onReject,
}: {
  batchId: string
  period: string
  summary: BatchSummary
  preview: LoadPreview | null | undefined
  approving: boolean
  rejecting: boolean
  onApprove: (replaces: string | null) => void
  onReject: () => void
}) {
  const [replaces, setReplaces] = useState<string | null>(null)
  const blocker =
    summary.errors > 0
      ? `Fix the ${plural(summary.errors, "row")} with errors first, or reject the file.`
      : summary.flagged > 0
        ? `Accept the stopped ${summary.stopped.length === 1 ? "account" : "accounts"} above, or reject the file.`
        : !summary.balanced
          ? `Debits and credits differ by ${eur.format(Math.abs(summary.debit - summary.credit))}. Fix the file and upload it again, or reject it.`
          : null
  const automatic = preview?.replaces ?? []
  const candidates = preview?.candidates ?? []
  const month = new Date(`${period.slice(0, 7)}-01T00:00:00`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  })
  return (
    <div className="mt-5">
      {candidates.length > 0 && (
        <fieldset data-tour="add-or-replace" className="mb-4 rounded-xl border border-border p-4">
          <legend className="px-1 text-sm font-semibold">
            {month} already has {candidates.length === 1 ? "an upload" : "uploads"} in the reports
          </legend>
          <label className="mt-1 flex cursor-pointer items-start gap-2.5 py-1.5 text-sm">
            <input
              type="radio"
              name={`replace-${batchId}`}
              checked={replaces === null}
              onChange={() => setReplaces(null)}
              className="mt-1 accent-[var(--accent)]"
            />
            <span>
              <b>Add to {month}</b>{" "}
              <span className="text-muted-foreground">— this is a different file; keep what is there.</span>
            </span>
          </label>
          {candidates.map((c) => (
            <label key={c.batch_id} className="flex cursor-pointer items-start gap-2.5 py-1.5 text-sm">
              <input
                type="radio"
                name={`replace-${batchId}`}
                checked={replaces === c.batch_id}
                onChange={() => setReplaces(c.batch_id)}
                className="mt-1 accent-[var(--accent)]"
              />
              <span>
                <b>
                  Replace <span className="font-mono text-[13px]">{c.file_name}</span>
                </b>{" "}
                <span className="text-muted-foreground">
                  — this is a corrected version; its {plural(c.rows, "row")} leave the reports.
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {automatic.length > 0 && (
        <p
          data-live={`replaces ${preview?.replaced_rows ?? 0} rows`}
          className="mb-3 flex items-start gap-2 text-sm text-muted-foreground"
        >
          <Replace className="mt-0.5 size-4 flex-none text-accent" />
          <span>
            A newer version of the same connector month: approving replaces{" "}
            {plural(preview?.replaced_rows ?? 0, "row")} from{" "}
            {automatic.map((r, i) => (
              <span key={r.batch_id}>
                {i > 0 && ", "}
                <b className="font-mono text-[13px] text-foreground">{r.file_name}</b>
              </span>
            ))}
            .
          </span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          onClick={() => onApprove(replaces)}
          disabled={approving || rejecting || blocker !== null}
          size="lg"
          className="font-semibold"
        >
          {approving ? "Approving…" : `Approve — add ${plural(summary.total, "row")} to the reports`}
        </Button>
        <Button
          variant="outline"
          size="lg"
          onClick={onReject}
          disabled={approving || rejecting}
          className="font-semibold text-destructive hover:bg-destructive/10"
        >
          {rejecting ? "Rejecting…" : "Reject"}
        </Button>
        <span className="text-sm text-muted-foreground">
          {blocker ?? "The whole file goes into the reports: every row passed and debits equal credits."}
        </span>
      </div>
    </div>
  )
}
