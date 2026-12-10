import { useState } from "react"
import { MotionConfig } from "motion/react"
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router"
import { FlaskConical, Lock, Menu, ScanLine } from "lucide-react"
import { NAV, hasRole, type NavItem } from "./nav"
import { XRayPanel } from "@/components/xray/XRayPanel"
import { CodeOverlay } from "@/components/xray/CodeOverlay"
import { CodeXrayButton, InspectLayer } from "@/components/xray/CodeInspect"
import { Tour } from "@/components/Tour"
import { BrandLink } from "@/components/BrandMark"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { supabase } from "@/lib/supabase"
import { switchDemoIdentity } from "@/lib/demoSession"
import { useLeaveDemo } from "@/components/OwnWorkspacePrompt"
import { usePhoneMenu } from "@/lib/useMedia"
import { requestTourStart, useMobileMenuRequest } from "@/lib/tourBus"
import { cn } from "@/lib/utils"
import { usePageTitle } from "@/lib/pageMeta"
import { DEMO } from "@/lib/auth/demo"

/**
 * The product's shell: the top menu (a sheet on phones), the demo strip, the
 * X-ray panel, the guided tour and the code view. It loads as its own chunk
 * the first time someone opens the app.
 */

const DEMO_EMAIL = DEMO.guest

// Routes the read-only viewer tour must not reach (write / account features).
const DEMO_BLOCKED = new Set(["/ingest", "/users", "/connectors", "/account"])

/* ───────────────────────── the product: dark shell + top menu ───────────────────────── */

export function AppLayout({
  path,
  role,
  email,
  isDemo,
}: {
  path: string
  role: string | null
  email: string
  isDemo: boolean
}) {
  const isExploreTour = email === DEMO_EMAIL
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuByTour, setMenuByTour] = useState(false)
  // The tour opens the menu for its role and page-list steps; it closes only a
  // menu it opened itself.
  useMobileMenuRequest((open) => {
    if (!open && !menuByTour) return
    setMenuByTour(open)
    setMenuOpen(open)
  })
  // The lean read-only viewer tour can't reach write/account routes — explain,
  // don't bounce silently. Role demos (manager@/admin@) MAY reach them (the DB
  // blocks their writes), so the tour can show Ingest.
  const blocked = isExploreTour && DEMO_BLOCKED.has(path)
  const items = NAV.flatMap((g) => g.items).filter((it) => !(isDemo && it.to === "/account"))
  const page = NAV.flatMap((g) => g.items).find((it) => it.to === path)
  usePageTitle(page ? `${page.label} · X-Ray${isDemo ? " demo" : ""}` : null)

  return (
    // reducedMotion="user": every motion animation in the app respects the OS setting.
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen">
        {/* The demo notice scrolls away with the page; the menu stays on top. */}
        {isDemo && <DemoStrip email={email} />}
        <header
          data-shell-top
          className="sticky top-0 z-40 border-b border-border bg-side/95 backdrop-blur-md"
        >
          <div className="flex h-14 items-center gap-3 px-4 min-[900px]:px-6 [@media(max-height:420px)]:h-12">
            <BrandLink to="/dashboard" className="text-xl" />
            <span className="flex-1" />
            <div className="hidden items-center gap-2.5 min-[900px]:flex">
              {isDemo ? <RoleSwitch email={email} /> : <TopSignedIn role={role} email={email} />}
              <span className="mx-1 h-6 w-px bg-border" aria-hidden />
              <button
                onClick={() => requestTourStart()}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 font-mono text-[12.5px] font-bold tracking-wider text-accent-foreground uppercase transition hover:brightness-110"
              >
                <ScanLine className="size-3.5" strokeWidth={2.25} /> Tour
              </button>
              <CodeXrayButton className="rounded-md px-3 py-1.5 text-[12.5px] tracking-wider" />
            </div>
            <Sheet
              open={menuOpen}
              onOpenChange={(v) => {
                setMenuOpen(v)
                if (!v) setMenuByTour(false)
              }}
              modal={!menuByTour}
            >
              <SheetTrigger asChild>
                <button
                  aria-label="Open menu"
                  className="grid size-10 place-items-center rounded-md text-foreground hover:bg-card min-[900px]:hidden"
                >
                  <Menu className="size-[22px]" strokeWidth={2.2} />
                </button>
              </SheetTrigger>
              <SheetContent
                side="right"
                aria-describedby={undefined}
                showCloseButton={false}
                data-mobile-menu
                overlay={!menuByTour}
                className="w-[min(320px,88vw)] gap-0 overflow-y-auto overscroll-contain border-l border-border bg-side px-3.5 py-[18px]"
              >
                <SheetTitle className="sr-only">Menu</SheetTitle>
                <SidebarBody
                  role={role}
                  email={email}
                  isDemo={isDemo}
                  isExploreTour={isExploreTour}
                  onNavigate={() => setMenuOpen(false)}
                />
              </SheetContent>
            </Sheet>
          </div>
          <nav
            data-tour="main-nav"
            aria-label="Pages"
            className="hidden h-11 [scrollbar-width:none] items-stretch gap-1 overflow-x-auto px-4 min-[900px]:flex min-[900px]:px-6"
          >
            {items.map((it) => {
              const lockedBy =
                it.min && !hasRole(role, it.min)
                  ? it.min
                  : isExploreTour && it.hands
                    ? (it.min ?? "manager")
                    : null
              return lockedBy ? (
                <TopLocked key={it.to} item={it} lockedBy={lockedBy} />
              ) : (
                <TopLink key={it.to} item={it} />
              )
            })}
          </nav>
        </header>

        <main className="app-main @container relative min-w-0 px-4 pb-32 min-[900px]:px-9">
          {blocked ? <DemoBlockedScreen path={path} /> : <Outlet />}
        </main>

        <XRayPanel />
        {/* Guided tour — auto-offers once to the read-only demo visitor, who is
          the one most likely to miss the machinery. */}
        <Tour autoOffer={isExploreTour} />
        {/* X-RAY CODE inspect mode + the full-screen IDE it (and the tour) opens. */}
        <InspectLayer />
        <CodeOverlay />
      </div>
    </MotionConfig>
  )
}

