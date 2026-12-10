/**
 * What each report page puts in its Excel file — one function per page, taking
 * the same data the page renders, returning the sheets. Pure functions: no
 * React, no fetching, so they're easy to test (specs.test.ts).
 *
 * Every first sheet opens with up to four key figures (cards), then a table a
 * person can read top to bottom: sections, subtotals, a double-ruled total.
 * Month-by-month sheets end with a total row; shares and NOI carry data bars.
 */
import type { Kpi, ReportSpec, Row, SheetSpec } from "./report"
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
import { daysBetween, dLong, mLabel, mLong } from "@/lib/data/period"
import { shortCompanyName } from "@/lib/format"

const file = (report: string, scope: string, period: string) =>
  `X-Ray ${report} - ${shortCompanyName(scope)} - ${period}`
const ratio = (a: number, b: number) => (b ? a / b : null)
const sumBy = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0)
const pctText = (v: number | null) =>
  v === null ? "–" : `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)} %`
const eurText = (v: number) => `${v < 0 ? "−" : ""}${Math.round(Math.abs(v)).toLocaleString("en-GB")} €`

/* ───────────── Overview ───────────── */

export function overviewSpec(p: {
  scope: string
  last: string
  series: MonthPoint[]
  byBuilding: Slice[]
  costs: Slice[]
}): ReportSpec {
  const lastPt = p.series.at(-1)
  const ltm = p.series.slice(-12)
  const prevYear = p.series.slice(-24, -12)
  const s12 = (f: (m: MonthPoint) => number) => sumBy(ltm, f)
  const rev12 = s12((m) => m.revenue),
    noi12 = s12((m) => m.noi),
    pbt12 = s12((m) => m.pbt)
  const noiPrev = prevYear.length === 12 ? sumBy(prevYear, (m) => m.noi) : null
  const period = `Books closed to ${mLong(p.last)}`

  const summary: SheetSpec = {
    name: "Summary",
    heading: "Portfolio overview",
    kpis: [
      {
        label: "Revenue, last 12 months",
        value: rev12,
        format: "eur",
        sub: `${ltm.length} months to ${mLabel(p.last)}`,
      },
      {
        label: "Net operating income (NOI)",
        value: noi12,
        format: "eur",
        sub: noiPrev
          ? `${pctText(ratio(noi12 - noiPrev, Math.abs(noiPrev)))} vs the 12 months before`
          : `margin ${rev12 ? ((noi12 / rev12) * 100).toFixed(1) : "–"} %`,
        tone: noiPrev === null ? undefined : noi12 >= noiPrev ? "good" : "bad",
      },
      { label: "NOI margin", value: ratio(noi12, rev12), format: "pct", sub: "NOI ÷ revenue" },
      {
        label: "Cash in bank",
        value: lastPt?.bank ?? 0,
        format: "eur",
        sub: `at the end of ${mLong(p.last)}`,
      },
    ],
    columns: [
      { header: "Measure", key: "k", width: 34 },
      { header: mLong(p.last), key: "m", format: "eur", width: 20 },
      { header: "Last 12 months", key: "y", format: "eur", width: 20 },
    ],
    rows: [
      { _kind: "section", k: "Income" },
      { k: "Revenue", m: lastPt?.revenue ?? 0, y: rev12 },
      { k: "Operating costs", m: lastPt?.opex ?? 0, y: s12((m) => m.opex) },
      { _kind: "subtotal", k: "Net operating income (NOI)", m: lastPt?.noi ?? 0, y: noi12 },
      { k: "Depreciation", m: lastPt?.depreciation ?? 0, y: s12((m) => m.depreciation) },
      { k: "Interest", m: lastPt?.interest ?? 0, y: s12((m) => m.interest) },
      { _kind: "total", k: "Profit before tax", m: lastPt?.pbt ?? 0, y: pbt12 },
      { _kind: "section", k: `Balances at the end of ${mLong(p.last)}` },
      { k: "Cash in bank", m: lastPt?.bank ?? 0 },
      { k: "Receivables (owed to us)", m: lastPt?.receivables ?? 0 },
      { k: "Payables (we owe)", m: lastPt?.payables ?? 0 },
      { k: "Bank loan", m: lastPt?.loan ?? 0 },
    ],
    note: "Costs are shown as they are booked. Balances are the closing figures of the month.",
  }

  const flows = ["revenue", "opex", "noi", "depreciation", "interest", "pbt"] as const
  const monthly: SheetSpec = {
    name: "Monthly",
    heading: "Month by month",
    bars: ["noi"],
    columns: [
      { header: "Month", key: "m", width: 11 },
      { header: "Revenue", key: "revenue", format: "eur" },
      { header: "Operating costs", key: "opex", format: "eur" },
      { header: "NOI", key: "noi", format: "eur", width: 16 },
      { header: "NOI margin", key: "margin", format: "pct" },
      { header: "Depreciation", key: "depreciation", format: "eur" },
      { header: "Interest", key: "interest", format: "eur" },
      { header: "Profit before tax", key: "pbt", format: "eur" },
      { header: "Cash in bank", key: "bank", format: "eur" },
      { header: "Receivables", key: "receivables", format: "eur" },
      { header: "Payables", key: "payables", format: "eur" },
      { header: "Bank loan", key: "loan", format: "eur" },
    ],
    rows: [
      ...p.series.map((m) => ({
        m: mLabel(m.month),
        revenue: m.revenue,
        opex: m.opex,
        noi: m.noi,
        margin: ratio(m.noi, m.revenue),
        depreciation: m.depreciation,
        interest: m.interest,
        pbt: m.pbt,
        bank: m.bank,
        receivables: m.receivables,
        payables: m.payables,
        loan: m.loan,
      })),
      {
        _kind: "total",
        m: "Total",
        ...Object.fromEntries(flows.map((k) => [k, sumBy(p.series, (x) => x[k])])),
        margin: ratio(
          sumBy(p.series, (x) => x.noi),
          sumBy(p.series, (x) => x.revenue),
        ),
      },
    ],
    note: "Balance columns (cash, receivables, payables, loan) are month-end figures, so they have no total.",
  }

  const shareSheet = (
    name: string,
    heading: string,
    label: string,
    valueLabel: string,
    xs: Slice[],
  ): SheetSpec => {
    const total = sumBy(xs, (x) => x.value)
    return {
      name,
      heading,
      bars: ["share"],
      columns: [
        { header: "#", key: "rank", width: 5, format: "int" },
        { header: label, key: "name", width: 34 },
        { header: valueLabel, key: "value", format: "eur", width: 16 },
        { header: "Share", key: "share", format: "pct", width: 22 },
      ],
      rows: [
        ...[...xs]
          .sort((a, b) => b.value - a.value)
          .map((x, i) => ({ rank: i + 1, name: x.name, value: x.value, share: ratio(x.value, total) })),
        { _kind: "total", name: "Total", value: total, share: total ? 1 : null },
      ],
    }
  }
  return {
    fileName: file("Overview", p.scope, mLong(p.last)),
    title: "Portfolio overview",
    scope: p.scope,
    period,
    sheets: [
      summary,
      monthly,
      shareSheet("NOI by building", "NOI by building, last 12 months", "Building", "NOI", p.byBuilding),
      shareSheet("Operating costs", "Operating costs by account, last 12 months", "Account", "Cost", p.costs),
    ],
  }
}

