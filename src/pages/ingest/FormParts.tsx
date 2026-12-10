import { useId, useState } from "react"
import { Check, Download, UploadCloud } from "lucide-react"
import { cn } from "@/lib/utils"
import { useCoarsePointer } from "@/lib/useMedia"
import { SimpleSelect } from "@/components/ui/select"
import { downloadBlob } from "@/lib/download"

const TEMPLATE_CSV =
  "account_code,txn_date,debit,credit,currency,description\n" +
  "4000,2026-10-01,0,13000,EUR,Rent 10/2026 unit 3.01\n" +
  "1100,2026-10-01,13000,0,EUR,Invoice SI-2026-0123\n" +
  "5000,2026-10-12,1350,0,EUR,Electricity common areas\n" +
  "2000,2026-10-12,0,1350,EUR,Invoice PI-2026-0456\n"

const GUIDE_COLS: { col: string; desc: string }[] = [
  { col: "account_code", desc: "Account number from your chart (e.g. 4000 rental income, 5000 utilities)." },
  { col: "txn_date", desc: "Date of the entry — YYYY-MM-DD (e.g. 2026-10-12)." },
  { col: "debit / credit", desc: "The amount on ONE side; the other column is 0." },
  { col: "currency", desc: "3-letter code, e.g. EUR." },
  { col: "description", desc: 'Optional note (e.g. "Rent 10/2026 unit 3.01").' },
]

/** The sample file — one click, no reading needed. */
export function SampleFileButton() {
  return (
    <button
      type="button"
      onClick={() =>
        downloadBlob(new Blob([TEMPLATE_CSV], { type: "text/csv;charset=utf-8" }), "sample-upload.csv")
      }
      className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-accent underline-offset-4 hover:underline"
    >
      <Download className="size-4" /> Download a sample file
    </button>
  )
}

/** "What should the file look like?" — folded; the columns and an example. */
export function UploadGuide() {
  return (
    <details data-tour="ingest-guide" className="group w-full">
      <summary
        data-tour="ingest-guide-toggle"
        className="inline-flex cursor-pointer list-none items-center gap-1.5 text-sm text-muted-foreground select-none hover:text-foreground"
      >
        <span className="inline-block transition group-open:rotate-90">›</span> What should the file look
        like?
      </summary>
      <div className="mt-3 grid gap-4 rounded-xl border border-border bg-background/40 p-4 @min-[700px]:grid-cols-[1.2fr_1fr]">
        <ul className="space-y-1.5">
          {GUIDE_COLS.map((c) => (
            <li key={c.col} className="text-sm leading-relaxed">
              <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
                {c.col}
              </code>
              <span className="ml-2 text-muted-foreground">{c.desc}</span>
            </li>
          ))}
          <li className="pt-1 text-sm text-muted-foreground">
            Different column names are fine — you can match them after choosing the file.
          </li>
        </ul>
        <pre
          tabIndex={0}
          className="overflow-x-auto rounded-lg bg-background p-3 font-mono text-[12.5px] leading-relaxed text-foreground/80"
        >
          {TEMPLATE_CSV}
        </pre>
      </div>
    </details>
  )
}

/** One numbered step of the upload form: the number and the title on one line, the content under the title. */
export function Step({
  n,
  title,
  done,
  children,
}: {
  n: number
  title: string
  done?: boolean
  children: React.ReactNode
}) {
  return (
    <li>
      <div className="flex items-center gap-4">
        <span
          className={cn(
            "grid size-9 flex-none place-items-center rounded-full text-[15px] font-bold ring-1",
            done
              ? "bg-accent text-accent-foreground ring-accent"
              : "bg-secondary text-foreground ring-border",
          )}
        >
          {done ? <Check className="size-4" strokeWidth={3} /> : n}
        </span>
        <h3 className="text-lg leading-tight font-semibold text-foreground">{title}</h3>
      </div>
      <div className="mt-3 min-w-0 sm:pl-[52px]">{children}</div>
    </li>
  )
}

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** A custom YYYY-MM picker (two styled selects) — replaces the native month input.
 *  Emits "YYYY-MM"; the form appends "-01" before submitting. */
