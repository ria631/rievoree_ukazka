import { describe, expect, it } from "vitest"
import { docLabel, trialBalance, volumeByMonth } from "./journal"
import type { JournalMonth } from "./useJournal"
import type { ReportRow } from "./useReport"

const month = (period: string, doc_type: string, docs: number): JournalMonth => ({
  entity_id: "e1",
  period,
  doc_type,
  docs,
  lines: docs * 2,
  debit: 0,
  credit: 0,
  unbalanced: 0,
})

const row = (period: string, code: string, debit: number, credit: number): ReportRow => ({
  entity_id: "e1",
  period,
  account_code: code,
  account_name: `Account ${code}`,
  account_type: "expense",
  debit,
  credit,
  net: debit - credit,
})

describe("volumeByMonth", () => {
  it("puts each month's documents in its own row, one key per document type", () => {
    const out = volumeByMonth(
      [month("2026-08-01", "SI", 12), month("2026-09-01", "SI", 10), month("2026-09-01", "BS", 4)],
      ["2026-08", "2026-09"],
    )
    expect(out).toEqual([
      { month: "2026-08", SI: 12 },
      { month: "2026-09", SI: 10, BS: 4 },
    ])
  })

  it("adds up the companies of one month and skips months outside the range", () => {
    const out = volumeByMonth(
      [
        month("2026-09-01", "PI", 3),
        { ...month("2026-09-01", "PI", 5), entity_id: "e2" },
        month("2026-01-01", "PI", 99),
      ],
      ["2026-09"],
    )
    expect(out).toEqual([{ month: "2026-09", PI: 8 }])
  })
})

describe("trialBalance", () => {
  const rows = [
    row("2026-09-01", "602000", 0, 1000),
    row("2026-09-01", "221000", 1000, 0),
    row("2026-08-01", "221000", 500, 0),
    row("2026-08-01", "602000", 0, 500),
    row("2026-07-01", "221000", 9999, 0),
  ]

  it("sums each account's turnovers over the chosen months, sorted by code", () => {
    const tb = trialBalance(rows, new Set(["2026-08", "2026-09"]))
    expect(tb.lines.map((l) => [l.code, l.debit, l.credit])).toEqual([
      ["221000", 1500, 0],
      ["602000", 0, 1500],
    ])
  })

  it("balances when the book does: total debits equal total credits", () => {
    const tb = trialBalance(rows, new Set(["2026-08", "2026-09"]))
    expect(tb.debit).toBe(1500)
    expect(tb.credit).toBe(1500)
  })

  it("is empty for months with no postings", () => {
    expect(trialBalance(rows, new Set(["2025-01"]))).toEqual({ lines: [], debit: 0, credit: 0 })
  })
})

describe("docLabel", () => {
  it("names known document types and passes unknown ones through", () => {
    expect(docLabel("BS")).toBe("Bank statements")
    expect(docLabel("XX")).toBe("XX")
  })
})
