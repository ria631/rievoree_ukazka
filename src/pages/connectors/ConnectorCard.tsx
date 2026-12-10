import { useState } from "react"
import {
  FileSpreadsheet,
  Webhook,
  RefreshCw,
  Play,
  Pause,
  Trash2,
  Pencil,
  Check,
  X,
  KeyRound,
  Link2,
  ExternalLink,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  useRenameConnector,
  useDeleteConnector,
  useSetConnectorStatus,
  useRotateSecret,
  useSheetSync,
  webhookUrl,
  type Connector,
  type ConnectorKind,
} from "@/lib/data/useConnectors"
import { CopyRow, inputClass } from "./parts"
import { SyncResult } from "./SyncResult"

const STATUS_TONE: Record<string, string> = {
  active: "bg-signal text-signal-foreground",
  pending_auth: "bg-cold/15 text-cold ring-1 ring-cold/30",
  paused: "bg-secondary text-muted-foreground ring-1 ring-border",
  error: "bg-destructive text-destructive-foreground",
}
const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  pending_auth: "Needs connect",
  paused: "Paused",
  error: "Error",
}
const KIND_LABEL: Record<ConnectorKind, string> = {
  url: "Spreadsheet link",
  webhook: "Signed webhook",
  gdrive: "Google Drive (retired)",
}