export function MonthPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const thisYear = new Date().getFullYear()
  const years = [thisYear - 2, thisYear - 1, thisYear, thisYear + 1]
  const [y, m] = value ? value.split("-") : ["", ""]
  return (
    <div className="grid grid-cols-2 gap-2">
      <SimpleSelect
        size="default"
        className="w-full"
        aria-label="Year"
        placeholder="Year"
        value={y}
        onValueChange={(ny) => onChange(`${ny}-${m || "01"}`)}
        options={years.map((yr) => ({ value: String(yr), label: String(yr) }))}
      />
      <SimpleSelect
        size="default"
        className="w-full"
        aria-label="Month"
        placeholder="Month"
        value={m}
        onValueChange={(nm) => onChange(`${y || thisYear}-${nm}`)}
        options={MONTH_LABELS.map((label, i) => ({ value: String(i + 1).padStart(2, "0"), label }))}
      />
    </div>
  )
}

/** A custom file control — a styled trigger + filename, hiding the native input. */
export function FilePicker({
  file,
  accept,
  onPick,
  hint,
}: {
  file: File | null
  accept: string
  onPick: (f: File | null) => void
  hint: string
}) {
  const id = useId()
  const [over, setOver] = useState(false)
  const touch = useCoarsePointer()
  return (
    <div>
      <input
        id={id}
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(e) => onPick(e.target.files?.[0] ?? null)}
      />
      <label
        htmlFor={id}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          const f = e.dataTransfer.files?.[0]
          if (f) onPick(f)
        }}
        className={cn(
          "flex w-full cursor-pointer items-center gap-4 rounded-xl border-2 border-dashed px-5 py-5 transition outline-none focus-within:ring-2 focus-within:ring-accent/50",
          file
            ? "border-accent/60 bg-accent/[0.06]"
            : over
              ? "border-accent bg-accent/[0.08]"
              : "border-line-hi bg-background/40 hover:border-accent/60",
        )}
      >
        <span
          className={cn(
            "grid size-11 flex-none place-items-center rounded-lg",
            file ? "bg-accent text-accent-foreground" : "bg-secondary text-foreground",
          )}
        >
          {file ? <Check className="size-5" strokeWidth={3} /> : <UploadCloud className="size-5" />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold text-foreground">
            {file ? file.name : `${touch ? "Tap" : "Click"} to choose a file`}
          </span>
          <span className="block text-sm text-muted-foreground">
            {file
              ? `${touch ? "Tap" : "Click"} to choose a different file`
              : touch
                ? hint
                : `or drag it here · ${hint}`}
          </span>
        </span>
      </label>
    </div>
  )
}

/** On / off for "clean files go straight into the reports" — saved at once as a
 *  new version of the company's checking rules. */
export function AutoApproveSwitch({
  on,
  busy,
  error,
  onToggle,
}: {
  on: boolean
  busy: boolean
  error: string | null
  onToggle: (next: boolean) => void
}) {
  return (
    <div className="mt-4">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={busy}
        onClick={() => onToggle(!on)}
        data-tour="auto-approve"
        className={cn(
          "flex w-full items-center gap-4 rounded-xl border p-4 text-left transition disabled:opacity-60",
          on ? "border-accent bg-accent/10 ring-1 ring-accent/40" : "border-border hover:border-accent/60",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "relative h-6 w-11 flex-none rounded-full transition",
            on ? "bg-accent" : "bg-secondary ring-1 ring-border",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 size-5 rounded-full bg-background shadow transition-all",
              on ? "left-[22px]" : "left-0.5",
            )}
          />
        </span>
        <span className="text-sm leading-relaxed text-muted-foreground">
          <b className="block text-[15px] font-semibold text-foreground">
            Approve clean files automatically: {busy ? "saving…" : on ? "On" : "Off"}
          </b>
          {on
            ? "A file goes straight into the reports when every row passes, debits equal credits, nothing looks unusual and each account has at least three earlier months to compare with. Anything else waits for you."
            : "Every file waits for you to approve it. Turn on to let clean files go straight into the reports."}
        </span>
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          Could not save: {error}
        </p>
      )}
    </div>
  )
}
