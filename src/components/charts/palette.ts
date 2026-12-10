// ── Palette ────────────────────────────────────────────────────────────────
// One meaning per colour, everywhere (concrete hex — SVG fills don't resolve CSS
// vars), from the brand (design/app-shell.html): income emerald, costs teal,
// NOI lime (the one bright line), cash gold. Totals in a bridge are muted
// sea-green; an increase takes the income colour and only a DECREASE uses red.
// Validated on the #0B2423 card surface.
export const INCOME = "#7FE3B6"
export const COST = "#5DCFDA"
export const NOI = "#A3E635"
export const CASH = "#E8C55A"
export const TOTAL = "#5F8580"
export const DOWN = "#F06A5D"
export const RAMP = ["#A3E635", "#8ADB78", "#7FE3B6", "#5DBF96", "#3E8F6E", "#2C6B58"] // magnitude, big → small
export const GRID = "#1D4340"
export const AXIS = "#789F99"
export const INK = "rgba(228,242,236,0.88)"
export const SURFACE = "#0B2423"

export const COLORS = { income: INCOME, cost: COST, noi: NOI, cash: CASH, total: TOTAL, down: DOWN }
/** Aging risk scale — not due → 90+ days past due. */
export const BUCKET_COLORS = ["#7FE3B6", "#E8C55A", "#EE9A52", "#F06A5D", "#C04A6E"]
/** Journal document types. */
export const DOC_COLORS: Record<string, string> = {
  SI: INCOME,
  PI: COST,
  BS: CASH,
  GJ: NOI,
  OB: TOTAL,
  UP: "#86A9A1",
}
