import { assertEquals } from "jsr:@std/assert@1"
import { detectDelimiter, parseAmount, parseCsvRows, parseDate } from "./csv.ts"
import { normalizeJsonRows, parseCsv } from "./connectors.ts"

Deno.test("a Slovak export reads the same in the webhook as on the upload page", () => {
  const { rows } = parseCsvRows("Účet;Dátum;MD;Dal\n5000;2.10.2026;1350,50;0", { dateFormats: ["YYYY-MM-DD", "DD.MM.YYYY"] })
  assertEquals(rows[0].account_code, "5000")
  assertEquals(rows[0].txn_date, "2026-10-02")
  assertEquals(rows[0].debit, 1350.5)
  assertEquals(rows[0].credit, 0)
})

Deno.test("separators, amounts and dates", () => {
  assertEquals(detectDelimiter('"a;b",c,d\n1;2'), ",")
  assertEquals(detectDelimiter("a\tb\tc"), "\t")
  assertEquals([parseAmount("14,820.40"), parseAmount("14.820,40"), parseAmount("1 234,56"), parseAmount("(100)")], [14820.4, 14820.4, 1234.56, null])
  assertEquals(parseDate("31/12/2026", ["DD/MM/YYYY"]), "2026-12-31")
  assertEquals(parseDate("2026-02-30"), null)
})

Deno.test("webhook CSV: a signed Amount column, formula cells defused in raw", () => {
  const rows = parseCsv("Account,Date,Amount,Description\n5000,02/10/2026,-250,=HYPERLINK(\"x\")\n")
  assertEquals(rows[0].txn_date, "2026-10-02")
  assertEquals([rows[0].debit, rows[0].credit], [0, 250])
  assertEquals(rows[0].description, '=HYPERLINK("x")')
  assertEquals(rows[0].raw["Description"], `'=HYPERLINK("x")`)
  assertEquals("row_num" in rows[0], false)
})

Deno.test("webhook JSON rows are read with the same rules", () => {
  const [a, b, c] = normalizeJsonRows([
    { account_code: 5000, txn_date: "2.10.2026", debit: "1 234,50", credit: 0, currency: " eur " },
    { account_code: "2000", txn_date: "2026-10-02", amount: -1234.5 },
    "not a row",
  ])
  assertEquals([a.account_code, a.txn_date, a.debit, a.credit, a.currency], ["5000", "2026-10-02", 1234.5, 0, "EUR"])
  assertEquals([b.debit, b.credit, b.currency], [0, 1234.5, null])
  assertEquals([c.account_code, c.txn_date, c.debit], [null, null, null])
})