// Below 1440px the tabs drop their icons, tighten and use short labels, so every
// page fits one row for every role, locked tabs included
// (an iPad in landscape is 1024px wide).
const tabBase =
  "flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[14px] font-medium transition-colors max-[1440px]:px-2"
const tabIcon = "size-4 shrink-0 max-[1440px]:hidden"

function TabLabel({ item }: { item: NavItem }) {
  if (!item.short) return <>{item.label}</>
  return (
    <>
      <span className="min-[1440px]:hidden">{item.short}</span>
      <span className="max-[1440px]:hidden">{item.label}</span>
    </>
  )
}

function TopLink({ item }: { item: NavItem }) {
  const Icon = item.icon
  return (
    <Link
      to={item.to}
      data-tour={`nav-${item.to.slice(1)}`}
      className={tabBase}
      activeProps={{
        className: "text-foreground shadow-[inset_0_-2px_0_var(--accent)] [&_svg]:text-accent",
        "aria-current": "page",
      }}
      inactiveProps={{ className: "text-muted-foreground hover:text-foreground" }}
    >
      <Icon className={tabIcon} strokeWidth={1.8} />
      <TabLabel item={item} />
    </Link>
  )
}

function TopLocked({ item, lockedBy }: { item: NavItem; lockedBy: string }) {
  const Icon = item.icon
  return (
    <span
      aria-disabled="true"
      data-tour={`nav-${item.to.slice(1)}`}
      title={`Needs the ${lockedBy} role — switch at the top right to see it`}
      className={cn(tabBase, "cursor-not-allowed text-muted-foreground opacity-45")}
    >
      <Icon className={tabIcon} strokeWidth={1.8} />
      <TabLabel item={item} />
      <span className="font-mono text-[11.5px] text-cold">{lockedBy}+</span>
    </span>
  )
}

