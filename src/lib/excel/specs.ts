/**
 * What each report page puts in its Excel file — one function per page, taking
 * the same data the page renders, returning the sheets. Pure functions: no
 * React, no fetching, so they're easy to test (specs.test.ts).
 */
import type { ReportSpec, Row, SheetSpec } from "./report"
import type { PlRow } from "@/lib/data/pl"
import type { RollRow, RollKpis } from "@/lib/data/rentroll"
import type { Invoice } from "@/lib/data/useInvoices"
import type { AgingRow, Counterparty } from "@/lib/data/receivables"
import { BUCKETS } from "@/lib/data/receivables"
import type { CashModel } from "@/lib/data/cashflow"
import type { Forecast } from "@/lib/data/forecast"
import { DOC_TYPES, type TbRow } from "@/lib/data/journal"
import type { MonthPoint, Slice } from "@/lib/data/aggregate"
import type { JournalMonth } from "@/lib/data/useJournal"
import { daysBetween, mLabel, mLong } from "@/lib/data/period"

const short = (n: string) => n.replace(/ s\.r\.o\.$| a\.s\.$/, "")
const file = (report: string, scope: string, period: string) => `X-Ray ${report} - ${short(scope)} - ${period}`
const ratio = (a: number, b: number) => (b ? a / b : null)

/* ───────────── Overview ───────────── */

export function overviewSpec(p: { scope: string; last: string; series: MonthPoint[]; byBuilding: Slice[]; costs: Slice[] }): ReportSpec {
  const lastPt = p.series.at(-1)
  const ltm = p.series.slice(-12)
  const sum = (f: (m: MonthPoint) => number) => ltm.reduce((s, m) => s + f(m), 0)
  const noi12 = sum((m) => m.noi), rev12 = sum((m) => m.revenue)
  const period = `Books closed to ${mLong(p.last)}`
  const summary: SheetSpec = {
    name: "Summary", heading: "Portfolio overview",
    columns: [{ header: "Measure", key: "k", width: 36 }, { header: "Value", key: "v", width: 18, format: "eur" }],
    rows: [
      { _kind: "section", k: `Last month (${mLong(p.last)})` },
      { k: "Revenue", v: lastPt?.revenue ?? 0 },
      { k: "Operating costs", v: lastPt?.opex ?? 0 },
      { _kind: "subtotal", k: "Net operating income (NOI)", v: lastPt?.noi ?? 0 },
      { _kind: "section", k: "Last 12 months" },
      { k: "Revenue", v: rev12 },
      { k: "Net operating income (NOI)", v: noi12 },
      { _kind: "subtotal", k: "Profit before tax", v: sum((m) => m.pbt) },
      { _kind: "section", k: `Balances at ${mLong(p.last)}` },
      { k: "Cash in bank", v: lastPt?.bank ?? 0 },
      { k: "Receivables", v: lastPt?.receivables ?? 0 },
      { k: "Payables", v: lastPt?.payables ?? 0 },
      { k: "Bank loan", v: lastPt?.loan ?? 0 },
    ],
    note: `NOI margin, last 12 months: ${rev12 ? ((noi12 / rev12) * 100).toFixed(1) : "–"} %`,
  }
  const monthly: SheetSpec = {
    name: "Monthly", heading: "Month by month", filter: true,
    columns: [
      { header: "Month", key: "m", width: 12 }, { header: "Revenue", key: "revenue", format: "eur" }, { header: "Operating costs", key: "opex", format: "eur" },
      { header: "NOI", key: "noi", format: "eur" }, { header: "Depreciation", key: "depreciation", format: "eur" }, { header: "Interest", key: "interest", format: "eur" },
      { header: "Profit before tax", key: "pbt", format: "eur" }, { header: "Cash in bank", key: "bank", format: "eur" }, { header: "Receivables", key: "receivables", format: "eur" },
      { header: "Payables", key: "payables", format: "eur" }, { header: "Bank loan", key: "loan", format: "eur" },
    ],
    rows: p.series.map((m) => ({ ...m, m: mLabel(m.month) }) as unknown as Row),
  }
  const total = (xs: Slice[]) => xs.reduce((s, x) => s + x.value, 0)
  const buildings: SheetSpec = {
    name: "NOI by building", heading: "NOI by building, last 12 months",
    columns: [{ header: "Building", key: "name", width: 34 }, { header: "NOI", key: "value", format: "eur", width: 16 }, { header: "Share", key: "share", format: "pct", width: 10 }],
    rows: [...p.byBuilding.map((b) => ({ name: b.name, value: b.value, share: ratio(b.value, total(p.byBuilding)) })), { _kind: "total", name: "Total", value: total(p.byBuilding), share: 1 }],
  }
  const costs: SheetSpec = {
    name: "Operating costs", heading: "Operating costs by account, last 12 months",
    columns: [{ header: "Account", key: "name", width: 34 }, { header: "Cost", key: "value", format: "eur", width: 16 }, { header: "Share", key: "share", format: "pct", width: 10 }],
    rows: [...p.costs.map((c) => ({ name: c.name, value: c.value, share: ratio(c.value, total(p.costs)) })), { _kind: "total", name: "Total", value: total(p.costs), share: 1 }],
  }
  return { fileName: file("Overview", p.scope, mLong(p.last)), title: "Portfolio overview", scope: p.scope, period, sheets: [summary, monthly, buildings, costs] }
}