/** One connector: status, last sync, Sync now for a link, the URL and secret rotation for a webhook, rename, pause and delete. */
export function ConnectorCard({
  connector: c,
  entityName,
  readOnly,
  showcase,
}: {
  connector: Connector
  entityName?: string
  readOnly: boolean
  showcase: boolean
}) {
  const rename = useRenameConnector()
  const remove = useDeleteConnector()
  const setStatus = useSetConnectorStatus()
  const rotate = useRotateSecret()
  const sync = useSheetSync()

  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState(c.name)
  const [confirmDel, setConfirmDel] = useState(false)
  const [rotated, setRotated] = useState<string | null>(null)
  const [showWebhook, setShowWebhook] = useState(false)

  const Icon = c.kind === "webhook" ? Webhook : FileSpreadsheet
  const isUrl = c.kind === "url"
  const retired = c.kind === "gdrive"
  const link = typeof c.config?.url === "string" ? c.config.url : null
  const writable = !readOnly

  return (
    <div
      data-tour={showcase ? "connectors-showcase" : undefined}
      className="shadow-soft min-w-0 rounded-[1.25rem] bg-card p-5 ring-1 ring-border"
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-foreground ring-1 ring-border">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className={cn(inputClass, "flex-1")}
              />
              <button
                onClick={() => {
                  if (editName.trim()) rename.mutate({ id: c.id, name: editName.trim() })
                  setEditing(false)
                }}
                aria-label="Save"
                className="rounded-md p-1.5 text-accent hover:bg-accent/10"
              >
                <Check className="size-4" />
              </button>
              <button
                onClick={() => setEditing(false)}
                aria-label="Cancel"
                className="rounded-md p-1.5 text-muted-foreground hover:bg-foreground/[0.05]"
              >
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="truncate font-semibold">{c.name}</span>
              {writable && !retired && (
                <button
                  onClick={() => {
                    setEditName(c.name)
                    setEditing(true)
                  }}
                  aria-label="Rename"
                  className="rounded-md p-1 text-muted-foreground transition hover:bg-foreground/[0.05] hover:text-foreground"
                >
                  <Pencil className="size-3.5" />
                </button>
              )}
            </div>
          )}
          <p className="mt-0.5 font-mono text-[12.5px] text-muted-foreground">
            {KIND_LABEL[c.kind] ?? c.kind} · {entityName ?? c.entity_id.slice(0, 8)}
            {isUrl && c.status === "active" && !showcase && <> · syncs hourly</>}
            {c.last_sync_at && <> · last sync {new Date(c.last_sync_at).toLocaleString()}</>}
          </p>
        </div>
        <Badge
          className={cn(
            "rounded-full font-mono text-[11.5px] tracking-wider uppercase",
            STATUS_TONE[c.status],
          )}
        >
          {STATUS_LABEL[c.status] ?? c.status}
        </Badge>
      </div>

      {isUrl && link && (
        <div className="mt-3 flex min-w-0 items-center gap-2 rounded-lg bg-background/50 px-3 py-2 ring-1 ring-border">
          <Link2 className="size-3.5 shrink-0 text-muted-foreground" />
          <a
            href={link}
            target="_blank"
            rel="noreferrer noopener"
            className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-foreground/80 hover:text-accent"
          >
            {link}
          </a>
          <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
        </div>
      )}

      {c.last_error && (
        <p className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 font-mono text-[12.5px] text-destructive">
          {c.last_error}
        </p>
      )}

      {/* Actions */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {isUrl && c.status === "active" && (
          <Button
            size="sm"
            className="h-9 px-4 text-[14px] font-semibold"
            disabled={sync.isPending}
            data-tour={showcase ? "connectors-sync" : undefined}
            onClick={() => sync.mutate(c.id)}
          >
            <RefreshCw className={cn("size-3.5", sync.isPending && "animate-spin")} />{" "}
            {sync.isPending ? "Fetching…" : "Sync now"}
          </Button>
        )}
        {c.kind === "webhook" && (
          <Button
            size="xs"
            variant="secondary"
            className="font-mono text-[11.5px]"
            onClick={() => setShowWebhook((v) => !v)}
          >
            <Link2 className="size-3.5" /> {showWebhook ? "Hide endpoint" : "Show endpoint"}
          </Button>
        )}
        {writable && !retired && (c.status === "active" || c.status === "paused" || c.status === "error") && (
          <Button
            size="xs"
            variant="ghost"
            className="font-mono text-[11.5px]"
            disabled={setStatus.isPending}
            onClick={() =>
              setStatus.mutate({ id: c.id, status: c.status === "active" ? "paused" : "active" })
            }
          >
            {c.status === "active" ? (
              <>
                <Pause className="size-3.5" /> Pause
              </>
            ) : (
              <>
                <Play className="size-3.5" /> Resume
              </>
            )}
          </Button>
        )}
        {writable && c.kind === "webhook" && (
          <Button
            size="xs"
            variant="ghost"
            className="font-mono text-[11.5px]"
            disabled={rotate.isPending}
            onClick={() => rotate.mutate(c.id, { onSuccess: (s) => setRotated(s) })}
          >
            <KeyRound className="size-3.5" /> Rotate secret
          </Button>
        )}
        {writable &&
          (confirmDel ? (
            <button
              onClick={() => {
                remove.mutate(c.id)
                setConfirmDel(false)
              }}
              title="Data already loaded into the reports stays; only the connector goes."
              className="ml-auto rounded-md bg-destructive/15 px-2.5 py-1.5 font-mono text-[11.5px] tracking-wider text-destructive uppercase"
            >
              Delete — loaded data stays
            </button>
          ) : (
            <button
              onClick={() => setConfirmDel(true)}
              aria-label="Delete connector"
              className="ml-auto rounded-md p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </button>
          ))}
      </div>

      {isUrl && (sync.isPending || sync.data || sync.isError) && (
        <SyncResult
          pending={sync.isPending}
          result={sync.data ?? null}
          error={sync.isError ? (sync.error as Error).message : null}
        />
      )}

      {showWebhook && c.kind === "webhook" && (
        <div className="mt-3 rounded-xl border border-border bg-background/40 p-4">
          <CopyRow label="Endpoint" value={webhookUrl(c.id)} mono />
          <p className="mt-2 font-mono text-[12.5px] text-muted-foreground">
            POST a CSV (or JSON rows) signed with HMAC-SHA256 in the header{" "}
            <code className="rounded bg-secondary px-1">x-signature: sha256=…</code>. The signing secret is
            shown only when created or rotated.
          </p>
        </div>
      )}
      {rotated && (
        <div className="mt-3 rounded-xl border border-accent/30 bg-accent/[0.06] p-4">
          <p className="flex items-center gap-2 font-mono text-[11.5px] tracking-widest text-accent uppercase">
            <KeyRound className="size-3.5" /> New secret — shown only once
          </p>
          <CopyRow label="Secret" value={rotated} mono />
          <Button
            size="xs"
            variant="ghost"
            className="mt-2 font-mono text-[11.5px]"
            onClick={() => setRotated(null)}
          >
            Done
          </Button>
        </div>
      )}
    </div>
  )
}
