import { startTransition, useEffect, useRef } from "react"

/**
 * A tiny control bus between the guided tour and a page's own filters. The tour
 * animates its cursor onto a real control and then sends `tourControl(key, v)`;
 * the page applies it through its normal state setter — exactly what a click
 * would do, but reliable for Radix dropdowns (which open on pointer gestures a
 * script can't cleanly fake). Only the mounted page listens, so keys can repeat
 * across pages ("period" on P&L and Reports).
 */
const EVENT = "xray-tour-control"

export function tourControl(key: string, value: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { key, value } }))
}

export function useTourControl(key: string, handler: (value: string) => void) {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ key: string; value: string }>).detail
      // A transition: the page re-renders in interruptible slices, so the tour's
      // cursor and spotlight keep gliding while seven charts recompute.
      if (d?.key === key) startTransition(() => ref.current(d.value))
    }
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [key])
}

/** Ask the guided tour to start (the sidebar's "Take the tour" button). */
const START = "xray-tour-start"
export function requestTourStart() {
  window.dispatchEvent(new Event(START))
}
export function useTourStartRequest(handler: () => void) {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    const on = () => ref.current()
    window.addEventListener(START, on)
    return () => window.removeEventListener(START, on)
  }, [])
}

/** Below 900px the role switch and the page list live in the phone menu; the
 *  tour opens it for the steps that point at them. */
const MENU = "xray-tour-menu"
export function requestMobileMenu(open: boolean) {
  window.dispatchEvent(new CustomEvent(MENU, { detail: open }))
}
export function useMobileMenuRequest(handler: (open: boolean) => void) {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    const on = (e: Event) => ref.current(!!(e as CustomEvent<boolean>).detail)
    window.addEventListener(MENU, on)
    return () => window.removeEventListener(MENU, on)
  }, [])
}
