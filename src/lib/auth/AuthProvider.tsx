import { createContext, useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import type { Session, User } from "@supabase/supabase-js"
import { supabase } from "@/lib/supabase"
import { canRecoverDemo, recoverDemo } from "@/lib/demoSession"
import { isDemoEmail } from "@/lib/auth/demo"

/**
 * The single source of truth for auth state, over the ONE supabase factory.
 *
 * Both entry points — the /login screen and the X-ray RLS demo tab — call
 * supabase.auth directly; this provider only LISTENS (getSession +
 * onAuthStateChange), so every sign-in/out from anywhere lands here and the
 * whole app (nav, guard, RLS banner) stays consistent. There is never a second
 * auth state to drift out of sync.
 *
 * `loading` starts true and only flips once the persisted session has been read
 * from localStorage. The route guard waits on this, so a page refresh can't
 * redirect to /login before the session has rehydrated.
 */
interface AuthState {
  session: Session | null
  user: User | null
  role: string | null
  /** profiles.is_active for the signed-in user. null until loaded. A deactivated
   *  account (false) is blocked at the shell; RLS already cuts data access too. */
  active: boolean | null
  /** profiles.is_demo — a shared, read-only showcase account. The UI hides write
   *  controls for these; the DB also refuses their writes (20261207000001_demo_write_lock). */
  isDemo: boolean
  loading: boolean
  /** Re-read the caller's role + active flag from profiles — call after a switch. */
  refreshRole: () => Promise<void>
}

export const AuthContext = createContext<AuthState>({
  session: null,
  user: null,
  role: null,
  active: null,
  isDemo: false,
  loading: true,
  refreshRole: async () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [role, setRole] = useState<string | null>(null)
  const [active, setActive] = useState<boolean | null>(null)
  const [isDemo, setIsDemo] = useState(false)
  const [loading, setLoading] = useState(true)

  const lastEmail = useRef<string | null>(null)
  useEffect(() => {
    let active = true

    // Rehydrate the persisted session BEFORE the guard runs (refresh-survival).
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setSession(data.session)
      setLoading(false)
    })

    // Single source of truth: login screen, RLS demo tab, token refresh, signOut
    // — every change flows through here.
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (!active) return
      const wasDemo = isDemoEmail(lastEmail.current)
      lastEmail.current = s?.user?.email ?? null
      if (event === "SIGNED_OUT" && wasDemo && canRecoverDemo()) {
        // A shared demo session ended without "Leave demo" (its refresh token
        // was revoked elsewhere): open a fresh one before the guard sends the
        // visitor to sign-in. Deferred: auth calls inside this callback deadlock.
        setLoading(true)
        setTimeout(() => {
          void recoverDemo().then((ok) => {
            if (!ok && active) {
              setSession(null)
              setLoading(false)
            }
          })
        }, 0)
        return
      }
      setSession(s)
      setLoading(false)
    })

    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [])

  // Resolve the caller's role from profiles (RLS: a user can read their own row).
  const uid = session?.user?.id
  const loadSeq = useRef(0)
  const loadRole = useCallback(async () => {
    const seq = ++loadSeq.current // only the latest load may write (no stale role)
    // Read the live session, not the render's: a caller that awaited a sign-up
    // (Register → provision → refreshRole) holds a closure from before it existed.
    const { data: live } = await supabase.auth.getSession()
    const uid = live.session?.user?.id
    if (seq !== loadSeq.current) return
    if (!uid) {
      setRole(null)
      setActive(null)
      setIsDemo(false)
      return
    }
    // Own row is readable regardless of is_active (policy: id = auth.uid()), so a
    // deactivated user still learns they're deactivated.
    const { data } = await supabase
      .from("profiles")
      .select("role,is_active,is_demo")
      .eq("id", uid)
      .maybeSingle()
    if (seq !== loadSeq.current) return
    setRole((data?.role as string | undefined) ?? null)
    setActive((data?.is_active as boolean | undefined) ?? null)
    setIsDemo((data?.is_demo as boolean | undefined) ?? false)
  }, [])

  // Drives the "acting as <role>" label; re-runs whenever the identity changes.
  // Waits for the stored session, so a cold load reads the profile once.
  useEffect(() => {
    if (loading) return
    void loadRole()
  }, [uid, loading, loadRole])

  return (
    <AuthContext.Provider
      value={{ session, user: session?.user ?? null, role, active, isDemo, loading, refreshRole: loadRole }}
    >
      {children}
    </AuthContext.Provider>
  )
}
