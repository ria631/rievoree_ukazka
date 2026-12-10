import type { StagingRowView } from "@/lib/data/useBatches"

export const eur = new Intl.NumberFormat("en-IE", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
})
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export type RowState = "ok" | "flagged" | "error"
export function rowState(r: StagingRowView): RowState {
  if (r.validation_errors && r.validation_errors.length) return "error"
  if (r.is_anomaly) return "flagged"
  return "ok"
}

export interface BatchSummary {
  total: number
  debit: number
  credit: number
  ok: number
  flagged: number
  errors: number
  balanced: boolean
  /** Valid rows the unusual-number check had too little history to judge. */
  unscored: number
  valid: number
  /** Stopped rows grouped by account code. */
  stopped: [string, { rows: number; net: number }][]
}

/** Counts, totals and the balance check for one staged file. */
export function summarizeRows(rs: StagingRowView[]): BatchSummary {
  let debit = 0,
    credit = 0,
    ok = 0,
    flagged = 0,
    errors = 0
  for (const r of rs) {
    debit += Number(r.debit ?? 0)
    credit += Number(r.credit ?? 0)
    const s = rowState(r)
    if (s === "ok") ok++
    else if (s === "flagged") flagged++
    else errors++
  }
  // Rows the unusual-number check could score: it needs enough earlier months
  // of the same account (min_history_periods, 3 by default) to judge.
  const valid = rs.filter((r) => !(r.validation_errors && r.validation_errors.length))
  const scored = valid.filter((r) => r.z_score !== null || r.is_anomaly).length
  // Stopped rows grouped by account: the check judges an account's month, so
  // the reviewer accepts (or not) an account, not a single row.
  const stopped = new Map<string, { rows: number; net: number }>()
  for (const r of rs) {
    if (rowState(r) !== "flagged" || !r.account_code) continue
    const cur = stopped.get(r.account_code) ?? { rows: 0, net: 0 }
    cur.rows++
    cur.net += Number(r.debit ?? 0) - Number(r.credit ?? 0)
    stopped.set(r.account_code, cur)
  }
  return {
    total: rs.length,
    debit,
    credit,
    ok,
    flagged,
    errors,
    balanced: Math.abs(debit - credit) < 0.01,
    unscored: valid.length - scored,
    valid: valid.length,
    stopped: [...stopped.entries()],
  }
}
