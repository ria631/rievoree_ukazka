/** Number formats shared by the report pages and their tests. */

export const eur = new Intl.NumberFormat("en-IE", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
})
/** Accounting format — negatives in parentheses, never "-€0". */
export const money = (n: number) =>
  Math.round(n) === 0 ? eur.format(0) : n < 0 ? `(${eur.format(Math.abs(n))})` : eur.format(n)
export const num = new Intl.NumberFormat("en-IE", { maximumFractionDigits: 0 })
export const pct = (n: number, d = 1) => `${(Math.round(n * 10 ** d) / 10 ** d || 0).toFixed(d)}%`

/** "Danube Office Park s.r.o." → "Danube Office Park": a company name without its legal form. */
export const shortCompanyName = (name: string) => name.replace(/ (s\.r\.o\.|a\.s\.)$/, "")

/** A signed percentage, rounded before the sign is chosen: +4.2%, −3.0%, 0.0% (never "-0%"). */
export function signedPct(n: number, d = 1): string {
  const r = Math.round(n * 10 ** d) / 10 ** d
  return r === 0 || !Number.isFinite(r)
    ? `${(0).toFixed(d)}%`
    : `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(d)}%`
}
