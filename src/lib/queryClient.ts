import { QueryClient, type FetchQueryOptions } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"

// One retry, not three: a failing query should say so in seconds, not leave a
// page "loading" for half a minute. Data is fresh for a minute, so the guided
// tour (and anyone clicking between pages) doesn't refetch every report.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 60_000, refetchOnWindowFocus: false } },
})

type UserQuery = (uid: string) => void

/** One of a page's queries, for `prefetchFor`. */
export function warm<T, K extends readonly unknown[]>(
  make: (uid: string) => FetchQueryOptions<T, Error, T, K>,
): UserQuery {
  return (uid) => void queryClient.prefetchQuery(make(uid))
}

/**
 * A route loader that starts the page's queries for the signed-in user without
 * waiting for them, so the data downloads alongside the page's code (and on
 * hover, with the router's intent preload). The page's own hooks then find the
 * queries in flight or done.
 */
export function prefetchFor(...queries: UserQuery[]) {
  return () => {
    void supabase.auth.getSession().then(({ data }) => {
      const uid = data.session?.user.id
      if (uid) queries.forEach((q) => q(uid))
    })
  }
}
