import { useMemo, useState } from "react"
import { cn } from "@/lib/utils"
import { useReport } from "@/lib/data/useReport"
import { useOpenItems, useInvoiceMonthly } from "@/lib/data/useInvoices"
import {
  agingBy,
  arApKpis,
  byCounterparty,
  bucketOf,
  ledgerBalance,
  settlementSeries,
  BUCKETS,
} from "@/lib/data/receivables"
import { daysBetween, dLong, lastClosed, mLabel, monthEnd } from "@/lib/data/period"
import { ChartCard, AgingStacked, SettlementBars, BUCKET_COLORS } from "@/components/charts/FinancialCharts"
import {
  PageIntro,
  KpiTile,
  EntitySelect,
  Segmented,
  TieOut,
  TableCard,
  FillScroll,
  Chip,
  useEntityScope,
  eur,
  pct,
} from "@/components/report/Kit"
import { ExportButton } from "@/components/report/ExportButton"
import { scopeName } from "@/lib/excel/report"
import { arApSpec } from "@/lib/excel/specs"
import { byCounterparty as allParties } from "@/lib/data/receivables"
import { LoadingNote, ErrorNote, EmptyNote } from "@/components/StateNote"
import { useTourControl } from "@/lib/tourBus"
import { shortCompanyName } from "@/lib/format"

type Kind = "ar" | "ap"

/**
 * Receivables & payables — who owes us (tenants) and whom we owe (suppliers),
 * how late, and whether the sub-ledger agrees with the general ledger.
 */