/* ───────────── P&L ───────────── */

export function plSpec(p: { scope: string; periodLabel: string; model: PlRow[]; trend: string[]; hasBudget: boolean }): ReportSpec {
  const statementRows: Row[] = p.model.map((r) => {
    if (r.kind === "section") return { _kind: "section", line: r.label }
    // Better (+) or worse (−) than budget: more revenue is better, less cost is better.
    const variance = r.favorableUp ? r.actual - r.budget : r.budget - r.actual
    const varPct = p.hasBudget && r.budget ? variance / Math.abs(r.budget) : null
    if (r.kind === "subtotal") return { _kind: r.strong ? "total" : "subtotal", line: r.label, actual: r.actual, budget: p.hasBudget ? r.budget : null, variance: p.hasBudget ? variance : null, varPct }
    return { line: `${r.code}  ${r.label}`, actual: r.actual, budget: p.hasBudget ? r.budget : null, variance: p.hasBudget ? variance : null, varPct }
  })
  const statement: SheetSpec = {
    name: "P&L", heading: `Income statement — ${p.periodLabel}`,
    columns: [
      { header: "Line", key: "line", width: 44 }, { header: "Actual", key: "actual", format: "eur", width: 16 },
      { header: "Budget", key: "budget", format: "eur", width: 16 }, { header: "Better / (worse) than budget", key: "variance", format: "eur", width: 18 },
      { header: "%", key: "varPct", format: "pct", width: 10 },
    ],
    rows: statementRows,
    note: "Costs are shown as positive amounts. The variance is positive when the line did better than budget (more revenue, less cost) and red when it did worse.",
  }
  const monthCols = p.trend.map((m, i) => ({ header: mLabel(m), key: `m${i}`, format: "eur" as const, width: 12 }))
  const monthly: SheetSpec = {
    name: "Monthly", heading: "Last 12 months by account",
    columns: [{ header: "Line", key: "line", width: 40 }, ...monthCols, { header: "12 months", key: "tot", format: "eur", width: 14 }],
    rows: p.model.filter((r) => r.kind !== "subtotal").map((r) => {
      if (r.kind === "section") return { _kind: "section", line: r.label }
      if (r.kind !== "line") return { line: "" }
      const o: Row = { line: `${r.code}  ${r.label}`, tot: r.monthly.reduce((s, v) => s + v, 0) }
      r.monthly.forEach((v, i) => { o[`m${i}`] = v })
      return o
    }),
  }
  return { fileName: file("P&L", p.scope, p.periodLabel), title: "Income statement (P&L)", scope: p.scope, period: p.periodLabel, sheets: [statement, monthly] }
}

/* ───────────── Rent roll ───────────── */

