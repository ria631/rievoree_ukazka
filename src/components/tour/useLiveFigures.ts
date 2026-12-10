import { useEffect, useState } from "react"
import { sel } from "./dom"
import type { Step } from "./steps"

/**
 * The figures a step quotes, read straight off the page (`data-live`) and
 * refreshed as the page reacts. Cleared whenever the step starts or replays.
 */
export function useLiveFigures(running: boolean, step: Step, stepIndex: number, replay: number) {
  const [live, setLive] = useState<string[]>([])
  useEffect(() => {
    setLive([])
    if (!running || !step.live) return
    const from = typeof step.live === "string" ? sel(step.live) : step.target ? sel(step.target) : null
    if (!from) return
    let last = ""
    const read = () => {
      const root = document.querySelector(from)
      if (!root) return
      const els = [...(root.matches("[data-live]") ? [root] : []), ...root.querySelectorAll("[data-live]")]
      const items = els
        .map((e) => (e as HTMLElement).dataset.live ?? "")
        .filter(Boolean)
        .slice(0, 6)
      const key = items.join("|")
      if (key !== last) {
        last = key
        setLive(items)
      } // re-render only when a figure changed
    }
    read()
    const t = setInterval(read, 700)
    return () => clearInterval(t)
  }, [running, stepIndex, replay, step.live, step.target])
  return live
}
