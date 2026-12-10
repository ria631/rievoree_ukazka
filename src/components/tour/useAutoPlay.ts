import { useEffect, useEffectEvent, useState } from "react"
import type { Step } from "./steps"

/**
 * Auto-play: real reading time per step, counted down visibly, paused while
 * the mouse is on the card. The countdown waits while the step is still acting
 * (or the code view is open) and calls `onDone` when it runs out.
 */
export function useAutoPlay({
  step,
  stepIndex,
  auto,
  armed,
  idle,
  hovering,
  onDone,
}: {
  step: Step
  stepIndex: number
  auto: boolean
  /** Auto is on and there is a next step. */
  armed: boolean
  /** The step has finished acting and the card is readable. */
  idle: boolean
  hovering: boolean
  onDone: () => void
}) {
  const words = `${step.body} ${step.money ?? ""} ${step.tech ?? ""}`.split(/\s+/).length
  const extra = step.render || step.ask ? 9000 : 0
  const total = Math.min(30000, Math.max(9000, words * 330) + extra)
  const counting = armed && idle
  const paused = counting && hovering

  const [remaining, setRemaining] = useState(0)
  useEffect(() => {
    setRemaining(total)
  }, [stepIndex, total, auto])
  useEffect(() => {
    if (!counting || paused) return
    const t = setInterval(() => setRemaining((r) => r - 250), 250)
    return () => clearInterval(t)
  }, [counting, paused])

  const finish = useEffectEvent(() => onDone())
  useEffect(() => {
    if (counting && !paused && remaining <= 0) finish()
  }, [remaining, counting, paused])

  return { armed, counting, paused, remaining, total }
}
