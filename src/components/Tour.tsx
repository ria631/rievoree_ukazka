import { useEffect, useEffectEvent, useState } from "react"
import { useTourStartRequest } from "@/lib/tourBus"
import { useXrayPanel } from "@/components/xray/XrayPanelContext"
import { CODE_MAP } from "@/components/xray/codeMap"
import { CHAPTERS } from "@/components/tour/steps"
import { useTourEngine, type Track } from "@/components/tour/useTourEngine"
import { useAutoPlay } from "@/components/tour/useAutoPlay"
import { useLiveFigures } from "@/components/tour/useLiveFigures"
import { TourChooser } from "@/components/tour/TourChooser"
import { TourCard } from "@/components/tour/TourCard"
import { Spotlight, TourCursor } from "@/components/tour/Overlay"

/**
 * Guided tour. It drives the real app: for every chart, table and control it
 * spotlights that one element and an animated cursor clicks the real controls,
 * so the visitor watches the app respond. Each step says what the element
 * shows, how to read it, what it means for the money, and how its data is
 * pulled and protected — with a button that opens the element's real code.
 *
 * The script is tour/steps.tsx and the engine tour/useTourEngine.ts. Layout: on
 * a desktop the card lives in a RAIL on the left and the page slides right to
 * make room, so the card never covers what it explains; a thin connector runs
 * from the card to the spotlighted element. On a narrow screen it's a bottom
 * sheet.
 */
const SEEN_KEY = "xray-tour-choice"

export function Tour({ autoOffer }: { autoOffer?: boolean }) {
  const { openCode, code } = useXrayPanel()
  const tour = useTourEngine()
  const { running, steps, i, readyStep } = tour
  const [choice, setChoice] = useState<"pending" | "made">("made")
  const [hovering, setHovering] = useState(false)

  const step = steps[i]
  const ready = running && readyStep === i
  // The card shows the step it has switched to (see readyStep).
  const shown = steps[readyStep >= 0 ? readyStep : i]
  const chapters = CHAPTERS.filter((c) => steps.some((s) => s.chapter === c))
  const live = useLiveFigures(running, step, i, tour.replay)
  const autoPlay = useAutoPlay({
    step,
    stepIndex: i,
    auto: tour.auto,
    armed: running && tour.auto && !tour.last,
    idle: tour.phase === "idle" && ready && !code,
    hovering,
    onDone: tour.next,
  })

  // First visit: offer the choice (guided vs self). Remembered per browser.
  useEffect(() => {
    if (!autoOffer) return
    try {
      if (localStorage.getItem(SEEN_KEY) !== "1") setChoice("pending")
    } catch {
      /* private mode */
    }
  }, [autoOffer])
  function remember() {
    try {
      localStorage.setItem(SEEN_KEY, "1")
    } catch {
      /* ignore */
    }
  }
  function start(t: Track) {
    remember()
    setChoice("made")
    tour.start(t)
  }
  function chooseSelf() {
    remember()
    setChoice("made")
  }

  // The menu's "Tour" button asks over the bus; offer the routes again.
  useTourStartRequest(() => {
    if (!running) setChoice("pending")
  })

  // Keyboard during the tour: arrows step, Esc ends.
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null
    if (
      t?.closest(
        "input, textarea, select, [contenteditable='true'], [role='listbox'], [role='menu'], [role='slider']",
      )
    )
      return
    if (e.key === "Escape") {
      e.preventDefault()
      tour.end()
    } else if (e.key === "ArrowRight") {
      e.preventDefault()
      tour.next()
    } else if (e.key === "ArrowLeft") {
      e.preventDefault()
      tour.back()
    }
  })
  useEffect(() => {
    if (!running) return
    const handler = (e: KeyboardEvent) => onKey(e)
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [running])

  return (
    <>
      <TourChooser open={choice === "pending" && !running} onStart={start} onSelf={chooseSelf} />
      {running && <Spotlight refs={tour.spotlight} />}
      <TourCursor cursor={tour.cursor} visible={running} />
      {running && (
        <TourCard
          cardRef={tour.spotlight.cardRef}
          steps={steps}
          chapters={chapters}
          stepIndex={i}
          shown={shown}
          replay={tour.replay}
          phase={tour.phase}
          ready={ready}
          rail={tour.rail}
          caption={tour.caption}
          live={live}
          last={tour.last}
          auto={tour.auto}
          autoPlay={autoPlay}
          codeTarget={shown.code ? CODE_MAP[shown.code] : null}
          onHover={setHovering}
          onToggleAuto={() => tour.setAuto((a) => !a)}
          onShowCode={(target) => openCode({ kind: "target", target })}
          go={tour.go}
          next={tour.next}
          back={tour.back}
          end={tour.end}
          again={tour.again}
        />
      )}
    </>
  )
}
