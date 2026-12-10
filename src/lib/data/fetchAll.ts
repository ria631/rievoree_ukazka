import type { PostgrestError } from "@supabase/supabase-js"

type Page = (
  from: number,
  to: number,
  count?: "exact",
) => PromiseLike<{ data: unknown; error: PostgrestError | null; count?: number | null }>

/**
 * PostgREST caps one response at `max_rows` (1000 on Supabase). The reporting
 * tables are bigger than that — 4 SPVs × 24 months × 21 accounts is already
 * ~2k rows — so a single select would silently truncate and every total would
 * be wrong. Read every range of the table and keep them in order. The caller's
 * query MUST have a deterministic order, or rows can repeat/skip between pages.
 *
 * The first `guess` ranges go out together, the first one asking for the row
 * count; the ranges the count says are still missing then go out together too.
 * A table known to be bigger than one page passes guess = 2, so even its second
 * page doesn't wait for the first.
 */
export async function fetchAll<T>(page: Page, { size = 1000, guess = 1 } = {}): Promise<T[]> {
  const read = async (i: number, count?: "exact") => {
    const res = await page(i * size, (i + 1) * size - 1, count)
    if (res.error) throw res.error
    return { rows: (res.data ?? []) as T[], total: res.count ?? null }
  }
  const pages = await Promise.all(
    Array.from({ length: guess }, (_, i) => read(i, i === 0 ? "exact" : undefined)),
  )
  const total = pages[0].total
  if (total != null) {
    const need = Math.ceil(total / size)
    if (need > guess)
      pages.push(...(await Promise.all(Array.from({ length: need - guess }, (_, k) => read(guess + k)))))
  } else {
    // No count came back: read on until a short page.
    while (pages[pages.length - 1].rows.length === size) pages.push(await read(pages.length))
  }
  return pages.flatMap((p) => p.rows)
}
