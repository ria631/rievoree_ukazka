import ExcelJS from "exceljs"
import { DEMO_STATE, expect, skipTourChooser, test } from "./fixtures"

// Every report page's Excel export, read back cell by cell: no developer
// words, no broken values, a title and a header row on every sheet.
const PAGES = ["/dashboard", "/pl", "/rent-roll", "/receivables", "/budget-flow", "/forecast", "/journal"]
const FORBIDDEN =
  /\bentit(y|ies)\b|\bmigration\b|\bundefined\b|\bNaN\b|\bnull\b|\[object|\bspv\b|\btenant_id\b|\b[a-z]+_[a-z_]+\b/i

test.use({ storageState: DEMO_STATE })

for (const path of PAGES) {
  test(`Excel export reads right: ${path}`, async ({ page }) => {
    await skipTourChooser(page)
    await page.goto(path)
    const button = page.getByRole("button", { name: "Export to Excel" })
    await expect(button).toBeEnabled({ timeout: 20_000 })
    const [download] = await Promise.all([page.waitForEvent("download"), button.click()])
    expect(download.suggestedFilename()).toMatch(/^X-Ray .+\.xlsx$/)

    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(await download.path())
    expect(wb.worksheets.length).toBeGreaterThan(0)
    const bad: string[] = []
    for (const ws of wb.worksheets) {
      if (FORBIDDEN.test(ws.name)) bad.push(`sheet name "${ws.name}"`)
      expect(String(ws.getCell("A1").value ?? "")).not.toBe("")
      ws.eachRow((row, r) =>
        row.eachCell((cell, c) => {
          const v = cell.value
          const text =
            typeof v === "string"
              ? v
              : v && typeof v === "object" && "richText" in v
                ? v.richText.map((t) => t.text).join("")
                : null
          if (typeof v === "number" && !Number.isFinite(v)) bad.push(`${ws.name}!R${r}C${c}: ${v}`)
          if (text && FORBIDDEN.test(text)) bad.push(`${ws.name}!R${r}C${c}: "${text}"`)
        }),
      )
    }
    expect(bad).toEqual([])
  })
}
