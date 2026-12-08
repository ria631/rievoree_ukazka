import { useSyncExternalStore } from "react"

/** Whether a CSS media query matches now; re-renders when it changes. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof matchMedia !== "function") return () => {}
      const m = matchMedia(query)
      m.addEventListener("change", onChange)
      return () => m.removeEventListener("change", onChange)
    },
    () => typeof matchMedia === "function" && matchMedia(query).matches,
    () => false,
  )
}

/** Touch-first screens (phones, tablets): instructions say "tap", not "press X" or "click". */
export const useCoarsePointer = () => useMedia("(pointer: coarse)")

/** Below 900px the role switch and the page list live in the menu (☰), not the top bar. */
export const usePhoneMenu = () => useMedia("(max-width: 899px)")
