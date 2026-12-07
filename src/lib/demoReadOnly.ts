import { useCallback } from "react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/lib/auth/useAuth"
import { isDemoEmail } from "@/lib/auth/demo"

/**
 * The shared demo never writes. Write controls stay visible (the tour shows
 * them); in a demo session they open the read-only prompt instead of calling
 * the server. The database refuses demo writes as well; this keeps the
 * request from being sent at all.
 */
const OPEN = "xray:demo-read-only"

export class DemoReadOnlyError extends Error {
  constructor() {
    super("The shared demo is read-only. Create an account to save changes.")
    this.name = "DemoReadOnlyError"
  }
}

export function openDemoReadOnly() {
  window.dispatchEvent(new Event(OPEN))
}

export function onOpenDemoReadOnly(cb: () => void) {
  window.addEventListener(OPEN, cb)
  return () => window.removeEventListener(OPEN, cb)
}

/** First line of a write mutation: in a demo session nothing is sent. */
export async function assertNotDemo() {
  const { data } = await supabase.auth.getSession()
  if (isDemoEmail(data.session?.user.email)) {
    openDemoReadOnly()
    throw new DemoReadOnlyError()
  }
}

/** `guard(handler)` runs the handler, or opens the read-only prompt in the demo. */
export function useDemoGuard() {
  const { isDemo, user } = useAuth()
  const demo = isDemo || isDemoEmail(user?.email)
  const guard = useCallback(
    <T extends unknown[]>(fn: (...args: T) => void) =>
      (...args: T) => {
        if (demo) openDemoReadOnly()
        else fn(...args)
      },
    [demo],
  )
  return { demo, guard }
}
