import { describe, expect, it } from "vitest"
import { arApSpec, journalSpec, plSpec, rentRollSpec } from "./specs"
import type { RollKpis } from "@/lib/data/rentroll"
import type { PlRow } from "@/lib/data/pl"

describe("Excel report specs", () => {
  it("P&L variance is positive when better than budget, for revenue and costs alike", () => {
    const model: PlRow[] = [
      { kind: "section", id: "rev", label: "Revenue" },
      {
        kind: "line",
        sectionId: "rev",
        code: "4000",
        label: "Rental income",
        actual: 90,
        budget: 100,
        monthly: [],
        favorableUp: true,
      },
      { kind: "section", id: "opex", label: "Costs" },
      {
        kind: "line",
        sectionId: "opex",
        code: "5000",
        label: "Utilities",
        actual: 80,
        budget: 100,
        monthly: [],
        favorableUp: false,
      },
    ]
    const sheet = plSpec({
      scope: "All companies (1)",
      periodLabel: "YTD 2026",
      model,
      trend: [],
      hasBudget: true,
    }).sheets[0]
    const rent = sheet.rows.find((r) => String(r.line).startsWith("4000"))!
    const util = sheet.rows.find((r) => String(r.line).startsWith("5000"))!
    expect(rent.variance).toBe(-10) // less revenue than planned → worse
    expect(util.variance).toBe(20) //  less cost than planned → better
    expect(sheet.rows[0]._kind).toBe("section")
  })

  it("journal: one row per month, a column per document type, summed across companies", () => {
    const row = (entity: string, type: string, docs: number) => ({
      entity_id: entity,
      period: "2026-09-01",
      doc_type: type,
      docs,
      lines: docs * 2,
      debit: docs * 10,
      credit: docs * 10,
      unbalanced: 0,
    })
    const spec = journalSpec({
      scope: "All companies (2)",
      periodLabel: "All months",
      tb: { lines: [], debit: 0, credit: 0 },
      summary: [row("a", "SI", 3), row("b", "SI", 4), row("a", "BS", 2)],
    })
    const sheet = spec.sheets[1]
    expect(sheet.columns.map((c) => c.header)).toEqual([
      "Month",
      "Sales invoices",
      "Bank statements",
      "Documents",
      "Lines",
      "Debit",
      "Credit",
    ])
    expect(sheet.rows).toHaveLength(2) // September + total
    expect(sheet.rows[0]).toMatchObject({ t_SI: 7, t_BS: 2, docs: 9, lines: 18, debit: 90 })
    expect(sheet.rows[1]).toMatchObject({ _kind: "total", docs: 9 })
  })

  it("trial balance groups accounts by type with a subtotal each, and the first sheet has key figures", () => {
    const tb = {
      lines: [
        { code: "4000", name: "Rental income", type: "revenue", debit: 0, credit: 100 },
        { code: "1100", name: "Receivables", type: "asset", debit: 100, credit: 0 },
      ],
      debit: 100,
      credit: 100,
    }
    const sheet = journalSpec({ scope: "X", periodLabel: "Sep 2026", tb, summary: [] }).sheets[0]
    expect(sheet.rows.map((r) => r._kind ?? "line")).toEqual([
      "section",
      "line",
      "subtotal",
      "section",
      "line",
      "subtotal",
      "total",
    ])
    expect(sheet.rows[0].code).toBe("Assets")
    expect(sheet.kpis?.[3]).toMatchObject({ value: 0, tone: "good" })
  })

  it("rent roll summary keeps numbers numeric, each with its own format", () => {
    const k: RollKpis = {
      gla: 500,
      units: 4,
      letUnits: 2,
      letArea: 300,
      occupancyPct: 60,
      vacantArea: 200,
      passingPa: 36000,
      ervPa: 63600,
      vacantErvPa: 24000,
      walt: 2.83,
      reversionPct: -0.3,
      arrears: 2000,
      expiring12Pa: 12000,
    }
    const summary = rentRollSpec({ scope: "x", asOf: "2026-09-30", rows: [], k, expiry: [] }).sheets[0]
    const row = (label: string) => summary.rows.find((r) => r.k === label)!
    expect(row("Occupancy (by area)")).toMatchObject({ v: 0.6, _format: "pct" })
    expect(row("Reversion (market vs passing)")).toMatchObject({ v: -0.003, _format: "pct" })
    expect(row("Let units")).toMatchObject({ v: 2, _format: "int" })
    expect(row("Passing rent per year")).toMatchObject({ v: 36000, _format: "int" })
    expect(summary.rows.filter((r) => r._kind !== "section").every((r) => typeof r.v === "number")).toBe(true)
  })

  it("aging shares are numbers formatted as percentages", () => {
    const aging = [
      { name: "A", total: 300, buckets: [100, 50, 50, 50, 50] },
      { name: "B", total: 100, buckets: [100, 0, 0, 0, 0] },
    ]
    const sheet = arApSpec({
      scope: "x",
      asOf: "2026-09-30",
      ar: true,
      open: [],
      aging,
      parties: [],
      names: new Map(),
    }).sheets.find((s) => s.name === "Aging")!
    const share = sheet.rows.at(-1)!
    expect(share).toMatchObject({ _format: "pct", total: 1, b0: 0.5, b1: 0.125 })
  })

  it("file names name the report, the companies and the period", () => {
    const spec = journalSpec({
      scope: "Danube Office Park s.r.o.",
      periodLabel: "Sep 2026",
      tb: { lines: [], debit: 0, credit: 0 },
      summary: [],
    })
    expect(spec.fileName).toBe("X-Ray Journal - Danube Office Park - Sep 2026")
  })
})
