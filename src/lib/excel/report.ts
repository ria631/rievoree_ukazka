/**
 * Excel export of a report page — a designed workbook, not a raw dump:
 *
 *   ┌────────────────────────────────────────────┐
 *   │ Report title                (dark band)     │
 *   │ Companies · period          (lime on dark)  │
 *   │ Exported … · sample data                    │
 *   │ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐         │  ← key figures (optional)
 *   │ │188 k€│ │149 k€│ │79.3 %│ │713 k€│         │
 *   │ └──────┘ └──────┘ └──────┘ └──────┘         │
 *   │ HEADER ROW (dark, frozen, repeats in print) │
 *   │ rows: zebra · sections · bold subtotals ·   │
 *   │       double-ruled totals · data bars       │
 *   └────────────────────────────────────────────┘
 *
 * Columns size themselves to their content; wide sheets freeze the first
 * column; every sheet prints landscape, fitted to width, with page numbers.
 *
 * ExcelJS is loaded only when someone presses Export, so it costs the page
 * nothing until then. Each report page describes its sheets (ReportSpec, built
 * in specs.ts); this file turns that description into the workbook.
 */
import type { DataBarRuleType, PaperSize } from "exceljs"
import { dLong, localDay } from "@/lib/data/period"
import { downloadBlob } from "@/lib/download"

export type ColFormat = "eur" | "pct" | "int" | "num1" | "text" | "date"

export interface Col {
  header: string
  key: string
  width?: number
  format?: ColFormat
  /** Text columns holding numbers-as-words (e.g. "88.1 %") can align right. */
  align?: "right"
}

/** How a row is drawn: a section heading, an indented line, a subtotal, a grand total. */
export type RowKind = "section" | "line" | "subtotal" | "total"

export type Cell = string | number | null | undefined
/** `_format` overrides the column formats for the row's numeric cells (a summary of mixed units, a row of shares). */
export type Row = Record<string, Cell> & { _kind?: RowKind; _format?: ColFormat }

/** A key figure shown as a card above the table. */
export interface Kpi {
  label: string
  value: number | null
  format: ColFormat
  /** A small line under the label, e.g. "vs budget +4.2 %". */
  sub?: string
  tone?: "good" | "bad"
}

export interface SheetSpec {
  name: string
  /** Shown in the title band (defaults to the report title). */
  heading?: string
  /** Up to four key figures, shown as cards above the table. */
  kpis?: Kpi[]
  columns: Col[]
  rows: Row[]
  /** A short note under the table (e.g. how a figure is defined). */
  note?: string
  /** List sheets get filters on the header row; statements don't. */
  filter?: boolean
  /** Columns that get in-cell data bars (keys). */
  bars?: string[]
}

export interface ReportSpec {
  /** File name without extension. */
  fileName: string
  title: string
  /** e.g. "All companies (4)" or one company's name. */
  scope: string
  /** e.g. "YTD 2026", "As at 30 Sep 2026". */
  period: string
  sheets: SheetSpec[]
}

const C = {
  ink: "FF0B2423",
  inkText: "FFFFFFFF",
  lime: "FFA3E635",
  accent: "FF5E8F12",
  sub: "FF5B6B65",
  zebra: "FFF5F8F6",
  section: "FFE4EDE7",
  rule: "FFD5DED9",
  card: "FFF1F6EE",
  good: "FF2E7D32",
  bad: "FFC62828",
  bar: "FFC5E1A5",
}

const FMT: Record<ColFormat, string | undefined> = {
  eur: '#,##0 "€";[Red]-#,##0 "€";"–"',
  pct: '0.0%;[Red]-0.0%;"–"',
  int: '#,##0;[Red]-#,##0;"–"',
  num1: '0.0;[Red]-0.0;"–"',
  text: undefined,
  date: "d mmm yyyy",
}