/* ───────────── P&L ───────────── */

export function plSpec(p: {
  scope: string
  periodLabel: string
  model: PlRow[]
  trend: string[]
  hasBudget: boolean
}): ReportSpec {
  const better = (r: { actual: number; budget: number; favorableUp: boolean }) =>
    r.favorableUp ? r.actual - r.budget : r.budget - r.actual
  const statementRows: Row[] = p.model.map((r) => {
    if (r.kind === "section") return { _kind: "section", line: r.label }
    // Better (+) or worse (−) than budget: more revenue is better, less cost is better.
    const variance = better(r)
    const varPct = p.hasBudget && r.budget ? variance / Math.abs(r.budget) : null
    const cells = {
      actual: r.actual,
      budget: p.hasBudget ? r.budget : null,
      variance: p.hasBudget ? variance : null,
      varPct,
    }
    if (r.kind === "subtotal") return { _kind: r.strong ? "total" : "subtotal", line: r.label, ...cells }
    return { line: `${r.code}  ${r.label}`, ...cells }
  })
  const sub = (id: string) =>
    p.model.find((r) => r.kind === "subtotal" && r.id === id) as
      Extract<PlRow, { kind: "subtotal" }> | undefined
  const kpi = (id: string, label: string): Kpi => {
    const r = sub(id)
    if (!r) return { label, value: null, format: "eur" }
    const v = better(r)
    return {
      label,
      value: r.actual,
      format: "eur",
      sub:
        p.hasBudget && r.budget
          ? `${pctText(v / Math.abs(r.budget))} vs budget (${eurText(r.budget)})`
          : "no budget for this period",
      tone: p.hasBudget && r.budget ? (v >= 0 ? "good" : "bad") : undefined,
    }
  }
  const rev = sub("total-revenue"),
    noi = sub("noi")
  const statement: SheetSpec = {
    name: "P&L",
    heading: `Income statement — ${p.periodLabel}`,
    kpis: [
      kpi("total-revenue", "Revenue"),
      kpi("noi", "Net operating income (NOI)"),
      kpi("pbt", "Profit before tax"),
      {
        label: "NOI margin",
        value: rev && noi ? ratio(noi.actual, rev.actual) : null,
        format: "pct",
        sub: "NOI ÷ revenue",
      },
    ],
    columns: [
      { header: "Line", key: "line", width: 44 },
      { header: "Actual", key: "actual", format: "eur", width: 16 },
      { header: "Budget", key: "budget", format: "eur", width: 16 },
      { header: "Better / (worse) than budget", key: "variance", format: "eur", width: 20 },
      { header: "%", key: "varPct", format: "pct", width: 10 },
    ],
    rows: statementRows,
    note: "Costs are shown as positive amounts. The variance is positive when the line did better than budget (more revenue, less cost) and red when it did worse.",
  }

  // Month by month: the same lines, with each section's subtotal and NOI / profit computed per month.
  const n = p.trend.length
  const zero = () => Array.from({ length: n }, () => 0)
  const bySection = new Map<string, number[]>()
  for (const r of p.model)
    if (r.kind === "line") {
      const acc = bySection.get(r.sectionId) ?? zero()
      r.monthly.forEach((v, i) => {
        acc[i] += v
      })
      bySection.set(r.sectionId, acc)
    }
  const sec = (id: string) => bySection.get(id) ?? zero()
  const monthRow = (line: string, vals: number[], kind?: Row["_kind"]): Row => {
    const o: Row = { line, tot: vals.reduce((s, v) => s + v, 0), ...(kind ? { _kind: kind } : {}) }
    vals.forEach((v, i) => {
      o[`m${i}`] = v
    })
    return o
  }
  const noiM = sec("revenue").map((v, i) => v - sec("opex")[i])
  const pbtM = noiM.map((v, i) => v - sec("dep")[i] - sec("fin")[i])
  const monthlyRows: Row[] = []
  for (const r of p.model) {
    if (r.kind === "section") monthlyRows.push({ _kind: "section", line: r.label })
    else if (r.kind === "line") monthlyRows.push(monthRow(`${r.code}  ${r.label}`, r.monthly))
    else if (r.id === "total-revenue") monthlyRows.push(monthRow(r.label, sec("revenue"), "subtotal"))
    else if (r.id === "total-opex") monthlyRows.push(monthRow(r.label, sec("opex"), "subtotal"))
    else if (r.id === "noi") monthlyRows.push(monthRow(r.label, noiM, "total"))
    else if (r.id === "ebit")
      monthlyRows.push(
        monthRow(
          r.label,
          noiM.map((v, i) => v - sec("dep")[i]),
          "subtotal",
        ),
      )
    else if (r.id === "pbt") monthlyRows.push(monthRow(r.label, pbtM, "total"))
  }
  const monthly: SheetSpec = {
    name: "Monthly",
    heading: "Last 12 months by account",
    columns: [
      { header: "Line", key: "line", width: 40 },
      ...p.trend.map((m, i) => ({ header: mLabel(m), key: `m${i}`, format: "eur" as const, width: 12 })),
      { header: "12 months", key: "tot", format: "eur", width: 14 },
    ],
    rows: monthlyRows,
  }
  return {
    fileName: file("P&L", p.scope, p.periodLabel),
    title: "Income statement (P&L)",
    scope: p.scope,
    period: p.periodLabel,
    sheets: [statement, monthly],
  }
}