function TopSignedIn({ role, email }: { role: string | null; email: string }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className="hidden max-w-[220px] truncate text-[14px] text-muted-foreground min-[1180px]:inline"
        title={email}
      >
        {email}
      </span>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 font-mono text-[12px] tracking-wider text-muted-foreground uppercase ring-1 ring-border">
        <span className="size-1.5 rounded-full bg-signal" />
        {(role ?? "viewer").replace("_", " ")}
      </span>
      <button
        onClick={() => void supabase.auth.signOut()}
        className="rounded-md px-2 py-1 font-mono text-[12.5px] tracking-wider text-muted-foreground uppercase transition hover:bg-secondary hover:text-foreground"
      >
        Sign out
      </button>
    </div>
  )
}

/** The phone menu: every page, the guides and the role switch. */
function SidebarBody({
  role,
  email,
  isDemo,
  isExploreTour,
  onNavigate,
}: {
  role: string | null
  email: string
  isDemo: boolean
  isExploreTour: boolean
  onNavigate: () => void
}) {
  return (
    <>
      <BrandLink
        to="/dashboard"
        onClick={onNavigate}
        className="px-2 pt-0.5 pb-[22px] [@media(max-height:940px)]:pb-4"
      />
      <nav data-tour="main-nav" aria-label="Pages" className="-mx-1 flex shrink-0 flex-col gap-0.5 px-1">
        {NAV.map(({ group, items }, gi) => {
          // A demo identity has no account of its own to manage.
          const shown = items.filter((it) => !(isDemo && it.to === "/account"))
          if (!shown.length) return null
          return (
            <div key={group} className="flex flex-col gap-0.5">
              <div
                className={cn(
                  "mx-2.5 mb-1.5 text-xs text-cold",
                  gi ? "mt-4 [@media(max-height:940px)]:mt-2.5" : "mt-0",
                )}
              >
                {group}
              </div>
              {shown.map((it) => {
                // The viewer tour can't open hands-on pages; show what role would.
                const lockedBy =
                  it.min && !hasRole(role, it.min)
                    ? it.min
                    : isExploreTour && it.hands
                      ? (it.min ?? "manager")
                      : null
                return lockedBy ? (
                  <LockedLink key={it.to} item={it} lockedBy={lockedBy} />
                ) : (
                  <NavLink key={it.to} item={it} onNavigate={onNavigate} />
                )
              })}
            </div>
          )
        })}
      </nav>

      <div className="mt-auto shrink-0 pt-4">
        <GuideButtons onPick={onNavigate} />
        <div className="border-t border-border pt-4">
          {isDemo ? <RoleSwitch email={email} menu /> : <SignedIn role={role} email={email} />}
        </div>
      </div>
    </>
  )
}

/** The guided tour + the X-RAY CODE inspector — the two ways into the machinery
 *  besides the X-ray pill. */
function GuideButtons({ onPick }: { onPick: () => void }) {
  return (
    <div className="mb-4 grid gap-1.5">
      <button
        onClick={() => {
          onPick()
          requestTourStart()
        }}
        className="inline-flex items-center justify-center gap-2 rounded-md bg-accent px-3 py-2 font-mono text-[13px] font-bold tracking-wider text-accent-foreground uppercase transition hover:brightness-110"
      >
        <ScanLine className="size-3.5" strokeWidth={2.25} /> Take the tour
      </button>
      <span onClick={onPick} className="contents">
        <CodeXrayButton className="justify-center rounded-md px-3 py-2 text-[13px] tracking-wider" />
      </span>
    </div>
  )
}

