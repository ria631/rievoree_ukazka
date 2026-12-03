import { describe, expect, it } from "vitest"
import { journalSpec, plSpec } from "./specs"
import type { PlRow } from "@/lib/data/pl"

describe("Excel report specs", () => {
  it("P&L variance is positive when better than budget, for revenue and costs alike", () => {
    const model: PlRow[] = [
      { kind: "section", id: "rev", label: "Revenue" },
      { kind: "line", sectionId: "rev", code: "4000", label: "Rental income", actual: 90, budget: 100, monthly: [], favorableUp: true },
      { kind: "section", id: "opex", label: "Costs" },
      { kind: "line", sectionId: "opex", code: "5000", label: "Utilities", actual: 80, budget: 100, monthly: [], favorableUp: false },
    ]
    const sheet = plSpec({ scope: "All companies (1)", periodLabel: "YTD 2026", model, trend: [], hasBudget: true }).sheets[0]
    const rent = sheet.rows.find((r) => String(r.line).startsWith("4000"))!
    const util = sheet.rows.find((r) => String(r.line).startsWith("5000"))!
    expect(rent.variance).toBe(-10) // less revenue than planned → worse
    expect(util.variance).toBe(20) //  less cost than planned → better
    expect(sheet.rows[0]._kind).toBe("section")
  })

  it("journal: one row per month and document type across companies", () => {
    const row = (entity: string, docs: number) => ({ entity_id: entity, period: "2026-09-01", doc_type: "SI", docs, lines: docs * 2, debit: docs * 10, credit: docs * 10, unbalanced: 0 })
    const spec = journalSpec({ scope: "All companies (2)", periodLabel: "All months", tb: { lines: [], debit: 0, credit: 0 }, summary: [row("a", 3), row("b", 4)] })
    const docs = spec.sheets[1].rows
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({ type: "Sales invoices", docs: 7, lines: 14, debit: 70 })
  })

  it("file names name the report, the companies and the period", () => {
    const spec = journalSpec({ scope: "Danube Office Park s.r.o.", periodLabel: "Sep 2026", tb: { lines: [], debit: 0, credit: 0 }, summary: [] })
    expect(spec.fileName).toBe("X-Ray Journal - Danube Office Park - Sep 2026")
  })
})
