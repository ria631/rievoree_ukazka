import { useEffect, useState } from "react"
import { PageIntro } from "@/components/report/Kit"
import { Check, ShieldCheck, KeyRound, Smartphone } from "lucide-react"
import { cn } from "@/lib/utils"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/lib/auth/useAuth"
import { PASSWORD_MIN } from "@/lib/auth/redirect"
import {
  setMyRole,
  listTotpFactors,
  getVerifiedFactorId,
  unenrollTotp,
  type SwitchableRole,
} from "@/lib/auth/mfa"
import { TwoFactorEnroll } from "@/components/auth/TwoFactorEnroll"
import { EntityManager } from "@/components/EntityManager"

const ROLES: { value: SwitchableRole; label: string; blurb: string }[] = [
  {
    value: "viewer",
    label: "Viewer",
    blurb: "Read-only. Sees finished reports, but no ingest machinery or approvals.",
  },
  {
    value: "manager",
    label: "Manager",
    blurb: "Uploads batches and approves them — the full ingest → review → load flow.",
  },
  {
    value: "admin",
    label: "Admin",
    blurb: "Manager rights plus managing the chart of accounts — scoped to your own entities.",
  },
]

export function Account() {
  const { role, refreshRole, isDemo } = useAuth()
  const [busy, setBusy] = useState<SwitchableRole | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  // The shared demo roles (viewer@/manager@/admin@demo.local) are read-only: the
  // DB refuses their writes (20261207000001_demo_write_lock). Rather than show buttons that error,
  // explain it and hide the write tools so one visitor can't lock out the rest.
  if (isDemo) return <DemoAccountNotice role={role} />

  async function pick(next: SwitchableRole) {
    if (next === role || busy) return
    setBusy(next)
    setError(null)
    setSaved(false)
    const { error } = await setMyRole(next)
    await refreshRole()
    setBusy(null)
    if (error) {
      setError(error)
      return
    }
    setSaved(true)
  }

  return (
    <div className="relative">
      <PageIntro title="Account">
        Your profile, password and two-factor sign-in — and a role switch to watch how the app behaves:
        viewers only read reports, managers run the ingest and approval pipeline.
      </PageIntro>

      <section className="shadow-soft max-w-2xl rounded-xl bg-card p-6 ring-1 ring-border md:p-7">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-accent" />
          <h2 className="font-mono text-xs tracking-widest text-muted-foreground uppercase">Your role</h2>
          <span className="ml-auto rounded-full bg-secondary px-3 py-1 font-mono text-[11.5px] tracking-widest text-foreground uppercase ring-1 ring-border">
            {role ?? "—"}
          </span>
        </div>

        <div className="mt-5 grid gap-3">
          {ROLES.map((r) => {
            const active = r.value === role
            return (
              <button
                key={r.value}
                onClick={() => pick(r.value)}
                disabled={busy !== null}
                className={cn(
                  "flex items-start gap-3 rounded-xl border p-4 text-left transition disabled:opacity-60",
                  active
                    ? "border-accent bg-accent/10"
                    : "border-border hover:border-accent/60 hover:bg-foreground/[0.03]",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
                    active
                      ? "border-accent bg-accent text-accent-foreground"
                      : "border-border text-transparent",
                  )}
                >
                  <Check className="size-3" strokeWidth={3} />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-mono text-sm font-semibold tracking-wider uppercase">
                    {r.label}
                    {busy === r.value && (
                      <span className="font-normal text-muted-foreground">· switching…</span>
                    )}
                  </span>
                  <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{r.blurb}</span>
                </span>
              </button>
            )
          })}
        </div>

        {error && (
          <p role="alert" className="mt-4 font-mono text-xs text-destructive">
            {error}
          </p>
        )}
        {saved && !error && (
          <p className="mt-4 font-mono text-xs text-accent">
            Role updated — try the Upload data page and the reports.
          </p>
        )}
      </section>

      <ChangePassword />

      <TwoFactor />

      <EntityManager />
    </div>
  )
}

/** What a shared demo role sees on /account: no write tools, and a clear reason.
 *  A real account unlocks role switching, password, two-factor and own companies. */
function DemoAccountNotice({ role }: { role: string | null }) {
  return (
    <div className="relative">
      <PageIntro title="Account">
        You're signed in to a <span className="text-foreground">shared demo account</span>
        {role ? <> ({role})</> : null}. It's read-only so everyone exploring sees the same clean state:
        password, two-factor and workspaces are off here, and the database enforces that too. To see the other
        views, use the role switch in the header (in the ☰ menu on a phone).
      </PageIntro>

      <section className="shadow-soft max-w-2xl rounded-xl bg-card p-6 ring-1 ring-border md:p-7">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-accent" />
          <h2 className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
            Want the full account?
          </h2>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Create your own account to get a private workspace: switch roles to see who may approve, turn on
          two-factor sign-in with an authenticator app, change your password and manage your own companies.
        </p>
        <a
          href="/register"
          className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-accent px-5 py-2.5 font-mono text-xs font-bold tracking-widest text-accent-foreground uppercase transition hover:brightness-110"
        >
          Create account
        </a>
      </section>
    </div>
  )
}

