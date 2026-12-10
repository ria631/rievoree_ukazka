import { useState } from "react"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { supabase } from "@/lib/supabase"
import { AuthShell } from "@/components/auth/AuthShell"
import { usePageMeta } from "@/lib/pageMeta"
import { TwoFactorChallenge } from "@/components/auth/TwoFactorChallenge"
import { OAuthButtons } from "@/components/auth/OAuthButtons"
import { needsMfaChallenge } from "@/lib/auth/mfa"
import { safeRedirect } from "@/lib/auth/redirect"

/**
 * Sign in — email/password over the SAME instrumented factory the X-ray RLS demo
 * uses. Three clear paths: open the demo (the email gate), sign in, create account.
 * If the account has a verified TOTP factor, we step the session up to aal2.
 */
const fieldClass =
  "rounded-full border border-border bg-foreground/[0.04] px-5 py-3 text-foreground placeholder:text-foreground/40 outline-none transition focus:border-foreground/60"

export function Login() {
  usePageMeta(
    "Sign in · X-Ray",
    "Sign in to your X-Ray workspace, or open the read-only demo with just your email.",
  )
  const navigate = useNavigate()
  const { redirect } = useSearch({ from: "/login" })
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState<"creds" | "mfa">("creds")
  const [forgot, setForgot] = useState(false)
  const [resetSent, setResetSent] = useState(false)

  const dest = safeRedirect(redirect)
  const done = () => navigate({ to: dest })

  async function sendReset() {
    if (!email.trim()) {
      setError("Enter your email first.")
      return
    }
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    setResetSent(true)
  }

  async function afterPassword() {
    if (await needsMfaChallenge()) {
      setStage("mfa")
      return
    }
    done()
  }

  async function signIn(withEmail: string, withPassword: string) {
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: withEmail, password: withPassword })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    await afterPassword()
  }

  if (stage === "mfa")
    return (
      <AuthShell title="Two-factor">
        <TwoFactorChallenge onVerified={done} />
      </AuthShell>
    )

  if (forgot)
    return (
      <AuthShell title="Reset password" subtitle="We'll email you a link to set a new password.">
        {resetSent ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            If an account exists for <span className="text-foreground">{email}</span>, a reset link is on its
            way. Check your inbox.
          </p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void sendReset()
            }}
            className="flex flex-col gap-3"
          >
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
              className={fieldClass}
            />
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="mt-2 rounded-full bg-accent px-6 py-3.5 text-sm font-bold tracking-widest text-accent-foreground uppercase transition hover:brightness-110 disabled:opacity-60"
            >
              {busy ? "Sending…" : "Send reset link"}
            </button>
          </form>
        )}
        <button
          onClick={() => {
            setForgot(false)
            setResetSent(false)
            setError(null)
          }}
          className="mt-4 text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          ← Back to sign in
        </button>
      </AuthShell>
    )

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your workspace.">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void signIn(email, password)
        }}
        className="flex flex-col gap-3"
      >
        <input
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          required
          className={fieldClass}
        />
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          required
          className={fieldClass}
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="mt-2 rounded-full bg-accent px-6 py-3.5 text-sm font-bold tracking-widest text-accent-foreground uppercase transition hover:brightness-110 disabled:opacity-60"
        >
          {busy ? "Entering…" : "Sign in"}
        </button>
      </form>

      <button
        onClick={() => {
          setForgot(true)
          setError(null)
        }}
        className="mt-3 text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        Forgot password?
      </button>

      <div className="mt-5">
        <OAuthButtons next={dest} />
      </div>

      <p className="mt-4 text-center text-sm text-muted-foreground">
        No account?{" "}
        <Link to="/register" className="font-semibold text-foreground underline-offset-4 hover:underline">
          Create one
        </Link>
      </p>
    </AuthShell>
  )
}
