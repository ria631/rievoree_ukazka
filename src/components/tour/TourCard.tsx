import { useEffect, useState, type RefObject } from "react"
import { Check, Code2, Database, List, Pause, Play, Radio, RotateCcw, X } from "lucide-react"
import { cn } from "@/lib/utils"
import type { CodeTarget } from "@/components/xray/codeMap"
import { AskFeedback } from "./slots"
import { headerH, RAIL_W, RAIL_X, SHEET_VH } from "./dom"
import type { Chapter, Step } from "./steps"
import type { Phase } from "./useTourEngine"
import type { useAutoPlay } from "./useAutoPlay"

interface Props {
  cardRef: RefObject<HTMLDivElement | null>
  steps: Step[]
  chapters: Chapter[]
  /** The step being played; `shown` is the one whose text the card shows (it switches after a fade). */
  stepIndex: number
  shown: Step
  replay: number
  phase: Phase
  ready: boolean
  rail: boolean
  caption: string | null
  live: string[]
  last: boolean
  auto: boolean
  autoPlay: ReturnType<typeof useAutoPlay>
  codeTarget: CodeTarget | null
  onHover: (on: boolean) => void
  onToggleAuto: () => void
  onShowCode: (target: CodeTarget) => void
  go: (n: number) => void
  next: () => void
  back: () => void
  end: () => void
  again: () => void
}

/**
 * The step card — a rail on the left (desktop) or a bottom sheet. It never
 * moves between steps; only its content cross-fades. The frame loop sets its
 * top and height on a desktop (useSpotlight).
 */
export function TourCard(p: Props) {
  const { shown: cs, steps, chapters } = p
  const [menu, setMenu] = useState(false)
  useEffect(() => setMenu(false), [p.stepIndex, p.replay])
  const chapterSteps = steps.filter((s) => s.chapter === cs.chapter)
  const inChapter = chapterSteps.findIndex((s) => s.id === cs.id) + 1
  const firstOf = (c: Chapter) => steps.findIndex((s) => s.chapter === c)

  return (
    <div
      ref={p.cardRef}
      role="dialog"
      aria-label={`Tour: ${cs.title}`}
      data-step={steps[p.stepIndex].id}
      data-phase={p.phase}
      data-ready={p.ready ? "1" : "0"}
      onMouseEnter={() => p.onHover(true)}
      onMouseLeave={() => p.onHover(false)}
      className={cn(
        "fixed z-[60] flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_24px_70px_-20px_rgba(0,0,0,0.9)] ring-1 ring-accent/25",
        p.rail ? "" : "inset-x-2 bottom-2",
      )}
      style={
        p.rail ? { left: RAIL_X, width: RAIL_W, top: headerH() + 12 } : { maxHeight: `${SHEET_VH * 100}vh` }
      }
    >
      {/* Header: chapter, chapter list, auto, close */}
      <div className="relative flex items-center gap-2 px-4 pt-3.5">
        <span className="font-mono text-[11.5px] tracking-widest text-accent uppercase">{cs.chapter}</span>
        <span className="font-mono text-[11.5px] text-muted-foreground tabular-nums">
          {inChapter}/{chapterSteps.length}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <button
            onClick={p.onToggleAuto}
            title={p.auto ? "Stop auto-play" : "Auto-play the tour"}
            data-tour="tour-auto"
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-1 font-mono text-[10.5px] tracking-widest uppercase transition",
              p.auto
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground ring-1 ring-border hover:text-foreground",
            )}
          >
            {p.auto ? <Pause className="size-3" /> : <Play className="size-3" />} auto
          </button>
          <button
            onClick={() => setMenu((m) => !m)}
            aria-label="Chapters"
            title="Jump to a chapter"
            className={cn(
              "rounded-full p-1.5 transition",
              menu ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <List className="size-3.5" />
          </button>
          <button
            onClick={p.end}
            aria-label="End tour"
            className="rounded-full p-1.5 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
        {menu && (
          <ChapterMenu
            steps={steps}
            chapters={chapters}
            current={cs.chapter}
            onPick={(c) => {
              setMenu(false)
              p.go(firstOf(c))
            }}
          />
        )}
      </div>
      <div className="mx-4 mt-2.5 h-1 overflow-hidden rounded-full bg-border">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-500"
          style={{ width: `${((p.stepIndex + 1) / steps.length) * 100}%` }}
        />
      </div>

      {/* Body — scrolls on its own if long; never scrolls the page behind it. */}
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-3"
        style={{ opacity: p.ready ? 1 : 0, transition: `opacity ${p.ready ? 320 : 160}ms ease` }}
      >
        <h3 className="text-[17px] leading-snug font-semibold tracking-tight">{cs.title}</h3>
        <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{cs.body}</p>

        {p.caption && (
          <p className="mt-3 flex items-center gap-2 rounded-lg bg-accent/10 px-3 py-2 font-mono text-[12.5px] text-accent">
            <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-accent" /> {p.caption}
          </p>
        )}

        {p.live.length > 0 && (
          <div className="mt-3 rounded-lg border border-border bg-background/50 px-3 py-2">
            <p className="flex items-center gap-1.5 font-mono text-[10.5px] tracking-widest text-muted-foreground uppercase">
              <Radio className="size-3 text-accent" /> live on this page
            </p>
            <ul className="mt-1 space-y-0.5 font-mono text-[12.5px] text-foreground/90 tabular-nums">
              {p.live.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
        )}

        {cs.chapter === "Welcome" && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {chapters.slice(1).map((c) => (
              <button
                key={c}
                onClick={() => p.go(firstOf(c))}
                className="rounded-full px-2.5 py-1 font-mono text-[11.5px] tracking-wider text-muted-foreground uppercase ring-1 ring-border transition hover:text-accent hover:ring-accent/60"
              >
                {c}
              </button>
            ))}
          </div>
        )}

        {cs.money && (
          <div className="mt-3 border-l-2 border-accent/60 pl-3">
            <p className="font-mono text-[10.5px] tracking-widest text-accent uppercase">
              {cs.chapter === "Welcome" ? "Who built it" : "What it tells you"}
            </p>
            <p className="mt-0.5 text-[14px] leading-relaxed text-foreground/90">{cs.money}</p>
          </div>
        )}
        {cs.tech && (
          <div className="mt-3 rounded-lg bg-secondary/60 px-3 py-2">
            <p className="flex items-center gap-1.5 font-mono text-[10.5px] tracking-widest text-muted-foreground uppercase">
              <Database className="size-3" />{" "}
              {cs.chapter === "Welcome" ? "How to use the tour" : "Under the hood"}
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-foreground/80">{cs.tech}</p>
          </div>
        )}

        {cs.render && <div className="mt-3">{cs.render()}</div>}
        {cs.ask && (
          <div className="mt-3">
            <AskFeedback step={cs.id} question={cs.ask} />
          </div>
        )}
      </div>

      {/* Auto-play countdown — visible, and paused while you read */}
      {p.autoPlay.armed && (
        <AutoBar
          remaining={p.autoPlay.remaining}
          total={p.autoPlay.total}
          paused={p.autoPlay.paused}
          waiting={!p.autoPlay.counting}
        />
      )}

      {/* Footer */}
      <div className="flex items-center gap-2 border-t border-border px-4 py-2.5">
        <button
          onClick={p.back}
          disabled={p.stepIndex === 0}
          className="font-mono text-[11.5px] tracking-widest text-muted-foreground uppercase transition hover:text-foreground disabled:opacity-40"
        >
          ← Back
        </button>
        <div className="ml-auto flex items-center gap-1.5">
          {cs.actions?.length ? (
            <button
              onClick={p.again}
              disabled={p.phase !== "idle"}
              title="Show it again"
              className="rounded-full p-2 text-muted-foreground ring-1 ring-border transition hover:text-foreground disabled:opacity-40"
            >
              <RotateCcw className="size-3.5" />
            </button>
          ) : null}
          {p.codeTarget && (
            <button
              onClick={() => p.onShowCode(p.codeTarget!)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0b0f0a] px-3 py-2 font-mono text-[11.5px] font-bold tracking-widest text-accent uppercase ring-1 ring-accent/70 transition hover:ring-accent"
            >
              <Code2 className="size-3.5" /> Show the code
            </button>
          )}
          <button
            onClick={p.next}
            data-tour="tour-next"
            className="rounded-full bg-foreground px-4 py-2 font-mono text-[11.5px] font-bold tracking-widest text-background uppercase transition hover:scale-[1.03]"
          >
            {p.last ? "Done" : "Next →"}
          </button>
        </div>
      </div>
    </div>
  )
}