/* ───────────── Rent roll ───────────── */

export function rentRollSpec(p: {
  scope: string
  asOf: string
  rows: RollRow[]
  k: RollKpis
  expiry: { name: string; value: number; share: number }[]
}): ReportSpec {
  const { k } = p
  const period = `As at ${dLong(p.asOf)}`
  const summary: SheetSpec = {
    name: "Summary",
    heading: "Rent roll summary",
    kpis: [
      {
        label: "Occupancy (by area)",
        value: k.occupancyPct / 100,
        format: "pct",
        sub: `${Math.round(k.vacantArea).toLocaleString("en-GB")} m² empty`,
        tone: k.occupancyPct >= 90 ? "good" : k.occupancyPct < 80 ? "bad" : undefined,
      },
      {
        label: "Rent per year (passing)",
        value: k.passingPa,
        format: "eur",
        sub: `market rent ${eurText(k.ervPa)}`,
      },
      { label: "Weighted lease term", value: k.walt, format: "num1", sub: "years left, weighted by rent" },
      {
        label: "Arrears",
        value: k.arrears,
        format: "eur",
        sub: "rent overdue today",
        tone: k.arrears > 0 ? "bad" : "good",
      },
    ],
    columns: [
      { header: "Measure", key: "k", width: 36 },
      { header: "Value", key: "v", width: 16, align: "right" },
      { header: "Unit", key: "u", width: 14 },
    ],
    rows: [
      { _kind: "section", k: "Space" },
      { k: "Lettable area", v: Math.round(k.gla), u: "m²", _format: "int" },
      { k: "Let area", v: Math.round(k.letArea), u: "m²", _format: "int" },
      { k: "Vacant area", v: Math.round(k.vacantArea), u: "m²", _format: "int" },
      { k: "Units", v: k.units, u: "units", _format: "int" },
      { k: "Let units", v: k.letUnits, u: "units", _format: "int" },
      { k: "Occupancy (by area)", v: k.occupancyPct / 100, _format: "pct" },
      { _kind: "section", k: "Rent" },
      { k: "Passing rent per year", v: Math.round(k.passingPa), u: "€", _format: "int" },
      { k: "Market rent (ERV) per year", v: Math.round(k.ervPa), u: "€", _format: "int" },
      { k: "Market rent of empty units per year", v: Math.round(k.vacantErvPa), u: "€", _format: "int" },
      { k: "Reversion (market vs passing)", v: k.reversionPct / 100, _format: "pct" },
      {
        k: "Rent expiring in the next 12 months",
        v: Math.round(k.expiring12Pa),
        u: "€ per year",
        _format: "int",
      },
      { _kind: "section", k: "Risk" },
      { k: "Weighted lease term (WALT)", v: k.walt, u: "years", _format: "num1" },
      { k: "Arrears", v: Math.round(k.arrears), u: "€", _format: "int" },
    ] as Row[],
  }
  const sorted = [...p.rows].sort(
    (a, b) =>
      a.property.localeCompare(b.property) || a.code.localeCompare(b.code, undefined, { numeric: true }),
  )
  const units: SheetSpec = {
    name: "Units",
    heading: "Every unit and its lease",
    filter: true,
    columns: [
      { header: "Property", key: "property", width: 26 },
      { header: "Unit", key: "code", width: 9 },
      { header: "Use", key: "use", width: 13 },
      { header: "Area m²", key: "area", format: "int", width: 10 },
      { header: "Tenant", key: "tenant", width: 30 },
      { header: "Rent / month", key: "rentMonth", format: "eur", width: 14 },
      { header: "Rent €/m²", key: "rentM2", format: "num1", width: 11 },
      { header: "Market rent / month", key: "ervMonth", format: "eur", width: 16 },
      { header: "Reversion", key: "rev", format: "pct", width: 11 },
      { header: "Lease start", key: "start", format: "date", width: 13 },
      { header: "Lease end", key: "end", format: "date", width: 13 },
      { header: "Years left", key: "yearsLeft", format: "num1", width: 10 },
      { header: "Arrears", key: "arrears", format: "eur", width: 12 },
      { header: "Days overdue", key: "arrearsDays", format: "int", width: 12 },
    ],
    rows: [
      ...sorted.map((r) => ({
        property: shortCompanyName(r.property),
        code: r.code,
        use: r.use,
        area: r.area,
        tenant: r.tenant ?? "Vacant",
        rentMonth: r.lease ? r.rentMonth : null,
        rentM2: r.lease ? r.rentM2 : null,
        ervMonth: r.ervMonth,
        rev: r.reversionPct === null ? null : r.reversionPct / 100,
        start: r.start,
        end: r.end,
        yearsLeft: r.lease ? r.yearsLeft : null,
        arrears: r.arrears || null,
        arrearsDays: r.arrearsDays || null,
      })),
      {
        _kind: "total",
        property: "Total",
        code: `${p.rows.length}`,
        area: sumBy(p.rows, (r) => r.area),
        rentMonth: sumBy(p.rows, (r) => (r.lease ? r.rentMonth : 0)),
        ervMonth: sumBy(p.rows, (r) => r.ervMonth),
        arrears: sumBy(p.rows, (r) => r.arrears),
      },
    ],
  }
  // One row per property: the same figures the page's building cards show.
  const props = new Map<string, RollRow[]>()
  for (const r of sorted) props.set(r.property, [...(props.get(r.property) ?? []), r])
  const byProperty: SheetSpec = {
    name: "By property",
    heading: "Each property at a glance",
    bars: ["occ"],
    columns: [
      { header: "Property", key: "name", width: 28 },
      { header: "Units", key: "units", format: "int", width: 8 },
      { header: "Area m²", key: "area", format: "int", width: 11 },
      { header: "Occupancy", key: "occ", format: "pct", width: 18 },
      { header: "Rent per year", key: "rent", format: "eur", width: 15 },
      { header: "Market rent per year", key: "erv", format: "eur", width: 18 },
      { header: "Arrears", key: "arrears", format: "eur", width: 12 },
    ],
    rows: [
      ...[...props.entries()].map(([name, rs]) => {
        const area = sumBy(rs, (r) => r.area)
        return {
          name: shortCompanyName(name),
          units: rs.length,
          area,
          occ: ratio(
            sumBy(rs, (r) => (r.lease ? r.area : 0)),
            area,
          ),
          rent: sumBy(rs, (r) => (r.lease ? r.rentMonth * 12 : 0)),
          erv: sumBy(rs, (r) => r.ervMonth * 12),
          arrears: sumBy(rs, (r) => r.arrears),
        }
      }),
      {
        _kind: "total",
        name: "Total",
        units: p.rows.length,
        area: k.gla,
        occ: k.occupancyPct / 100,
        rent: k.passingPa,
        erv: k.ervPa,
        arrears: k.arrears,
      },
    ],
  }
  const expiry: SheetSpec = {
    name: "Lease expiry",
    heading: "When the rent runs out",
    bars: ["share"],
    columns: [
      { header: "Period", key: "name", width: 20 },
      { header: "Rent per year", key: "value", format: "eur", width: 16 },
      { header: "Share", key: "share", format: "pct", width: 22 },
    ],
    rows: [
      ...p.expiry.map((e) => ({ name: e.name, value: e.value, share: e.share / 100 })),
      {
        _kind: "total",
        name: "Total",
        value: sumBy(p.expiry, (e) => e.value),
        share: p.expiry.length ? 1 : null,
      },
    ],
  }
  return {
    fileName: file("Rent roll", p.scope, mLong(p.asOf.slice(0, 7))),
    title: "Rent roll",
    scope: p.scope,
    period,
    sheets: [summary, units, byProperty, expiry],
  }
}