const linkBase =
  "group flex items-center gap-3 rounded-[7px] px-2.5 py-[9px] text-[15px] font-medium transition-colors [@media(max-height:940px)]:py-[6px]"

function NavLink({ item, onNavigate }: { item: NavItem; onNavigate: () => void }) {
  const Icon = item.icon
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      data-tour={`nav-${item.to.slice(1)}`}
      className={linkBase}
      activeProps={{
        className: "bg-card text-foreground shadow-[inset_3px_0_0_var(--accent)] [&_svg]:text-accent",
        "aria-current": "page",
      }}
      inactiveProps={{ className: "text-muted-foreground hover:bg-card hover:text-foreground" }}
    >
      <Icon className="size-[18px] shrink-0" strokeWidth={1.7} />
      {item.label}
    </Link>
  )
}

function LockedLink({ item, lockedBy }: { item: NavItem; lockedBy: string }) {
  const Icon = item.icon
  return (
    <span
      aria-disabled="true"
      data-tour={`nav-${item.to.slice(1)}`}
      title={`Needs the ${lockedBy} role — switch below to see it`}
      className={cn(linkBase, "cursor-not-allowed text-muted-foreground opacity-50")}
    >
      <Icon className="size-[18px] shrink-0" strokeWidth={1.7} />
      {item.label}
      <span className="ml-auto font-mono text-[12px] text-cold">{lockedBy}+</span>
    </span>
  )
}

function SignedIn({ role, email }: { role: string | null; email: string }) {
  return (
    <div className="px-1">
      <div className="text-xs text-cold">Signed in as</div>
      <div className="mt-1 truncate text-sm font-medium" title={email}>
        {email}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 font-mono text-[12px] tracking-wider text-muted-foreground uppercase ring-1 ring-border">
          <span className="size-1.5 rounded-full bg-signal" />
          {(role ?? "viewer").replace("_", " ")}
        </span>
        <button
          onClick={() => void supabase.auth.signOut()}
          className="rounded-md px-2 py-1 font-mono text-[12.5px] tracking-wider text-muted-foreground uppercase transition hover:bg-secondary hover:text-foreground"
        >
          Sign out
        </button>
      </div>
    </div>
  )
}

// Demo identities a visitor can switch between. All are DB-locked read-only;
// Manager additionally SEES the write side (Ingest, Connectors), Admin also the
// Users page. The demo admin is never platform staff (20261019000002_demo_never_staff): it sees the
// four sample companies as a member, nobody else's data.
const DEMO_ROLES = [
  {
    email: DEMO_EMAIL,
    label: "Viewer",
    note: "Viewers read reports only — this one is invited to all four companies.",
  },
  { email: DEMO.manager, label: "Manager", note: "Managers can also upload, review and connect sheets." },
  { email: DEMO.admin, label: "Admin", note: "Admins can also manage users and roles." },
] as const

/** Switch the app's session to another shared demo identity (all read-only).
 *  A failed switch keeps the current identity and says why. */
function useDemoSwitch(email: string) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()
  const path = useRouterState({ select: (s) => s.location.pathname })
  async function pick(target: string) {
    if (target === email || busy) return
    setBusy(target)
    setError(null)
    try {
      await switchDemoIdentity(target)
      // The read-only viewer tour can't open write pages — land on the overview.
      if (target === DEMO_EMAIL && DEMO_BLOCKED.has(path)) navigate({ to: "/dashboard" })
    } catch (e) {
      setError(e instanceof Error ? e.message : "The switch didn't go through. Try again.")
    }
    setBusy(null)
  }
  return { busy, error, pick }
}

/** "Acting as": the segmented demo role switch, in the top bar or (`menu`) in
 *  the phone menu. The guided tour clicks it too (data-tour anchors), so a
 *  visitor sees the role change happen. */