/** Self-service two-factor: turn TOTP on (scan QR + verify) or off. The user is
 *  the only one who can enrol — an admin can only RESET (remove) it for others. */
function TwoFactor() {
  const [status, setStatus] = useState<"loading" | "on" | "off">("loading")
  const [enrolling, setEnrolling] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    const factors = await listTotpFactors()
    setStatus(factors.some((f) => f.status === "verified") ? "on" : "off")
  }
  useEffect(() => {
    void refresh()
  }, [])

  async function disable() {
    setBusy(true)
    setError(null)
    try {
      const id = await getVerifiedFactorId()
      if (id) await unenrollTotp(id)
      await refresh()
      setEnrolling(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : "could not disable 2FA")
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="shadow-soft mt-8 max-w-2xl rounded-xl bg-card p-6 ring-1 ring-border md:p-7">
      <div className="flex items-center gap-2">
        <Smartphone className="size-4 text-accent" />
        <h2 className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
          Two-factor authentication
        </h2>
        <span
          className={cn(
            "ml-auto rounded-full px-3 py-1 font-mono text-[11.5px] tracking-widest uppercase ring-1",
            status === "on"
              ? "bg-signal/15 text-signal ring-signal/30"
              : "bg-secondary text-muted-foreground ring-border",
          )}
        >
          {status === "loading" ? "…" : status === "on" ? "On" : "Off"}
        </span>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Protect your account with an authenticator app (TOTP). You enable it here yourself — for security,
        nobody can turn it on for you; an admin can only reset it.
      </p>

      {enrolling ? (
        <div className="mt-5">
          <TwoFactorEnroll
            onVerified={() => {
              setEnrolling(false)
              void refresh()
            }}
            onSkip={() => setEnrolling(false)}
          />
        </div>
      ) : status === "on" ? (
        <button
          onClick={disable}
          disabled={busy}
          className="mt-5 inline-flex items-center gap-1.5 rounded-md border border-destructive/40 px-5 py-2.5 font-mono text-xs font-bold tracking-widest text-destructive uppercase transition hover:bg-destructive/10 disabled:opacity-50"
        >
          {busy ? "Disabling…" : "Disable 2FA"}
        </button>
      ) : status === "off" ? (
        <button
          onClick={() => setEnrolling(true)}
          className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-accent px-5 py-2.5 font-mono text-xs font-bold tracking-widest text-accent-foreground uppercase transition hover:brightness-110"
        >
          <ShieldCheck className="size-4" /> Enable 2FA
        </button>
      ) : null}

      {error && (
        <p role="alert" className="mt-3 font-mono text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}

const pwInputClass =
  "rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-accent/50"

/** Self-service password change for the signed-in user (no email round-trip). */
function ChangePassword() {
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSaved(false)
    if (password.length < PASSWORD_MIN) {
      setError(`Password must be at least ${PASSWORD_MIN} characters.`)
      return
    }
    if (password !== confirm) {
      setError("Passwords don't match.")
      return
    }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) {
      setError(error.message)
      return
    }
    setPassword("")
    setConfirm("")
    setSaved(true)
  }

  return (
    <section className="shadow-soft mt-8 max-w-2xl rounded-xl bg-card p-6 ring-1 ring-border md:p-7">
      <div className="flex items-center gap-2">
        <KeyRound className="size-4 text-accent" />
        <h2 className="font-mono text-xs tracking-widest text-muted-foreground uppercase">Change password</h2>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Set a new password for your account. You stay signed in.
      </p>
      <form onSubmit={submit} className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1.5">
          <span className="font-mono text-[11.5px] tracking-widest text-muted-foreground uppercase">
            New password
          </span>
          <input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={`min ${PASSWORD_MIN} characters`}
            className={pwInputClass}
          />
        </label>
        <label className="flex flex-1 flex-col gap-1.5">
          <span className="font-mono text-[11.5px] tracking-widest text-muted-foreground uppercase">
            Confirm
          </span>
          <input
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="repeat"
            className={pwInputClass}
          />
        </label>
        <button
          type="submit"
          disabled={busy || !password}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-accent px-5 py-2.5 font-mono text-xs font-bold tracking-widest text-accent-foreground uppercase transition hover:brightness-110 disabled:opacity-50"
        >
          {busy ? "Saving…" : "Update"}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-3 font-mono text-xs text-destructive">
          {error}
        </p>
      )}
      {saved && <p className="mt-3 font-mono text-xs text-accent">✓ Password updated.</p>}
    </section>
  )
}
