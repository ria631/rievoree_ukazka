import { useEffect, useMemo, useState } from "react"
import { AlertTriangle, Check, Columns3, Eye, EyeOff } from "lucide-react"
import { SimpleSelect } from "@/components/ui/select"
import { splitLine, type AmountMode } from "@/lib/data/parseCsv"
import { DEFAULT_RULES, type RulesetRules } from "@/lib/data/useRuleset"

/**
 * Column mapping — when a CSV is chosen, read its header row (plus a few sample
 * data rows) and let the user say which of their columns is the account code,
 * date, debit/credit, etc. To make mapping easy even with cryptic or foreign
 * headers, the picker shows a live sample value for every column, and the user
 * picks how amounts are stored (separate debit/credit vs a single signed amount).
 * The chosen mapping is handed up as header_aliases (+ amount mode); the upload
 * step publishes it on the entity's ruleset so the parser reads the right columns.
 * (XLSX is mapped by header name directly — no client-side parse — so CSV-only.)
 */

export const MAP_FIELDS: { key: string; label: string; required?: boolean; hint?: string }[] = [
  { key: "account_code", label: "Account code", required: true, hint: "e.g. 311000, 4000" },
  { key: "txn_date", label: "Date", required: true, hint: "the posting / transaction date" },
  { key: "debit", label: "Debit", hint: "debit-side amount" },
  { key: "credit", label: "Credit", hint: "credit-side amount" },
  { key: "amount", label: "Amount (signed)", hint: "one column, + debit / − credit" },
  { key: "currency", label: "Currency", hint: "3-letter code, e.g. EUR" },
  { key: "description", label: "Description", hint: "memo / note" },
]

const NONE = "__none__"
const SAMPLE_ROWS = 3

interface Parsed {
  headers: string[]
  /** sample[colIndex] = up to SAMPLE_ROWS example values from the data rows */
  samples: string[][]
}

async function readCsvPreview(file: File): Promise<Parsed> {
  const text = await file.text()
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length)
  if (lines.length === 0) return { headers: [], samples: [] }
  const headers = splitLine(lines[0])
  const samples: string[][] = headers.map(() => [])
  for (let r = 1; r < lines.length && r <= SAMPLE_ROWS; r++) {
    const cells = splitLine(lines[r])
    headers.forEach((_, i) => { if (cells[i]?.trim()) samples[i].push(cells[i].trim()) })
  }
  return { headers, samples }
}

/** Common header names for each field (English, Slovak, Czech), on top of the
 *  company's own remembered aliases — so a usual export needs no matching. */
const BUILTIN_ALIASES: Record<string, string[]> = {
  account_code: ["account", "account code", "account number", "acct", "gl account", "konto", "ucet", "účet", "cislo uctu", "číslo účtu"],
  txn_date: ["date", "posting date", "transaction date", "doc date", "datum", "dátum", "datum uctovania", "dátum účtovania"],
  debit: ["debit", "dr", "md", "ma dat", "má dať"],
  credit: ["credit", "cr", "d", "dal", "dal (d)"],
  amount: ["amount", "value", "suma", "castka", "částka"],
  currency: ["currency", "ccy", "cur", "mena", "měna"],
  description: ["description", "memo", "narrative", "note", "text", "popis", "poznamka", "poznámka"],
}

/** Best-guess a field→column map from the company's aliases plus common names (case-insensitive). */
function guessMapping(headers: string[], rules: RulesetRules): Record<string, string> {
  const lower = new Map(headers.map((h) => [h.trim().toLowerCase(), h]))
  const out: Record<string, string> = {}
  const used = new Set<string>()
  for (const f of MAP_FIELDS) {
    const aliases = [f.key, ...(rules.header_aliases?.[f.key] ?? []), ...(BUILTIN_ALIASES[f.key] ?? [])].map((a) => a.toLowerCase())
    const hit = aliases.map((a) => lower.get(a)).find((h) => h && !used.has(h))
    if (hit) { out[f.key] = hit; used.add(hit) }
  }
  return out
}