/* ───────────── Receivables / payables ───────────── */

export function arApSpec(p: {
  scope: string
  asOf: string
  ar: boolean
  open: Invoice[]
  aging: AgingRow[]
  parties: Counterparty[]
  names: Map<string, string>
}): ReportSpec {
  const what = p.ar ? "Receivables" : "Payables"
  const period = `Open items at ${dLong(p.asOf)}`
  const items = [...p.open].sort((a, b) => a.due_date.localeCompare(b.due_date))
  const overdueDays = (i: Invoice) => Math.max(0, daysBetween(i.due_date, p.asOf))
  const total = sumBy(items, (i) => i.amount)
  const overdue = sumBy(
    items.filter((i) => overdueDays(i) > 0),
    (i) => i.amount,
  )
  const over90 = sumBy(
    items.filter((i) => overdueDays(i) > 90),
    (i) => i.amount,
  )
  const top = [...p.parties].sort((a, b) => b.open - a.open)[0]
  const openSheet: SheetSpec = {
    name: "Open items",
    heading: `${what} — every open invoice`,
    filter: true,
    kpis: [
      { label: `Open ${what.toLowerCase()}`, value: total, format: "eur", sub: `${items.length} invoices` },
      {
        label: "Overdue",
        value: overdue,
        format: "eur",
        sub: `${total ? ((overdue / total) * 100).toFixed(0) : 0} % of the open amount`,
        tone: overdue > 0 ? "bad" : "good",
      },
      {
        label: "More than 90 days overdue",
        value: over90,
        format: "eur",
        sub: "the hardest to collect",
        tone: over90 > 0 ? "bad" : "good",
      },
      {
        label: `Largest ${p.ar ? "tenant" : "supplier"}`,
        value: top?.open ?? null,
        format: "eur",
        sub: top ? top.name : "none",
      },
    ],
    columns: [
      { header: p.ar ? "Tenant" : "Supplier", key: "cp", width: 30 },
      { header: "Company", key: "co", width: 24 },
      { header: "Invoice", key: "doc", width: 16 },
      { header: "Issued", key: "issued", format: "date", width: 13 },
      { header: "Due", key: "due", format: "date", width: 13 },
      { header: "Days overdue", key: "days", format: "int", width: 12 },
      { header: "Amount", key: "amount", format: "eur", width: 14 },
    ],
    rows: [
      ...items.map((i) => ({
        cp: i.counterparty,
        co: shortCompanyName(p.names.get(i.entity_id) ?? ""),
        doc: i.doc_no ?? "",
        issued: i.issued_date,
        due: i.due_date,
        days: overdueDays(i) || null,
        amount: i.amount,
      })),
      { _kind: "total", cp: "Total", doc: `${items.length} invoices`, amount: total },
    ],
  }
  const agingSheet: SheetSpec = {
    name: "Aging",
    heading: `${what} by days past due`,
    columns: [
      { header: "Company", key: "name", width: 28 },
      ...BUCKETS.map((b, i) => ({ header: b, key: `b${i}`, format: "eur" as const, width: 14 })),
      { header: "Total", key: "total", format: "eur", width: 15 },
    ],
    rows: [
      ...p.aging.map((r) => ({
        name: r.name,
        total: r.total,
        ...Object.fromEntries(r.buckets.map((v, i) => [`b${i}`, v])),
      })),
      {
        _kind: "total",
        name: "Total",
        total: sumBy(p.aging, (r) => r.total),
        ...Object.fromEntries(BUCKETS.map((_, i) => [`b${i}`, sumBy(p.aging, (r) => r.buckets[i])])),
      },
      {
        _kind: "subtotal",
        _format: "pct",
        name: "Share of the total",
        total: 1,
        ...Object.fromEntries(
          BUCKETS.map((_, i) => [
            `b${i}`,
            ratio(
              sumBy(p.aging, (r) => r.buckets[i]),
              sumBy(p.aging, (r) => r.total),
            ),
          ]),
        ),
      },
    ],
  }
  const partySheet: SheetSpec = {
    name: p.ar ? "By tenant" : "By supplier",
    heading: `Largest open balances by ${p.ar ? "tenant" : "supplier"}`,
    bars: ["open"],
    columns: [
      { header: "#", key: "rank", format: "int", width: 5 },
      { header: p.ar ? "Tenant" : "Supplier", key: "name", width: 30 },
      { header: "Company", key: "co", width: 24 },
      { header: "Invoices", key: "count", format: "int", width: 10 },
      { header: "Open", key: "open", format: "eur", width: 18 },
      { header: "Overdue", key: "overdue", format: "eur", width: 14 },
      { header: "Oldest (days)", key: "oldest", format: "int", width: 13 },
    ],
    rows: [
      ...[...p.parties]
        .sort((a, b) => b.open - a.open)
        .map((c, i) => ({
          rank: i + 1,
          name: c.name,
          co: shortCompanyName(p.names.get(c.entityId) ?? ""),
          count: c.count,
          open: c.open,
          overdue: c.overdue,
          oldest: c.oldest,
        })),
      {
        _kind: "total",
        name: "Total",
        count: sumBy(p.parties, (c) => c.count),
        open: sumBy(p.parties, (c) => c.open),
        overdue: sumBy(p.parties, (c) => c.overdue),
      },
    ],
  }
  return {
    fileName: file(what, p.scope, mLong(p.asOf.slice(0, 7))),
    title: what,
    scope: p.scope,
    period,
    sheets: [openSheet, agingSheet, partySheet],
  }
}

