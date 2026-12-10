import { describe, expect, it } from "vitest"
import { PostgrestError } from "@supabase/supabase-js"
import { fetchAll } from "./fetchAll"

/** A fake table of `n` numbered rows behind a PostgREST-like range call that
 *  answers later pages sooner, so any reordering would show. */
function table(n: number, withCount = true) {
  const calls: { from: number; count?: string }[] = []
  const page = (from: number, to: number, count?: "exact") => {
    calls.push({ from, count })
    const rows = Array.from({ length: Math.max(0, Math.min(to, n - 1) - from + 1) }, (_, i) => from + i)
    const delay = 30 - Math.min(from / 100, 25)
    return new Promise<{ data: number[]; error: null; count: number | null }>((ok) =>
      setTimeout(() => ok({ data: rows, error: null, count: withCount && count ? n : null }), delay),
    )
  }
  return { page, calls }
}

describe("fetchAll", () => {
  it("returns every row in order when later pages answer first", async () => {
    const t = table(2345)
    const rows = await fetchAll<number>(t.page, { size: 500 })
    expect(rows).toEqual(Array.from({ length: 2345 }, (_, i) => i))
    expect(t.calls.map((c) => c.from)).toEqual([0, 500, 1000, 1500, 2000])
    expect(t.calls[0].count).toBe("exact")
  })

  it("asks for the guessed pages together and the rest after the count", async () => {
    const t = table(2500)
    const rows = await fetchAll<number>(t.page, { size: 1000, guess: 2 })
    expect(rows).toHaveLength(2500)
    expect(rows[1999]).toBe(1999)
    expect(t.calls.map((c) => c.from)).toEqual([0, 1000, 2000])
  })

  it("handles a guess larger than the table", async () => {
    const t = table(300)
    expect(await fetchAll<number>(t.page, { size: 1000, guess: 2 })).toHaveLength(300)
  })

  it("reads on until a short page when no count comes back", async () => {
    const t = table(1200, false)
    const rows = await fetchAll<number>(t.page, { size: 500 })
    expect(rows).toEqual(Array.from({ length: 1200 }, (_, i) => i))
  })

  it("throws the first error", async () => {
    const error = new PostgrestError({ message: "denied", code: "42501", details: "", hint: "" })
    const page = () => Promise.resolve({ data: null, error })
    await expect(fetchAll(page)).rejects.toMatchObject({ code: "42501" })
  })
})