/** Truncated first sample value for a header, for inline previews. */
function sampleFor(parsed: Parsed, header: string): string {
  const i = parsed.headers.indexOf(header)
  const v = i >= 0 ? parsed.samples[i]?.[0] ?? "" : ""
  return v.length > 22 ? v.slice(0, 21) + "…" : v
}

export function IngestMapping({
  file,
  rules,
  onChange,
  onAmountMode,
}: {
  file: File | null
  rules: RulesetRules | undefined
  onChange: (aliases: Record<string, string[]> | null) => void
  onAmountMode?: (mode: AmountMode | null) => void
}) {
  const [parsed, setParsed] = useState<Parsed>({ headers: [], samples: [] })
  const [map, setMap] = useState<Record<string, string>>({})
  const [amountMode, setAmountMode] = useState<AmountMode>("split")
  const [showPreview, setShowPreview] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const isCsv = !!file && /\.csv$/i.test(file.name)
  const headers = parsed.headers

  // Parse headers + sample rows when a CSV file is chosen.
  useEffect(() => {
    let active = true
    setExpanded(false)
    if (!file || !isCsv) { setParsed({ headers: [], samples: [] }); setMap({}); onChange(null); onAmountMode?.(null); return }
    readCsvPreview(file).then((p) => {
      if (!active) return
      setParsed(p)
      const guessed = guessMapping(p.headers, rules ?? DEFAULT_RULES)
      setMap(guessed)
      // Default the amount layout to whatever the guess found (signed amount vs split).
      setAmountMode(guessed.amount && !guessed.debit && !guessed.credit ? "signed" : "split")
    })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file])

  // The company's remembered column names can arrive after the file was
  // picked (company chosen second): fill in only what's still unmatched.
  useEffect(() => {
    if (!rules || parsed.headers.length === 0) return
    const guessed = guessMapping(parsed.headers, rules)
    setMap((m) => {
      const next = { ...m }
      let changed = false
      for (const [k, v] of Object.entries(guessed)) if (!next[k]) { next[k] = v; changed = true }
      return changed ? next : m
    })
  }, [rules, parsed.headers])

  // Emit the mapping as header_aliases (+ amount mode) whenever it changes.
  useEffect(() => {
    if (!isCsv || headers.length === 0) { onChange(null); onAmountMode?.(null); return }
    const aliases: Record<string, string[]> = {}
    for (const [field, col] of Object.entries(map)) {
      if (!col) continue
      // Only emit the amount fields relevant to the chosen layout.
      if (amountMode === "signed" && (field === "debit" || field === "credit")) continue
      if (amountMode === "split" && field === "amount") continue
      aliases[field] = [col]
    }
    onChange(Object.keys(aliases).length ? aliases : null)
    onAmountMode?.(amountMode)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, headers, isCsv, amountMode])

  // Fields shown depend on the amount layout the user picked.
  const fields = useMemo(
    () => MAP_FIELDS.filter((f) =>
      amountMode === "signed" ? f.key !== "debit" && f.key !== "credit" : f.key !== "amount"),
    [amountMode],
  )

  if (!file) return null

  if (!isCsv) {
    return (
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Excel columns are matched by their header names automatically. To match columns by hand, upload a CSV.
      </p>
    )
  }
  if (headers.length === 0) return null

  // Everything the upload needs was recognised → one line, the details on request.
  const ok = !!map.account_code && !!map.txn_date && (amountMode === "signed" ? !!map.amount : !!(map.debit || map.credit))
  const found = MAP_FIELDS.filter((f) => map[f.key] && !(amountMode === "signed" ? ["debit", "credit"] : ["amount"]).includes(f.key))
  if (ok && !expanded) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-accent/[0.07] px-4 py-3 text-sm ring-1 ring-accent/25">
        <Check className="size-4 flex-none text-accent" strokeWidth={3} />
        <b className="font-semibold text-foreground">All columns recognised</b>
        <span className="text-muted-foreground">{found.map((f) => f.label.toLowerCase()).join(", ")}</span>
        <button type="button" onClick={() => setExpanded(true)} className="ml-auto font-semibold text-accent underline-offset-4 hover:underline">
          Check or change
        </button>
      </div>
    )
  }

  // Each option shows the column name + a sample value so cryptic headers are identifiable.
  const options = [
    { value: NONE, label: "— none —" },
    ...headers.map((h) => {
      const s = sampleFor(parsed, h)
      return { value: h, label: s ? `${h}  ·  ${s}` : h }
    }),
  ]
  const usedCols = new Set(Object.entries(map).filter(([, v]) => v).map(([, v]) => v))

  return (
    <div className="mt-4 rounded-xl border border-border bg-background/40 p-4">
      {!ok && (
        <p role="status" className="mb-3 flex items-start gap-2 rounded-lg bg-[#E8C55A]/10 px-3 py-2.5 text-sm text-foreground ring-1 ring-[#E8C55A]/35">
          <AlertTriangle className="mt-0.5 size-4 flex-none text-[#E8C55A]" />
          <span>Some columns weren't recognised. For each item below, pick the column of your file that holds it — the grey text shows a value from your file.</span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Columns3 className="size-4 text-accent" />
        <h3 className="text-sm font-semibold text-foreground">
          Which column is which? <span className="font-normal text-muted-foreground">· {file.name}</span>
        </h3>
        {ok && (
          <button type="button" onClick={() => setExpanded(false)}
            className="ml-auto rounded-md bg-accent px-3 py-1 text-[13px] font-semibold text-accent-foreground transition hover:brightness-110">
            Done
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowPreview((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 font-mono text-[11.5px] uppercase tracking-widest text-muted-foreground transition hover:bg-secondary"
        >
          {showPreview ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
          {showPreview ? "Hide data" : "Preview data"}
        </button>
      </div>

      {/* How are amounts stored? — a second way to map money columns. */}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="font-mono text-[11.5px] uppercase tracking-widest text-muted-foreground">Amounts</span>
        <div className="inline-flex overflow-hidden rounded-lg border border-border">
          {([["split", "Separate Debit & Credit"], ["signed", "One signed Amount"]] as const).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setAmountMode(mode)}
              className={
                "px-3 py-1.5 font-mono text-[11.5px] uppercase tracking-widest transition " +
                (amountMode === mode ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-secondary")
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Optional preview of the file's columns + sample values. */}
      {showPreview && (
        <div className="mt-3 overflow-x-auto rounded-lg border border-border bg-card/60">
          <table className="w-full border-collapse text-left font-mono text-[12.5px]">
            <thead>
              <tr className="text-muted-foreground">
                {headers.map((h, i) => (
                  <th key={i} className={"whitespace-nowrap px-3 py-2 " + (usedCols.has(h) ? "text-accent" : "")}>
                    {h || `col${i}`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: Math.max(0, ...parsed.samples.map((s) => s.length)) }).map((_, r) => (
                <tr key={r} className="border-t border-border/60">
                  {headers.map((_, i) => (
                    <td key={i} className="whitespace-nowrap px-3 py-1.5 text-foreground/80">
                      {parsed.samples[i]?.[r] ?? ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map((f) => {
          const chosen = map[f.key] ?? ""
          const preview = chosen ? sampleFor(parsed, chosen) : ""
          return (
            <label key={f.key} className="flex flex-col gap-1.5">
              <span className="font-mono text-[11.5px] uppercase tracking-widest text-muted-foreground">
                {f.label}{f.required && <span className="text-accent"> *</span>}
              </span>
              <SimpleSelect
                size="default" className="w-full" aria-label={f.label}
                value={chosen || NONE}
                onValueChange={(v) => setMap((m) => ({ ...m, [f.key]: v === NONE ? "" : v }))}
                options={options}
              />
              <span className="font-mono text-[11.5px] leading-tight text-muted-foreground">
                {chosen
                  ? <>→ <span className="text-foreground/80">{preview || "(empty in sample)"}</span></>
                  : f.hint}
              </span>
            </label>
          )
        })}
      </div>
      <p className="mt-3 text-[13.5px] leading-relaxed text-muted-foreground">
        <span className="text-accent">*</span> required. Your choice is remembered for this company's next upload.
      </p>
    </div>
  )
}