export function rentRollSpec(p: { scope: string; asOf: string; rows: RollRow[]; k: RollKpis; expiry: { name: string; value: number; share: number }[] }): ReportSpec {
  const period = `As at ${new Date(p.asOf).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`
  const n0 = (v: number) => Math.round(v).toLocaleString("en-GB")
  const summary: SheetSpec = {
    name: "Summary", heading: "Rent roll summary",
    columns: [{ header: "Measure", key: "k", width: 36 }, { header: "Value", key: "v", width: 22 }],
    rows: [
      { k: "Lettable area", v: `${n0(p.k.gla)} m²` }, { k: "Units", v: n0(p.k.units) },
      { k: "Occupancy (by area)", v: `${p.k.occupancyPct.toFixed(1)} %` }, { k: "Vacant area", v: `${n0(p.k.vacantArea)} m²` },
      { k: "Passing rent per year", v: `${n0(p.k.passingPa)} €` }, { k: "Market rent (ERV) per year", v: `${n0(p.k.ervPa)} €` },
      { k: "Weighted lease term (WALT)", v: `${p.k.walt.toFixed(1)} years` }, { k: "Arrears", v: `${n0(p.k.arrears)} €` },
      { k: "Rent expiring in 12 months", v: `${n0(p.k.expiring12Pa)} € per year` },
    ],
  }
  const units: SheetSpec = {
    name: "Units", heading: "Every unit and its lease", filter: true,
    columns: [
      { header: "Property", key: "property", width: 26 }, { header: "Unit", key: "code", width: 9 }, { header: "Use", key: "use", width: 13 },
      { header: "Area m²", key: "area", format: "int", width: 10 }, { header: "Tenant", key: "tenant", width: 30 },
      { header: "Rent / month", key: "rentMonth", format: "eur", width: 14 }, { header: "Rent €/m²", key: "rentM2", format: "num1", width: 11 },
      { header: "Market rent / month", key: "ervMonth", format: "eur", width: 16 }, { header: "Reversion", key: "rev", format: "pct", width: 11 },
      { header: "Lease start", key: "start", width: 12 }, { header: "Lease end", key: "end", width: 12 }, { header: "Years left", key: "yearsLeft", format: "num1", width: 10 },
      { header: "Arrears", key: "arrears", format: "eur", width: 12 }, { header: "Days overdue", key: "arrearsDays", format: "int", width: 12 },
    ],
    rows: [
      ...[...p.rows].sort((a, b) => a.property.localeCompare(b.property) || a.code.localeCompare(b.code, undefined, { numeric: true })).map((r) => ({
        property: short(r.property), code: r.code, use: r.use, area: r.area, tenant: r.tenant ?? "Vacant",
        rentMonth: r.lease ? r.rentMonth : null, rentM2: r.lease ? r.rentM2 : null, ervMonth: r.ervMonth,
        rev: r.reversionPct === null ? null : r.reversionPct / 100, start: r.start, end: r.end,
        yearsLeft: r.lease ? r.yearsLeft : null, arrears: r.arrears || null, arrearsDays: r.arrearsDays || null,
      })),
      { _kind: "total", property: "Total", area: p.rows.reduce((s, r) => s + r.area, 0), rentMonth: p.rows.reduce((s, r) => s + (r.lease ? r.rentMonth : 0), 0),
        ervMonth: p.rows.reduce((s, r) => s + r.ervMonth, 0), arrears: p.rows.reduce((s, r) => s + r.arrears, 0) },
    ],
  }
  const expiry: SheetSpec = {
    name: "Lease expiry", heading: "When the rent runs out",
    columns: [{ header: "Period", key: "name", width: 20 }, { header: "Rent per year", key: "value", format: "eur", width: 16 }, { header: "Share", key: "share", format: "pct", width: 10 }],
    rows: p.expiry.map((e) => ({ name: e.name, value: e.value, share: e.share / 100 })),
  }
  return { fileName: file("Rent roll", p.scope, mLong(p.asOf.slice(0, 7))), title: "Rent roll", scope: p.scope, period, sheets: [summary, units, expiry] }
}

/* ───────────── Receivables / payables ───────────── */

