import { useMemo, useState } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"
import { useReport } from "@/lib/data/useReport"
import { useBudget } from "@/lib/data/useBudget"
import { buildPl, profitBridge, lineVariances, scopeMonths, scopeOptions, scopeLabel } from "@/lib/data/pl"
import { addMonths, lastClosed, monthRange } from "@/lib/data/period"
import { COLORS, ChartCard, Waterfall, VarianceBars } from "@/components/charts/FinancialCharts"
import { MiniSpark } from "@/components/charts/MiniSpark"
import { PageIntro, EntitySelect, FilterLabel, useEntityScope, money } from "@/components/report/Kit"
import { ExportButton } from "@/components/report/ExportButton"
import { scopeName } from "@/lib/excel/report"
import { plSpec } from "@/lib/excel/specs"
import { LoadingNote, ErrorNote, EmptyNote } from "@/components/StateNote"
import { SimpleSelect } from "@/components/ui/select"
import { useTourControl } from "@/lib/tourBus"

const ROW =
  "grid grid-cols-[minmax(170px,1fr)_84px_repeat(3,minmax(84px,112px))_60px] items-center gap-x-3 px-5"

/**
 * The property P&L — Actual vs Budget for the chosen period, down to NOI and
 * profit before tax, with a 12-month trend per line.
 */
