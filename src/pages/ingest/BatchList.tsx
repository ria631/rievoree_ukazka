import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { useDemoGuard } from "@/lib/demoReadOnly"
import { useBatches, useApproveBatch, useRejectBatch, type Batch } from "@/lib/data/useBatches"
import { LoadingNote, ErrorNote, EmptyNote } from "@/components/StateNote"
import { BatchDetail } from "@/components/BatchDetail"

// Status → badge tone, across the cold palette (teal = done, periwinkle = in
// review, destructive = failed, muted = in-flight).
function statusTone(status: string): string {
  if (status === "loaded") return "bg-signal text-signal-foreground"
  if (status === "awaiting_review") return "bg-cold/15 text-cold ring-1 ring-cold/30"
  if (status === "failed") return "bg-destructive text-destructive-foreground"
  if (status === "rejected")
    return "bg-secondary text-muted-foreground line-through decoration-1 ring-1 ring-border"
  return "bg-secondary text-muted-foreground ring-1 ring-border" // in-flight
}

// Plain-language status for non-technical users (the raw enum stays in the X-ray).
function statusLabel(status: string): string {
  switch (status) {
    case "loaded":
      return "Done"
    case "awaiting_review":
      return "Needs review"
    case "rejected":
      return "Rejected"
    case "failed":
      return "Failed"
    case "received":
    case "queued":
      return "Waiting"
    default:
      return "Processing" // validating / transforming / loading
  }
}

function summarizeStats(stats: Record<string, unknown>): string {
  if (!stats || typeof stats !== "object") return "—"
  const parts: string[] = []
  if (typeof stats.rows_total === "number") parts.push(`${stats.rows_total} rows`)
  if (typeof stats.flagged_accounts === "number" && stats.flagged_accounts > 0)
    parts.push(`${stats.flagged_accounts} flagged`)
  if (typeof stats.rows_loaded === "number") parts.push(`${stats.rows_loaded} loaded`)
  if (typeof stats.rows_superseded === "number" && stats.rows_superseded > 0)
    parts.push(`${stats.rows_superseded} replaced`)
  return parts.length ? parts.join(" · ") : "—"
}

/** A manual upload whose rows never arrived (tab closed mid-upload, network). */
function isStalled(b: Batch): boolean {
  return (
    b.source === "manual" &&
    (b.status === "queued" || b.status === "received") &&
    Date.now() - new Date(b.created_at).getTime() > 5 * 60_000
  )
}

/**
 * "Your uploads": every batch the reader may see (RLS), live. A click opens
 * the review (BatchDetail) with Approve and Reject; a manual upload that never
 * finished can be removed so the same file can go in again.
 */
export function BatchList({ names, canManage }: { names: Map<string, string>; canManage: boolean }) {
  const batches = useBatches()
  const approve = useApproveBatch()
  const reject = useRejectBatch()
  const { guard } = useDemoGuard()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const list = batches.data ?? []
  const selected = list.find((b) => b.id === selectedId) ?? null

  return (
    <section data-tour="ingest-batches" className="mt-12">
      <h2
        data-live={`${list.length} batches · ${list.filter((b) => b.status === "awaiting_review").length} waiting for review · ${list.filter((b) => b.status === "loaded").length} loaded`}
        className="mb-1 font-display text-2xl font-extrabold text-foreground uppercase"
      >
        Your uploads{" "}
        <span className="align-middle font-mono text-xs font-normal tracking-widest text-accent">· live</span>
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Click a row to see what was checked. <b className="text-foreground">Needs review</b> waits for you —
        open it, then approve or reject.
      </p>
      {batches.isLoading ? (
        <LoadingNote label="loading batches…" />
      ) : batches.error ? (
        <ErrorNote message={batches.error.message} />
      ) : list.length === 0 ? (
        <EmptyNote
          title="No uploads yet"
          hint={
            canManage
              ? "Your first upload will appear here."
              : "Your role doesn't manage ingest batches (RLS hides them)."
          }
        />
      ) : (
        <div
          data-tour="batches-table"
          className="shadow-soft overflow-hidden rounded-xl bg-card ring-1 ring-border"
        >
          <Table className="min-w-[640px]">
            <TableHeader className="bg-secondary/50">
              <TableRow>
                <TableHead className="font-mono text-[11.5px] tracking-wider uppercase">File</TableHead>
                <TableHead className="font-mono text-[11.5px] tracking-wider uppercase">Company</TableHead>
                <TableHead className="font-mono text-[11.5px] tracking-wider uppercase">Month</TableHead>
                <TableHead className="font-mono text-[11.5px] tracking-wider uppercase">Status</TableHead>
                <TableHead className="font-mono text-[11.5px] tracking-wider uppercase">Result</TableHead>
                <TableHead className="text-right font-mono text-[11.5px] tracking-wider uppercase">
                  Action
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((b) => (
                <TableRow
                  key={b.id}
                  data-tour={b.status === "awaiting_review" ? "batch-review-row" : undefined}
                  className={cn(
                    "cursor-pointer transition-colors hover:bg-foreground/[0.03]",
                    selectedId === b.id && "bg-foreground/[0.04]",
                  )}
                  onClick={() => setSelectedId((cur) => (cur === b.id ? null : b.id))}
                >
                  <TableCell className="max-w-40 truncate font-mono text-xs underline-offset-4 hover:underline">
                    {b.file_name}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {names.get(b.entity_id) ?? b.entity_id.slice(0, 8)}
                  </TableCell>
                  <TableCell className="font-mono text-xs tabular-nums">{b.period.slice(0, 7)}</TableCell>
                  <TableCell>
                    <Badge
                      className={cn(
                        "rounded-full font-mono text-[11.5px] tracking-wider uppercase",
                        statusTone(b.status),
                      )}
                      title={b.status}
                    >
                      {statusLabel(b.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-[12.5px] text-muted-foreground">
                    {isStalled(b) ? "Upload didn't finish" : summarizeStats(b.stats)}
                  </TableCell>
                  <TableCell className="text-right">
                    {b.status === "awaiting_review" && canManage && (
                      <Button
                        size="xs"
                        className="font-mono text-[12px] max-sm:h-10 max-sm:px-3"
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedId(b.id)
                        }}
                      >
                        Review
                      </Button>
                    )}
                    {isStalled(b) && canManage && (
                      <Button
                        size="xs"
                        variant="outline"
                        className="font-mono text-[12px] max-sm:h-10 max-sm:px-3"
                        disabled={reject.isPending}
                        title="Withdraw this upload so the same file can be uploaded again"
                        onClick={(e) => {
                          e.stopPropagation()
                          guard(() => reject.mutate(b.id))()
                        }}
                      >
                        Remove
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {approve.error && (
        <p role="alert" className="mt-3 font-mono text-xs text-destructive">
          Approve failed: {approve.error.message}
        </p>
      )}

      {/* Click a batch to see why each row will / won't load + the balance check. */}
      {selected && (
        <BatchDetail
          batchId={selected.id}
          entityId={selected.entity_id}
          fileName={selected.file_name}
          period={selected.period}
          status={selected.status}
          canApprove={canManage}
          approving={approve.isPending}
          onApprove={guard((replaces: string | null) => approve.mutate({ batchId: selected.id, replaces }))}
          onReject={guard(() => reject.mutate(selected.id, { onSuccess: () => setSelectedId(null) }))}
          rejecting={reject.isPending}
          onClose={() => setSelectedId(null)}
        />
      )}
    </section>
  )
}
