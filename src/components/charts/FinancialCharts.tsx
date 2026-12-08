import { useId, type ReactNode } from "react"
import { useMedia } from "@/lib/useMedia"
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Line,
  ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts"
import { ResponsiveTreeMap } from "@nivo/treemap"
import type { Slice, WfStep } from "@/lib/data/aggregate"

// ── Palette ────────────────────────────────────────────────────────────────
// One meaning per colour, everywhere (concrete hex — SVG fills don't resolve CSS
// vars), from the brand (design/app-shell.html): income emerald, costs teal,
// NOI lime (the one bright line), cash gold. Totals in a bridge are muted
// sea-green; only a DECREASE uses red. Validated on the #0B2423 card surface.
const INCOME = "#7FE3B6"
const COST = "#5DCFDA"
const NOI = "#A3E635"
const CASH = "#E8C55A"
const TOTAL = "#5F8580"
const DOWN = "#F06A5D"
const UP = INCOME
const RAMP = ["#A3E635", "#8ADB78", "#7FE3B6", "#5DBF96", "#3E8F6E", "#2C6B58"] // magnitude, big → small
const GRID = "#1D4340"
const AXIS = "#5F8580"
const INK = "rgba(228,242,236,0.88)"
const SURFACE = "#0B2423"

export const COLORS = { income: INCOME, cost: COST, noi: NOI, cash: CASH, total: TOTAL, down: DOWN }
/** Aging risk scale — not due → 90+ days past due. */
export const BUCKET_COLORS = ["#7FE3B6", "#E8C55A", "#EE9A52", "#F06A5D", "#C04A6E"]
/** Journal document types. */
export const DOC_COLORS: Record<string, string> = { SI: INCOME, PI: COST, BS: CASH, GJ: NOI, OB: TOTAL, UP: "#86A9A1" }

// Chart-internal animations are OFF: recharts/nivo animate in JavaScript, every
// frame, for every chart — on a page with several charts a filter change meant
// ~1 s of stutter. Data updates are instant; the cards themselves fade in (GPU).
const ANIM = false

const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 })

/** Compact money a person can read at a glance: €7.45M, €461k, €38.9k, €680. */
export function eurShort(n: number): string {
  const a = Math.abs(n)
  const s = n < 0 ? "−" : ""
  if (a >= 1e6) return `${s}€${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, "")}M`
  if (a >= 1e3) return `${s}€${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, "")}k`
  return `${s}€${Math.round(a)}`
}
const signed = (n: number) => (n > 0 ? `+${eurShort(n)}` : eurShort(n))

const TICK = { fill: AXIS, fontSize: 12, fontFamily: "JetBrains Mono" }
const LABEL = { fill: INK, fontSize: 12, fontFamily: "JetBrains Mono" } as const
const CH = 7.2 // width of one JetBrains Mono character at 12px (0.6em)
/** Month axes label every k-th month — about four on a phone, eight elsewhere —
 *  set up front, so recharts doesn't measure every label to thin them out. */
function useMonthInterval(n: number) {
  const phone = useMedia("(max-width: 639px)")
  return Math.max(0, Math.ceil(n / (phone ? 4 : 8)) - 1)
}
const Y_W = 62

/** Dark card wrapper for a chart with a mono title + optional hint. */
export function ChartCard({ title, hint, tour, children, className }: { title: string; hint?: string; tour?: string; children: ReactNode; className?: string }) {
  return (
    // `tour` = the anchor the guided tour + X-RAY CODE inspector point at.
    <div data-tour={tour} className={`min-w-0 rounded-xl border border-border bg-card p-4 md:p-5 ${className ?? ""}`}>
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="font-display text-[19px] font-bold uppercase leading-tight tracking-[0.01em] text-foreground">{title}</h3>
        {hint && <span className="text-[14px] text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

type LegendItem = { label: string; color: string; kind?: "bar" | "line" | "dash" | "dot" | "area" }

/** A legend in fixed series order (recharts' own sorts alphabetically). */
export function SeriesLegend({ items }: { items: LegendItem[] }) {
  return (
    <div className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-1.5 font-mono text-[12.5px] text-muted-foreground">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-2">
          {it.kind === "line" ? <span className="h-0.5 w-4 rounded-full" style={{ background: it.color }} />
            : it.kind === "dash" ? <span className="w-4 border-t-2 border-dashed" style={{ borderColor: it.color }} />
            : it.kind === "dot" ? <span className="w-4 border-t-2 border-dotted" style={{ borderColor: it.color }} />
            : <span className="size-2.5 rounded-[3px]" style={{ background: it.color, opacity: it.kind === "area" ? 0.75 : 1 }} />}
          {it.label}
        </span>
      ))}
    </div>
  )
}

