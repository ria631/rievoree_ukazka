import { useEffect, useEffectEvent, useRef, useState } from "react"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { useAuth } from "@/lib/auth/useAuth"
import { DEMO } from "@/lib/auth/demo"
import { switchDemoIdentity } from "@/lib/demoSession"
import { prewarmHighlighter } from "@/lib/code-xray"
import { requestMobileMenu, tourControl } from "@/lib/tourBus"
import { useXrayPanel } from "@/components/xray/XrayPanelContext"
import { QUICK_STEPS, STEPS } from "./steps"
import {
  ACTION_HOLD,
  CLICK_BEAT,
  CURSOR_MS,
  headerH,
  inFixed,
  MENU_TARGETS,
  PHONE_MENU_VW,
  pick,
  RAIL_W,
  RAIL_X,
  railMode,
  READ_BEFORE_ACT,
  scrollIntoFree,
  scrollSettled,
  sel,
  sleep,
  STEP_WATCHDOG,
  waitFor,
} from "./dom"
import { freshStage, useSpotlight } from "./useSpotlight"
import type { Cursor } from "./Overlay"

const MANAGER = DEMO.manager

export type Track = "full" | "quick"
export type Phase = "entering" | "acting" | "idle"

/**
 * The tour's engine. It drives the real app: for each step it switches to the
 * right demo identity, opens the route and the X-ray tab, waits for the
 * element, scrolls it into the free part of the screen, lets the card be read,
 * then moves a cursor to each control and clicks it, so the visitor watches the
 * app respond. The spotlight follows on its own frame loop (useSpotlight).
 */
