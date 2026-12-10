import { AnimatePresence, motion } from "motion/react"
import { CURSOR_MS } from "./dom"
import type { SpotlightRefs } from "./useSpotlight"

export interface Cursor {
  x: number
  y: number
  on: boolean
  instant: boolean
  click: number
}

/**
 * Spotlight: four dim panels around a hole and a ring, plus the connector from
 * the card. The frame loop in useSpotlight writes their styles (eased), so they
 * glide between elements and fade instead of blinking.
 */
export function Spotlight({ refs }: { refs: SpotlightRefs }) {
  return (
    <>
      <div
        ref={refs.dimRef}
        aria-hidden
        className="pointer-events-none fixed inset-0 z-[55]"
        style={{ opacity: 0 }}
      >
        {[0, 1, 2, 3].map((n) => (
          <div
            key={n}
            ref={(el) => {
              refs.panelRefs.current[n] = el
            }}
            className="fixed bg-black/60"
          />
        ))}
        <div
          ref={refs.ringRef}
          className="fixed top-0 left-0 rounded-xl ring-2 ring-accent will-change-transform"
          style={{ boxShadow: "0 0 0 2px rgba(163,230,53,0.35), 0 0 40px -4px rgba(163,230,53,0.55)" }}
        />
      </div>
      <svg
        ref={refs.linkSvgRef}
        aria-hidden
        className="pointer-events-none fixed inset-0 z-[59] h-full w-full"
        style={{ opacity: 0 }}
      >
        <path
          ref={refs.linkRef}
          fill="none"
          stroke="rgb(163 230 53 / 0.75)"
          strokeWidth={1.5}
          strokeDasharray="4 4"
        />
        <circle ref={refs.dotRef} r={4} fill="rgb(163 230 53)" />
      </svg>
    </>
  )
}

/** The guide's cursor — slow, deliberate moves, a ring on each click. */
export function TourCursor({ cursor, visible }: { cursor: Cursor; visible: boolean }) {
  return (
    <AnimatePresence>
      {visible && cursor.on && (
        <motion.div
          key="cursor"
          className="pointer-events-none fixed top-0 left-0 z-[68]"
          initial={{ opacity: 0, x: cursor.x, y: cursor.y }}
          animate={{ opacity: 1, x: cursor.x, y: cursor.y }}
          exit={{ opacity: 0, transition: { duration: 0.35 } }}
          transition={
            cursor.instant
              ? { duration: 0 }
              : {
                  x: { duration: CURSOR_MS / 1000, ease: [0.25, 0.9, 0.3, 1] },
                  y: { duration: CURSOR_MS / 1000, ease: [0.25, 0.9, 0.3, 1] },
                  opacity: { duration: 0.3 },
                }
          }
        >
          <AnimatePresence>
            {cursor.click > 0 && (
              <motion.span
                key={cursor.click}
                className="absolute -top-5 -left-5 size-10 rounded-full border-2 border-accent"
                initial={{ scale: 0.3, opacity: 0.9 }}
                animate={{ scale: 1.7, opacity: 0 }}
                transition={{ duration: 0.7 }}
              />
            )}
          </AnimatePresence>
          <svg width="26" height="30" viewBox="0 0 26 30" className="drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)]">
            <path
              d="M2 2 L2 24 L8 18.5 L12.5 28 L16.5 26 L12 16.8 L20 16.8 Z"
              fill="#fff"
              stroke="#0b0f0a"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </svg>
          <span className="shadow-soft absolute top-6 left-5 rounded-full bg-accent px-2 py-0.5 font-mono text-[10.5px] font-bold tracking-widest whitespace-nowrap text-accent-foreground uppercase">
            guide
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
