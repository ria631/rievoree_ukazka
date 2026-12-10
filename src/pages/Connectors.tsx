import { useMemo } from "react"
import { PageIntro } from "@/components/report/Kit"
import { LoadingNote, ErrorNote, EmptyNote } from "@/components/StateNote"
import { useAuth } from "@/lib/auth/useAuth"
import { useEntities } from "@/lib/data/useEntities"
import { useConnectors, type Connector } from "@/lib/data/useConnectors"
import { hasRole } from "@/app/nav"
import { HowItWorks } from "./connectors/HowItWorks"
import { CreateConnector } from "./connectors/CreateConnector"
import { ConnectorCard } from "./connectors/ConnectorCard"

const isShowcase = (c: Connector) => c.config?.showcase === "true"

/**
 * Connectors: data that arrives on its own. A spreadsheet link is fetched on a
 * schedule and a signed webhook accepts files from another system; both go
 * through the same checks and review as an upload. The shared demo shows the
 * showcase sheet, which a visitor can sync without writing anything.
 */
export function Connectors() {
  const { role, isDemo } = useAuth()
  const { data: entities } = useEntities()
  const connectors = useConnectors()
  const names = useMemo(() => new Map((entities ?? []).map((e) => [e.id, e.name])), [entities])
  // The shared showcase sheet first — it's the one a visitor can sync.
  const list = useMemo(
    () => [...(connectors.data ?? [])].sort((a, b) => Number(isShowcase(b)) - Number(isShowcase(a))),
    [connectors.data],
  )

  const listSection = (
    <section className={isDemo ? "mt-2" : "mt-12"}>
      <h2 className="mb-1 font-display text-2xl font-extrabold text-foreground uppercase">
        {isDemo ? "Try it: the shared spreadsheet" : "Your connectors"}{" "}
        <span className="align-middle font-mono text-xs font-normal tracking-widest text-accent">· live</span>
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">
        {isDemo ? (
          <>
            Press <b className="text-foreground">Sync now</b>. The database downloads the sheet, reads every
            row and shows what it found.
          </>
        ) : (
          <>
            Each connector is re-read every hour. <b className="text-foreground">Sync now</b> reads it
            straight away.
          </>
        )}
      </p>
      {connectors.isLoading ? (
        <LoadingNote label="loading connectors…" />
      ) : connectors.error ? (
        <ErrorNote message={connectors.error.message} />
      ) : list.length === 0 ? (
        <EmptyNote
          title="No connectors yet"
          hint={
            hasRole(role, "manager")
              ? "Add one above — “Use the sample sheet” gets you a working link in one click."
              : "Your role doesn't manage connectors."
          }
        />
      ) : (
        <div className="grid gap-4">
          {list.map((c, i) => (
            <ConnectorCard
              key={c.id}
              connector={c}
              entityName={names.get(c.entity_id)}
              readOnly={isDemo}
              showcase={i === 0 && isShowcase(c)}
            />
          ))}
        </div>
      )}
    </section>
  )

  return (
    <div className="relative">
      <PageIntro
        title="Connectors"
        guide={
          isDemo
            ? [
                [
                  "try",
                  <>
                    Press <b>Sync now</b> on the shared spreadsheet below — the database fetches it and checks
                    every row, live.
                  </>,
                ],
                [
                  "see",
                  <>
                    Adding your own sheet needs your own account — real data never goes into the shared demo.
                  </>,
                ],
              ]
            : [
                [
                  "see",
                  <>
                    <b>What a connector is</b> — a saved link to a spreadsheet (Google Sheets, or any link to
                    a .csv file). It replaces the monthly upload.
                  </>,
                ],
                [
                  "try",
                  <>
                    <b>Try it in three clicks:</b> in the form below press <b>Use the sample sheet</b>, pick a
                    company and <b>Save</b>, then press <b>Sync now</b> on the new connector. Its rows appear
                    on the <b>Upload data</b> page.
                  </>,
                ],
              ]
        }
      >
        Instead of uploading a file every month, give the app a link to your spreadsheet. Every hour it opens
        the link by itself and brings in the new rows — checked the same way as an upload.
      </PageIntro>

      {/* In the demo the one thing to do is Sync now — so the shared sheet comes first. */}
      {isDemo && listSection}

      {!hasRole(role, "manager") ? (
        <div className="shadow-soft mt-10 rounded-2xl bg-card px-6 py-6 text-sm leading-relaxed text-muted-foreground ring-1 ring-border">
          Your role is read-only — connectors are managed by managers and admins.
        </div>
      ) : (
        <div className={isDemo ? "mt-12" : undefined}>
          {isDemo && (
            <h2 className="mb-3 font-display text-2xl font-extrabold text-foreground uppercase">
              Add your own{" "}
              <span className="align-middle font-mono text-xs font-normal tracking-widest text-muted-foreground">
                · needs an account
              </span>
            </h2>
          )}
          <CreateConnector entities={entities ?? []} readOnly={isDemo} />
        </div>
      )}

      {!isDemo && listSection}

      <HowItWorks />
    </div>
  )
}
