/**
 * The first worksheet of an .xlsx file → a grid of text cells, so an Excel
 * export goes through exactly the same reading as a CSV. Dates become
 * YYYY-MM-DD, formulas give their last calculated value, numbers keep their
 * value (not the cell's display format). exceljs loads only when an Excel
 * file is picked.
 */
import type { CellValue } from "exceljs"

const MAX_ROWS = 20000

function isoDate(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`
}

function cellText(v: CellValue): string {
  if (v == null) return ""
  if (v instanceof Date) return isoDate(v)
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6)
  if (typeof v === "string") return v.trim()
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE"
  if (typeof v === "object") {
    if ("richText" in v)
      return v.richText
        .map((t) => t.text)
        .join("")
        .trim()
    if ("formula" in v || "sharedFormula" in v) return cellText((v as { result?: CellValue }).result ?? null)
    if ("text" in v) return String(v.text ?? "").trim()
    if ("error" in v) return ""
  }
  return String(v).trim()
}

export async function readXlsxGrid(data: ArrayBuffer): Promise<string[][]> {
  const ExcelJS = (await import("exceljs")).default
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(data)
  } catch {
    throw new Error(
      "This Excel file could not be opened. Save it again as .xlsx (or as CSV) and upload that.",
    )
  }
  const ws = wb.worksheets.find((s) => s.state === "visible") ?? wb.worksheets[0]
  if (!ws) return []
  if (ws.actualRowCount > MAX_ROWS) {
    throw new Error(
      `The first sheet has more than ${MAX_ROWS.toLocaleString("en")} rows. Upload one month at a time.`,
    )
  }
  const grid: string[][] = []
  ws.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = []
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cells[col - 1] = cellText(cell.value)
    })
    for (let i = 0; i < cells.length; i++) cells[i] ??= ""
    if (cells.some((c) => c !== "")) grid.push(cells)
  })
  return grid
}