export function Receivables() {
  const { data: items, isLoading, error } = useOpenItems()
  const { data: monthly } = useInvoiceMonthly()
  const { data: rows } = useReport()
  const { entityId, setEntityId, names, include } = useEntityScope()
  const [kind, setKind] = useState<Kind>("ar")
  useTourControl("kind", (v) => setKind(v as Kind))

  const last = useMemo(() => lastClosed(rows ?? []), [rows])
  const asOf = last ? monthEnd(last) : null
  const open = useMemo(
    () => (items ?? []).filter((i) => i.kind === kind && include(i.entity_id)),
    [items, kind, include],
  )
  const hist = useMemo(
    () => (monthly ?? []).filter((m) => m.kind === kind && include(m.entity_id)),
    [monthly, kind, include],
  )
  const scopedRows = useMemo(() => (rows ?? []).filter((r) => include(r.entity_id)), [rows, include])

  const k = useMemo(() => (asOf && last ? arApKpis(open, hist, asOf, last) : null), [open, hist, asOf, last])
  const aging = useMemo(
    () => (asOf ? agingBy(open, (i) => shortCompanyName(names.get(i.entity_id) ?? "—"), asOf) : []),
    [open, names, asOf],
  )
  const agingData = useMemo(
    () =>
      aging.map((r) => ({ name: r.name, ...Object.fromEntries(BUCKETS.map((b, i) => [b, r.buckets[i]])) })),
    [aging],
  )
  const settle = useMemo(
    () => (last ? settlementSeries(hist, last).map((s) => ({ ...s, month: mLabel(s.month) })) : []),
    [hist, last],
  )
  const parties = useMemo(() => (asOf ? byCounterparty(open, asOf).slice(0, 8) : []), [open, asOf])
  const gl = useMemo(() => ledgerBalance(scopedRows, kind), [scopedRows, kind])
  const ar = kind === "ar"

  return (
    <div className="relative">
      <PageIntro
        title="Receivables & payables"
        guide={[
          [
            "see",
            <>
              <b>Aging</b> — open invoices by how many days late they are, per property.
            </>,
          ],
          [
            "see",
            <>
              <b>Ties to the books</b> — the open invoices add up to the balance in the ledger, to the cent.
            </>,
          ],
          [
            "try",
            <>
              Switch between <b>Receivables · tenants</b> and <b>Payables · suppliers</b>.
            </>,
          ],
        ]}
        actions={
          <>
            <EntitySelect inHeader value={entityId} onChange={setEntityId} names={names} />
            <ExportButton
              disabled={!asOf}
              build={() =>
                asOf
                  ? arApSpec({
                      scope: scopeName(entityId, names),
                      asOf,
                      ar: kind === "ar",
                      open,
                      aging,
                      parties: allParties(open, asOf),
                      names,
                    })
                  : null
              }
            />
          </>
        }
      >
        What tenants still owe us, what we owe our suppliers, and how late — bucketed by days past due.
        {asOf && (
          <>
            {" "}
            Open items as at <span className="text-foreground">{dLong(asOf)}</span>.
          </>
        )}
      </PageIntro>

      {isLoading ? (
        <LoadingNote label="loading open items…" />
      ) : error ? (
        <ErrorNote message={error.message} />
      ) : !k || !asOf ? (
        <EmptyNote
          title="No invoices yet"
          hint="Invoices come from the invoice register, not from the monthly upload. Create a company with “Clone demo data” on the Account page to see them."
        />
      ) : (
        <div className="space-y-4">
          <div data-tour="rp-filters" className="flex flex-wrap items-center gap-3">
            <Segmented
              tour="rp-kind"
              value={kind}
              onChange={setKind}
              options={[
                { value: "ar", label: "Receivables · tenants" },
                { value: "ap", label: "Payables · suppliers" },
              ]}
            />
          </div>

          <div data-tour="rp-kpis" className="grid grid-cols-2 gap-2.5 sm:gap-4 @min-[860px]:grid-cols-4">
            <KpiTile
              i={0}
              label={ar ? "Owed to us" : "We owe"}
              value={k.open}
              format={eur.format}
              hint={`${open.length} open invoices`}
            />
            <KpiTile
              i={1}
              label="Overdue"
              value={k.overdue}
              format={eur.format}
              tone={k.overdue > 0 ? "bad" : "good"}
              hint={`${pct(k.overduePct, 0)} of the open balance`}
            />
            {ar ? (
              <KpiTile
                i={2}
                label="DSO"
                value={k.days}
                format={(n) => `${Math.round(n)} days`}
                hint="days of billing still unpaid"
              />
            ) : (
              <KpiTile
                i={2}
                label="Due next 14 days"
                value={k.dueNext14}
                format={eur.format}
                hint="cash to set aside"
              />
            )}
            <KpiTile
              i={3}
              label={ar ? "Collected on time" : "Paid on time"}
              value={k.onTimePct}
              format={(n) => pct(n, 0)}
              tone={k.onTimePct >= 90 ? "good" : undefined}
              hint={`last quarter · avg ${Math.round(k.avgDaysToPay ?? 0)} days to ${ar ? "collect" : "pay"}`}
            />
          </div>

          <TieOut
            tour="rp-tieout"
            label={ar ? "Sub-ledger ties to account 1100" : "Sub-ledger ties to account 2000"}
            left={k.open}
            right={gl}
            leftLabel="open invoices"
            rightLabel={ar ? "GL trade receivables" : "GL trade payables"}
          />

          <div className="grid gap-5 @min-[700px]:grid-cols-2">
            <ChartCard
              tour="rp-aging"
              title={`${ar ? "Receivables" : "Payables"} aging by property`}
              hint="days past due"
            >
              {agingData.length ? (
                <AgingStacked data={agingData} buckets={BUCKETS} />
              ) : (
                <p className="py-16 text-center font-mono text-xs text-muted-foreground">Nothing open.</p>
              )}
            </ChartCard>
            <ChartCard
              tour="rp-settlement"
              title={ar ? "Rent billed — what happened to it" : "Supplier bills — how we paid"}
              hint="by invoice month"
            >
              <SettlementBars data={settle} paidLabel={ar ? "Collected" : "Paid"} />
            </ChartCard>
          </div>

          <div className="grid gap-5 @min-[860px]:grid-cols-[1fr_1.3fr]">
            <TableCard
              tour="rp-parties"
              title={ar ? "Tenants with open balances" : "Suppliers we owe"}
              hint="worst first"
            >
              <div className="divide-y divide-border/50">
                {parties.map((c) => (
                  <div
                    key={c.entityId + c.name}
                    className="grid grid-cols-[1fr_auto] items-center gap-3 px-5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm">{c.name}</div>
                      <div className="truncate font-mono text-[12px] text-muted-foreground">
                        {shortCompanyName(names.get(c.entityId) ?? "")} · {c.count} invoice
                        {c.count > 1 ? "s" : ""}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-sm tabular-nums">{eur.format(c.open)}</div>
                      {c.overdue > 0 ? (
                        <Chip tone={c.oldest > 60 ? "bad" : "warn"}>{c.oldest} days late</Chip>
                      ) : (
                        <Chip tone="good">not due</Chip>
                      )}
                    </div>
                  </div>
                ))}
                {!parties.length && (
                  <p className="px-5 py-10 text-center font-mono text-xs text-muted-foreground">
                    Nothing open.
                  </p>
                )}
              </div>
            </TableCard>

            <TableCard
              tour="rp-items"
              title="Open items"
              hint={`${open.length} invoices`}
              className="flex flex-col"
            >
              <FillScroll>
                <table className="w-full min-w-[600px] text-[14px]">
                  <thead className="sticky top-0 font-mono text-[11.5px] tracking-wider text-muted-foreground uppercase [&_th]:bg-card">
                    <tr className="border-b border-border">
                      <th className="px-5 py-2.5 text-left font-normal">Document</th>
                      <th className="px-2 py-2.5 text-left font-normal">{ar ? "Tenant" : "Supplier"}</th>
                      <th className="px-2 py-2.5 text-left font-normal">Due</th>
                      <th className="px-2 py-2.5 text-right font-normal">Days late</th>
                      <th className="px-5 py-2.5 text-right font-normal">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...open]
                      .sort((a, b) => a.due_date.localeCompare(b.due_date))
                      .map((i) => {
                        const d = daysBetween(i.due_date, asOf)
                        return (
                          <tr key={i.id} className="border-b border-border/40 hover:bg-secondary/40">
                            <td className="px-5 py-2 font-mono text-xs whitespace-nowrap text-muted-foreground">
                              {i.doc_no ?? "—"}
                            </td>
                            <td className="max-w-[220px] truncate px-2 py-2">{i.counterparty}</td>
                            <td className="px-2 py-2 font-mono text-xs whitespace-nowrap text-muted-foreground">
                              {i.due_date}
                            </td>
                            <td className="px-2 py-2 text-right font-mono text-xs tabular-nums">
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  className="size-2 rounded-full"
                                  style={{ background: BUCKET_COLORS[bucketOf(d)] }}
                                />
                                <span className={cn(d > 0 ? "text-foreground" : "text-muted-foreground")}>
                                  {d > 0 ? d : "not due"}
                                </span>
                              </span>
                            </td>
                            <td className="px-5 py-2 text-right font-mono whitespace-nowrap tabular-nums">
                              {eur.format(i.amount)}
                            </td>
                          </tr>
                        )
                      })}
                  </tbody>
                </table>
              </FillScroll>
            </TableCard>
          </div>
        </div>
      )}
    </div>
  )
}