export function Pl() {
  const { data: rows, isLoading, error } = useReport()
  const { data: budgets, isLoading: budgetLoading } = useBudget()
  const { entityId, setEntityId, names, include } = useEntityScope()
  const [scope, setScope] = useState("ytd")
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  const last = useMemo(() => lastClosed(rows ?? []), [rows])
  const first = useMemo(
    () => (rows ?? []).reduce((m, r) => (r.period.slice(0, 7) < m ? r.period.slice(0, 7) : m), "9999-12"),
    [rows],
  )
  const months = useMemo(() => (last ? scopeMonths(scope, last) : new Set<string>()), [scope, last])
  const trend = useMemo(() => (last ? monthRange(addMonths(last, -11), last) : []), [last])

  const scoped = useMemo(() => (rows ?? []).filter((r) => include(r.entity_id)), [rows, include])
  const scopedBud = useMemo(() => (budgets ?? []).filter((b) => include(b.entity_id)), [budgets, include])
  const model = useMemo(() => buildPl(scoped, scopedBud, months, trend), [scoped, scopedBud, months, trend])
  const bridge = useMemo(() => profitBridge(model), [model])
  const variances = useMemo(() => lineVariances(model), [model])
  const hasBudget = scopedBud.length > 0

  // The guided tour narrows the statement to the last closed month (and back).
  useTourControl("period", (v) => setScope(v === "@latest" ? `m:${last}` : v))

  function toggle(id: string) {
    setCollapsed((cur) => {
      const n = new Set(cur)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  return (
    <div className="relative">
      <PageIntro
        title="P&L"
        guide={[
          [
            "see",
            <>
              <b>From revenue to profit</b> — each bar is one step down from revenue to profit before tax.
            </>,
          ],
          [
            "see",
            <>
              <b>Biggest variances</b> — where the selected period came in furthest from the budget, better or
              worse.
            </>,
          ],
          [
            "try",
            <>
              Pick <b>one company</b> at the top; the table below has every line against its budget.
            </>,
          ],
        ]}
        actions={
          <>
            <EntitySelect inHeader value={entityId} onChange={setEntityId} names={names} />
            <ExportButton
              disabled={!last}
              build={() =>
                last
                  ? plSpec({
                      scope: scopeName(entityId, names),
                      periodLabel: scopeLabel(scope, last),
                      model,
                      trend,
                      hasBudget,
                    })
                  : null
              }
            />
          </>
        }
      >
        Revenue, the costs of running the buildings, and what is left:{" "}
        <span className="text-foreground">net operating income</span> — then depreciation and interest down to
        profit before tax. Every line against its budget.
      </PageIntro>

      {isLoading ? (
        <LoadingNote label="loading statement…" />
      ) : error ? (
        <ErrorNote message={error.message} />
      ) : !last ? (
        <EmptyNote
          title="No report data for your companies yet"
          hint="Upload a month on the Upload data page and approve it."
        />
      ) : (
        <div className="space-y-4">
          <div data-tour="pl-filters" className="flex flex-wrap items-center gap-3">
            <FilterLabel label="Period">
              <SimpleSelect
                aria-label="Period filter"
                value={scope}
                onValueChange={setScope}
                options={scopeOptions(last, first)}
              />
            </FilterLabel>
          </div>

          <div className="grid gap-5 @min-[700px]:grid-cols-2">
            <ChartCard tour="pl-bridge" title="From revenue to profit" hint={scopeLabel(scope, last)}>
              <Waterfall steps={bridge} />
            </ChartCard>
            <ChartCard tour="pl-variance" title="Biggest variances vs budget" hint={scopeLabel(scope, last)}>
              {hasBudget && variances.length ? (
                <VarianceBars data={variances} />
              ) : budgetLoading ? (
                <div className="flex flex-col gap-3 py-10" aria-label="Loading budgets">
                  {[0.9, 0.7, 0.8, 0.5, 0.6].map((w, i) => (
                    <div
                      key={i}
                      className="h-3 animate-pulse rounded bg-secondary"
                      style={{ width: `${w * 100}%` }}
                    />
                  ))}
                </div>
              ) : (
                <p className="py-16 text-center font-mono text-xs text-muted-foreground">
                  No budget for this scope.
                </p>
              )}
            </ChartCard>
          </div>

          <div
            data-tour="pl-table"
            className="shadow-soft overflow-x-auto rounded-xl bg-card ring-1 ring-border"
          >
            <div className="min-w-[720px]">
              <div
                className={cn(
                  ROW,
                  "border-b border-border py-3 font-mono text-[11.5px] tracking-wider text-muted-foreground uppercase",
                )}
              >
                <span>Line · {scopeLabel(scope, last)}</span>
                <span className="text-center">12-mo trend</span>
                <span className="text-right">Actual</span>
                <span className="text-right">Budget</span>
                <span className="text-right">Better/(worse)</span>
                <span className="text-right">%</span>
              </div>

              {model.map((r) => {
                if (r.kind === "section") {
                  const open = !collapsed.has(r.id)
                  return (
                    <button
                      key={r.id}
                      data-tour="pl-section"
                      onClick={() => toggle(r.id)}
                      className={cn(
                        ROW,
                        "min-h-10 w-full border-t border-border/60 py-2.5 text-left transition-colors first:border-t-0 hover:bg-secondary",
                      )}
                    >
                      <span className="flex items-center gap-1.5 font-mono text-[12.5px] font-semibold tracking-wider text-foreground/80 uppercase">
                        <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} />{" "}
                        {r.label}
                      </span>
                    </button>
                  )
                }
                if (r.kind === "line") {
                  if (collapsed.has(r.sectionId)) return null
                  const v = better(r)
                  return (
                    <div key={r.code} className={cn(ROW, "py-2 text-sm hover:bg-secondary/50")}>
                      <span className="truncate pl-5 text-foreground/90">
                        <span className="mr-2 font-mono text-xs text-muted-foreground">{r.code}</span>
                        {r.label}
                      </span>
                      <span className="h-7">
                        <MiniSpark data={r.monthly} color={r.favorableUp ? COLORS.income : COLORS.cost} />
                      </span>
                      <span className="text-right font-mono tabular-nums">{money(r.actual)}</span>
                      <Budget hasBudget={hasBudget} value={r.budget} />
                      <Var hasBudget={hasBudget} v={v} />
                      <VarPct hasBudget={hasBudget} v={v} budget={r.budget} />
                    </div>
                  )
                }
                const v = better(r)
                return (
                  <div
                    key={r.id}
                    data-tour={r.id === "noi" ? "pl-noi" : undefined}
                    className={cn(
                      ROW,
                      "border-t border-border py-2.5 font-medium",
                      r.strong ? "bg-secondary/40 text-base" : "text-sm",
                    )}
                  >
                    <span className={cn("font-semibold", r.strong && "text-foreground")}>{r.label}</span>
                    <span />
                    <span className="text-right font-mono font-semibold tabular-nums">{money(r.actual)}</span>
                    <Budget hasBudget={hasBudget} value={r.budget} bold />
                    <Var hasBudget={hasBudget} v={v} bold />
                    <VarPct hasBudget={hasBudget} v={v} budget={r.budget} bold />
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Budget({ hasBudget, value, bold }: { hasBudget: boolean; value: number; bold?: boolean }) {
  return (
    <span className={cn("text-right font-mono text-muted-foreground tabular-nums", bold && "font-semibold")}>
      {hasBudget ? money(value) : "—"}
    </span>
  )
}
/** Better (+) or worse (−) than budget, the same sign as the variance chart: more revenue is better, less cost is better. */
const better = (r: { actual: number; budget: number; favorableUp: boolean }) =>
  r.favorableUp ? r.actual - r.budget : r.budget - r.actual

function Var({ hasBudget, v, bold }: { hasBudget: boolean; v: number; bold?: boolean }) {
  if (!hasBudget) return <span className="text-right font-mono text-muted-foreground tabular-nums">—</span>
  return (
    <span
      className={cn(
        "text-right font-mono tabular-nums",
        bold && "font-semibold",
        Math.round(v) === 0 ? "text-muted-foreground" : v > 0 ? "text-accent" : "text-destructive",
      )}
    >
      {money(v)}
    </span>
  )
}
function VarPct({
  hasBudget,
  v,
  budget,
  bold,
}: {
  hasBudget: boolean
  v: number
  budget: number
  bold?: boolean
}) {
  if (!hasBudget || budget === 0)
    return <span className="text-right font-mono text-muted-foreground tabular-nums">—</span>
  const p = Math.round((v / Math.abs(budget)) * 100)
  return (
    <span className={cn("text-right font-mono text-muted-foreground tabular-nums", bold && "font-semibold")}>
      {p < 0 ? `(${-p}%)` : `${p}%`}
    </span>
  )
}
