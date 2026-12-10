/**
 * One CSV reader for every way data comes in: the upload page (browser, via
 * src/lib/data/parseCsv.ts), the webhook connector (Deno) and both test suites.
 * Pure TypeScript with no imports, so Vite and Deno load the same file.
 *
 * Reads what accounting exports really look like: comma, semicolon or tab
 * separators, a UTF-8 BOM, quoted fields (also with line breaks), amounts such
 * as "14,820.40", "14.820,40" or "1 234,56", dates such as 2.10.2026,
 * 02.10.2026, 2026-10-02 or 10/2/2026, and English, Slovak and Czech headers.
 * Anything it cannot read becomes null; the database records that as a row
 * error instead of guessing.
 */

export type AmountMode = "split" | "signed"

export interface ParsedRow {
  row_num: number
  account_code: string | null
  txn_date: string | null
  description: string | null
  debit: number | null
  credit: number | null
  currency: string | null
  raw: Record<string, string>
}

/** Common header names per field (English, Slovak, Czech), compared after
 *  normHeader, so "Účet", "ucet" and "UCET" are one name. */
export const BUILTIN_ALIASES: Record<string, string[]> = {
  account_code: ["account", "account code", "accountcode", "account number", "account no", "acct", "code", "gl account", "konto", "ucet", "cislo uctu"],
  txn_date: ["date", "txn date", "posting date", "transaction date", "doc date", "datum", "datum uctovania"],
  debit: ["debit", "dr", "debet", "md", "ma dat"],
  credit: ["credit", "cr", "kredit", "d", "dal", "dal (d)"],
  amount: ["amount", "value", "suma", "castka"],
  currency: ["currency", "ccy", "cur", "mena"],
  description: ["description", "desc", "memo", "narrative", "note", "text", "popis", "poznamka"],
}

/** "Dátum účtovania", "datum_uctovania" and " DATUM-UCTOVANIA " compare equal. */
export function normHeader(h: string): string {
  return (h ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[_\s-]+/g, " ").trim()
}

/** The separator of the first line (outside quotes): comma, semicolon or tab. */
export function detectDelimiter(text: string): string {
  const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 }
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') inQuotes = !inQuotes
    else if (!inQuotes && (c === "\n" || c === "\r")) {
      if (counts[","] + counts[";"] + counts["\t"] > 0) break
    } else if (!inQuotes && c in counts) counts[c]++
  }
  const [best, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  return n > 0 ? best : ","
}

/** Text → rows of trimmed cells (the header row first). Blank rows are dropped.
 *  A quote opens a quoted cell only at the cell's start; elsewhere it is text,
 *  as Excel reads =HYPERLINK("x"). */
export function parseCsvGrid(text: string, delimiter = detectDelimiter(text)): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const rows: string[][] = []
  let row: string[] = []
  let cur = ""
  let inQuotes = false
  const endCell = () => { row.push(cur.trim()); cur = "" }
  const endRow = () => {
    endCell()
    if (row.some((c) => c !== "")) rows.push(row)
    row = []
  }
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { cur += '"'; i++ } else inQuotes = false
      } else cur += c
    } else if (c === '"' && cur.trim() === "") { cur = ""; inQuotes = true }
    else if (c === delimiter) endCell()
    else if (c === "\n") endRow()
    else if (c === "\r") { if (src[i + 1] !== "\n") endRow() }
    else cur += c
  }
  if (cur !== "" || row.length) endRow()
  return rows
}

/**
 * An amount the way accounting exports write it: "14,820.40" and "14.820,40"
 * are both 14820.4, "1234,56" is 1234.56, spaces and apostrophes group thousands. With both
 * separators the last one is the decimal point; a lone separator followed by
 * groups of exactly three digits groups thousands ("1,234", "1.234.567").
 */
export function parseAmount(value: string | null | undefined): number | null {
  if (value == null) return null
  let s = String(value).trim().replace(/[\s']/g, "")
  if (s === "") return null
  const lastComma = s.lastIndexOf(","), lastDot = s.lastIndexOf(".")
  if (lastComma >= 0 && lastDot >= 0) {
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "")
  } else if (lastComma >= 0) {
    s = /^[+-]?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".")
  } else if (/^[+-]?\d{1,3}(\.\d{3}){2,}$/.test(s)) {
    s = s.replace(/\./g, "")
  }
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

const DATE_PATTERNS: Record<string, { re: RegExp; y: number; m: number; d: number }> = {
  "YYYY-MM-DD": { re: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, y: 1, m: 2, d: 3 },
  "YYYY/MM/DD": { re: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, y: 1, m: 2, d: 3 },
  "DD.MM.YYYY": { re: /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})$/, y: 3, m: 2, d: 1 },
  "MM/DD/YYYY": { re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, y: 3, m: 1, d: 2 },
  "DD/MM/YYYY": { re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, y: 3, m: 2, d: 1 },
}