export function arApSpec(p: { scope: string; asOf: string; ar: boolean; open: Invoice[]; aging: AgingRow[]; parties: Counterparty[]; names: Map<string, string> }): ReportSpec {
  const what = p.ar ? "Receivables" : "Payables"
  const period = `Open items at ${new Date(p.asOf).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`
  const items = [...p.open].sort((a, b) => a.due_date.localeCompare(b.due_date))
  const openSheet: SheetSpec = {
    name: "Open items", heading: `${what} — every open invoice`, filter: true,
    columns: [
      { header: p.ar ? "Tenant" : "Supplier", key: "cp", width: 30 }, { header: "Company", key: "co", width: 24 }, { header: "Invoice", key: "doc", width: 16 },
      { header: "Issued", key: "issued", width: 12 }, { header: "Due", key: "due", width: 12 }, { header: "Days overdue", key: "days", format: "int", width: 12 },
      { header: "Amount", key: "amount", format: "eur", width: 14 },
    ],
    rows: [
      ...items.map((i) => ({ cp: i.counterparty, co: short(p.names.get(i.entity_id) ?? ""), doc: i.doc_no ?? "", issued: i.issued_date, due: i.due_date,
        days: Math.max(0, daysBetween(i.due_date, p.asOf)) || null, amount: i.amount })),
      { _kind: "total", cp: "Total", amount: items.reduce((s, i) => s + i.amount, 0) },
    ],
  }
  const agingSheet: SheetSpec = {
    name: "Aging", heading: `${what} by days past due`,
    columns: [{ header: "Company", key: "name", width: 28 }, ...BUCKETS.map((b, i) => ({ header: b, key: `b${i}`, format: "eur" as const, width: 13 })), { header: "Total", key: "total", format: "eur", width: 14 }],
    rows: [
      ...p.aging.map((r) => ({ name: r.name, total: r.total, ...Object.fromEntries(r.buckets.map((v, i) => [`b${i}`, v])) })),
      { _kind: "total", name: "Total", total: p.aging.reduce((s, r) => s + r.total, 0),
        ...Object.fromEntries(BUCKETS.map((_, i) => [`b${i}`, p.aging.reduce((s, r) => s + r.buckets[i], 0)])) },
    ],
  }
  const partySheet: SheetSpec = {
    name: p.ar ? "By tenant" : "By supplier", heading: `Largest open balances by ${p.ar ? "tenant" : "supplier"}`,
    columns: [
      { header: p.ar ? "Tenant" : "Supplier", key: "name", width: 30 }, { header: "Company", key: "co", width: 24 }, { header: "Invoices", key: "count", format: "int", width: 10 },
      { header: "Open", key: "open", format: "eur", width: 14 }, { header: "Overdue", key: "overdue", format: "eur", width: 14 }, { header: "Oldest (days)", key: "oldest", format: "int", width: 13 },
    ],
    rows: p.parties.map((c) => ({ name: c.name, co: short(p.names.get(c.entityId) ?? ""), count: c.count, open: c.open, overdue: c.overdue, oldest: c.oldest })),
  }
  return { fileName: file(what, p.scope, mLong(p.asOf.slice(0, 7))), title: what, scope: p.scope, period, sheets: [openSheet, agingSheet, partySheet] }
}

/* ───────────── Budget flow (cash) ───────────── */

