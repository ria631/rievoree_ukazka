import { useEffect, useState } from "react"

/**
 * The browser's own hover tooltips (the `title` attribute) are small, grey and
 * slow. This shows the same text in the app's own style instead, everywhere,
 * without touching each component: on hover or keyboard focus the element's
 * title is moved aside (so the native tooltip doesn't also appear) and put back
 * when the pointer or focus leaves.
 */
type Tip = { text: string; x: number; y: number; below: boolean }

export function GlobalTooltip() {
  const [tip, setTip] = useState<Tip | null>(null)

  useEffect(() => {
    let current: Element | null = null
    let timer = 0

    const restore = () => {
      if (!current) return
      const t = current.getAttribute("data-tip-title")
      if (t !== null) {
        current.setAttribute("title", t)
        current.removeAttribute("data-tip-title")
      }
      current = null
    }
    const hide = () => {
      window.clearTimeout(timer)
      setTip(null)
      restore()
    }
    const show = (el: Element) => {
      const text = el.getAttribute("title")
      if (!text || !text.trim()) return
      hide()
      current = el
      el.setAttribute("data-tip-title", text)
      el.removeAttribute("title")
      timer = window.setTimeout(() => {
        if (current !== el) return
        const r = el.getBoundingClientRect()
        const below = r.top < 72
        const x = Math.min(Math.max(r.left + r.width / 2, 150), window.innerWidth - 150)
        setTip({ text, x, y: below ? r.bottom + 8 : r.top - 8, below })
      }, 200)
    }
    const titled = (t: EventTarget | null) => (t instanceof Element ? t.closest("[title]") : null)

    const onOver = (e: PointerEvent) => {
      const el = titled(e.target)
      if (el && el !== current) show(el)
    }
    const onOut = (e: PointerEvent) => {
      if (!current) return
      const to = e.relatedTarget as Node | null
      if (!to || !current.contains(to)) hide()
    }
    const onFocus = (e: FocusEvent) => {
      const el = titled(e.target)
      if (el) show(el)
    }
    const onBlur = () => hide()

    document.addEventListener("pointerover", onOver)
    document.addEventListener("pointerout", onOut)
    document.addEventListener("focusin", onFocus)
    document.addEventListener("focusout", onBlur)
    window.addEventListener("scroll", hide, { passive: true, capture: true })
    window.addEventListener("pointerdown", hide, { capture: true })
    return () => {
      hide()
      document.removeEventListener("pointerover", onOver)
      document.removeEventListener("pointerout", onOut)
      document.removeEventListener("focusin", onFocus)
      document.removeEventListener("focusout", onBlur)
      window.removeEventListener("scroll", hide, { capture: true })
      window.removeEventListener("pointerdown", hide, { capture: true })
    }
  }, [])

  if (!tip) return null
  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-[200] max-w-[280px] rounded-lg bg-[#0E2B29] px-3 py-2 text-[13px] leading-snug text-foreground shadow-[0_10px_30px_rgba(0,0,0,.45)] ring-1 ring-accent/30"
      style={{
        left: tip.x,
        top: tip.y,
        transform: tip.below ? "translate(-50%, 0)" : "translate(-50%, -100%)",
      }}
    >
      {tip.text}
    </div>
  )
}
