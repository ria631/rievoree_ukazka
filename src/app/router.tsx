import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  redirect,
} from "@tanstack/react-router"
import { AppShell, NotFoundScreen } from "./AppShell"
import { safeRedirect } from "@/lib/auth/redirect"
import { Landing } from "@/pages/Landing"
import { prefetchFor, warm } from "@/lib/queryClient"
import { reportQuery } from "@/lib/data/useReport"
import { budgetQuery } from "@/lib/data/useBudget"
import { rentRollQuery } from "@/lib/data/useRentRoll"
import { entitiesQuery } from "@/lib/data/useEntities"
import { invoiceMonthlyQuery, openItemsQuery } from "@/lib/data/useInvoices"
import { cashActualQuery, cashBudgetQuery } from "@/lib/data/useCash"
import { journalSummaryQuery } from "@/lib/data/useJournal"

/**
 * Code-based route tree (no codegen): every page under one shell.
 *
 * Performance: only the landing is in the first bundle. Every other page is a
 * lazy route, so a visitor on `/` never downloads chart code. Each report
 * route's loader starts its queries at once (`prefetchFor`), so the data
 * arrives alongside the page's code instead of after it.
 */
const rootRoute = createRootRoute({ component: AppShell, notFoundComponent: NotFoundScreen })

const routes = [
  createRoute({ getParentRoute: () => rootRoute, path: "/", component: Landing }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/login",
    component: lazyRouteComponent(() => import("@/pages/Login"), "Login"),
    validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
      redirect: typeof search.redirect === "string" ? safeRedirect(search.redirect) : undefined,
    }),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/register",
    component: lazyRouteComponent(() => import("@/pages/Register"), "Register"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/reset-password",
    component: lazyRouteComponent(() => import("@/pages/ResetPassword"), "ResetPassword"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/about",
    component: lazyRouteComponent(() => import("@/pages/About"), "About"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/dashboard",
    component: lazyRouteComponent(() => import("@/pages/Dashboard"), "Dashboard"),
    loader: prefetchFor(warm(entitiesQuery), warm(reportQuery), warm(rentRollQuery)),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/ingest",
    component: lazyRouteComponent(() => import("@/pages/Ingest"), "Ingest"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/pl",
    component: lazyRouteComponent(() => import("@/pages/Pl"), "Pl"),
    loader: prefetchFor(warm(entitiesQuery), warm(reportQuery), warm(budgetQuery)),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/rent-roll",
    component: lazyRouteComponent(() => import("@/pages/RentRoll"), "RentRoll"),
    loader: prefetchFor(warm(entitiesQuery), warm(reportQuery), warm(rentRollQuery), warm(openItemsQuery)),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/receivables",
    component: lazyRouteComponent(() => import("@/pages/Receivables"), "Receivables"),
    loader: prefetchFor(
      warm(entitiesQuery),
      warm(reportQuery),
      warm(openItemsQuery),
      warm(invoiceMonthlyQuery),
    ),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/budget-flow",
    component: lazyRouteComponent(() => import("@/pages/BudgetFlow"), "BudgetFlow"),
    loader: prefetchFor(warm(entitiesQuery), warm(reportQuery), warm(cashActualQuery), warm(cashBudgetQuery)),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/forecast",
    component: lazyRouteComponent(() => import("@/pages/Forecast"), "Forecast"),
    loader: prefetchFor(warm(entitiesQuery), warm(reportQuery), warm(budgetQuery), warm(rentRollQuery)),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/journal",
    component: lazyRouteComponent(() => import("@/pages/Journal"), "Journal"),
    loader: prefetchFor(warm(entitiesQuery), warm(reportQuery), warm(journalSummaryQuery)),
  }),
  // Old report URLs (pre real-estate model) land on their successors.
  ...(
    [
      ["/reports", "/receivables"],
      ["/balance", "/budget-flow"],
      ["/pivot", "/forecast"],
      ["/variance", "/journal"],
      ["/aging", "/rent-roll"],
    ] as const
  ).map(([from, to]) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: from,
      beforeLoad: () => {
        throw redirect({ to })
      },
    }),
  ),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/connectors",
    component: lazyRouteComponent(() => import("@/pages/Connectors"), "Connectors"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/users",
    component: lazyRouteComponent(() => import("@/pages/Users"), "Users"),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/account",
    component: lazyRouteComponent(() => import("@/pages/Account"), "Account"),
  }),
]

export const router = createRouter({
  routeTree: rootRoute.addChildren(routes),
  defaultPreload: "intent", // prefetch a route's chunk on hover/focus
  defaultPendingComponent: RouteLoading,
  defaultPendingMs: 150,
})

/** Tiny loader shown only if a lazy route's chunk takes >150ms to arrive. */
function RouteLoading() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <span className="inline-flex items-center gap-2.5 rounded-full bg-card px-5 py-3 font-mono text-xs tracking-widest text-muted-foreground uppercase ring-1 ring-border">
        <span className="size-1.5 animate-pulse rounded-full bg-accent" /> loading…
      </span>
    </div>
  )
}

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