export const DEFAULT_DATE_FORMATS = ["YYYY-MM-DD", "DD.MM.YYYY", "MM/DD/YYYY"]

/** A date in one of `formats` → "YYYY-MM-DD"; a trailing time ("0:00") is ignored. */
export function parseDate(value: string | null | undefined, formats: string[] = DEFAULT_DATE_FORMATS): string | null {
  if (value == null) return null
  const v = String(value).trim().replace(/[ T]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?Z?$/, "")
  if (v === "") return null
  for (const fmt of formats) {
    const p = DATE_PATTERNS[fmt]
    const m = p ? v.match(p.re) : null
    if (!p || !m) continue
    const year = Number(m[p.y]), month = Number(m[p.m]), day = Number(m[p.d])
    const dt = new Date(Date.UTC(year, month - 1, day))
    if (dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    }
  }
  return null
}

/** Column index → field: the company's aliases first, then the common names. */
export function mapColumns(headers: string[], aliases: Record<string, string[]> = {}): Map<number, string> {
  const map = new Map<number, string>()
  const taken = new Set<string>()
  for (const source of [aliases, BUILTIN_ALIASES]) {
    const byName = new Map<string, string>()
    for (const [field, list] of Object.entries(source)) {
      if (!byName.has(normHeader(field))) byName.set(normHeader(field), field)
      for (const a of list ?? []) if (!byName.has(normHeader(a))) byName.set(normHeader(a), field)
    }
    headers.forEach((h, i) => {
      const field = byName.get(normHeader(h))
      if (field && !taken.has(field) && !map.has(i)) { map.set(i, field); taken.add(field) }
    })
  }
  return map
}

export interface RowOptions {
  aliases?: Record<string, string[]>
  dateFormats?: string[]
  /** "auto": a single Amount column without Debit/Credit is read as signed. */
  amountMode?: AmountMode | "auto"
}

/** Header row + data rows → rows for the staging table. */
export function rowsFromGrid(grid: string[][], opts: RowOptions = {}): { rows: ParsedRow[]; mappedFields: string[]; headers: string[] } {
  if (grid.length === 0) return { rows: [], mappedFields: [], headers: [] }
  const headers = grid[0]
  const fieldByCol = mapColumns(headers, opts.aliases)
  const mapped = new Set(fieldByCol.values())
  const mode: AmountMode = opts.amountMode === "auto" || opts.amountMode == null
    ? (mapped.has("amount") && !mapped.has("debit") && !mapped.has("credit") ? "signed" : "split")
    : opts.amountMode

  const rows: ParsedRow[] = []
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r]
    const raw: Record<string, string> = {}
    const field: Record<string, string> = {}
    headers.forEach((h, i) => {
      const val = cells[i] ?? ""
      raw[h || `col${i}`] = val
      const f = fieldByCol.get(i)
      if (f) field[f] = val
    })

    let debit: number | null = null
    let credit: number | null = null
    if (mode === "signed") {
      const amt = parseAmount(field["amount"])
      if (amt != null) { if (amt >= 0) { debit = amt; credit = 0 } else { debit = 0; credit = -amt } }
    } else {
      debit = parseAmount(field["debit"])
      credit = parseAmount(field["credit"])
    }

    rows.push({
      row_num: r,
      account_code: (field["account_code"] ?? "").trim() || null,
      txn_date: parseDate(field["txn_date"], opts.dateFormats),
      description: (field["description"] ?? "").trim() || null,
      debit,
      credit,
      currency: (field["currency"] ?? "").trim().toUpperCase().slice(0, 3) || null,
      raw,
    })
  }
  return { rows, mappedFields: [...mapped], headers }
}

/** CSV text → rows for the staging table. */
export function parseCsvRows(text: string, opts: RowOptions = {}) {
  return rowsFromGrid(parseCsvGrid(text), opts)
}
