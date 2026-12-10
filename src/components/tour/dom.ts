/**
 * The tour's layout, pacing and DOM helpers: where the free part of the screen
 * is (beside the rail on a desktop, above the sheet on a phone), how to find a
 * target that may still be loading, and how long each move takes.
 */

// Layout
export const PAD = 10 // spotlight padding around the target
export const RAIL_X = 14
export const RAIL_W = 368
export const RAIL_MIN_VW = 1180 // below this the card is a bottom sheet (rail + page must fit)
export const PHONE_MENU_VW = 900 // below this the header's role switch and page list are in the phone menu
export const MENU_TARGETS = new Set(["role-switch", "main-nav"])
export const SHEET_VH = 0.44

// Pacing — unhurried, so a visitor can follow every move.
export const READ_BEFORE_ACT = 1500 // let the card be read before the cursor moves
export const CURSOR_MS = 1050 // cursor glide to the next control
export const CLICK_BEAT = 300 // hover a moment before clicking
export const ACTION_HOLD = 1.6 // × each action's own wait: time to see the result
export const STEP_WATCHDOG = 30000 // no step may hold the tour longer than this

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export const sel = (id: string) => `[data-tour="${id}"]`
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const lerp = (a: number, b: number, k: number) => (Math.abs(b - a) < 0.3 ? b : a + (b - a) * k)
export const railMode = () => window.innerWidth >= RAIL_MIN_VW

/** Space kept clear at the top: the sticky menu bar (and its page tabs). */
export function headerH() {
  const r = document.querySelector("[data-shell-top]")?.getBoundingClientRect()
  return r && r.height > 0 ? Math.max(0, r.bottom) : 8
}

function shown(el: Element | null): el is HTMLElement {
  if (!el) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

/** The visible match: the header and the phone menu both carry some targets. */
export function pick(selector: string): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(selector)]
  return all.find(shown) ?? all[0] ?? null
}

export async function waitFor(selector: string, timeout: number, alive: () => boolean) {
  const t0 = performance.now()
  while (alive() && performance.now() - t0 < timeout) {
    const el = pick(selector)
    if (shown(el)) return el
    await sleep(100)
  }
  return null
}

/** Resolve once the page has stopped scrolling (or after `max`). */
export async function scrollSettled(alive: () => boolean, max = 1800) {
  let last = window.scrollY,
    still = 0
  const t0 = performance.now()
  while (alive() && performance.now() - t0 < max) {
    await sleep(50)
    if (Math.abs(window.scrollY - last) < 0.5) {
      if (++still >= 3) return
    } else {
      still = 0
      last = window.scrollY
    }
  }
}

/** Inside something that doesn't scroll with the page: a sheet, the menu bar, the X-ray button. */
export const inFixed = (el: HTMLElement) =>
  !!el.closest('[data-slot="sheet-content"], [data-shell-top], [data-tour="xray-button"]')

/** Bring the target into the free part of the screen (beside the rail, or above the sheet). */
export function scrollIntoFree(el: HTMLElement) {
  if (inFixed(el)) {
    el.scrollIntoView({ block: "nearest", behavior: "smooth" })
    return
  }
  const r = el.getBoundingClientRect()
  const vh = window.innerHeight
  const top0 = headerH() + 18
  const bottom = railMode() ? vh - 18 : vh * (1 - SHEET_VH) - 14
  const room = bottom - top0
  const want = r.height < room - 16 ? top0 + (room - r.height) / 2 : top0
  const delta = r.top - want
  if (Math.abs(delta) > 6) window.scrollTo({ top: window.scrollY + delta, behavior: "smooth" })
}
