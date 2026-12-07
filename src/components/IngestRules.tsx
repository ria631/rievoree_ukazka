import { useEffect, useState } from "react"
import { ChevronDown, ShieldCheck, SlidersHorizontal } from "lucide-react"
import { cn } from "@/lib/utils"
import { useEntityRuleset, useSaveRuleset, type RulesetRules } from "@/lib/data/useRuleset"
import { useDemoGuard } from "@/lib/demoReadOnly"

/**
 * Approval-rules editor — lets a manager set what passes the import for the
 * selected entity. The control is framed in plain language: pick how strict the
 * "unusual number" check should be (the three presets) and which currencies are
 * allowed. The raw statistical threshold (a z-score in σ) still drives the
 * worker, but it's tucked behind an "Advanced" disclosure so non-technical users
 * never have to reason about standard deviations. Writes a new active ruleset
 * version via set_entity_ruleset; the worker reads it on the next upload.
 */

const CURRENCIES = ["EUR", "USD", "GBP", "CZK", "PLN"]

// Ordered loosest → tightest. `threshold` is the σ the worker actually uses; the
// label/blurb the user sees never mentions it.
const PRESETS: { key: string; label: string; blurb: string; threshold: number; currencies: string[]; recommended?: boolean }[] = [
  { key: "lenient", label: "Relaxed", blurb: "Stops only very big surprises. You're asked less often.", threshold: 4.0, currencies: ["EUR", "USD", "GBP", "CZK"] },
  { key: "standard", label: "Balanced", blurb: "Stops numbers that are clearly unusual. The best start for most teams.", threshold: 3.0, currencies: ["EUR", "USD", "GBP"], recommended: true },
  { key: "strict", label: "Strict", blurb: "Stops even small surprises and accepts euros only. You're asked most often.", threshold: 2.5, currencies: ["EUR"] },
]

// Map a σ threshold back to a plain-language sensitivity, for the summary line.
function sensitivityLabel(t: number): string {
  if (t >= 3.6) return "Relaxed — only very big surprises are stopped."
  if (t <= 2.7) return "Strict — even small surprises are stopped."
  return "Balanced — clearly unusual numbers are stopped."
}