/* ───────────── Budget flow (cash) ───────────── */

export function cashSpec(p: { scope: string; m: CashModel }): ReportSpec {
  const { m } = p
  const monthCols = m.months.map((k, i) => ({
    header: `${mLabel(k)}${m.closed[i] ? "" : " plan"}`,
    key: `m${i}`,
    format: "eur" as const,
    width: 12,
  }))
  const totals = [
    { header: "YTD actual", key: "ytdA", format: "eur" as const, width: 14 },
    { header: "YTD plan", key: "ytdP", format: "eur" as const, width: 14 },
    { header: "Full-year plan", key: "fyP", format: "eur" as const, width: 15 },
    { header: "Full-year outlook", key: "fyO", format: "eur" as const, width: 16 },
  ]
  const val = (actual: (number | null)[], plan: number[], i: number) =>
    m.closed[i] ? (actual[i] ?? 0) : plan[i]
  const lineRow = (l: CashModel["lines"][number]): Row => {
    const o: Row = { line: l.label, ytdA: l.ytdActual, ytdP: l.ytdPlan, fyP: l.fyPlan, fyO: l.fyOutlook }
    m.months.forEach((_, i) => {
      o[`m${i}`] = val(l.actual, l.plan, i)
    })
    return o
  }
  const opening: Row = { _kind: "subtotal", line: "Opening cash" }
  opening.m0 = m.opening
  const net: Row = {
    _kind: "subtotal",
    line: "Net cash flow",
    ytdA: m.ytdActual,
    ytdP: m.ytdPlan,
    fyP: m.fyPlan,
    fyO: m.fyOutlook,
  }
  const closing: Row = { _kind: "total", line: "Closing cash" }
  m.months.forEach((_, i) => {
    net[`m${i}`] = val(m.netActual, m.netPlan, i)
    closing[`m${i}`] = m.closed[i] ? (m.closingActual[i] ?? 0) : m.closingOutlook[i]
  })
  const yearEnd = m.closingOutlook.at(-1) ?? 0
  const closedN = m.closed.filter(Boolean).length
  const sheet: SheetSpec = {
    name: `Cash budget ${m.year}`,
    heading: `Cash budget FY ${m.year}`,
    kpis: [
      { label: "Cash at the start of the year", value: m.opening, format: "eur", sub: `1 Jan ${m.year}` },
      {
        label: "Cash at year end (outlook)",
        value: yearEnd,
        format: "eur",
        sub: `${closedN} months actual, the rest plan`,
        tone: yearEnd >= m.opening ? "good" : "bad",
      },
      {
        label: "Lowest point",
        value: Number.isFinite(m.lowest.value) ? m.lowest.value : null,
        format: "eur",
        sub: mLong(m.lowest.month),
        tone: m.lowest.value < m.buffer ? "bad" : "good",
      },
      { label: "Minimum cash to hold", value: m.buffer, format: "eur", sub: "next 3 months of debt service" },
    ],
    columns: [{ header: "Line", key: "line", width: 30 }, ...monthCols, ...totals],
    rows: [
      opening,
      { _kind: "section", line: "Cash in" },
      ...m.lines.filter((l) => l.dir === "in").map(lineRow),
      { _kind: "section", line: "Cash out" },
      ...m.lines.filter((l) => l.dir === "out").map(lineRow),
      net,
      closing,
    ],
    note: "Closed months show what actually happened; months marked “plan” show the budget. Full-year outlook = actual so far + plan for the rest.",
  }
  return {
    fileName: file("Cash budget", p.scope, `FY ${m.year}`),
    title: "Cash budget",
    scope: p.scope,
    period: `FY ${m.year}`,
    sheets: [sheet],
  }
}

