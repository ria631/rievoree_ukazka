import { useEffect, useEffectEvent, useMemo, useState } from "react"
import { AlertTriangle, Check, Columns3, Eye, EyeOff } from "lucide-react"
import { SimpleSelect } from "@/components/ui/select"
import { mapColumns, readFileGrid, isReadableFile, type AmountMode } from "@/lib/data/parseCsv"
import { DEFAULT_RULES, type RulesetRules } from "@/lib/data/useRuleset"

/**
 * Column mapping — when a file is chosen, read its header row (plus a few sample
 * data rows) and let the user say which of their columns is the account code,
 * date, debit/credit, etc. To make mapping easy even with cryptic or foreign
 * headers, the picker shows a live sample value for every column, and the user
 * picks how amounts are stored (separate debit/credit vs a single signed amount).
 * The chosen mapping is handed up as header_aliases (+ amount mode); the upload
 * step publishes it on the entity's ruleset so the parser reads the right columns.
 * CSV and Excel are read the same way (src/lib/data/parseCsv.ts).
 */

const MAP_FIELDS: { key: string; label: string; required?: boolean; hint?: string }[] = [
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

async function readPreview(file: File): Promise<Parsed> {
  const grid = await readFileGrid(file)
  if (grid.length === 0) return { headers: [], samples: [] }
  const headers = grid[0]
  const samples: string[][] = headers.map(() => [])
  for (const cells of grid.slice(1, SAMPLE_ROWS + 1)) {
    headers.forEach((_, i) => {
      if (cells[i]) samples[i].push(cells[i])
    })
  }
  return { headers, samples }
}

/** Best guess of field → column: the company's remembered names first, then
 *  common English, Slovak and Czech headers (the same matching as the parser). */
function guessMapping(headers: string[], rules: RulesetRules): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [col, field] of mapColumns(headers, rules.header_aliases)) out[field] = headers[col]
  return out
}

