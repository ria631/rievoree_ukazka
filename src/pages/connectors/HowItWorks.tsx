import { Cable, FileSpreadsheet, Check, Download } from "lucide-react"

/** For visitors: how to hook up a real Google Sheet, and how it's built. */
export function HowItWorks() {
  return (
    <details
      data-tour="connectors-how"
      className="group mt-14 rounded-2xl bg-card/50 ring-1 ring-border open:bg-card/70"
    >
      <summary className="cursor-pointer list-none px-5 py-4 text-sm font-semibold text-foreground select-none">
        <span className="mr-2 inline-block transition group-open:rotate-90">›</span>
        How to connect your own Google Sheet
        <span className="ml-2 font-normal text-muted-foreground">— and how it works under the hood</span>
      </summary>
      <div className="grid gap-4 px-5 pb-5 @min-[700px]:grid-cols-2">
        <div className="rounded-xl border border-accent/20 bg-accent/[0.05] p-6 md:p-7">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="size-4 text-accent" />
            <h3 className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
              Connect your own Google Sheet
            </h3>
          </div>
          <ol className="mt-4 space-y-3 text-sm leading-relaxed text-muted-foreground">
            {[
              <>
                In Google Sheets:{" "}
                <span className="text-foreground">Share → General access → Anyone with the link</span>{" "}
                (Viewer).
              </>,
              <>
                Copy the link and paste it above. The app turns it into the sheet's CSV export — or use
                <span className="text-foreground"> File → Share → Publish to web → CSV</span>. A CSV shared
                from Dropbox, OneDrive / SharePoint or a raw GitHub file works too; links to other sites are
                not fetched.
              </>,
              <>
                First row is the header: <span className="text-foreground">Account, Date, Debit, Credit</span>{" "}
                — or one signed
                <span className="text-foreground"> Amount</span> (+ Description; Currency defaults to the
                company's). Slovak headers work too (Účet, Dátum, MD, Dal), and so do semicolon separators,
                decimal commas and dates like 02.10.2026.
              </>,
              <>
                <span className="text-foreground">Keep editing the sheet.</span> The database re-reads it
                every hour (or press Sync now): each month is its own batch, only a month whose rows changed
                comes back for review, and approving it replaces that month's previous version from this sheet
                — nothing is counted twice.
              </>,
            ].map((t, i) => (
              <li key={i} className="flex gap-3">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent/15 font-mono text-[11.5px] font-bold text-accent">
                  {i + 1}
                </span>
                <span>{t}</span>
              </li>
            ))}
          </ol>
          <a
            href="/samples/facility-costs-sheet.csv"
            download
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-background/60 px-3 py-2 font-mono text-[12.5px] text-foreground ring-1 ring-border transition hover:ring-accent/40"
          >
            <Download className="size-3.5 text-accent" /> Sample sheet (CSV) — import it into Google Sheets to
            start
          </a>
        </div>

        <div className="shadow-soft rounded-xl bg-card p-6 ring-1 ring-border md:p-7">
          <div className="flex items-center gap-2">
            <Cable className="size-4 text-accent" />
            <h3 className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
              How this is built
            </h3>
          </div>
          <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-muted-foreground">
            {[
              [
                "The database fetches it",
                "pg_net makes the HTTP request from Postgres itself — no edge function, no API keys, nothing to approve.",
              ],
              [
                "CSV parsed in SQL",
                "header names in English or Slovak, comma or semicolon separators, quoted fields, decimal commas, three date styles; formula cells are defused.",
              ],
              [
                "Same pipeline",
                "staging → transform (rules + account resolution) → z-score anomaly scan → awaiting review.",
              ],
              [
                "Hourly + idempotent",
                "pg_cron re-reads each link hourly; content already taken in (same SHA-256) is never imported twice.",
              ],
              [
                "Safe by default",
                "only Google, Dropbox, Microsoft and GitHub file hosts over https (pg_net follows their redirects to their own file servers), 2 MB / 5,000-row cap; the shared demo only previews.",
              ],
              [
                "Signed webhook",
                "for systems that push: an HMAC-SHA256 signature checked in constant time, then the same path. The same file sent twice is imported once.",
              ],
            ].map(([t, d]) => (
              <li key={t} className="flex gap-2.5">
                <Check className="mt-0.5 size-3.5 shrink-0 text-accent" />
                <span>
                  <span className="text-foreground">{t}</span> — {d}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </details>
  )
}