type Fmt = (v: number) => string
function DarkTooltip({ active, payload, label, fmt = (v) => eur.format(v) }: {
  active?: boolean; payload?: { name: string; value: number; color: string; stroke?: string }[]; label?: string; fmt?: Fmt
}) {
  const rows = (payload ?? []).filter((p) => p.value != null)
  if (!active || !rows.length) return null
  return (
    <div className="rounded-xl bg-[#04100F] px-3 py-2 font-mono text-xs shadow-soft ring-1 ring-line-hi">
      {label && <div className="mb-1 text-muted-foreground">{label}</div>}
      {rows.map((p) => (
        <div key={p.name} className="flex items-center gap-2 tabular-nums">
          <span className="size-2 rounded-full" style={{ background: p.color ?? p.stroke }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto pl-3 text-foreground">{fmt(Number(p.value))}</span>
        </div>
      ))}
    </div>
  )
}

/** Marks only the latest point of a series — "where we are now". */
function lastDot(len: number, color: string) {
  return (p: { cx?: number; cy?: number; index?: number }) =>
    p.index === len - 1 && p.cx != null && p.cy != null
      ? <circle key="last" cx={p.cx} cy={p.cy} r={3} fill={color} stroke={SURFACE} strokeWidth={1.5} />
      : <g key={p.index} />
}

/** Tiny inline sparkline for KPI cards and statement lines (no axes/grid). A
 *  flat series draws as a quiet dashed line, not a solid block. */
export function Sparkline({ data, color = INCOME }: { data: number[]; color?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "")
  const d = data.map((v, i) => ({ i, v }))
  const min = Math.min(...data), max = Math.max(...data)
  const flat = data.length < 2 || max - min <= Math.max(Math.abs(max), 1) * 0.004
  const pad = flat ? Math.max(Math.abs(max) * 0.5, 1) : (max - min) * 0.2
  return (
    <ResponsiveContainer width="100%" height={36}>
      <AreaChart data={d} margin={{ top: 4, right: 4, bottom: 2, left: 0 }}>
        <defs>
          <linearGradient id={`sp${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={flat ? 0 : 0.3} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <YAxis hide domain={[min - pad, max + pad]} />
        <Area dataKey="v" type="monotone" stroke={color} strokeWidth={1.6} strokeOpacity={flat ? 0.6 : 1}
          strokeDasharray={flat ? "3 3" : undefined} fill={`url(#sp${id})`} dot={lastDot(d.length, color)}
          activeDot={false} isAnimationActive={ANIM} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

function WfTooltip({ active, payload }: { active?: boolean; payload?: { payload: { name: string; val: number; total: boolean } }[] }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  const v = Math.round(d.val) === 0 ? 0 : d.val // never "-€0"
  return (
    <div className="rounded-xl bg-[#04100F] px-3 py-2 font-mono text-xs shadow-soft ring-1 ring-line-hi">
      <span className="text-muted-foreground">{d.name}: </span>
      <span className="tabular-nums text-foreground">{d.total ? eur.format(v) : `${v > 0 ? "+" : ""}${eur.format(v)}`}</span>
    </div>
  )
}

/** Category tick sized to its column: whole words on up to three lines, or —
 *  in a column under 70px — the step's short name, tilted if even that is too
 *  wide. The full name stays in a tooltip. */
function WrapTick({ x, y, payload, width, visibleTicksCount, shorts, names }: {
  x?: number; y?: number; payload?: { value: string }; width?: number; visibleTicksCount?: number
  shorts?: Record<string, string>; names?: string[]
}) {
  const name = String(payload?.value ?? "")
  const slot = width && visibleTicksCount ? width / visibleTicksCount : 120
  const fits = (t: string) => t.length * CH <= slot - 4
  // A narrow slot takes the short name, or the first word; the full name stays in the tooltip.
  const brief = (n: string) => shorts?.[n] ?? (fits(n) ? n : n.split(" ")[0])
  let lines: string[]
  let tilt = false
  if (slot < 70) {
    lines = [brief(name)]
    tilt = (names ?? [name]).some((n) => !fits(brief(n))) // all ticks tilt, or none
  } else {
    const max = Math.max(4, Math.floor((slot - 6) / CH))
    lines = []
    let cur = ""
    for (const w of name.split(" ")) {
      if (cur && `${cur} ${w}`.length > max) { lines.push(cur); cur = w } else cur = cur ? `${cur} ${w}` : w
    }
    if (cur) lines.push(cur)
    lines = lines.slice(0, 3)
  }
  return (
    <g transform={`translate(${x},${y})`}>
      <title>{name}</title>
      {tilt
        ? <text x={0} y={0} dy={12} transform="rotate(-35)" textAnchor="end" fill={AXIS} fontSize={12} fontFamily="JetBrains Mono">{lines[0]}</text>
        : lines.map((l, i) => (
          <text key={i} x={0} y={0} dy={14 + i * 15} textAnchor="middle" fill={AXIS} fontSize={12} fontFamily="JetBrains Mono">{l}</text>
        ))}
    </g>
  )
}

/** A bar's value above it — shortened, or left out, when it is wider than the bar's column. */
function FitLabel(p: { x?: unknown; y?: unknown; width?: unknown; value?: unknown }) {
  const x = Number(p.x ?? 0), y = Number(p.y ?? 0), w = Number(p.width ?? 0)
  const full = String(p.value ?? "")
  // "€461k · 32%" falls back to "32%" in a narrow column.
  const text = [full, full.split(" · ").pop() ?? ""].find((t) => t && t.length * CH <= w / 0.8) // a bar fills about 80% of its column
  if (!text) return null
  return <text x={x + w / 2} y={y - 6} textAnchor="middle" {...LABEL}>{text}</text>
}

/** WATERFALL (bridges) — a stacked bar on a transparent base. Increases green,
 *  decreases red, levels/totals neutral; every step is labelled with its signed
 *  amount, and a zero step still shows as a hairline so it reads as "nothing". */
export function Waterfall({ steps, height = 300 }: { steps: WfStep[]; height?: number }) {
  const shorts = Object.fromEntries(steps.filter((s) => s.short).map((s) => [s.name, s.short!]))
  let run = 0
  const data = steps.map((s, i) => {
    if (s.isTotal) {
      run = s.value // a total rebases the running line
      return { name: s.name, base: 0, bar: Math.abs(s.value), color: TOTAL, val: s.value, total: true, lab: eurShort(s.value) }
    }
    const start = run
    run += s.value
    return {
      name: s.name, base: Math.min(start, run), bar: Math.abs(s.value),
      color: s.value > 0 ? UP : s.value < 0 ? DOWN : TOTAL, val: s.value, total: false,
      lab: start === 0 && i === 0 ? eurShort(s.value) : signed(s.value),
    }
  })
  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={{ top: 20, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="name" interval={0} tick={<WrapTick shorts={shorts} names={data.map((d) => d.name)} />} height={58} tickLine={false} axisLine={{ stroke: GRID }} />
          <YAxis interval={0} tick={TICK} tickLine={false} axisLine={false} tickFormatter={eurShort} width={Y_W} />
          <Tooltip content={<WfTooltip />} cursor={{ fill: "rgba(163,230,53,0.05)" }} />
          <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} />
          <Bar dataKey="bar" stackId="w" radius={[4, 4, 0, 0]} minPointSize={2} isAnimationActive={ANIM}>
            {data.map((d, i) => <Cell key={i} fill={d.color} />)}
            <LabelList dataKey="lab" content={FitLabel} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <SeriesLegend items={[{ label: "Increase", color: UP }, { label: "Decrease", color: DOWN }, { label: "Total / level", color: TOTAL }]} />
    </div>
  )
}

/** Revenue and operating costs as lines, NOI (the gap the building earns) as a
 *  soft area. Months come pre-labelled ("Sep 26"). */
export function NoiTrend({ data }: { data: { month: string; revenue: number; opex: number; noi: number }[] }) {
  const every = useMonthInterval(data.length)
  const id = useId().replace(/[^a-zA-Z0-9]/g, "")
  return (
    <div>
      <ResponsiveContainer width="100%" height={290}>
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={`nf${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={NOI} stopOpacity={0.32} />
              <stop offset="100%" stopColor={NOI} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="month" interval={every} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
          <YAxis interval={0} tick={TICK} tickLine={false} axisLine={false} tickFormatter={eurShort} width={Y_W} />
          <Tooltip content={<DarkTooltip />} />
          <Area isAnimationActive={ANIM} type="monotone" dataKey="noi" name="NOI" stroke={NOI} strokeWidth={1.8} fill={`url(#nf${id})`} />
          <Line isAnimationActive={ANIM} type="monotone" dataKey="revenue" name="Revenue" stroke={INCOME} strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} />
          <Line isAnimationActive={ANIM} type="monotone" dataKey="opex" name="Operating costs" stroke={COST} strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} />
        </ComposedChart>
      </ResponsiveContainer>
      <SeriesLegend items={[
        { label: "Revenue", color: INCOME, kind: "line" },
        { label: "Operating costs", color: COST, kind: "line" },
        { label: "NOI (the gap)", color: NOI, kind: "area" },
      ]} />
    </div>
  )
}

/** Cost mix as a TREEMAP (not a pie). One hue, lighter = bigger, each tile
 *  labelled with its share — magnitude, not a rainbow of alarm colours. */
export function ExpenseTreemap({ data, height = 300 }: { data: Slice[]; height?: number }) {
  const sorted = [...data].sort((a, b) => b.value - a.value)
  const total = sorted.reduce((s, d) => s + d.value, 0) || 1
  const shade = new Map(sorted.map((d, i) => [d.name, RAMP[Math.min(i, RAMP.length - 1)]]))
  const root = { name: "Costs", children: sorted.map((d) => ({ name: d.name, value: d.value })) }
  return (
    <div style={{ height }}>
      <ResponsiveTreeMap
        data={root}
        identity="name"
        value="value"
        valueFormat={(v) => eur.format(Number(v))}
        leavesOnly
        innerPadding={3}
        outerPadding={0}
        enableParentLabel={false}
        colors={(node) => shade.get(String(node.id)) ?? RAMP[RAMP.length - 1]}
        nodeOpacity={1}
        borderWidth={0}
        labelSkipSize={28}
        label={(node) => {
          const pct = `${Math.round((node.value / total) * 100)}%`
          const room = Math.max(node.width, node.height) - 12 // orientLabel turns text along the long side
          if (Math.min(node.width, node.height) < 16) return ""
          return [`${node.id} · ${pct}`, String(node.id), pct].find((t) => t.length * 7.5 <= room) ?? ""
        }}
        orientLabel
        labelTextColor="#061716"
        animate={ANIM}
        theme={{
          labels: { text: { fontFamily: "JetBrains Mono", fontSize: 12, fontWeight: 600 } },
          tooltip: { container: { background: "#04100F", color: "#E4F2EC", fontFamily: "JetBrains Mono", fontSize: 12, borderRadius: 10 } },
        }}
      />
    </div>
  )
}

/** Ranked horizontal bars in one hue (NOI per building, tenant share…), each
 *  labelled at the bar end so it reads without a hover. */
export function RankBars({ data, fmt = eurShort, color = RAMP[2], labelWidth = 150, height }: {
  data: { name: string; value: number }[]; fmt?: Fmt; color?: string; labelWidth?: number; height?: number
}) {
  height ??= Math.max(160, data.length * 38)
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 64, bottom: 0, left: 4 }}>
        <CartesianGrid stroke={GRID} horizontal={false} />
        <XAxis type="number" interval={0} tick={TICK} tickLine={false} axisLine={false} tickFormatter={fmt} />
        <YAxis type="category" dataKey="name" width={labelWidth} tick={TICK} tickLine={false} axisLine={false} interval={0} />
        <Tooltip content={<DarkTooltip fmt={fmt} />} cursor={{ fill: "rgba(163,230,53,0.05)" }} />
        <Bar dataKey="value" name="Value" radius={[0, 4, 4, 0]} barSize={18} fill={color} isAnimationActive={ANIM}>
          <LabelList dataKey="value" position="right" formatter={(v) => fmt(Number(v))} style={LABEL} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/** 1, 2, 2.5 or 5 × 10ⁿ — the smallest round step ≥ x. */
function niceStep(x: number): number {
  if (x <= 0) return 1
  const p = Math.pow(10, Math.floor(Math.log10(x)))
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= x) ?? 10) * p
}

/** A bar-end label that sits OUTSIDE the bar on whichever side it grows. */
function EndLabel(p: { x?: unknown; y?: unknown; width?: unknown; height?: unknown; value?: unknown }) {
  const x = Number(p.x ?? 0), w = Number(p.width ?? 0), y = Number(p.y ?? 0), h = Number(p.height ?? 0)
  const v = Number(p.value ?? 0)
  const left = Math.min(x, x + w), right = Math.max(x, x + w)
  const text = signed(v)
  // A long negative bar would push its label into the category names: put it inside the bar.
  const inside = v < 0 && left - 6 - text.length * CH < VAR_Y_W + 8
  return (
    <text x={v >= 0 ? right + 6 : inside ? left + 6 : left - 6} y={y + h / 2} dy={4}
      textAnchor={v >= 0 || inside ? "start" : "end"}
      fill={inside ? "#0B1A0F" : INK} fontSize={12} fontFamily="JetBrains Mono">{text}</text>
  )
}

/** Budget variance per line, diverging around zero: right/green = better than
 *  plan, left/red = worse. Sorted by impact. */
const VAR_Y_W = 132

/** A category name cut to the axis width, with the full name in a tooltip. */
function NameTick({ x, y, payload }: { x?: number; y?: number; payload?: { value: string } }) {
  const name = String(payload?.value ?? "")
  const max = Math.floor((VAR_Y_W - 10) / CH)
  return (
    <text x={x} y={y} dy={4} textAnchor="end" fill={AXIS} fontSize={12} fontFamily="JetBrains Mono">
      <title>{name}</title>
      {name.length > max ? `${name.slice(0, max - 1)}…` : name}
    </text>
  )
}

export function VarianceBars({ data }: { data: { name: string; value: number }[] }) {
  const height = Math.max(180, data.length * 36)
  // A symmetric, round scale around zero (±2 nice steps) with room for labels.
  const lo = Math.min(0, ...data.map((d) => d.value)), hi = Math.max(0, ...data.map((d) => d.value))
  const step = niceStep(Math.max(-lo, hi) * 1.3 / 2)
  const ticks = [...(lo < 0 ? [-2 * step, -step] : []), 0, ...(hi > 0 ? [step, 2 * step] : [])]
  return (
    <div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 52, bottom: 0, left: 4 }}>
          <CartesianGrid stroke={GRID} horizontal={false} />
          <XAxis type="number" interval="preserveStartEnd" minTickGap={12} tick={TICK} tickLine={false} axisLine={false} tickFormatter={eurShort}
            domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} />
          <YAxis type="category" dataKey="name" width={VAR_Y_W} tick={<NameTick />} tickLine={false} axisLine={false} interval={0} />
          <ReferenceLine x={0} stroke="#2C5C57" />
          <Tooltip content={<DarkTooltip fmt={signed} />} cursor={{ fill: "rgba(163,230,53,0.05)" }} />
          <Bar dataKey="value" name="vs budget" radius={4} barSize={16} isAnimationActive={ANIM}>
            {data.map((d, i) => <Cell key={i} fill={d.value >= 0 ? UP : DOWN} />)}
            <LabelList dataKey="value" content={EndLabel} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <SeriesLegend items={[{ label: "Better than budget", color: UP }, { label: "Worse than budget", color: DOWN }]} />
    </div>
  )
}

