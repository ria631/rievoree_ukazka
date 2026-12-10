import { lazy, Suspense } from "react"
import { Link, Navigate, Outlet, useRouterState } from "@tanstack/react-router"
import { ScanLine } from "lucide-react"
import { XrayPanelProvider } from "@/components/xray/XrayPanelContext"
import { PaperBackground, PaperGrain } from "@/components/PaperBackground"
import { BrandLink } from "@/components/BrandMark"
import { useAuth } from "@/lib/auth/useAuth"
import { supabase } from "@/lib/supabase"
import { isDemoEmail } from "@/lib/auth/demo"
import { openDemoGate } from "@/lib/demoSession"
import { DemoGateHost } from "@/components/DemoGate"
import { DemoReadOnlyHost } from "@/components/DemoReadOnlyHost"
import { GlobalTooltip } from "@/components/GlobalTooltip"
import { usePageTitle } from "@/lib/pageMeta"

// The product's shell (menus, X-ray, tour, code view) loads only once someone
// opens the app; the landing and sign-in pages never download it.
const AppLayout = lazy(() => import("./AppLayout").then((m) => ({ default: m.AppLayout })))

const PAPER_ROUTES = new Set(["/", "/login", "/register", "/about", "/reset-password"])

export function AppShell() {
  const { session, role, active, loading } = useAuth()
  const path = useRouterState({ select: (s) => s.location.pathname })
  // An unknown URL: a visitor gets the 404 on paper, not a bounce to sign-in.
  const notFound = useRouterState({ select: (s) => s.statusCode === 404 })
  const onPaper = PAPER_ROUTES.has(path) || (notFound && !session)

  if (loading) return <ShellLoading />

  // Guard: anon on a protected route → login.
  if (!session && !onPaper) {
    return <Navigate to="/login" search={{ redirect: path }} />
  }
  const isDemo = !!session && isDemoEmail(session.user.email)
  // Guard: a deactivated account sees nothing but a notice (RLS also cuts all
  // data server-side; this is the human-facing half).
  if (session && !isDemo && active === false) {
    return <DeactivatedScreen email={session.user.email ?? ""} />
  }

  return (
    // XrayPanelProvider: the X-ray panel's open/tab state is shared so the
    // guided tour can drive it.
    <XrayPanelProvider>
      {onPaper ? (
        <PaperLayout path={path} />
      ) : (
        <Suspense fallback={<ShellLoading />}>
          <AppLayout path={path} role={role} email={session?.user.email ?? ""} isDemo={isDemo} />
        </Suspense>
      )}
      <DemoGateHost />
      <DemoReadOnlyHost />
      <GlobalTooltip />
    </XrayPanelProvider>
  )
}

function ShellLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <span className="inline-flex items-center gap-2.5 rounded-full bg-card px-5 py-3 font-mono text-xs tracking-widest text-muted-foreground uppercase ring-1 ring-border">
        <span className="size-1.5 animate-pulse rounded-full bg-accent" /> loading…
      </span>
    </div>
  )
}

/* ───────────────────────── the public pages: one lime sheet ───────────────────────── */

function PaperLayout({ path }: { path: string }) {
  // The landing brings its own bar (lime over the paper, dark over the
  // machinery) and its own footer.
  if (path === "/")
    return (
      <div className="paper">
        <Outlet />
      </div>
    )
  return (
    <div className="paper paper-page flex min-h-screen flex-col overflow-x-clip">
      <PaperBackground />
      <header className="sticky top-0 z-40 bg-paper">
        <PaperGrain />
        <div className="relative mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <BrandLink />
          <span className="flex-1" />
          <nav className="flex items-center gap-1 text-[15px] font-medium">
            <ExploreDemoButton
              className="rounded-md px-3 py-2 opacity-75 transition hover:opacity-100"
              label="Demo"
            />
            <Link
              to="/about"
              className="hidden rounded-md px-3 py-2 opacity-75 transition hover:opacity-100 sm:block"
              activeProps={{ className: "opacity-100" }}
            >
              About
            </Link>
            <Link
              to="/login"
              className="rounded-md px-3 py-2 opacity-75 transition hover:opacity-100"
              activeProps={{ className: "opacity-100" }}
            >
              Sign in
            </Link>
          </nav>
        </div>
      </header>
      <main className="relative w-full flex-1">
        <Outlet />
      </main>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 text-sm text-muted-foreground sm:px-6">
          <span className="font-semibold text-foreground">Mariia Chernenko</span>
          <a
            href="https://github.com/ria631/rievoree_ukazka"
            target="_blank"
            rel="noreferrer"
            className="hover:text-foreground"
          >
            GitHub
          </a>
          <span className="ml-auto font-mono text-xs">Portfolio demo · fake data only</span>
        </div>
      </footer>
    </div>
  )
}

/** Opens the demo gate (an email, then the guest demo session — see DemoGate). */
function ExploreDemoButton({ className, label }: { className?: string; label: string }) {
  return (
    <button onClick={openDemoGate} className={className}>
      {label}
    </button>
  )
}

// Friendly 404 for a signed-in user who hits an unknown route.
function NotFoundScreen() {
  const { session } = useAuth()
  usePageTitle("Page not found · X-Ray")
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 px-6 text-center">
      <span className="font-display text-7xl font-extrabold text-accent">404</span>
      <div>
        <h1 className="font-display text-3xl font-extrabold uppercase">Page not found</h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          That route doesn't exist.{" "}
          {session ? "Head back to the overview." : "Start from the front page, or open the demo."}
        </p>
      </div>
      <Link
        to={session ? "/dashboard" : "/"}
        className="rounded-md bg-accent px-6 py-3 font-mono text-xs font-bold tracking-widest text-accent-foreground uppercase transition hover:brightness-110"
      >
        {session ? "Go to the overview" : "Back to the start"}
      </Link>
    </div>
  )
}

export { NotFoundScreen }

function DeactivatedScreen({ email }: { email: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 px-6 text-center">
      <span className="grid size-12 place-items-center rounded-xl bg-destructive/15 text-destructive ring-1 ring-destructive/30">
        <ScanLine className="size-6" />
      </span>
      <div>
        <h1 className="font-display text-3xl font-extrabold uppercase">Account deactivated</h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          Access for <span className="text-foreground">{email}</span> has been turned off by an administrator.
          Contact your admin if you think this is a mistake.
        </p>
      </div>
      <button
        onClick={() => void supabase.auth.signOut()}
        className="rounded-md border border-line-hi px-5 py-2.5 font-mono text-xs tracking-wider uppercase transition hover:border-signal"
      >
        Sign out
      </button>
    </div>
  )
}