export function useTourEngine() {
  const navigate = useNavigate()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const { session, role } = useAuth()
  const { openTo, setOpen, closeCode, setInspecting } = useXrayPanel()

  const [running, setRunning] = useState(false)
  const [i, setI] = useState(0)
  const [replay, setReplay] = useState(0)
  const [phase, setPhase] = useState<Phase>("idle")
  // The step whose text the card shows. It switches only after the old text
  // has faded out — no flash of the new step's text in the old state.
  const [readyStep, setReadyStep] = useState(-1)
  const [rail, setRail] = useState(true)
  const [caption, setCaption] = useState<string | null>(null)
  const [cursor, setCursor] = useState<Cursor>({ x: 0, y: 0, on: false, instant: true, click: 0 })
  const [auto, setAuto] = useState(false)
  // Which route through the demo: every page (≈55 steps) or the two-minute one.
  const [track, setTrack] = useState<Track>("full")
  const steps = track === "quick" ? QUICK_STEPS : STEPS

  const email = session?.user.email ?? ""
  const isDemo = email.toLowerCase().endsWith("@demo.local")
  const last = i >= steps.length - 1

  // Read by the async step runner after its awaits, when the render that
  // started it is long gone.
  const runId = useRef(0)
  const dir = useRef(1) // travel direction, for skipping an optional step
  const live$ = useRef({ path, email, role, isDemo, running })
  useEffect(() => {
    live$.current = { path, email, role, isDemo, running }
  })
  const spotlight = useSpotlight(running)
  const { stage, cardRef } = spotlight
  const cursorOn = useRef(false)
  useEffect(() => {
    cursorOn.current = cursor.on
  })

  // While touring: the page slides right to make room for the rail (CSS on
  // html.tour-rail), gets room below it (so the last element of a page can
  // still be centred), and scroll-anchoring is off (a table that grows must not
  // drag the page away from the element being explained).
  useEffect(() => {
    if (!running) return
    const html = document.documentElement,
      body = document.body
    const prev = [html.style.overflowAnchor, body.style.paddingBottom]
    const apply = () => {
      const on = railMode()
      setRail(on)
      html.classList.toggle("tour-rail", on)
      html.classList.toggle("tour-sheet", !on)
      html.style.setProperty("--tour-left", `${RAIL_X + RAIL_W + 26}px`)
    }
    apply()
    html.style.overflowAnchor = "none"
    body.style.paddingBottom = "55vh"
    window.addEventListener("resize", apply)
    prewarmHighlighter() // "Show the code" opens instantly
    return () => {
      window.removeEventListener("resize", apply)
      html.classList.remove("tour-rail", "tour-sheet")
      html.style.overflowAnchor = prev[0]
      body.style.paddingBottom = prev[1]
    }
  }, [running])

  async function moveCursorTo(el: Element) {
    const r = el.getBoundingClientRect()
    const vw = window.innerWidth,
      vh = window.innerHeight
    const x = Math.min(vw - 30, Math.max(10, r.left + Math.min(r.width / 2, 160)))
    const y = Math.min(vh - 30, Math.max(70, r.top + Math.min(r.height / 2, 40)))
    if (!cursorOn.current) {
      // Reach out from the card.
      const c = cardRef.current?.getBoundingClientRect()
      setCursor((p) => ({
        ...p,
        x: c ? c.right - 40 : vw / 2,
        y: c ? c.top + 40 : vh / 2,
        on: true,
        instant: true,
      }))
      await sleep(80)
    }
    setCursor((p) => ({ ...p, x, y, instant: false }))
    await sleep(CURSOR_MS)
  }

  /** Wait until the session is the Manager demo identity (bounded). */
  async function awaitManager(alive: () => boolean, ms = 8000) {
    const t0 = performance.now()
    while (alive() && performance.now() - t0 < ms) {
      if (live$.current.email === MANAGER && live$.current.role === "manager") return true
      await sleep(120)
    }
    return false
  }

  // ── The step runner: identity → route → X-ray → find target → scroll → read → act.
  const runStep = useEffectEvent((at: number) => {
    const s = steps[at]
    const id = ++runId.current
    const alive = () => runId.current === id && live$.current.running
    const st = stage.current
    // New step: the spotlight stays on the previous element while the next one
    // is found (then glides over); if that element is gone (another page) the
    // dim fades out rather than framing an empty spot. The card fades out.
    st.wantDim = !!s.target
    setPhase("entering")
    setCaption(null)
    setCursor((p) => ({ ...p, on: false }))
    // Watchdog: whatever happens (a missing element, a slow network), the step
    // releases the tour — Next and Auto keep working.
    const guard = window.setTimeout(() => {
      if (runId.current !== id) return
      runId.current++
      setReadyStep(at)
      setPhase("idle")
      setCaption(null)
      setCursor((p) => ({ ...p, on: false }))
    }, STEP_WATCHDOG)
    ;(async () => {
      closeCode()
      await sleep(200) // the old text fades out first
      if (!alive()) return
      setReadyStep(at)
      if (s.as === "manager" && live$.current.isDemo && live$.current.email !== MANAGER) {
        setCaption("Switching you to the Manager demo…")
        await switchDemoIdentity(MANAGER).catch(() => {})
        await awaitManager(alive)
        setCaption(null)
      }
      if (!alive()) return
      if (s.route && live$.current.path !== s.route) {
        navigate({ to: s.route })
        await sleep(300)
      }
      if (!alive()) return
      if (s.xray === "keep") {
        /* leave the panel as is */
      } else if (s.xray) openTo(s.xray)
      else setOpen(false)
      requestMobileMenu(!!s.target && MENU_TARGETS.has(s.target) && window.innerWidth < PHONE_MENU_VW)

      if (s.target) {
        const el = await waitFor(sel(s.target), s.optional ? 3500 : 6000, alive)
        if (!alive()) return
        if (!el) {
          // Its subject isn't here (e.g. no batch is waiting for review): skip on.
          if (s.optional) {
            const n = at + dir.current
            if (n >= 0 && n < steps.length) {
              window.clearTimeout(guard)
              setI(n)
              return
            }
            st.wantDim = false
          } else st.sel = sel(s.target) // still loading: it lights up the moment it appears
        } else {
          if (s.xray) await sleep(420) // let the drawer finish sliding in
          st.sel = sel(s.target)
          await sleep(60)
          scrollIntoFree(el)
          await scrollSettled(alive)
        }
      }
      if (!alive()) return

      if (s.actions?.length) {
        await sleep(READ_BEFORE_ACT)
        if (!alive()) return
        setPhase("acting")
        for (const a of s.actions) {
          if (!alive()) return
          if (a.demoOnly && !live$.current.isDemo) continue
          const t = await waitFor(sel(a.to), 4500, alive)
          if (!alive()) return
          if (!t || a.skipIf?.(t)) continue
          if (a.spot) st.sel = sel(a.spot)
          setCaption(a.say)
          const tr = t.getBoundingClientRect()
          if (!inFixed(t) && (tr.top < headerH() + 10 || tr.bottom > window.innerHeight - 20)) {
            t.scrollIntoView({ block: "center", behavior: "smooth" })
            await scrollSettled(alive)
          }
          await moveCursorTo(t)
          if (!alive()) return
          await sleep(CLICK_BEAT)
          setCursor((p) => ({ ...p, click: p.click + 1 }))
          await sleep(160)
          if (a.control) tourControl(a.control[0], a.control[1])
          else t.click()
          if (a.awaitIdentity === "manager") await awaitManager(alive)
          await sleep((a.wait ?? 1100) * ACTION_HOLD + 300)
        }
        if (!alive()) return
        if (s.target) {
          st.sel = sel(s.target)
          const el = pick(sel(s.target))
          if (el) {
            const r = el.getBoundingClientRect()
            // Off screen — or grown past the fold by what the action opened.
            const grown = r.bottom > window.innerHeight - 10 && r.top > headerH() + 40
            if (r.bottom < headerH() + 40 || r.top > window.innerHeight - 80 || grown) {
              scrollIntoFree(el)
              await scrollSettled(alive)
            }
          }
        }
        await sleep(450)
        setCaption(null)
        setCursor((p) => ({ ...p, on: false }))
      }
      window.clearTimeout(guard)
      setPhase("idle")
    })()
    return () => window.clearTimeout(guard)
  })

  useEffect(() => {
    if (!running) return
    return runStep(i)
  }, [running, i, replay, steps])

  function go(n: number) {
    const to = Math.max(0, Math.min(steps.length - 1, n))
    dir.current = to >= i ? 1 : -1
    setI(to)
  }
  function end() {
    runId.current++
    tourControl("entity", "all") // leave the reports as the visitor found them
    setRunning(false)
    setOpen(false)
    setReadyStep(-1)
    requestMobileMenu(false)
    setCursor((p) => ({ ...p, on: false }))
    setAuto(false)
    stage.current = freshStage()
  }
  function next() {
    if (last) end()
    else go(i + 1)
  }
  function back() {
    if (i > 0) go(i - 1)
  }
  function start(t: Track) {
    setInspecting(false)
    setTrack(t)
    stage.current = freshStage()
    dir.current = 1
    setI(0)
    setReadyStep(-1)
    setReplay((r) => r + 1)
    setRunning(true)
  }
  /** Play the current step's actions again. */
  function again() {
    setReplay((r) => r + 1)
  }

  return {
    running,
    steps,
    i,
    replay,
    phase,
    readyStep,
    rail,
    caption,
    cursor,
    last,
    auto,
    spotlight,
    go,
    next,
    back,
    start,
    end,
    again,
    setAuto,
  }
}
