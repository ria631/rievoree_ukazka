import { useState } from "react"
import { Link } from "@tanstack/react-router"
import { Cable, Plus, KeyRound, Lock, ArrowRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { SimpleSelect } from "@/components/ui/select"
import {
  useCreateConnector,
  webhookUrl,
  SAMPLE_SHEET_URL,
  type ConnectorKind,
} from "@/lib/data/useConnectors"
import { CopyRow, inputClass } from "./parts"

/** "Add a connector": a spreadsheet link (host-allowlisted) or a signed webhook, for one company. */
export function CreateConnector({
  entities,
  readOnly,
}: {
  entities: { id: string; name: string }[]
  readOnly: boolean
}) {
  const create = useCreateConnector()
  const [entityId, setEntityId] = useState("")
  const [kind, setKind] = useState<ConnectorKind>("url")
  const [name, setName] = useState("")
  const [url, setUrl] = useState("")
  const [created, setCreated] = useState<{ id: string; kind: ConnectorKind; secret: string | null } | null>(
    null,
  )

  const ready = !!entityId && !!name.trim() && (kind !== "url" || /^https:\/\/\S+$/.test(url.trim()))

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!ready || readOnly) return
    create.mutate(
      { entityId, kind, name: name.trim(), config: kind === "url" ? { url: url.trim() } : {} },
      {
        onSuccess: (r) => {
          setCreated({ id: r.id, kind: r.kind, secret: r.webhook_secret })
          setName("")
          setUrl("")
        },
      },
    )
  }

  function fillSample() {
    setKind("url")
    setUrl(SAMPLE_SHEET_URL)
    if (!name.trim()) setName("Facility costs — sample sheet")
    if (!entityId && entities.length === 1) setEntityId(entities[0].id)
  }

  return (
    <section
      data-tour="connectors-add"
      className="shadow-soft rounded-xl bg-card p-6 ring-1 ring-border md:p-7"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Cable className="size-4 text-accent" />
        <h2 className="font-mono text-xs tracking-widest text-muted-foreground uppercase">Add a connector</h2>
        {readOnly && (
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 font-mono text-[11.5px] tracking-wider text-muted-foreground uppercase ring-1 ring-border">
            <Lock className="size-3" /> shared demo · read-only
          </span>
        )}
      </div>

      <form onSubmit={submit} className="mt-5 grid gap-4 md:items-end @min-[600px]:grid-cols-4">
        <div className="space-y-1.5">
          <Label className="font-mono text-[11.5px] tracking-widest uppercase">Company</Label>
          <SimpleSelect
            size="default"
            className="w-full"
            aria-label="Company"
            placeholder="select…"
            value={entityId}
            onValueChange={setEntityId}
            options={entities.map((e) => ({ value: e.id, label: e.name }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="font-mono text-[11.5px] tracking-widest uppercase">Type</Label>
          <SimpleSelect
            size="default"
            className="w-full"
            aria-label="Connector type"
            value={kind}
            onValueChange={(v) => setKind(v as ConnectorKind)}
            options={[
              { value: "url", label: "Spreadsheet link" },
              { value: "webhook", label: "Signed webhook" },
            ]}
          />
        </div>
        <div className="space-y-1.5">
          <Label className="font-mono text-[11.5px] tracking-widest uppercase">Name</Label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Monthly costs sheet"
            className={cn(inputClass, "w-full")}
          />
        </div>
        {readOnly ? (
          <Link
            to="/register"
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-accent px-4 font-mono text-xs font-semibold text-accent-foreground transition hover:brightness-110"
          >
            Sign up to add yours <ArrowRight className="size-3.5" />
          </Link>
        ) : (
          <Button type="submit" className="font-mono" disabled={create.isPending || !ready}>
            <Plus className="size-4" /> {create.isPending ? "Adding…" : "Add"}
          </Button>
        )}

        {kind === "url" && (
          <div className="space-y-1.5 md:col-span-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Label className="font-mono text-[11.5px] tracking-widest uppercase">Link to the sheet</Label>
              <button
                type="button"
                onClick={fillSample}
                className="font-mono text-[11.5px] tracking-widest text-accent uppercase underline-offset-4 hover:underline"
              >
                Use the sample sheet
              </button>
            </div>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              inputMode="url"
              spellCheck={false}
              placeholder="https://docs.google.com/spreadsheets/d/…"
              className={cn(inputClass, "w-full")}
            />
            <p className="font-mono text-[12.5px] text-muted-foreground">
              A Google Sheet shared as “anyone with the link” or published to the web as CSV, or a CSV shared
              from Dropbox, OneDrive / SharePoint or a raw GitHub file.
            </p>
          </div>
        )}
      </form>

      {readOnly && (
        <p className="mt-4 text-sm text-muted-foreground">
          The shared demo can't add connectors — but you can press{" "}
          <span className="text-foreground">Sync now</span> on the shared spreadsheet above and watch the
          database fetch and read it live.
        </p>
      )}
      {create.isError && (
        <p role="alert" className="mt-3 font-mono text-xs text-destructive">
          {(create.error as Error).message}
        </p>
      )}

      {/* One-time secret reveal for a freshly created webhook connector. */}
      {created?.kind === "webhook" && created.secret && (
        <SecretReveal connectorId={created.id} secret={created.secret} onDone={() => setCreated(null)} />
      )}
      {created?.kind === "url" && (
        <p className="mt-4 rounded-xl bg-accent/[0.07] px-4 py-3 font-mono text-xs text-foreground ring-1 ring-accent/20">
          Link saved — press <span className="text-accent">Sync now</span> on it below for the first import.
          After that it re-syncs every hour.
        </p>
      )}
    </section>
  )
}

/** Shows a webhook secret exactly once (the server never returns it again). */
function SecretReveal({
  connectorId,
  secret,
  onDone,
}: {
  connectorId: string
  secret: string
  onDone: () => void
}) {
  const url = webhookUrl(connectorId)
  return (
    <div className="mt-4 rounded-xl border border-accent/30 bg-accent/[0.06] p-4">
      <p className="flex items-center gap-2 font-mono text-[11.5px] tracking-widest text-accent uppercase">
        <KeyRound className="size-3.5" /> Signing secret — shown only once
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        Store this now. Sign each request body with HMAC-SHA256 and send it as the{" "}
        <code className="rounded bg-secondary px-1">x-signature</code> header.
      </p>
      <CopyRow label="Secret" value={secret} mono />
      <CopyRow label="Endpoint" value={url} mono />
      <details className="mt-3">
        <summary className="cursor-pointer font-mono text-[11.5px] tracking-widest text-muted-foreground uppercase">
          Example (curl)
        </summary>
        <pre
          tabIndex={0}
          className="mt-2 overflow-x-auto rounded-lg bg-background p-3 font-mono text-[12.5px] leading-relaxed text-foreground/80"
        >
          {curlExample(url, secret)}
        </pre>
      </details>
      <Button
        size="xs"
        variant="ghost"
        className="mt-3 font-mono text-[11.5px] tracking-wider uppercase"
        onClick={onDone}
      >
        Done
      </Button>
    </div>
  )
}

function curlExample(url: string, secret: string): string {
  return [
    `BODY='account_code,txn_date,debit,credit,currency`,
    `4000,2026-06-20,0,13000,EUR'`,
    `SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "${secret}" | awk '{print $2}')`,
    `curl -X POST "${url}" \\`,
    `  -H "content-type: text/csv" \\`,
    `  -H "x-signature: sha256=$SIG" \\`,
    `  --data-binary "$BODY"`,
  ].join("\n")
}