/** Truncated first sample value for a header, for inline previews. */
function sampleFor(parsed: Parsed, header: string): string {
  const i = parsed.headers.indexOf(header)
  const v = i >= 0 ? (parsed.samples[i]?.[0] ?? "") : ""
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
  const readable = !!file && isReadableFile(file.name)
  const headers = parsed.headers

  // The parent's callbacks and the latest rules, without re-running the effects below.
  const emit = useEffectEvent((aliases: Record<string, string[]> | null, mode: AmountMode | null) => {
    onChange(aliases)
    onAmountMode?.(mode)
  })
  const guess = useEffectEvent((found: string[]) => guessMapping(found, rules ?? DEFAULT_RULES))

  // Read headers + sample rows when a file is chosen.
  useEffect(() => {
    let active = true
    setExpanded(false)
    if (!file || !readable) {
      setParsed({ headers: [], samples: [] })
      setMap({})
      emit(null, null)
      return
    }
    readPreview(file)
      .catch(() => ({ headers: [], samples: [] }))
      .then((p) => {
        if (!active) return
        setParsed(p)
        const guessed = guess(p.headers)
        setMap(guessed)
        // Default the amount layout to whatever the guess found (signed amount vs split).
        setAmountMode(guessed.amount && !guessed.debit && !guessed.credit ? "signed" : "split")
      })
    return () => {
      active = false
    }
  }, [file, readable])

  // The company's remembered column names can arrive after the file was
  // picked (company chosen second): fill in only what's still unmatched.
  useEffect(() => {
    if (!rules || parsed.headers.length === 0) return
    const guessed = guessMapping(parsed.headers, rules)
    setMap((m) => {
      const next = { ...m }
      let changed = false
      for (const [k, v] of Object.entries(guessed))
        if (!next[k]) {
          next[k] = v
          changed = true
        }
      return changed ? next : m
    })
  }, [rules, parsed.headers])

  // Emit the mapping as header_aliases (+ amount mode) whenever it changes.
  useEffect(() => {
    if (!readable || headers.length === 0) {
      emit(null, null)
      return
    }
    const aliases: Record<string, string[]> = {}
    for (const [field, col] of Object.entries(map)) {
      if (!col) continue
      // Only emit the amount fields relevant to the chosen layout.
      if (amountMode === "signed" && (field === "debit" || field === "credit")) continue
      if (amountMode === "split" && field === "amount") continue
      aliases[field] = [col]
    }
    emit(Object.keys(aliases).length ? aliases : null, amountMode)
  }, [map, headers, readable, amountMode])

  // Fields shown depend on the amount layout the user picked.
  const fields = useMemo(
    () =>
      MAP_FIELDS.filter((f) =>
        amountMode === "signed" ? f.key !== "debit" && f.key !== "credit" : f.key !== "amount",
      ),
    [amountMode],
  )

  if (!file) return null

  if (!readable) {
    return (
      <p role="alert" className="mt-3 text-sm leading-relaxed text-destructive">
        This file type can't be read. Upload a CSV or an Excel .xlsx file (an old .xls opens in Excel and
        saves as .xlsx).
      </p>
    )
  }
  if (headers.length === 0) return null

  // Everything the upload needs was recognised → one line, the details on request.
  const ok =
    !!map.account_code &&
    !!map.txn_date &&
    (amountMode === "signed" ? !!map.amount : !!(map.debit || map.credit))
  const found = MAP_FIELDS.filter(
    (f) => map[f.key] && !(amountMode === "signed" ? ["debit", "credit"] : ["amount"]).includes(f.key),
  )
  if (ok && !expanded) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-accent/[0.07] px-4 py-3 text-sm ring-1 ring-accent/25">
        <Check className="size-4 flex-none text-accent" strokeWidth={3} />
        <b className="font-semibold text-foreground">All columns recognised</b>
        <span className="text-muted-foreground">{found.map((f) => f.label.toLowerCase()).join(", ")}</span>
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="ml-auto font-semibold text-accent underline-offset-4 hover:underline"
        >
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
  const usedCols = new Set(
    Object.entries(map)
      .filter(([, v]) => v)
      .map(([, v]) => v),
  )

  return (
    <div className="mt-4 rounded-xl border border-border bg-background/40 p-4">
      {!ok && (
        <p
          role="status"
          className="mb-3 flex items-start gap-2 rounded-lg bg-[#E8C55A]/10 px-3 py-2.5 text-sm text-foreground ring-1 ring-[#E8C55A]/35"
        >
          <AlertTriangle className="mt-0.5 size-4 flex-none text-[#E8C55A]" />
          <span>
            Some columns weren't recognised. For each item below, pick the column of your file that holds it —
            the grey text shows a value from your file.
          </span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Columns3 className="size-4 text-accent" />
        <h3 className="text-sm font-semibold text-foreground">
          Which column is which? <span className="font-normal text-muted-foreground">· {file.name}</span>
        </h3>
        {ok && (
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="ml-auto rounded-md bg-accent px-3 py-1 text-[13px] font-semibold text-accent-foreground transition hover:brightness-110"
          >
            Done
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowPreview((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 font-mono text-[11.5px] tracking-widest text-muted-foreground uppercase transition hover:bg-secondary"
        >
          {showPreview ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
          {showPreview ? "Hide data" : "Preview data"}
        </button>
      </div>

      {/* How are amounts stored? — a second way to map money columns. */}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="font-mono text-[11.5px] tracking-widest text-muted-foreground uppercase">
          Amounts
        </span>
        <div className="inline-flex overflow-hidden rounded-lg border border-border">
          {(
            [
              ["split", "Separate Debit & Credit"],
              ["signed", "One signed Amount"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setAmountMode(mode)}
              className={
                "px-3 py-1.5 font-mono text-[11.5px] tracking-widest uppercase transition " +
                (amountMode === mode
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:bg-secondary")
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
                  <th
                    key={i}
                    className={"px-3 py-2 whitespace-nowrap " + (usedCols.has(h) ? "text-accent" : "")}
                  >
                    {h || `col${i}`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: Math.max(0, ...parsed.samples.map((s) => s.length)) }).map((_, r) => (
                <tr key={r} className="border-t border-border/60">
                  {headers.map((_, i) => (
                    <td key={i} className="px-3 py-1.5 whitespace-nowrap text-foreground/80">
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
              <span className="font-mono text-[11.5px] tracking-widest text-muted-foreground uppercase">
                {f.label}
                {f.required && <span className="text-accent"> *</span>}
              </span>
              <SimpleSelect
                size="default"
                className="w-full"
                aria-label={f.label}
                value={chosen || NONE}
                onValueChange={(v) => setMap((m) => ({ ...m, [f.key]: v === NONE ? "" : v }))}
                options={options}
              />
              <span className="font-mono text-[11.5px] leading-tight text-muted-foreground">
                {chosen ? (
                  <>
                    → <span className="text-foreground/80">{preview || "(empty in sample)"}</span>
                  </>
                ) : (
                  f.hint
                )}
              </span>
            </label>
          )
        })}
      </div>
      <p className="mt-3 text-[13.5px] leading-relaxed text-muted-foreground">
        <span className="text-accent">*</span> required. Your choice is remembered for this company's next
        upload.
      </p>
    </div>
  )
}