const KPI_FMT: Record<ColFormat, string | undefined> = {
  eur: '#,##0 "€";[Red]-#,##0 "€"',
  pct: "0.0%;[Red]-0.0%",
  int: "#,##0",
  num1: "0.0",
  text: undefined,
  date: "d mmm yyyy",
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** How a value reads in the cell, for sizing the column. */
function shown(v: Cell, f?: ColFormat): string {
  if (v === null || v === undefined) return ""
  if (typeof v !== "number") return String(v)
  if (f === "pct") return `${(v * 100).toFixed(1)}%`
  if (f === "num1") return v.toFixed(1)
  return `${Math.round(v).toLocaleString("en-GB")}${f === "eur" ? " €" : ""}`
}

const right = (c: Col) => c.align === "right" || (!!c.format && c.format !== "text")

const safeSheetName = (s: string) => s.replace(/[\\/?*[\]:]/g, " ").slice(0, 31)
/** File names stay plain ASCII: browsers drop a download name with characters
 *  like "–" and fall back to "download". Accents are removed (Účet → Ucet). */
const safeFileName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()

const colLetter = (n: number) => {
  let s = ""
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

export async function downloadReport(spec: ReportSpec): Promise<void> {
  const ExcelJS = (await import("exceljs")).default
  const wb = new ExcelJS.Workbook()
  wb.creator = "X-Ray (sample data)"
  wb.created = new Date()
  const exported = dLong(localDay(new Date()))

  for (const sh of spec.sheets) {
    const n = sh.columns.length
    const kpis = (sh.kpis ?? []).slice(0, 4)
    const hdr = kpis.length ? 10 : 6 // the table header's row
    const wide = n > 8

    const ws = wb.addWorksheet(safeSheetName(sh.name), {
      views: [{ state: "frozen", ySplit: hdr, xSplit: wide ? 1 : 0, showGridLines: false }],
      // Very wide sheets (12 months + totals) print on A3 so the figures stay legible.
      pageSetup: {
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        paperSize: (n > 12 ? 8 : 9) as PaperSize, // 8 = A3, 9 = A4
        margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 },
      },
      properties: { defaultRowHeight: 19, tabColor: { argb: kpis.length ? C.lime : C.ink } },
      headerFooter: {
        oddFooter: `&L&8&K5B6B65X-Ray · ${spec.scope.replace(/&/g, "&&")} · sample data&R&8&K5B6B65Page &P of &N`,
      },
    })
    ws.pageSetup.printTitlesRow = `${hdr}:${hdr}`

    // Column widths from the content (header and values), within sensible bounds.
    const widths = sh.columns.map((c, i) => {
      const longest = Math.max(
        c.header.length * 0.95,
        ...sh.rows.map((r) => shown(r[c.key], r._format ?? c.format).length),
      )
      return c.width ?? Math.min(Math.max(longest + 3, 8), i === 0 ? 48 : 34)
    })
    // Key-figure cards sit on the table's columns, so each card spans as many
    // columns as it needs to be about 22 characters wide (extra columns past the
    // table if it runs out).
    const cards: [number, number][] = []
    let at = 1
    for (let k = 0; k < kpis.length; k++) {
      const from = at
      let w = 0
      while (w < 22) {
        w += widths[at - 1] ?? 22
        at++
      }
      cards.push([from, at - 1])
    }
    const span = Math.max(n, at - 1, 4)
    ws.columns = sh.columns.map((c, i) => ({ key: c.key, width: widths[i] }))
    for (let i = n + 1; i <= span; i++) ws.getColumn(i).width = 22

    // ── Title band ──
    const band = (r: number, h: number) => {
      ws.getRow(r).height = h
      for (let c = 1; c <= span; c++)
        ws.getCell(r, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.ink } }
    }
    band(1, 34)
    band(2, 22)
    ws.mergeCells(1, 1, 1, span)
    ws.mergeCells(2, 1, 2, span)
    ws.mergeCells(3, 1, 3, span)
    Object.assign(ws.getCell(1, 1), {
      value: sh.heading ?? spec.title,
      font: { name: "Calibri", size: 18, bold: true, color: { argb: C.inkText } },
      alignment: { vertical: "middle", indent: 1 },
    })
    Object.assign(ws.getCell(2, 1), {
      value: `${spec.scope}   ·   ${spec.period}`,
      font: { name: "Calibri", size: 11, bold: true, color: { argb: C.lime } },
      alignment: { vertical: "top", indent: 1 },
    })
    Object.assign(ws.getCell(3, 1), {
      value: `Exported ${exported} from X-Ray  ·  sample data from the public demo`,
      font: { name: "Calibri", size: 9, italic: true, color: { argb: C.sub } },
      alignment: { vertical: "middle", indent: 1 },
    })
    ws.getRow(3).height = 20

    // ── Key figures ──
    if (kpis.length) {
      ws.getRow(5).height = 30
      ws.getRow(6).height = 28
      ws.getRow(7).height = 26
      kpis.forEach((k, i) => {
        const [c1, c2] = cards[i]
        const tone = k.tone === "bad" ? C.bad : k.tone === "good" ? C.good : C.lime
        for (const r of [5, 6, 7]) {
          // Style the merged block through its first cell only: in ExcelJS a
          // style set on any cell of a merge lands on that first cell.
          if (c2 > c1) ws.mergeCells(r, c1, r, c2)
          const cell = ws.getCell(r, c1)
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.card } }
          cell.border = { left: { style: "thick", color: { argb: tone } } }
          cell.alignment = {
            vertical: r === 5 ? "bottom" : "top",
            horizontal: "left",
            indent: 1,
            wrapText: r !== 5,
          }
        }
        const v = ws.getCell(5, c1)
        // Whole euros, and never "-0 €"; a zero shows as 0 here, not as a dash.
        v.value = k.value === null ? null : k.format === "eur" ? Math.round(k.value) || 0 : k.value
        if (k.value !== null && KPI_FMT[k.format]) v.numFmt = KPI_FMT[k.format]!
        v.font = {
          name: "Calibri",
          size: 16,
          bold: true,
          color: { argb: k.tone === "bad" ? C.bad : k.tone === "good" ? C.good : C.ink },
        }
        Object.assign(ws.getCell(6, c1), {
          value: k.label,
          font: { name: "Calibri", size: 10, bold: true, color: { argb: C.ink } },
        })
        Object.assign(ws.getCell(7, c1), {
          value: k.sub ?? "",
          font: { name: "Calibri", size: 9, color: { argb: C.sub } },
        })
      })
    }

    // ── Header row ──
    const header = ws.getRow(hdr)
    sh.columns.forEach((c, i) => {
      const cell = header.getCell(i + 1)
      cell.value = c.header
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: C.inkText } }
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.ink } }
      cell.alignment = {
        vertical: "middle",
        horizontal: right(c) ? "right" : "left",
        wrapText: true,
        indent: i === 0 ? 1 : 0,
      }
    })
    header.height = 26

    // ── Rows ──
    const hasSections = sh.rows.some((r) => r._kind === "section")
    let zebra = 0
    sh.rows.forEach((r, ri) => {
      const row = ws.getRow(hdr + 1 + ri)
      const kind = r._kind ?? "line"
      if (kind === "line") zebra++
      else zebra = 0
      row.height = kind === "total" ? 22 : kind === "section" ? 21 : 19
      sh.columns.forEach((c, ci) => {
        const cell = row.getCell(ci + 1)
        const v = r[c.key]
        // Dates go in as real dates (sortable, filterable), shown as "5 Oct 2026".
        if (c.format === "date" && typeof v === "string" && ISO_DATE.test(v)) {
          cell.value = new Date(`${v}T00:00:00Z`)
          cell.numFmt = FMT.date!
        } else {
          cell.value = v === undefined ? null : (v as string | number | null)
          const f = r._format ?? c.format
          const fmt = f ? FMT[f] : undefined
          if (fmt && typeof v === "number") cell.numFmt = fmt
        }
        cell.font = {
          name: "Calibri",
          size: kind === "total" ? 11 : 10,
          bold: kind !== "line",
          color: { argb: kind === "section" ? C.accent : "FF1B2420" },
        }
        cell.alignment = {
          vertical: "middle",
          horizontal: right(c) ? "right" : "left",
          indent: ci === 0 ? (kind === "line" && hasSections ? 2 : 1) : 0,
        }
        if (kind === "section")
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.section } }
        else if (kind === "line" && zebra % 2 === 0)
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.zebra } }
        if (kind === "subtotal") cell.border = { top: { style: "thin", color: { argb: C.rule } } }
        if (kind === "total") {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.card } }
          cell.border = {
            top: { style: "thin", color: { argb: C.ink } },
            bottom: { style: "double", color: { argb: C.ink } },
          }
        }
      })
    })
    const lastLine = hdr + sh.rows.length

    // ── Data bars on chosen columns (lines only, not totals) ──
    for (const key of sh.bars ?? []) {
      const ci = sh.columns.findIndex((c) => c.key === key) + 1
      if (ci < 1 || !sh.rows.length) continue
      const lineRows = sh.rows
        .map((r, i) => ((r._kind ?? "line") === "line" ? hdr + 1 + i : 0))
        .filter(Boolean)
      if (!lineRows.length) continue
      const ref = `${colLetter(ci)}${Math.min(...lineRows)}:${colLetter(ci)}${Math.max(...lineRows)}`
      // exceljs writes a data bar's colour but its types leave the field out.
      const bar: DataBarRuleType & { color: { argb: string } } = {
        type: "dataBar",
        priority: 1,
        gradient: false,
        cfvo: [{ type: "num", value: 0 }, { type: "max" }],
        color: { argb: C.bar },
      }
      ws.addConditionalFormatting({ ref, rules: [bar] })
    }

    if (sh.filter && sh.rows.length)
      ws.autoFilter = { from: { row: hdr, column: 1 }, to: { row: lastLine, column: n } }
    if (sh.note) {
      const r = ws.getRow(lastLine + 2)
      ws.mergeCells(lastLine + 2, 1, lastLine + 2, Math.max(n, 4))
      r.getCell(1).value = sh.note
      r.getCell(1).font = { name: "Calibri", size: 9, italic: true, color: { argb: C.sub } }
      r.getCell(1).alignment = { wrapText: true, vertical: "top", indent: 1 }
      r.height = 30
    }
  }

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
  downloadBlob(blob, `${safeFileName(spec.fileName)}.xlsx`)
}

/** "All companies (4)" or the chosen company's name — the same words the page shows. */
export function scopeName(entityId: string, names: Map<string, string>): string {
  return entityId === "all" ? `All companies (${names.size})` : (names.get(entityId) ?? "One company")
}
