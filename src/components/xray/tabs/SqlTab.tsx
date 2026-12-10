import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import { useRouterState } from "@tanstack/react-router"
import { excerpt } from "@/pages/landing/repoSource"
import { SOURCES } from "@/components/xray/sources"
import { SQL_ENTRIES as ENTRIES, type SqlEntry } from "@/components/xray/sqlEntries"
import { useXRayEvents } from "@/lib/xray/useXRayEvents"
import { CodeBlock } from "@/components/xray/CodeBlock"
import { useXrayPanel } from "@/components/xray/XrayPanelContext"

/**
 * SQL — the definitions behind the calls, cut from the migration files at run
 * time (the same `?raw` copies the code view opens), so a card can't drift
 * from the file. Each cut runs from a needle line to the first line matching
 * its end; a card names the files it comes from. Not a live query or EXPLAIN:
 * the only live signal is the "seen" tag, taken from this session's CALLS.
 */

/** Consecutive cuts from one file read as one block, labelled with the file. */
function blocksOf(
  entry: SqlEntry,
  files: Map<string, string>,
): { file: string; from: string; code: string }[] {
  const out: { file: string; from: string; code: string }[] = []
  for (const c of entry.cuts) {
    const raw = files.get(c.file)
    const code = raw == null ? "" : excerpt(raw, c.from, c.to)
    const last = out[out.length - 1]
    if (last && last.file === c.file) last.code += `\n\n${code}`
    else out.push({ file: c.file, from: c.from, code })
  }
  return out
}

export function SqlTab() {
  const events = useXRayEvents()
  const { openCode } = useXrayPanel()
  const path = useRouterState({ select: (s) => s.location.pathname })
  const seen = useMemo(() => new Set(events.map((e) => e.target)), [events])
  // This page's definitions first; the rest of the app's below, folded.
  const here = ENTRIES.filter((e) => e.pages.includes("*") || e.pages.includes(path))
  const elsewhere = ENTRIES.filter((e) => !here.includes(e))
  const sources = useQuery({
    queryKey: ["xray-sql-sources"],
    queryFn: async () =>
      new Map(
        await Promise.all(
          [...new Set(ENTRIES.flatMap((e) => e.cuts.map((c) => c.file)))].map(
            async (f) => [f, (await SOURCES[f]()).default] as const,
          ),
        ),
      ),
    staleTime: Infinity,
  })
  const files = sources.data ?? new Map<string, string>()

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <p className="border-b border-border px-4 py-3 font-mono text-[12.5px] leading-relaxed text-muted-foreground">
        Reference SQL — the definitions behind these calls, cut from the migration files.{" "}
        <span className="text-foreground">Not a live query or EXPLAIN.</span> The “seen” tag is the only live
        signal (from this session's CALLS).
      </p>

      <div className="space-y-4 px-4 py-3">
        <h4 className="font-mono text-[11.5px] tracking-widest text-accent uppercase">Behind this page</h4>
        {sources.isError && (
          <p className="font-mono text-xs text-destructive">
            Couldn't load the migration files — reload the page.
          </p>
        )}
        {here.map((entry) => (
          <SqlCard
            key={entry.target}
            entry={entry}
            files={files}
            seen={seen.has(entry.target)}
            onOpen={openCode}
          />
        ))}
      </div>
      {elsewhere.length > 0 && (
        <details className="border-t border-border px-4 py-3">
          <summary className="cursor-pointer font-mono text-[11.5px] tracking-widest text-muted-foreground uppercase hover:text-foreground">
            Elsewhere in the app ({elsewhere.length})
          </summary>
          <div className="mt-3 space-y-4">
            {elsewhere.map((entry) => (
              <SqlCard
                key={entry.target}
                entry={entry}
                files={files}
                seen={seen.has(entry.target)}
                onOpen={openCode}
              />
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

function SqlCard({
  entry,
  files,
  seen,
  onOpen,
}: {
  entry: SqlEntry
  files: Map<string, string>
  seen: boolean
  onOpen: ReturnType<typeof useXrayPanel>["openCode"]
}) {
  const blocks = blocksOf(entry, files)
  return (
    <section>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-mono text-xs text-foreground">{entry.title}</span>
        {seen && (
          <span className="flex shrink-0 items-center gap-1 font-mono text-[10.5px] tracking-wider text-accent uppercase">
            <span aria-hidden className="size-1.5 rounded-full bg-accent" />
            seen
          </span>
        )}
      </div>
      <div className="space-y-2">
        {blocks.map((b) => {
          const name = b.file.split("/").pop()!
          return (
            <CodeBlock
              key={b.file}
              code={b.code || "…"}
              lang="sql"
              file={name}
              onExpand={() =>
                onOpen({
                  kind: "target",
                  target: {
                    title: entry.title,
                    refs: blocks.map((x) => ({
                      file: x.file,
                      focus: x.from,
                      label: x.file.split("/").pop()!,
                    })),
                  },
                })
              }
            />
          )
        })}
      </div>
      <p className="mt-1 font-mono text-[11.5px] leading-snug text-muted-foreground">{entry.note}</p>
    </section>
  )
}