function RoleSwitch({ email, menu = false }: { email: string; menu?: boolean }) {
  const { busy, error, pick } = useDemoSwitch(email)
  const current = DEMO_ROLES.find((r) => r.email === email) ?? DEMO_ROLES[0]
  const buttons = (
    <div
      role="group"
      aria-label="Acting as"
      data-tour="role-menu"
      className="grid grid-cols-3 gap-[3px] rounded-lg border border-border p-[3px]"
    >
      {DEMO_ROLES.map((r) => {
        const on = r.email === email
        return (
          <button
            key={r.email}
            aria-pressed={on}
            data-tour={`role-${r.label.toLowerCase()}`}
            disabled={!!busy}
            onClick={() => void pick(r.email)}
            title={menu ? undefined : r.note}
            className={cn(
              "rounded-md text-[14px] font-semibold transition-colors disabled:cursor-wait",
              menu ? "py-[7px]" : "px-2.5 py-1",
              on ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground",
              busy === r.email && "animate-pulse",
            )}
          >
            {r.label}
          </button>
        )
      })}
    </div>
  )
  const alert = error && (
    <p
      role="alert"
      className={cn(
        "text-[13px] leading-snug text-destructive",
        menu
          ? "mx-1 mt-2"
          : "shadow-soft absolute top-full right-0 mt-1.5 w-max max-w-[320px] rounded-md bg-card px-2.5 py-1.5 ring-1 ring-destructive/40",
      )}
    >
      {error}
    </p>
  )
  if (!menu)
    return (
      <div data-tour="role-switch" className="relative flex items-center gap-2.5">
        <span
          data-tour="demo-banner"
          title={`Read-only demo. ${current.note}`}
          className="hidden items-center gap-1.5 rounded-full bg-card px-2.5 py-1 text-[13px] text-muted-foreground ring-1 ring-border min-[1180px]:inline-flex"
        >
          <span className="size-1.5 rounded-full bg-signal" /> Read-only demo
        </span>
        <span className="text-[13px] text-cold">as</span>
        {buttons}
        {alert}
      </div>
    )
  return (
    <div data-tour="role-switch">
      <div className="mx-1 mb-2 text-xs text-cold">Acting as</div>
      {buttons}
      {alert}
      <p data-tour="demo-banner" className="mx-1 mt-2.5 text-[13.5px] leading-snug text-muted-foreground">
        <b className="font-semibold text-foreground">Read-only demo.</b> {current.note}
      </p>
      <div className="mx-1 mt-3 flex items-center gap-2">
        <Link
          to="/register"
          className="rounded-md bg-accent px-3 py-1.5 font-mono text-[12.5px] font-bold tracking-wider text-accent-foreground uppercase transition hover:brightness-110"
        >
          Create account
        </Link>
        <ExitDemo />
      </div>
    </div>
  )
}

function ExitDemo() {
  const leave = useLeaveDemo()
  return (
    <button
      onClick={() => void leave("/")}
      className="rounded-md px-2 py-1.5 font-mono text-[12.5px] tracking-wider text-muted-foreground uppercase transition hover:bg-secondary hover:text-foreground"
    >
      Leave demo
    </button>
  )
}

/**
 * At the top of every page in a demo session, at every width (it scrolls away
 * with the page, so phones keep the screen): "Open the demo" signs the
 * visitor in to a shared demo account, and the browser keeps that session for
 * the next visit — so say plainly who you are and that the companies and files
 * are fictional, with the way out.
 */
