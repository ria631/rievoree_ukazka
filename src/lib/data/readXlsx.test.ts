import { describe, expect, it } from "vitest"
import ExcelJS from "exceljs"
import { readXlsxGrid } from "./readXlsx"
import { gridToRows } from "./parseCsv"

async function workbook(fill: (ws: ExcelJS.Worksheet) => void): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook()
  fill(wb.addWorksheet("Ledger"))
  wb.addWorksheet("Notes").addRow(["not read"])
  const buf = await wb.xlsx.writeBuffer()
  return buf instanceof ArrayBuffer ? buf : new Uint8Array(buf as ArrayLike<number>).buffer
}

describe("readXlsxGrid", () => {
  it("reads the first sheet: date cells, numbers, formulas and rich text", async () => {
    const data = await workbook((ws) => {
      ws.addRow(["Účet", "Dátum", "Popis", "MD", "Dal"])
      ws.addRow([
        5000,
        new Date(Date.UTC(2026, 9, 2)),
        { richText: [{ text: "Energy " }, { text: "Oct" }] },
        1350.5,
        0,
      ])
      ws.addRow([])
      ws.addRow(["2000", "02.10.2026", "Payables", null, { formula: "D2", result: 1350.5 }])
    })
    const grid = await readXlsxGrid(data)
    expect(grid).toEqual([
      ["Účet", "Dátum", "Popis", "MD", "Dal"],
      ["5000", "2026-10-02", "Energy Oct", "1350.5", "0"],
      ["2000", "02.10.2026", "Payables", "", "1350.5"],
    ])
    const { rows } = gridToRows(grid, {}, ["YYYY-MM-DD", "DD.MM.YYYY"], "split")
    expect(rows.map((r) => [r.account_code, r.txn_date, r.debit, r.credit])).toEqual([
      ["5000", "2026-10-02", 1350.5, 0],
      ["2000", "2026-10-02", null, 1350.5],
    ])
  })

  it("explains a file that is not a workbook", async () => {
    await expect(readXlsxGrid(new TextEncoder().encode("account,date").buffer)).rejects.toThrow(
      /could not be opened/,
    )
  })
})