export function cashSpec(p: { scope: string; m: CashModel }): ReportSpec {
  const { m } = p
  const monthCols = m.months.map((k, i) => ({ header: `${mLabel(k)}${m.closed[i] ? "" : " plan"}`, key: `m${i}`, format: "eur" as const, width: 12 }))
  const totals = [
    { header: "YTD actual", key: "ytdA", format: "eur" as const, width: 14 }, { header: "YTD plan", key: "ytdP", format: "eur" as const, width: 14 },
    { header: "Full-year plan", key: "fyP", format: "eur" as const, width: 15 }, { header: "Full-year outlook", key: "fyO", format: "eur" as const, width: 16 },
  ]
  const val = (actual: (number | null)[], plan: number[], i: number) => (m.closed[i] ? actual[i] ?? 0 : plan[i])
  const lineRow = (l: CashModel["lines"][number]): Row => {
    const o: Row = { line: l.label, ytdA: l.ytdActual, ytdP: l.ytdPlan, fyP: l.fyPlan, fyO: l.fyOutlook }
    m.months.forEach((_, i) => { o[`m${i}`] = val(l.actual, l.plan, i) })
    return o
  }
  const opening: Row = { _kind: "subtotal", line: "Opening cash" }
  opening.m0 = m.opening
  const net: Row = { _kind: "subtotal", line: "Net cash flow", ytdA: m.ytdActual, ytdP: m.ytdPlan, fyP: m.fyPlan, fyO: m.fyOutlook }
  const closing: Row = { _kind: "total", line: "Closing cash" }
  m.months.forEach((_, i) => {
    net[`m${i}`] = val(m.netActual, m.netPlan, i)
    closing[`m${i}`] = m.closed[i] ? m.closingActual[i] ?? 0 : m.closingOutlook[i]
  })
  const sheet: SheetSpec = {
    name: `Cash budget ${m.year}`, heading: `Cash budget FY ${m.year} — actual where the month is closed, plan after`,
    columns: [{ header: "Line", key: "line", width: 30 }, ...monthCols, ...totals],
    rows: [
      opening,
      { _kind: "section", line: "Cash in" }, ...m.lines.filter((l) => l.dir === "in").map(lineRow),
      { _kind: "section", line: "Cash out" }, ...m.lines.filter((l) => l.dir === "out").map(lineRow),
      net, closing,
    ],
    note: `Lowest point: ${mLong(m.lowest.month)}. Minimum cash to hold (next 3 months of debt service): ${Math.round(m.buffer).toLocaleString("en-GB")} €.`,
  }
  return { fileName: file("Cash budget", p.scope, `FY ${m.year}`), title: "Cash budget", scope: p.scope, period: `FY ${m.year}`, sheets: [sheet] }
}

/* ───────────── Forecast ───────────── */

export function forecastSpec(p: { scope: string; fc: Forecast; scenario: string }): ReportSpec {
  const { fc } = p
  const outlook: SheetSpec = {
    name: "Full-year outlook", heading: `Full-year outlook FY ${fc.outlookYear} — ${p.scenario} scenario`,
    columns: [
      { header: "Line", key: "label", width: 32 }, { header: "Year to date", key: "ytd", format: "eur", width: 15 }, { header: "Rest of year", key: "rest", format: "eur", width: 15 },
      { header: "Outlook", key: "outlook", format: "eur", width: 15 }, { header: "Budget", key: "budget", format: "eur", width: 15 }, { header: "Vs budget", key: "var", format: "eur", width: 15 },
    ],
    rows: fc.outlook.map((r) => ({ _kind: r.strong ? "total" : "line", label: r.label, ytd: r.ytd, rest: r.rest, outlook: r.outlook, budget: r.budget, var: r.outlook - r.budget })),
  }
  const monthly: SheetSpec = {
    name: "Next 12 months", heading: "Forecast month by month, built lease by lease", filter: true,
    columns: [
      { header: "Month", key: "m", width: 11 }, { header: "Rent", key: "rent", format: "eur" }, { header: "Service charge & parking", key: "other", format: "eur", width: 20 },
      { header: "Revenue", key: "revenue", format: "eur" }, { header: "Operating costs", key: "opex", format: "eur" }, { header: "NOI", key: "noi", format: "eur" },
      { header: "Budget NOI", key: "budgetNoi", format: "eur" }, { header: "Interest", key: "interest", format: "eur" }, { header: "Loan repaid", key: "principal", format: "eur" },
    ],
    rows: [
      ...fc.months.map((m) => ({ m: mLabel(m.month), rent: m.rent, other: m.other, revenue: m.revenue, opex: m.opex, noi: m.noi, budgetNoi: m.budgetNoi, interest: m.interest, principal: m.principal })),
      { _kind: "total", m: "Total", ...Object.fromEntries((["rent", "other", "revenue", "opex", "noi", "budgetNoi", "interest", "principal"] as const).map((k) => [k, fc.months.reduce((s, x) => s + (x[k] ?? 0), 0)])) },
    ],
  }
  const events: SheetSpec = {
    name: "Lease events", heading: "Leases that end, start or stand empty", filter: true,
    columns: [
      { header: "Property", key: "property", width: 26 }, { header: "Unit", key: "unit", width: 9 }, { header: "Tenant", key: "tenant", width: 28 },
      { header: "What happens", key: "kind", width: 14 }, { header: "Month", key: "month", width: 11 }, { header: "Rent per year", key: "rentPa", format: "eur", width: 15 },
      { header: "Market rent per year", key: "ervPa", format: "eur", width: 18 },
    ],
    rows: fc.events.map((e) => ({ property: short(e.property), unit: e.unit, tenant: e.tenant ?? "—", kind: e.kind === "expiry" ? "Lease ends" : e.kind === "signed" ? "New lease" : "Empty",
      month: e.month === "now" ? "now" : mLabel(e.month), rentPa: e.rentPa, ervPa: e.ervPa })),
  }
  return { fileName: file("Forecast", p.scope, `FY ${fc.outlookYear} ${p.scenario}`), title: "Financial forecast", scope: p.scope, period: `Next 12 months · ${p.scenario} scenario`, sheets: [outlook, monthly, events] }
}