/** Lease expiry profile — annual rent falling due by time to expiry, labelled
 *  with its share of today's income. One hue: it's a magnitude; the nearest
 *  bucket (the real risk) is amber. */
export function ExpiryBars({ data }: { data: { name: string; value: number; share: number }[] }) {
  const rows = data.map((d) => ({ ...d, lab: d.value > 0 ? `${eurShort(d.value)} · ${Math.round(d.share)}%` : "" }))
  const shorts = Object.fromEntries(data.map((d) => [d.name, d.name.replace(/\s*yrs?$/, "").replace(/\s+/g, "")]))
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={rows} margin={{ top: 22, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="name" interval={0} tick={<WrapTick shorts={shorts} names={data.map((d) => d.name)} />} tickLine={false} axisLine={{ stroke: GRID }} />
        <YAxis interval={0} tick={TICK} tickLine={false} axisLine={false} tickFormatter={eurShort} width={Y_W} />
        <Tooltip content={<DarkTooltip />} cursor={{ fill: "rgba(163,230,53,0.05)" }} />
        <Bar dataKey="value" name="Rent p.a. expiring" radius={[4, 4, 0, 0]} isAnimationActive={ANIM}>
          {rows.map((_, i) => <Cell key={i} fill={i === 0 ? NOI : RAMP[3]} />)}
          <LabelList dataKey="lab" content={FitLabel} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Stacked aging bars — one bar per property, stacked by days-past-due bucket. */
export function AgingStacked({ data, buckets }: { data: Record<string, string | number>[]; buckets: readonly string[] }) {
  return (
    <div>
      <ResponsiveContainer width="100%" height={280}>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="name" interval={0} tick={<WrapTick names={data.map((d) => String(d.name))} />} height={58} tickLine={false} axisLine={{ stroke: GRID }} />
          <YAxis interval={0} tick={TICK} tickLine={false} axisLine={false} tickFormatter={eurShort} width={Y_W} />
          <Tooltip content={<DarkTooltip />} cursor={{ fill: "rgba(163,230,53,0.05)" }} />
          {buckets.map((b, i) => (
            <Bar key={b} dataKey={b} name={b} stackId="age" fill={BUCKET_COLORS[i]} stroke={SURFACE} strokeWidth={1}
              radius={i === buckets.length - 1 ? [4, 4, 0, 0] : undefined} isAnimationActive={ANIM} />
          ))}
        </BarChart>
      </ResponsiveContainer>
      <SeriesLegend items={buckets.map((b, i) => ({ label: i === 0 ? b : `${b} days`, color: BUCKET_COLORS[i] }))} />
    </div>
  )
}

/** What happened to each month's invoices: paid on time / paid late / still open. */
export function SettlementBars({ data, paidLabel }: { data: { month: string; onTime: number; late: number; open: number }[]; paidLabel: string }) {
  const every = useMonthInterval(data.length)
  return (
    <div>
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="month" interval={every} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
          <YAxis interval={0} tick={TICK} tickLine={false} axisLine={false} tickFormatter={eurShort} width={Y_W} />
          <Tooltip content={<DarkTooltip />} cursor={{ fill: "rgba(163,230,53,0.05)" }} />
          <Bar dataKey="onTime" name={`${paidLabel} on time`} stackId="s" fill={INCOME} stroke={SURFACE} strokeWidth={1} isAnimationActive={ANIM} />
          <Bar dataKey="late" name={`${paidLabel} late`} stackId="s" fill={NOI} stroke={SURFACE} strokeWidth={1} isAnimationActive={ANIM} />
          <Bar dataKey="open" name="Still open" stackId="s" fill={DOWN} stroke={SURFACE} strokeWidth={1} radius={[4, 4, 0, 0]} isAnimationActive={ANIM} />
        </BarChart>
      </ResponsiveContainer>
      <SeriesLegend items={[
        { label: `${paidLabel} on time`, color: INCOME }, { label: `${paidLabel} late`, color: NOI }, { label: "Still open", color: DOWN },
      ]} />
    </div>
  )
}

/** NOI: 12 months actual → 12 months forecast, against budget. One axis (€);
 *  actual solid, forecast dashed, budget a quiet slate dash; "today" marked. */
export function ForecastChart({ data, today }: { data: { month: string; actual: number | null; forecast: number | null; budget: number | null }[]; today: string }) {
  const every = useMonthInterval(data.length)
  return (
    <div>
      <ResponsiveContainer width="100%" height={300}>
        <ComposedChart data={data} margin={{ top: 18, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="month" interval={every} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
          <YAxis interval={0} tick={TICK} tickLine={false} axisLine={false} tickFormatter={eurShort} width={Y_W} />
          <Tooltip content={<DarkTooltip />} />
          <ReferenceLine x={today} stroke="rgba(255,255,255,0.35)" strokeDasharray="2 3"
            label={{ value: "last close", position: "insideTopLeft", fill: AXIS, fontSize: 12, fontFamily: "JetBrains Mono" }} />
          <Line isAnimationActive={ANIM} type="monotone" dataKey="budget" name="Budget" stroke={TOTAL} strokeWidth={1.6} strokeDasharray="5 4" dot={false} connectNulls />
          <Line isAnimationActive={ANIM} type="monotone" dataKey="actual" name="Actual" stroke={NOI} strokeWidth={2.4} dot={false} activeDot={{ r: 4 }} />
          <Line isAnimationActive={ANIM} type="monotone" dataKey="forecast" name="Forecast" stroke={NOI} strokeWidth={2.4} strokeDasharray="6 4" dot={false} activeDot={{ r: 4 }} />
        </ComposedChart>
      </ResponsiveContainer>
      <SeriesLegend items={[
        { label: "Actual NOI", color: NOI, kind: "line" },
        { label: "Forecast NOI", color: NOI, kind: "dash" },
        { label: "Budget NOI", color: TOTAL, kind: "dash" },
      ]} />
    </div>
  )
}

/** Cash balance through the year: actual (closed months), the plan, and the
 *  outlook (actual so far + plan for the rest), above a minimum-cash buffer. */
export function CashPlanChart({ data, buffer }: { data: { month: string; actual: number | null; plan: number; outlook: number | null }[]; buffer: number }) {
  const every = useMonthInterval(data.length)
  return (
    <div>
      <ResponsiveContainer width="100%" height={290}>
        <ComposedChart data={data} margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="month" interval={every} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
          <YAxis interval={0} tick={TICK} tickLine={false} axisLine={false} tickFormatter={eurShort} width={Y_W} domain={[0, "auto"]} />
          <Tooltip content={<DarkTooltip />} />
          {buffer > 0 && (
            <ReferenceLine y={buffer} stroke={DOWN} strokeOpacity={0.6} strokeDasharray="3 4"
              label={{ value: "min. buffer", position: "insideBottomRight", fill: DOWN, fontSize: 12, fontFamily: "JetBrains Mono" }} />
          )}
          <Line isAnimationActive={ANIM} type="monotone" dataKey="plan" name="Plan" stroke={TOTAL} strokeWidth={1.6} strokeDasharray="5 4" dot={false} />
          <Line isAnimationActive={ANIM} type="monotone" dataKey="outlook" name="Outlook" stroke={CASH} strokeWidth={2} strokeDasharray="1 4" strokeLinecap="round" dot={false} connectNulls />
          <Line isAnimationActive={ANIM} type="monotone" dataKey="actual" name="Actual" stroke={CASH} strokeWidth={2.6} dot={{ r: 2.5, fill: CASH, strokeWidth: 0 }} activeDot={{ r: 4 }} />
        </ComposedChart>
      </ResponsiveContainer>
      <SeriesLegend items={[
        { label: "Actual", color: CASH, kind: "line" },
        { label: "Outlook", color: CASH, kind: "dot" },
        { label: "Plan", color: TOTAL, kind: "dash" },
        { label: "Minimum buffer", color: DOWN, kind: "dash" },
      ]} />
    </div>
  )
}

/** Documents posted per month, stacked by document type. */
export function VolumeStacked({ data, types }: { data: Record<string, number | string>[]; types: readonly { key: string; label: string }[] }) {
  const every = useMonthInterval(data.length)
  const present = types.filter((t) => data.some((d) => Number(d[t.key] ?? 0) > 0))
  return (
    <div>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="month" interval={every} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
          <YAxis interval={0} tick={TICK} tickLine={false} axisLine={false} width={44} allowDecimals={false} />
          <Tooltip content={<DarkTooltip fmt={(v) => `${Math.round(v)} docs`} />} cursor={{ fill: "rgba(163,230,53,0.05)" }} />
          {present.map((t, i) => (
            <Bar key={t.key} dataKey={t.key} name={t.label} stackId="v" fill={DOC_COLORS[t.key] ?? TOTAL} stroke={SURFACE} strokeWidth={1}
              radius={i === present.length - 1 ? [3, 3, 0, 0] : undefined} isAnimationActive={ANIM} />
          ))}
        </BarChart>
      </ResponsiveContainer>
      <SeriesLegend items={present.map((t) => ({ label: t.label, color: DOC_COLORS[t.key] ?? TOTAL }))} />
    </div>
  )
}
