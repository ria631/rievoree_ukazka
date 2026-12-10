import { useEffect, useEffectEvent, useRef } from "react"
import { AnimatePresence, motion } from "motion/react"
import { MousePointerClick, Wand2 } from "lucide-react"
import type { Track } from "./useTourEngine"

/**
 * First-visit choice: the two-minute tour, every page, or explore alone. A
 * modal dialog — focus stays inside, and Esc or a click on the backdrop means
 * "I'll explore myself".
 */
export function TourChooser({
  open,
  onStart,
  onSelf,
}: {
  open: boolean
  onStart: (t: Track) => void
  onSelf: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const dismiss = useEffectEvent(() => onSelf())

  useEffect(() => {
    if (!open) return
    const html = document.documentElement
    html.classList.add("tour-choosing")
    const before = document.activeElement as HTMLElement | null
    const buttons = () => [...(ref.current?.querySelectorAll<HTMLElement>("button") ?? [])]
    const t = window.setTimeout(() => buttons()[0]?.focus(), 50)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        dismiss()
        return
      }
      if (e.key !== "Tab") return
      const list = buttons()
      if (!list.length) return
      const at = list.indexOf(document.activeElement as HTMLElement)
      if (e.shiftKey && at <= 0) {
        e.preventDefault()
        list[list.length - 1].focus()
      } else if (!e.shiftKey && (at === -1 || at === list.length - 1)) {
        e.preventDefault()
        list[0].focus()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener("keydown", onKey)
      html.classList.remove("tour-choosing")
      before?.focus?.()
    }
  }, [open])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onSelf()
          }}
          className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm sm:items-center sm:p-6"
        >
          <motion.div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tour-chooser-title"
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            className="shadow-soft my-auto w-full max-w-3xl rounded-2xl border border-border bg-card p-5 ring-1 ring-border sm:p-6 md:p-8"
          >
            <span className="font-mono text-xs font-semibold tracking-widest text-accent uppercase">
              Welcome to the demo
            </span>
            <h2 id="tour-chooser-title" className="mt-2 text-2xl font-semibold tracking-tight">
              How do you want to look around?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              It's read-only — nothing you do is saved.
            </p>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <button
                onClick={() => onStart("quick")}
                className="flex flex-col items-start gap-2 rounded-xl border border-accent bg-accent/10 p-4 text-left transition hover:bg-accent/15"
              >
                <Wand2 className="size-5 text-accent" />
                <span className="font-semibold">The two-minute tour</span>
                <span className="text-xs leading-relaxed text-muted-foreground">
                  The dashboard, the X-ray (calls, row-level security, code) and one upload from file to
                  report.
                </span>
              </button>
              <button
                onClick={() => onStart("full")}
                className="flex flex-col items-start gap-2 rounded-xl border border-border p-4 text-left transition hover:border-accent/60 hover:bg-foreground/[0.03]"
              >
                <Wand2 className="size-5 text-foreground" />
                <span className="font-semibold">Show me everything</span>
                <span className="text-xs leading-relaxed text-muted-foreground">
                  Every page, chart and table — what each number means and how it's made and protected (about
                  15 minutes).
                </span>
              </button>
              <button
                onClick={onSelf}
                className="flex flex-col items-start gap-2 rounded-xl border border-border p-4 text-left transition hover:border-accent/60 hover:bg-foreground/[0.03]"
              >
                <MousePointerClick className="size-5 text-foreground" />
                <span className="font-semibold">I'll explore myself</span>
                <span className="text-xs leading-relaxed text-muted-foreground">
                  Click around freely. “X-ray code” in the menu bar opens the real code of any chart you
                  click.
                </span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