function DemoStrip({ email }: { email: string }) {
  const leave = useLeaveDemo()
  return (
    <section
      aria-label="Demo notice"
      data-tour="demo-strip"
      className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-b border-accent/25 bg-accent/[0.09] px-4 py-2 text-center text-[14px] leading-snug text-foreground"
    >
      <span className="inline-flex items-center gap-2">
        <FlaskConical className="size-4 flex-none text-accent" strokeWidth={2.2} aria-hidden />
        <span>
          <b className="font-semibold">Demo with made-up data</b>
          <span className="hidden text-muted-foreground sm:inline">
            {" "}
            — every company, figure and file here is fictional. To upload your own files you need an account,
            so your data stays private to you and your team.
          </span>
          <span className="text-muted-foreground sm:hidden">
            {" "}
            — fictional companies and files. Your own files need an account.
          </span>
        </span>
      </span>
      <span className="inline-flex items-center gap-3">
        <button
          onClick={() => void leave("/register")}
          className="relative rounded-md bg-accent px-2.5 py-1 text-[13px] font-semibold text-accent-foreground transition before:absolute before:-inset-x-1 before:-inset-y-2 hover:brightness-110"
        >
          Create account
        </button>
        <button
          onClick={() => void leave("/")}
          className="relative px-1 text-[13.5px] font-semibold text-accent underline-offset-2 before:absolute before:-inset-x-1 before:-inset-y-3 hover:underline"
          title={`Signed in to the shared demo as ${email}`}
        >
          Leave demo
        </button>
      </span>
    </section>
  )
}

/* ───────────────────────── notices ───────────────────────── */

// The demo tour is read-only; write/account routes need a real account. Shown
// instead of a silent redirect so the visitor knows why and what to do next.
const HANDS_ON: Record<string, string> = {
  "/ingest":
    "Here a manager uploads a company's monthly accounting export (CSV or Excel). Every row is checked, anything unusual waits for approval, and then the figures appear in the reports.",
  "/connectors":
    "Here a manager connects a Google Sheet or a CSV link, and the database re-reads it every hour — through the same checks and approval as an upload.",
  "/users": "Here an admin invites colleagues by email and decides which companies each of them can see.",
  "/account": "Here you manage your own account: password, two-factor sign-in and your workspace.",
}

function DemoBlockedScreen({ path }: { path: string }) {
  const phoneMenu = usePhoneMenu()
  const leave = useLeaveDemo()
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === path)
  const title = item?.label ?? "A hands-on page"
  const what = HANDS_ON[path] ?? "This page changes data, so it's off for the read-only viewer."
  // The role that opens the page in the demo: the item's minimum, else Manager,
  // the first role that sees the hands-on pages.
  const needs = item?.min === "admin" ? "Admin" : "Manager"
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 px-6 text-center">
      <span className="grid size-12 place-items-center rounded-xl bg-accent/15 text-accent ring-1 ring-accent/30">
        <Lock className="size-6" />
      </span>
      <div className="max-w-xl">
        <p className="font-mono text-[12.5px] tracking-widest text-accent uppercase">
          Not for the viewer role
        </p>
        <h1 className="mt-2 font-display text-3xl font-extrabold uppercase">{title}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{what}</p>
        <ul className="mx-auto mt-5 grid max-w-lg gap-2 text-left text-sm leading-snug">
          <li className="rounded-lg bg-card px-4 py-3 ring-1 ring-border">
            <b className="text-foreground">Just looking?</b>{" "}
            <span className="text-muted-foreground">
              Switch to <b className="text-foreground">{needs}</b>{" "}
              {phoneMenu ? "in the menu (☰)" : "at the top"} to see this page in the demo. Nothing you do
              there is saved.
            </span>
          </li>
          <li className="rounded-lg bg-card px-4 py-3 ring-1 ring-border">
            <b className="text-foreground">Your own files?</b>{" "}
            <span className="text-muted-foreground">
              Create an account first. Real data never goes into the shared demo — it lives in your own
              private workspace, visible only to the people you invite.
            </span>
          </li>
        </ul>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={() => void leave("/register")}
          className="rounded-md bg-accent px-6 py-3 text-sm font-semibold text-accent-foreground transition hover:brightness-110"
        >
          Create account
        </button>
        <Link
          to="/dashboard"
          className="rounded-md border border-line-hi px-6 py-3 text-sm font-semibold text-foreground transition hover:border-signal"
        >
          Back to the reports
        </Link>
      </div>
    </div>
  )
}