/* ───────────── Forecast ───────────── */

export function forecastSpec(p: { scope: string; fc: Forecast; scenario: string }): ReportSpec {
  const { fc } = p
  const noi12 = sumBy(fc.months, (x) => x.noi)
  const withBudget = fc.months.filter((x) => x.budgetNoi !== null)
  const budget12 = withBudget.length ? sumBy(withBudget, (x) => x.budgetNoi ?? 0) : null
  const noiOutlook = fc.outlook.find((r) => r.strong)
  const outlook: SheetSpec = {
    name: "Full-year outlook",
    heading: `Full-year outlook FY ${fc.outlookYear} — ${p.scenario} scenario`,
    kpis: [
      {
        label: "NOI, next 12 months",
        value: noi12,
        format: "eur",
        sub: budget12 !== null ? `budget ${eurText(budget12)}` : "lease by lease",
        tone: budget12 === null ? undefined : noi12 >= budget12 ? "good" : "bad",
      },
      {
        label: `${noiOutlook?.label ?? "NOI"} FY ${fc.outlookYear}`,
        value: noiOutlook?.outlook ?? null,
        format: "eur",
        sub: noiOutlook
          ? `${pctText(ratio(noiOutlook.outlook - noiOutlook.budget, Math.abs(noiOutlook.budget)))} vs budget`
          : undefined,
        tone: noiOutlook ? (noiOutlook.outlook >= noiOutlook.budget ? "good" : "bad") : undefined,
      },
      {
        label: "Rent at risk",
        value: fc.rentAtRisk,
        format: "eur",
        sub: "per year, leases ending and not yet re-let",
        tone: fc.rentAtRisk > 0 ? "bad" : "good",
      },
      { label: "Lease events", value: fc.events.length, format: "int", sub: "ending, starting or empty" },
    ],
    columns: [
      { header: "Line", key: "label", width: 32 },
      { header: "Year to date", key: "ytd", format: "eur", width: 15 },
      { header: "Rest of year", key: "rest", format: "eur", width: 15 },
      { header: "Outlook", key: "outlook", format: "eur", width: 15 },
      { header: "Budget", key: "budget", format: "eur", width: 15 },
      { header: "Better / (worse) than budget", key: "var", format: "eur", width: 20 },
    ],
    rows: fc.outlook.map((r) => ({
      _kind: r.strong ? "total" : "line",
      label: r.label,
      ytd: r.ytd,
      rest: r.rest,
      outlook: r.outlook,
      budget: r.budget,
      var: r.favorableUp ? r.outlook - r.budget : r.budget - r.outlook,
    })),
    note: `Year to date is booked; the rest of the year is forecast lease by lease under the ${p.scenario.toLowerCase()} scenario.`,
  }
  const keys = ["rent", "other", "revenue", "opex", "noi", "budgetNoi", "interest", "principal"] as const
  const monthly: SheetSpec = {
    name: "Next 12 months",
    heading: "Forecast month by month, built lease by lease",
    bars: ["noi"],
    columns: [
      { header: "Month", key: "m", width: 11 },
      { header: "Rent", key: "rent", format: "eur" },
      { header: "Service charge & parking", key: "other", format: "eur", width: 20 },
      { header: "Revenue", key: "revenue", format: "eur" },
      { header: "Operating costs", key: "opex", format: "eur" },
      { header: "NOI", key: "noi", format: "eur", width: 16 },
      { header: "Budget NOI", key: "budgetNoi", format: "eur" },
      { header: "Interest", key: "interest", format: "eur" },
      { header: "Loan repaid", key: "principal", format: "eur" },
    ],
    rows: [
      ...fc.months.map((m) => ({
        m: mLabel(m.month),
        rent: m.rent,
        other: m.other,
        revenue: m.revenue,
        opex: m.opex,
        noi: m.noi,
        budgetNoi: m.budgetNoi,
        interest: m.interest,
        principal: m.principal,
      })),
      {
        _kind: "total",
        m: "Total",
        ...Object.fromEntries(keys.map((k) => [k, sumBy(fc.months, (x) => x[k] ?? 0)])),
      },
    ],
  }
  const events: SheetSpec = {
    name: "Lease events",
    heading: "Leases that end, start or stand empty",
    filter: true,
    columns: [
      { header: "Property", key: "property", width: 26 },
      { header: "Unit", key: "unit", width: 9 },
      { header: "Tenant", key: "tenant", width: 28 },
      { header: "What happens", key: "kind", width: 14 },
      { header: "Month", key: "month", width: 11 },
      { header: "Rent per year", key: "rentPa", format: "eur", width: 15 },
      { header: "Market rent per year", key: "ervPa", format: "eur", width: 18 },
    ],
    rows: fc.events.map((e) => ({
      property: shortCompanyName(e.property),
      unit: e.unit,
      tenant: e.tenant ?? "—",
      kind: e.kind === "expiry" ? "Lease ends" : e.kind === "signed" ? "New lease" : "Empty",
      month: e.month === "now" ? "now" : mLabel(e.month),
      rentPa: e.rentPa,
      ervPa: e.ervPa,
    })),
  }
  return {
    fileName: file("Forecast", p.scope, `FY ${fc.outlookYear} ${p.scenario}`),
    title: "Financial forecast",
    scope: p.scope,
    period: `Next 12 months · ${p.scenario} scenario`,
    sheets: [outlook, monthly, events],
  }
}

