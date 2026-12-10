import { useEffect } from "react"
import { useRouterState } from "@tanstack/react-router"
import { NAV } from "@/app/nav"
import { X } from "lucide-react"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { BrandMark } from "@/components/BrandMark"
import { cn } from "@/lib/utils"
import { useXRayEvents } from "@/lib/xray/useXRayEvents"
import { useXrayPanel } from "./XrayPanelContext"
import { CallsTab } from "./tabs/CallsTab"
import { CodeTab } from "./tabs/CodeTab"
import { PipelineTab } from "./tabs/PipelineTab"
import { RlsTab } from "./tabs/RlsTab"
import { SqlTab } from "./tabs/SqlTab"
import { ArchTab } from "./tabs/ArchTab"

/**
 * X-ray panel — the exhibit that makes the backend visible. A lime pill floats
 * in the corner of every app page (or press X); it pulls out a dark console
 * with a torn lime edge:
 *   CALLS    — every request this page made, timed at the fetch seam
 *   PIPELINE — live pipeline_events timeline (Realtime)
 *   RLS      — "same query, three identities"
 *   SQL      — the real policies and functions behind the calls
 *   CODE     — where each element of the page lives in the repo
 *   ARCH     — the layers this session actually exercised
 */
const TABS = [
  { id: "calls", label: "Calls", follows: true, hint: "the live API calls this page just made" },
  {
    id: "pipeline",
    label: "Pipeline",
    follows: false,
    hint: "how uploaded data moves through the checks into the reports",
  },
  {
    id: "rls",
    label: "RLS",
    follows: false,
    hint: "one rule filters every table; it's shown on the company list, where the difference is easiest to see",
  },
  { id: "sql", label: "SQL", follows: true, hint: "the SQL definitions behind this page's data" },
  { id: "code", label: "Code", follows: true, hint: "the source files that draw this page" },
  { id: "arch", label: "Arch", follows: false, hint: "the layers of the whole system" },
] as const

export function XRayPanel() {
  const path = useRouterState({ select: (st) => st.location.pathname })
  const pageLabel = NAV.flatMap((g) => g.items).find((i) => i.to === path)?.label ?? "this page"
  const events = useXRayEvents()
  // Open/tab live in a shared context so the guided tour can drive the panel.
  const { open, setOpen, tab, setTab } = useXrayPanel()

  // X toggles the panel from anywhere (but never while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest("input, textarea, select, [contenteditable='true']")) return
      if (e.key === "x" || e.key === "X") {
        e.preventDefault()
        setOpen(!open)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, setOpen])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        data-tour="xray-button"
        className={cn(
          "fixed right-4 bottom-4 z-[70] inline-flex h-12 items-center gap-2.5 rounded-full bg-paper pr-[18px] pl-3 font-mono text-[14px] font-bold tracking-[0.06em] text-ink uppercase",
          // On phones: a 44px round button, so it covers less of the page.
          "max-sm:size-11 max-sm:justify-center max-sm:p-0",
          "shadow-[0_14px_30px_-10px_rgba(0,0,0,0.7)] transition-[opacity,transform] hover:-translate-y-0.5 min-[900px]:right-[22px] min-[900px]:bottom-[22px]",
          open && "pointer-events-none opacity-0",
        )}
      >
        <BrandMark className="size-6 rounded-[5px]" />
        <span className="max-sm:sr-only">X-ray</span>
        <span className="sr-only"> — open the panel</span>
        {events.length > 0 && (
          <span
            aria-hidden
            className="rounded-full bg-ink px-1.5 py-px text-[12.5px] text-paper tabular-nums max-sm:absolute max-sm:-top-1 max-sm:-right-1 max-sm:text-[12px]"
          >
            {events.length}
          </span>
        )}
        <kbd
          aria-hidden
          className="rounded bg-ink/15 px-1.5 py-px text-[12.5px] max-sm:hidden [@media(pointer:coarse)]:hidden"
        >
          X
        </kbd>
      </button>

      <Sheet open={open} onOpenChange={setOpen} modal={false}>
        <SheetContent
          overlay={false}
          showCloseButton={false}
          onInteractOutside={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          className="dark torn-lip xray-sheet z-[75] flex w-full flex-col gap-0 border-l border-border bg-[#030C0B] p-0 text-foreground shadow-[-30px_0_60px_-30px_rgba(0,0,0,0.9)] sm:max-w-[520px]"
        >
          <div className="flex items-center gap-3 border-b border-border px-[18px] py-4">
            <SheetTitle className="font-display text-xl leading-none font-extrabold uppercase">
              X-ray
            </SheetTitle>
            <span className="inline-flex items-center gap-1.5 font-mono text-[13px] text-signal">
              <span className="live-dot size-[7px] rounded-full bg-signal shadow-[0_0_8px_var(--signal)]" />{" "}
              live
            </span>
            <SheetClose
              className="ml-auto grid size-9 place-items-center rounded-md text-muted-foreground transition hover:bg-secondary hover:text-foreground"
              aria-label="Close the X-ray panel"
            >
              <X className="size-[18px]" />
            </SheetClose>
          </div>
          <SheetDescription className="sr-only">
            The backend behind this page: calls, pipeline events, row-level security, SQL, code and
            architecture.
          </SheetDescription>

          <div
            role="tablist"
            aria-label="X-ray sections"
            className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border px-2.5"
          >
            {TABS.map((t) => {
              const active = t.id === tab
              return (
                <button
                  key={t.id}
                  role="tab"
                  data-tour={`xray-tab-${t.id}`}
                  aria-selected={active}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "px-2.5 py-[11px] font-mono text-[13.5px] whitespace-nowrap transition-colors",
                    active
                      ? "text-accent shadow-[inset_0_-2px_0_var(--accent)]"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.label}
                </button>
              )
            })}
          </div>

          {(() => {
            const t = TABS.find((x) => x.id === tab)
            if (!t) return null
            return (
              <p
                data-tour="xray-scope"
                className="shrink-0 border-b border-border bg-card/40 px-[18px] py-2 text-[13px] leading-snug text-muted-foreground"
              >
                {t.follows ? (
                  <>
                    <b className="font-semibold text-accent">Changes with the page</b> — now{" "}
                    <b className="font-semibold text-foreground">{pageLabel}</b>: {t.hint}.
                  </>
                ) : (
                  <>
                    <b className="font-semibold text-foreground">Same on every page</b> — {t.hint}.
                  </>
                )}
              </p>
            )
          })()}
          <div data-tour={`xray-${tab}`} className="min-h-0 flex-1 overflow-hidden">
            {tab === "calls" && <CallsTab />}
            {tab === "pipeline" && <PipelineTab />}
            {tab === "rls" && <RlsTab />}
            {tab === "sql" && <SqlTab />}
            {tab === "code" && <CodeTab />}
            {tab === "arch" && <ArchTab />}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