/* ───────────── Journal ───────────── */

const DOC_TYPE: Record<string, string> = Object.fromEntries(DOC_TYPES.map((d) => [d.key, d.label]))

export function journalSpec(p: { scope: string; periodLabel: string; tb: { lines: TbRow[]; debit: number; credit: number }; summary: JournalMonth[] }): ReportSpec {
  const tb: SheetSpec = {
    name: "Trial balance", heading: `Trial balance — ${p.periodLabel}`, filter: true,
    columns: [
      { header: "Account", key: "code", width: 10 }, { header: "Name", key: "name", width: 34 }, { header: "Type", key: "type", width: 12 },
      { header: "Debit", key: "debit", format: "eur", width: 16 }, { header: "Credit", key: "credit", format: "eur", width: 16 }, { header: "Balance", key: "bal", format: "eur", width: 16 },
    ],
    rows: [
      ...p.tb.lines.map((l) => ({ code: l.code, name: l.name, type: l.type, debit: l.debit, credit: l.credit, bal: l.debit - l.credit })),
      { _kind: "total", code: "Total", debit: p.tb.debit, credit: p.tb.credit, bal: p.tb.debit - p.tb.credit },
    ],
    note: "Total debits equal total credits — the books balance.",
  }
  const byMonth: SheetSpec = {
    name: "Documents per month", heading: "Documents posted, by month and type", filter: true,
    columns: [
      { header: "Month", key: "m", width: 11 }, { header: "Document type", key: "type", width: 22 }, { header: "Documents", key: "docs", format: "int", width: 12 },
      { header: "Lines", key: "lines", format: "int", width: 10 }, { header: "Debit", key: "debit", format: "eur", width: 16 }, { header: "Credit", key: "credit", format: "eur", width: 16 },
    ],
    rows: (() => {
      const agg = new Map<string, { period: string; type: string; docs: number; lines: number; debit: number; credit: number }>()
      for (const x of p.summary) {
        const key = `${x.period}|${x.doc_type}`
        const a = agg.get(key) ?? { period: x.period, type: x.doc_type, docs: 0, lines: 0, debit: 0, credit: 0 }
        a.docs += x.docs; a.lines += x.lines; a.debit += x.debit; a.credit += x.credit
        agg.set(key, a)
      }
      return [...agg.values()].sort((a, b) => a.period.localeCompare(b.period) || a.type.localeCompare(b.type))
        .map((a) => ({ m: mLabel(a.period.slice(0, 7)), type: DOC_TYPE[a.type] ?? a.type, docs: a.docs, lines: a.lines, debit: a.debit, credit: a.credit }))
    })(),
  }
  return { fileName: file("Journal", p.scope, p.periodLabel), title: "General ledger", scope: p.scope, period: p.periodLabel, sheets: [tb, byMonth] }
}
