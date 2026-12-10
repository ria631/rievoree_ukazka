import { useEffect, useRef } from "react"
import { headerH, lerp, pick, PAD, RAIL_MIN_VW, RAIL_X, type Box } from "./dom"

/** Mutable animation state, read and written by the frame loop (never React state). */
export interface Stage {
  sel: string | null
  el: HTMLElement | null
  elSel: string | null
  wantDim: boolean
  hole: Box | null
  dim: number
  link: number // connector opacity
  seenAt: number // last frame the target was on screen
}
export const freshStage = (): Stage => ({
  sel: null,
  el: null,
  elSel: null,
  wantDim: false,
  hole: null,
  dim: 0,
  link: 0,
  seenAt: 0,
})

export type SpotlightRefs = ReturnType<typeof useSpotlight>

/**
 * The spotlight, the rail position and the connector: one requestAnimationFrame
 * loop that eases toward `stage.sel` and writes styles straight to the DOM, so
 * React renders the card's content only once per step. The step runner moves
 * the spotlight by setting `stage.current.sel` and `wantDim`.
 */
export function useSpotlight(running: boolean) {
  const stage = useRef<Stage>(freshStage())
  const cardRef = useRef<HTMLDivElement>(null)
  const dimRef = useRef<HTMLDivElement>(null)
  const panelRefs = useRef<(HTMLDivElement | null)[]>([])
  const ringRef = useRef<HTMLDivElement>(null)
  const linkRef = useRef<SVGPathElement>(null)
  const dotRef = useRef<SVGCircleElement>(null)
  const linkSvgRef = useRef<SVGSVGElement>(null)

  useEffect(() => {
    if (!running) return
    const st = stage.current
    let raf = 0
    let prev = performance.now()
    const frame = (t: number) => {
      const dt = Math.min(64, t - prev)
      prev = t
      const k = (base: number) => 1 - Math.pow(1 - base, dt / 16.7) // frame-rate independent easing
      const vw = window.innerWidth,
        vh = window.innerHeight

      // 1 · the target (cached; re-queried only if it changed or re-mounted)
      if (!st.sel) st.el = null
      else if (!st.el || !st.el.isConnected || st.elSel !== st.sel) {
        st.el = pick(st.sel)
        st.elSel = st.sel
      }
      let r: DOMRect | null = null
      if (st.el) {
        const b = st.el.getBoundingClientRect()
        if (b.width > 0 && b.height > 0) r = b
      }

      // 2 · the spotlight glides to the target; it fades rather than blinking
      if (r) {
        const want = { x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 }
        if (!st.hole || st.dim < 0.02) st.hole = want
        else {
          const e = k(0.2)
          st.hole = {
            x: lerp(st.hole.x, want.x, e),
            y: lerp(st.hole.y, want.y, e),
            w: lerp(st.hole.w, want.w, e),
            h: lerp(st.hole.h, want.h, e),
          }
        }
      }
      // Dim only around a target that is actually there: while the next one is
      // still loading (or never shows up) the old hole fades out instead of
      // lingering over an empty spot.
      if (r) st.seenAt = t
      const present = !!r || t - st.seenAt < 250
      st.dim = lerp(st.dim, st.wantDim && st.hole && present ? 1 : 0, k(0.14))
      if (st.dim < 0.01 && !st.wantDim) st.hole = null
      const dim = dimRef.current
      if (dim) {
        dim.style.opacity = st.dim.toFixed(3)
        const h = st.hole
        if (h) {
          const [top, left, right, bottom] = panelRefs.current
          if (top)
            Object.assign(top.style, {
              top: "0px",
              left: "0px",
              width: `${vw}px`,
              height: `${Math.max(0, h.y)}px`,
            })
          if (left)
            Object.assign(left.style, {
              top: `${h.y}px`,
              left: "0px",
              width: `${Math.max(0, h.x)}px`,
              height: `${h.h}px`,
            })
          if (right)
            Object.assign(right.style, {
              top: `${h.y}px`,
              left: `${h.x + h.w}px`,
              width: `${Math.max(0, vw - h.x - h.w)}px`,
              height: `${h.h}px`,
            })
          if (bottom)
            Object.assign(bottom.style, {
              top: `${h.y + h.h}px`,
              left: "0px",
              width: `${vw}px`,
              height: `${Math.max(0, vh - h.y - h.h)}px`,
            })
          const ring = ringRef.current
          if (ring)
            Object.assign(ring.style, {
              transform: `translate3d(${h.x}px, ${h.y}px, 0)`,
              width: `${h.w}px`,
              height: `${h.h}px`,
            })
        }
      }

      // 3 · the rail sits under the menu bar, full height
      const card = cardRef.current
      const isRail = vw >= RAIL_MIN_VW
      if (card && isRail) {
        const top = headerH() + 12
        card.style.top = `${top}px`
        card.style.left = `${RAIL_X}px`
        card.style.maxHeight = `${vh - top - 14}px`
      }

      // 4 · the connector: from the card's edge to the spotlighted element
      const path = linkRef.current,
        dot = dotRef.current,
        svg = linkSvgRef.current
      if (path && dot && svg) {
        const c = card?.getBoundingClientRect()
        const h = st.hole
        const show = isRail && !!c && !!h && !!r && st.wantDim && h.x > (c?.right ?? 0) + 24
        st.link = lerp(st.link, show && st.dim > 0.5 ? 1 : 0, k(0.12))
        svg.style.opacity = st.link.toFixed(3)
        if (show && c && h) {
          const ty = Math.min(Math.max(h.y + Math.min(h.h / 2, 60), headerH() + 16), vh - 16)
          const sy = Math.min(Math.max(ty, c.top + 28), c.bottom - 28)
          const x0 = c.right + 2,
            x1 = h.x - 3
          const bend = Math.min(90, (x1 - x0) / 2)
          path.setAttribute("d", `M ${x0} ${sy} C ${x0 + bend} ${sy}, ${x1 - bend} ${ty}, ${x1} ${ty}`)
          dot.setAttribute("cx", String(x1))
          dot.setAttribute("cy", String(ty))
        }
      }

      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [running])

  return { stage, cardRef, dimRef, panelRefs, ringRef, linkRef, dotRef, linkSvgRef }
}
