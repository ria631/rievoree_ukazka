import { startTransition, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { motion } from "motion/react"
import { CheckCircle2, AlertTriangle, Eye, MousePointerClick } from "lucide-react"
import { cn } from "@/lib/utils"
import { useEntities } from "@/lib/data/useEntities"
import { SimpleSelect } from "@/components/ui/select"
import { MiniSpark } from "@/components/charts/MiniSpark"
import { CountUp } from "@/components/CountUp"
import { useTourControl } from "@/lib/tourBus"
import { useRouterState } from "@tanstack/react-router"
import { useAuth } from "@/lib/auth/useAuth"
import { navGroupOf } from "@/app/nav"
import { money, shortCompanyName } from "@/lib/format"

/** Shared building blocks of the reporting pages — one look, one vocabulary. */

export { eur, money, num, pct, signedPct } from "@/lib/format"

/**
 * The page header: plain white type on the dark app — crumbs (nav group / page),
 * an optional status pill, the signed-in role, the title, one line of meaning,
 * and the page's main controls on the right. A hairline closes it off.
 */
/** How to read a page at a glance: what each part shows ("see") and what to try ("try"). */
export type PageGuide = ["see" | "try", ReactNode][]

export function PageIntro({
  title,
  children,
  actions,
  status,
  guide,
}: {
  title: string
  children?: ReactNode
  actions?: ReactNode
  status?: ReactNode
  guide?: PageGuide
}) {
  const path = useRouterState({ select: (s) => s.location.pathname })
  const { role, session } = useAuth()
  return (
    <header className="mb-7 border-b border-border pt-5 pb-7 min-[900px]:pt-7">
      <div className="flex min-h-[34px] items-center gap-3.5 text-sm text-muted-foreground">
        <nav aria-label="Breadcrumb" className="hidden items-center gap-2 sm:flex">
          <span>{navGroupOf(path)}</span>
          <span aria-hidden>/</span>
          <span className="font-semibold text-foreground">{title}</span>
        </nav>
        <span className="flex-1" />
        {status && (
          <span className="inline-flex h-[34px] items-center gap-2 rounded-full border border-border bg-card px-3 text-[14px] font-semibold text-foreground">
            <span className="size-2 rounded-full bg-signal" />
            {status}
          </span>
        )}
        {session && (
          <span
            title={`Signed in as ${session.user.email ?? ""} (${role ?? "viewer"})`}
            className="hidden size-[34px] place-items-center rounded-full border border-border bg-secondary font-display text-[15px] font-extrabold text-foreground sm:grid"
          >
            {(role ?? "v").charAt(0).toUpperCase()}
          </span>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-4 min-[900px]:mt-5">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: "easeOut" }}
          className="min-w-0"
        >
          <h1 className="font-display text-[clamp(2.2rem,4.4vw,3.8rem)] leading-[0.9] font-extrabold tracking-[-0.005em] text-foreground uppercase">
            {title}
          </h1>
          {children && (
            <p className="mt-3 max-w-[62ch] text-base leading-relaxed text-muted-foreground [&_.text-foreground]:font-semibold">
              {children}
            </p>
          )}
        </motion.div>
        {actions && <div className="flex flex-wrap items-center gap-2.5 min-[900px]:ml-auto">{actions}</div>}
      </div>
      {guide && guide.length > 0 && (
        <ul
          aria-label="How to read this page"
          className="mt-6 grid gap-x-8 gap-y-3 rounded-2xl bg-card/60 px-5 py-4 ring-1 ring-border sm:grid-cols-[repeat(auto-fit,minmax(260px,1fr))]"
        >
          {guide.map(([kind, text], i) => {
            const Icon = kind === "try" ? MousePointerClick : Eye
            return (
              <li
                key={i}
                className="flex items-start gap-3 text-[15px] leading-relaxed text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground"
              >
                <span
                  title={kind === "try" ? "Try this" : "What you see"}
                  className={cn(
                    "mt-0.5 grid size-7 flex-none place-items-center rounded-full",
                    kind === "try"
                      ? "bg-accent text-accent-foreground"
                      : "bg-secondary text-foreground ring-1 ring-border",
                  )}
                >
                  <Icon className="size-4" strokeWidth={2.2} />
                </span>
                <span>{text}</span>
              </li>
            )
          })}
        </ul>
      )}
    </header>
  )
}

/** Entity (SPV / building) scope shared by every page; the tour can drive it. */
export function useEntityScope() {
  const { data: entities } = useEntities()
  const [entityId, setEntity] = useState("all")
  // A company change re-draws every chart and table on the page: a transition
  // keeps the select itself responsive while that happens.
  const setEntityId = useCallback((v: string) => startTransition(() => setEntity(v)), [])
  const names = useMemo(() => new Map((entities ?? []).map((e) => [e.id, e.name])), [entities])
  useTourControl("entity", (v) => setEntityId(v === "@first" ? ([...names.keys()][0] ?? "all") : v))
  const include = useMemo(() => (id: string) => entityId === "all" || id === entityId, [entityId])
  return { entityId, setEntityId, names, include }
}

export function FilterLabel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-[14px] text-muted-foreground">
      {label}
      {children}
    </label>
  )
}

/** Company (SPV / building) filter. `inHeader` = the bare, larger variant that
 *  sits in the page header; otherwise a labelled control in a filter row. */
export function EntitySelect({
  value,
  onChange,
  names,
  inHeader,
}: {
  value: string
  onChange: (v: string) => void
  names: Map<string, string>
  inHeader?: boolean
}) {
  if (names.size < 2) return null
  const options = [
    { value: "all", label: `All companies (${names.size})` },
    ...[...names.entries()].map(([id, name]) => ({ value: id, label: shortCompanyName(name) })),
  ]
  if (inHeader)
    return (
      <SimpleSelect
        aria-label="Company"
        value={value}
        onValueChange={onChange}
        options={options}
        size="default"
        className="h-[42px] min-w-[13rem] rounded-md border border-border bg-card px-3.5 font-sans text-sm font-semibold text-foreground hover:border-foreground/40"
      />
    )
  return (
    <FilterLabel label="Company">
      <SimpleSelect aria-label="Company filter" value={value} onValueChange={onChange} options={options} />
    </FilterLabel>
  )
}

/** Segmented control (AR/AP, scenario, view mode). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  tour,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  tour?: string
}) {
  return (
    <div
      data-tour={tour}
      role="group"
      className="inline-flex max-w-full flex-wrap gap-[3px] rounded-lg border border-border bg-card p-[3px]"
    >
      {options.map((o) => (
        <button
          key={o.value}
          data-tour={tour ? `${tour}-${o.value}` : undefined}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "min-h-9 rounded-md px-3 py-1.5 text-[14px] font-semibold transition-colors max-[360px]:px-2.5 max-sm:min-h-10",
            value === o.value
              ? "bg-accent text-accent-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** KPI tile: label, big number (counts up), sparkline beside it, then a delta
 *  chip and one line of meaning. */
export function KpiTile({
  label,
  value,
  format,
  hint,
  delta,
  goodUp = true,
  spark,
  color,
  tone,
  i = 0,
}: {
  label: string
  value: number
  format: (n: number) => string
  hint?: string
  delta?: number | null
  goodUp?: boolean
  spark?: number[]
  color?: string
  tone?: "good" | "bad"
  i?: number
}) {
  const hasSpark = !!spark && spark.length > 1
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: i * 0.05, ease: "easeOut" }}
      data-live={`${label} ${format(value)}`}
      className="@container grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-0.5 rounded-xl border border-border bg-card px-4 pt-4 pb-3.5 sm:px-[18px]"
    >
      <span className="col-span-2 text-[14.5px] text-muted-foreground">{label}</span>
      <div
        className={cn(
          "min-w-0 font-display text-[clamp(1.5rem,2.4vw,2.25rem)] leading-[1.1] font-bold tabular-nums",
          tone === "good" && "text-signal",
          tone === "bad" && "text-destructive",
        )}
      >
        <CountUp value={value} format={format} delay={i * 0.05} />
      </div>
      {/* The sparkline only where the tile is wide enough to keep the number clear of it. */}
      {hasSpark ? (
        <div className="hidden h-8 w-[84px] self-end @min-[19rem]:block">
          <MiniSpark data={spark} color={color} />
        </div>
      ) : (
        <span />
      )}
      {(delta != null || hint) && (
        <div className="col-span-2 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] leading-snug text-muted-foreground">
          {delta != null && <DeltaChip delta={delta} goodUp={goodUp} />}
          {hint && <span>{hint}</span>}
        </div>
      )}
    </motion.div>
  )
}