/** The auto-play countdown: seconds left + a draining bar; says why it's paused. */
function AutoBar({
  remaining,
  total,
  paused,
  waiting,
}: {
  remaining: number
  total: number
  paused: boolean
  waiting: boolean
}) {
  const frac = Math.max(0, Math.min(1, remaining / total))
  return (
    <div data-tour="tour-countdown" className="border-t border-border px-4 pt-2 pb-2">
      <div className="flex items-center justify-between font-mono text-[11.5px] tracking-widest uppercase">
        <span className={cn("inline-flex items-center gap-1.5", paused ? "text-[#e3c35a]" : "text-accent")}>
          {paused ? <Pause className="size-3" /> : <Play className="size-3" />}
          {waiting
            ? "auto · watching the demo…"
            : paused
              ? "auto · paused while you read"
              : "auto · next step in"}
        </span>
        {!waiting && (
          <span className="text-foreground tabular-nums">{Math.max(0, Math.ceil(remaining / 1000))}s</span>
        )}
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-border">
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300 ease-linear",
            paused ? "bg-[#d6b53f]" : "bg-accent",
          )}
          style={{ width: `${(waiting ? 1 : frac) * 100}%` }}
        />
      </div>
    </div>
  )
}

/** "Jump to": every chapter of the current route, with the ones passed ticked. */
function ChapterMenu({
  steps,
  chapters,
  current,
  onPick,
}: {
  steps: Step[]
  chapters: Chapter[]
  current: Chapter
  onPick: (c: Chapter) => void
}) {
  const at = chapters.indexOf(current)
  return (
    <div className="shadow-soft absolute top-10 right-3 z-10 max-h-[calc(44vh-3.5rem)] w-56 overflow-y-auto overscroll-contain rounded-xl bg-card p-1.5 ring-1 ring-border min-[1180px]:max-h-[70vh]">
      <p className="px-2.5 pt-1.5 pb-1 font-mono text-[10.5px] tracking-widest text-muted-foreground uppercase">
        Jump to
      </p>
      {chapters.map((c, k) => {
        const n = steps.filter((s) => s.chapter === c).length
        return (
          <button
            key={c}
            onClick={() => onPick(c)}
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-secondary",
              c === current && "bg-accent/10 text-accent",
            )}
          >
            <span className="grid size-4 place-items-center">
              {k < at ? (
                <Check className="size-3 text-accent" />
              ) : (
                <span className={cn("size-1.5 rounded-full", c === current ? "bg-accent" : "bg-border")} />
              )}
            </span>
            <span className="flex-1">{c}</span>
            <span className="font-mono text-[11.5px] text-muted-foreground">{n}</span>
          </button>
        )
      })}
    </div>
  )
}