export function IngestRules({ entityId, entityName }: { entityId: string | undefined; entityName?: string }) {
  const { guard } = useDemoGuard()
  const { data: eff, isLoading } = useEntityRuleset(entityId)
  const save = useSaveRuleset(entityId)

  const [threshold, setThreshold] = useState(3.0)
  const [currencies, setCurrencies] = useState<string[]>(["EUR", "USD", "GBP"])
  const [autoApprove, setAutoApprove] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [advanced, setAdvanced] = useState(false)

  // Sync the editable state when the effective ruleset (re)loads.
  useEffect(() => {
    if (!eff) return
    setThreshold(eff.rules.zscore?.threshold ?? 3.0)
    setCurrencies(eff.rules.allowed_currencies ?? ["EUR"])
    setAutoApprove(!!eff.rules.auto_approve)
    setDirty(false)
  }, [eff])

  function applyPreset(p: (typeof PRESETS)[number]) {
    setThreshold(p.threshold)
    setCurrencies(p.currencies)
    setDirty(true)
  }
  function toggleCurrency(c: string) {
    setCurrencies((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]))
    setDirty(true)
  }
  function onSave() {
    if (!eff || !entityId) return
    const next: RulesetRules = {
      ...eff.rules,
      allowed_currencies: currencies.length ? currencies : ["EUR"],
      zscore: { ...eff.rules.zscore, threshold },
      auto_approve: autoApprove,
    }
    save.mutate(next)
    setDirty(false)
  }

  if (!entityId) return null

  return (
    <section className="mt-6 rounded-2xl bg-card p-5 shadow-soft ring-1 ring-border sm:p-7">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <SlidersHorizontal className="size-5 text-accent" />
        <h2 className="text-xl font-semibold text-foreground">How carefully should we check your numbers?</h2>
        {eff && (
          <span className="ml-auto text-sm text-muted-foreground">
            {eff.scope === "entity" ? "Your own settings" : "Standard settings"}{entityName ? ` · ${entityName}` : ""}
          </span>
        )}
      </div>

      {/* What the check does, in the plainest words. */}
      <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
        Every month each number is compared with the same number in the months before. If it's much bigger or smaller
        than usual — say the electricity bill is suddenly five times higher — it's stopped and you're asked first.
        It shows as <b className="font-semibold text-foreground">Needs review</b>, and nothing goes into your reports
        until you say it's OK.
      </p>

      {isLoading ? (
        <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className="mt-6 space-y-7">
          <div>
            <h3 className="text-base font-semibold text-foreground">1 · Choose how careful</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {PRESETS.map((p) => {
                const active = threshold === p.threshold
                return (
                  <button key={p.key} type="button" onClick={() => applyPreset(p)}
                    aria-pressed={active}
                    className={cn(
                      "relative rounded-xl border p-4 text-left transition",
                      active ? "border-accent bg-accent/10 ring-1 ring-accent/40" : "border-border hover:border-accent/60 hover:bg-foreground/[0.03]",
                    )}>
                    <div className="flex items-center gap-2">
                      <span className={cn("grid size-5 place-items-center rounded-full border", active ? "border-accent bg-accent text-accent-foreground" : "border-border")}>
                        {active && <span className="size-2 rounded-full bg-accent-foreground" />}
                      </span>
                      <span className="text-base font-semibold text-foreground">{p.label}</span>
                      {p.recommended && (
                        <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[13px] font-semibold text-accent">Recommended</span>
                      )}
                    </div>
                    <div className="mt-2 text-sm leading-relaxed text-muted-foreground">{p.blurb}</div>
                  </button>
                )
              })}
            </div>
            <p className="mt-2.5 text-sm text-muted-foreground">
              Now: <span className="text-foreground">{sensitivityLabel(threshold)}</span>
            </p>
          </div>

          <div>
            <h3 className="text-base font-semibold text-foreground">2 · Which currencies are OK?</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              A row in a currency that isn't switched on is stopped for you to check. Click a currency to switch it on or off.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {CURRENCIES.map((c) => {
                const on = currencies.includes(c)
                return (
                  <button key={c} type="button" onClick={() => toggleCurrency(c)}
                    aria-pressed={on}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold transition",
                      on ? "border-accent bg-accent/12 text-accent" : "border-border text-muted-foreground hover:border-accent/60",
                    )}>
                    {on && <ShieldCheck className="size-3.5" />}{c}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <h3 className="text-base font-semibold text-foreground">3 · Approve automatically?</h3>
            <label className={cn("mt-3 flex cursor-pointer items-start gap-4 rounded-xl border p-4 transition",
              autoApprove ? "border-accent bg-accent/10 ring-1 ring-accent/40" : "border-border hover:border-accent/60")}>
              <input type="checkbox" checked={autoApprove} onChange={(e) => { setAutoApprove(e.target.checked); setDirty(true) }}
                className="peer sr-only" />
              <span aria-hidden className={cn("relative mt-0.5 h-6 w-11 flex-none rounded-full transition peer-focus-visible:ring-2 peer-focus-visible:ring-accent/60",
                autoApprove ? "bg-accent" : "bg-secondary ring-1 ring-border")}>
                <span className={cn("absolute top-0.5 size-5 rounded-full bg-background shadow transition-all", autoApprove ? "left-[22px]" : "left-0.5")} />
              </span>
              <span className="text-sm leading-relaxed text-muted-foreground">
                <b className="block text-[15px] font-semibold text-foreground">
                  {autoApprove ? "On — clean files go straight into the reports" : "Off — every file waits for you"}
                </b>
                When it's on, a file goes into the reports without waiting for you — but only if <b className="text-foreground">nothing
                was stopped</b>, <b className="text-foreground">no row has an error</b>, <b className="text-foreground">debits equal
                credits</b>, and every account had <b className="text-foreground">at least 3 earlier months</b> to compare with.
                Anything else still waits for you. Every automatic approval is recorded.
              </span>
            </label>
          </div>

          {/* For experts only: the exact number behind the three choices. */}
          <div className="rounded-xl border border-border/70">
            <button type="button" onClick={() => setAdvanced((a) => !a)}
              className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm text-muted-foreground transition hover:text-foreground">
              <ChevronDown className={cn("size-4 transition-transform", advanced && "rotate-180")} />
              For experts: the exact sensitivity
            </button>
            {advanced && (
              <div className="flex flex-wrap items-end gap-4 border-t border-border/70 px-4 py-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold text-foreground">Sensitivity</span>
                  <input
                    type="number" step="0.1" min="1" max="10" value={threshold}
                    onChange={(e) => { setThreshold(Number(e.target.value)); setDirty(true) }}
                    className="w-28 rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm tabular-nums outline-none transition focus-visible:ring-2 focus-visible:ring-accent/50"
                  />
                </label>
                <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
                  How far from normal a number may be before it's stopped, measured against its last 12 months.
                  <span className="text-foreground"> Lower = stricter.</span> You don't need this — the choices above set it for you.
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={guard(onSave)} disabled={!dirty || save.isPending}
              className="rounded-lg bg-accent px-6 py-2.5 text-[15px] font-semibold text-accent-foreground transition hover:brightness-110 disabled:opacity-50">
              {save.isPending ? "Saving…" : "Save"}
            </button>
            {!dirty && !save.isSuccess && <span className="text-sm text-muted-foreground">Change something above, then save.</span>}
            {save.isError && <span className="text-sm text-destructive">{(save.error as Error).message}</span>}
            {save.isSuccess && !dirty && (
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent">
                <ShieldCheck className="size-4" /> Saved — used from your next upload.
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  )

}
