/**
 * Excel export of a report page — a real, formatted workbook, not a raw dump:
 * a title block (report, companies, period, export date), a dark header row,
 * euro / percent / number formats, bold subtotals and totals, frozen headers,
 * filters on list sheets, sensible column widths and landscape printing.
 *
 * ExcelJS is loaded only when someone presses Export, so it costs the page
 * nothing until then. Each report page describes its sheets (ReportSpec); this
 * file turns that description into the workbook and downloads it.
 */

export type ColFormat = "eur" | "pct" | "int" | "num1" | "text" | "date"

export interface Col {
  header: string
  key: string
  width?: number
  format?: ColFormat
}

/** How a row is drawn: a section heading, an indented line, a subtotal, a grand total. */
export type RowKind = "section" | "line" | "subtotal" | "total"

export type Cell = string | number | null | undefined
export type Row = Record<string, Cell> & { _kind?: RowKind }

export interface SheetSpec {
  name: string
  /** Shown above the table on this sheet (defaults to the report title). */
  heading?: string
  columns: Col[]
  rows: Row[]
  /** A short note under the table (e.g. how a figure is defined). */
  note?: string
  /** List sheets get filters on the header row; statements don't. */
  filter?: boolean
}

export interface ReportSpec {
  /** File name without extension, e.g. "X-Ray P&L YTD 2026". */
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
  title: "FF0B2423",
  sub: "FF5B6B65",
  zebra: "FFF4F7F5",
  section: "FFE6EEE9",
  line: "FFD5DED9",
  accent: "FF6FA01C",
}

const FMT: Record<ColFormat, string | undefined> = {
  eur: '#,##0 "€";[Red]-#,##0 "€";"–"',
  pct: '0.0%;[Red]-0.0%;"–"',
  int: '#,##0;[Red]-#,##0;"–"',
  num1: '0.0;[Red]-0.0;"–"',
  text: undefined,
  date: "d mmm yyyy",
}

const safeSheetName = (s: string) => s.replace(/[\\/?*[\]:]/g, " ").slice(0, 31)
/** File names stay plain ASCII: browsers drop a download name with characters
 *  like "–" and fall back to "download". Accents are removed (Účet → Ucet). */
const safeFileName = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[–—]/g, "-").replace(/[^\x20-\x7E]/g, "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()

export async function downloadReport(spec: ReportSpec): Promise<void> {
  const ExcelJS = (await import("exceljs")).default
  const wb = new ExcelJS.Workbook()
  wb.creator = "X-Ray (sample data)"
  wb.created = new Date()
  const exported = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })

  for (const sh of spec.sheets) {
    const ws = wb.addWorksheet(safeSheetName(sh.name), {
      views: [{ state: "frozen", ySplit: 5, showGridLines: false }],
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
      properties: { defaultRowHeight: 18 },
    })
    const n = sh.columns.length
    ws.columns = sh.columns.map((c) => ({ key: c.key, width: c.width ?? (c.format === "text" || !c.format ? 24 : 15) }))

    // Title block (rows 1–3), a spacer (row 4), the header (row 5).
    ws.mergeCells(1, 1, 1, Math.max(n, 4))
    ws.getCell(1, 1).value = sh.heading ?? spec.title
    ws.getCell(1, 1).font = { name: "Calibri", size: 16, bold: true, color: { argb: C.title } }
    ws.getRow(1).height = 26
    ws.mergeCells(2, 1, 2, Math.max(n, 4))
    ws.getCell(2, 1).value = `${spec.scope}  ·  ${spec.period}`
    ws.getCell(2, 1).font = { name: "Calibri", size: 11, bold: true, color: { argb: C.accent } }
    ws.mergeCells(3, 1, 3, Math.max(n, 4))
    ws.getCell(3, 1).value = `Exported ${exported} from X-Ray · sample data from the public demo`
    ws.getCell(3, 1).font = { name: "Calibri", size: 9, italic: true, color: { argb: C.sub } }

    const header = ws.getRow(5)
    sh.columns.forEach((c, i) => {
      const cell = header.getCell(i + 1)
      cell.value = c.header
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: C.inkText } }
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.ink } }
      cell.alignment = { vertical: "middle", horizontal: c.format && c.format !== "text" ? "right" : "left", wrapText: true }
    })
    header.height = 24

    sh.rows.forEach((r, ri) => {
      const row = ws.getRow(6 + ri)
      const kind = r._kind ?? "line"
      sh.columns.forEach((c, ci) => {
        const cell = row.getCell(ci + 1)
        const v = r[c.key]
        cell.value = v === undefined ? null : (v as string | number | null)
        const fmt = c.format ? FMT[c.format] : undefined
        if (fmt && typeof v === "number") cell.numFmt = fmt
        cell.font = { name: "Calibri", size: 10, bold: kind !== "line" }
        cell.alignment = { vertical: "middle", horizontal: c.format && c.format !== "text" ? "right" : "left",
          indent: ci === 0 && kind === "line" && sh.rows.some((x) => x._kind === "section") ? 1 : 0 }
        if (kind === "section") cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.section } }
        else if (kind === "line" && ri % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.zebra } }
        if (kind === "subtotal") cell.border = { top: { style: "thin", color: { argb: C.line } } }
        if (kind === "total") cell.border = { top: { style: "thin", color: { argb: C.title } }, bottom: { style: "double", color: { argb: C.title } } }
      })
    })

    if (sh.filter && sh.rows.length) ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: n } }
    if (sh.note) {
      const r = ws.getRow(6 + sh.rows.length + 1)
      r.getCell(1).value = sh.note
      r.getCell(1).font = { name: "Calibri", size: 9, italic: true, color: { argb: C.sub } }
    }
  }

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `${safeFileName(spec.fileName)}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** "All companies (4)" or the chosen company's name — the same words the page shows. */
export function scopeName(entityId: string, names: Map<string, string>): string {
  return entityId === "all" ? `All companies (${names.size})` : (names.get(entityId) ?? "One company")
}