/* ───────────── Journal ───────────── */

export function journalSpec(p: {
  scope: string
  periodLabel: string
  tb: { lines: TbRow[]; debit: number; credit: number }
  summary: JournalMonth[]
}): ReportSpec {
  const balanced = Math.abs(p.tb.debit - p.tb.credit) < 0.01
  const docs = sumBy(p.summary, (x) => x.docs),
    lines = sumBy(p.summary, (x) => x.lines)

  // Trial balance grouped by account type, each group with its subtotal.
  const TYPE_ORDER = ["asset", "liability", "equity", "revenue", "expense"]
  const typeName: Record<string, string> = {
    asset: "Assets",
    liability: "Liabilities",
    equity: "Equity",
    revenue: "Revenue",
    expense: "Expenses",
  }
  const types = [...new Set(p.tb.lines.map((l) => l.type))].sort(
    (a, b) => ((TYPE_ORDER.indexOf(a) + 99) % 99) - ((TYPE_ORDER.indexOf(b) + 99) % 99) || a.localeCompare(b),
  )
  const tbRows: Row[] = []
  for (const t of types) {
    const ls = p.tb.lines
      .filter((l) => l.type === t)
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
    tbRows.push({ _kind: "section", code: typeName[t] ?? t })
    tbRows.push(
      ...ls.map((l) => ({
        code: l.code,
        name: l.name,
        debit: l.debit,
        credit: l.credit,
        bal: l.debit - l.credit,
      })),
    )
    const d = sumBy(ls, (l) => l.debit),
      c = sumBy(ls, (l) => l.credit)
    tbRows.push({
      _kind: "subtotal",
      code: "",
      name: `Total ${(typeName[t] ?? t).toLowerCase()}`,
      debit: d,
      credit: c,
      bal: d - c,
    })
  }
  tbRows.push({
    _kind: "total",
    code: "Total",
    debit: p.tb.debit,
    credit: p.tb.credit,
    bal: p.tb.debit - p.tb.credit,
  })
  const tb: SheetSpec = {
    name: "Trial balance",
    heading: `Trial balance — ${p.periodLabel}`,
    kpis: [
      { label: "Total debits", value: p.tb.debit, format: "eur", sub: `${p.tb.lines.length} accounts` },
      {
        label: "Total credits",
        value: p.tb.credit,
        format: "eur",
        sub: balanced ? "equal to debits" : "not equal to debits",
        tone: balanced ? "good" : "bad",
      },
      {
        label: "Documents posted",
        value: docs,
        format: "int",
        sub: `${lines.toLocaleString("en-GB")} lines`,
      },
      {
        label: "Difference",
        value: p.tb.debit - p.tb.credit,
        format: "eur",
        sub: balanced ? "the books balance" : "check the postings",
        tone: balanced ? "good" : "bad",
      },
    ],
    columns: [
      { header: "Account", key: "code", width: 12 },
      { header: "Name", key: "name", width: 36 },
      { header: "Debit", key: "debit", format: "eur", width: 16 },
      { header: "Credit", key: "credit", format: "eur", width: 16 },
      { header: "Balance", key: "bal", format: "eur", width: 16 },
    ],
    rows: tbRows,
    note: balanced
      ? "Total debits equal total credits — the books balance."
      : "Debits and credits differ — some postings need checking.",
  }

  // Documents per month: one row per month, one column per document type.
  const present = DOC_TYPES.filter((d) => p.summary.some((x) => x.doc_type === d.key))
  const extra = [...new Set(p.summary.map((x) => x.doc_type))].filter(
    (t) => !DOC_TYPES.some((d) => d.key === t),
  )
  const typeCols = [
    ...present.map((d) => ({ key: d.key, label: d.label })),
    ...extra.map((t) => ({ key: t, label: t })),
  ]
  const months = [...new Set(p.summary.map((x) => x.period.slice(0, 7)))].sort()
  const byMonth: SheetSpec = {
    name: "Documents per month",
    heading: "Documents posted, by month and type",
    bars: ["docs"],
    columns: [
      { header: "Month", key: "m", width: 11 },
      ...typeCols.map((t) => ({ header: t.label, key: `t_${t.key}`, format: "int" as const })),
      { header: "Documents", key: "docs", format: "int", width: 16 },
      { header: "Lines", key: "lines", format: "int", width: 10 },
      { header: "Debit", key: "debit", format: "eur", width: 16 },
      { header: "Credit", key: "credit", format: "eur", width: 16 },
    ],
    rows: [
      ...months.map((mo) => {
        const xs = p.summary.filter((x) => x.period.slice(0, 7) === mo)
        return {
          m: mLabel(mo),
          ...Object.fromEntries(
            typeCols.map((t) => [
              `t_${t.key}`,
              sumBy(
                xs.filter((x) => x.doc_type === t.key),
                (x) => x.docs,
              ) || null,
            ]),
          ),
          docs: sumBy(xs, (x) => x.docs),
          lines: sumBy(xs, (x) => x.lines),
          debit: sumBy(xs, (x) => x.debit),
          credit: sumBy(xs, (x) => x.credit),
        }
      }),
      {
        _kind: "total",
        m: "Total",
        ...Object.fromEntries(
          typeCols.map((t) => [
            `t_${t.key}`,
            sumBy(
              p.summary.filter((x) => x.doc_type === t.key),
              (x) => x.docs,
            ),
          ]),
        ),
        docs,
        lines,
        debit: sumBy(p.summary, (x) => x.debit),
        credit: sumBy(p.summary, (x) => x.credit),
      },
    ],
  }
  return {
    fileName: file("Journal", p.scope, p.periodLabel),
    title: "General ledger",
    scope: p.scope,
    period: p.periodLabel,
    sheets: [tb, byMonth],
  }
}