function DeltaChip({ delta, goodUp }: { delta: number; goodUp: boolean }) {
  if (Math.abs(delta) < 0.05)
    return (
      <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[13px] whitespace-nowrap tabular-nums">
        0.0%
      </span>
    )
  const up = delta >= 0
  const good = goodUp ? up : !up
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 font-mono text-[13px] font-medium whitespace-nowrap tabular-nums",
        good ? "bg-signal/[0.13] text-signal" : "bg-destructive/[0.13] text-destructive",
      )}
    >
      {up ? "+" : "−"}
      {Math.abs(delta).toFixed(1)}%
    </span>
  )
}

/** Health ratio with its target: value, verdict, a meter with the limit marked. */
export function RatioTile({
  label,
  value,
  hint,
  good,
  verdict,
  fill,
  mark,
}: {
  label: string
  value: string
  hint: string
  good: boolean
  verdict?: string
  /** 0–1: how far the meter is filled. */
  fill?: number
  /** 0–1: where the target / covenant tick sits. */
  mark?: number
}) {
  return (
    <div
      data-live={`${label} ${value}`}
      className="flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-card px-4 py-3.5 sm:px-[18px]"
    >
      {/* On a narrow tile the verdict moves under the label instead of hiding it. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14.5px] text-muted-foreground">
        <span className="min-w-0">{label}</span>
        <span
          className={cn(
            "ml-auto font-mono text-[12.5px] whitespace-nowrap",
            good ? "text-signal" : "text-gold",
          )}
        >
          {verdict ?? (good ? "healthy" : "watch")}
        </span>
      </div>
      <div className="font-display text-[26px] leading-[1.1] font-bold tabular-nums">{value}</div>
      <div className="text-[13.5px] leading-snug text-cold">{hint}</div>
      {fill != null && (
        <div className="relative mt-1.5 h-1 rounded-sm bg-border">
          <i
            className={cn("absolute inset-y-0 left-0 rounded-sm", good ? "bg-signal" : "bg-gold")}
            style={{ width: `${Math.max(0, Math.min(1, fill)) * 100}%` }}
          />
          {mark != null && (
            <b
              className="absolute -top-1 h-3 w-0.5 bg-foreground/60"
              style={{ left: `${Math.max(0, Math.min(1, mark)) * 100}%` }}
            />
          )}
        </div>
      )}
    </div>
  )
}

/** A reconciliation proof: two numbers that must agree, and whether they do. */
export function TieOut({
  tour,
  label,
  left,
  right,
  leftLabel,
  rightLabel,
}: {
  tour?: string
  label: string
  left: number
  right: number
  leftLabel: string
  rightLabel: string
}) {
  const ok = Math.abs(left - right) < 0.5
  return (
    <div
      data-tour={tour}
      data-live={`${label}: ${ok ? "reconciled" : "difference " + money(left - right)}`}
      className={cn(
        "flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border px-4 py-3",
        ok ? "border-line-hi bg-secondary" : "border-destructive/40 bg-destructive/[0.08]",
      )}
    >
      <span className="flex items-center gap-2 text-sm font-semibold">
        {ok ? (
          <CheckCircle2 className="size-[18px] text-signal" />
        ) : (
          <AlertTriangle className="size-[18px] text-destructive" />
        )}
        <span className="text-foreground">{label}</span>
      </span>
      <span className="font-mono text-xs text-muted-foreground tabular-nums">
        {leftLabel} <span className="text-foreground">{money(left)}</span>
        <span className="mx-2 text-muted-foreground">{ok ? "=" : "≠"}</span>
        {rightLabel} <span className="text-foreground">{money(right)}</span>
      </span>
      <span className={cn("font-mono text-[12.5px]", ok ? "text-signal" : "text-destructive")}>
        {ok ? "reconciled" : `difference ${money(left - right)}`}
      </span>
    </div>
  )
}

/** Small status badge: a dot and a word, coloured by meaning. */
export function Chip({ tone, children }: { tone: "good" | "warn" | "bad" | "muted"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap",
        "before:size-1.5 before:shrink-0 before:rounded-full before:bg-current",
        tone === "good" && "bg-signal/[0.13] text-signal",
        tone === "warn" && "bg-gold/[0.13] text-gold",
        tone === "bad" && "bg-destructive/[0.13] text-destructive",
        tone === "muted" && "bg-white/[0.05] text-muted-foreground",
      )}
    >
      {children}
    </span>
  )
}

/** Card shell for tables. */
/**
 * A scrolling list that fills the rest of its card on wide layouts and caps at
 * 420px when the cards stack. A fade and a "more" hint show while rows remain below.
 */
export function FillScroll({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const check = useCallback(() => {
    const el = ref.current
    if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4)
  }, [])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [check])
  return (
    <div className="relative min-h-0 flex-1 @min-[860px]:min-h-[320px]">
      <div
        ref={ref}
        onScroll={check}
        tabIndex={0}
        role="region"
        aria-label="Scrollable list"
        className="max-h-[420px] overflow-auto @min-[860px]:absolute @min-[860px]:inset-0 @min-[860px]:max-h-none"
      >
        {children}
      </div>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 flex h-10 items-end justify-center bg-gradient-to-t from-card to-transparent pb-1 font-mono text-[12px] text-muted-foreground transition-opacity",
          more ? "opacity-100" : "opacity-0",
        )}
      >
        more ↓
      </div>
    </div>
  )
}

export function TableCard({
  tour,
  title,
  hint,
  children,
  className,
}: {
  tour?: string
  title: string
  hint?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div
      data-tour={tour}
      className={cn("min-w-0 overflow-hidden rounded-xl border border-border bg-card", className)}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 pt-4 pb-3 sm:px-[18px]">
        <h2 className="font-display text-[19px] leading-tight font-bold tracking-[0.01em] uppercase">
          {title}
        </h2>
        {hint && <span className="text-[14px] text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  )
}
