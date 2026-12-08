import { useId, useState } from "react"
import { useCoarsePointer } from "@/lib/useMedia"
import { PageIntro } from "@/components/report/Kit"
import { Check, Download, UploadCloud } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { SimpleSelect } from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { useAuth } from "@/lib/auth/useAuth"
import { OwnWorkspacePrompt, useLeaveDemo } from "@/components/OwnWorkspacePrompt"
import { useDemoGuard } from "@/lib/demoReadOnly"
import { isDemoEmail } from "@/lib/auth/demo"
import { useEntities } from "@/lib/data/useEntities"
import { useBatches, useUploadBatch, useApproveBatch, useRejectBatch, type Batch, type UploadResult } from "@/lib/data/useBatches"
import { useEntityRuleset, useSaveRuleset, DEFAULT_RULES } from "@/lib/data/useRuleset"
import { useEntityAccounts, useUpsertAccounts, type Account } from "@/lib/data/useAccounts"
import { readFileGrid, gridToRows, isExcelFile, isReadableFile, type StagingRow, type AmountMode } from "@/lib/data/parseCsv"
import { LoadingNote, ErrorNote, EmptyNote } from "@/components/StateNote"
import { IngestRules } from "@/components/IngestRules"
import { IngestMapping } from "@/components/IngestMapping"
import { BatchDetail } from "@/components/BatchDetail"
import { ClassifyAccounts } from "@/components/ClassifyAccounts"
import { ChartEditor } from "@/components/ChartEditor"

function canManage(role: string | null) {
  return role === "manager" || role === "admin" || role === "super_admin"
}

// Status → badge tone, across the cold palette (teal = done, periwinkle = in
// review, destructive = failed, muted = in-flight). Logic/semantics unchanged.
function statusTone(status: string): string {
  if (status === "loaded") return "bg-signal text-signal-foreground"
  if (status === "awaiting_review") return "bg-cold/15 text-cold ring-1 ring-cold/30"
  if (status === "failed") return "bg-destructive text-destructive-foreground"
  if (status === "rejected") return "bg-secondary text-muted-foreground line-through decoration-1 ring-1 ring-border"
  return "bg-secondary text-muted-foreground ring-1 ring-border" // in-flight
}

// Plain-language status for non-technical users (the raw enum stays in the X-ray).
function statusLabel(status: string): string {
  switch (status) {
    case "loaded": return "Done"
    case "awaiting_review": return "Needs review"
    case "rejected": return "Rejected"
    case "failed": return "Failed"
    case "received":
    case "queued": return "Waiting"
    default: return "Processing" // validating / transforming / loading
  }
}

export function Ingest() {
  const { role, isDemo: demoFlag, user } = useAuth()
  const isDemo = demoFlag || isDemoEmail(user?.email)
  const { data: entities } = useEntities()
  const batches = useBatches()
  const upload = useUploadBatch()
  const approve = useApproveBatch()
  const reject = useRejectBatch()

  const [entityId, setEntityId] = useState("")
  const [period, setPeriod] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [mapping, setMapping] = useState<Record<string, string[]> | null>(null)
  const [amountMode, setAmountMode] = useState<AmountMode | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [pending, setPending] = useState<{ rows: StagingRow[]; codes: string[]; period: string } | null>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  const [demoPreview, setDemoPreview] = useState<DemoPreviewData | null>(null)
  const { guard } = useDemoGuard()

  const eff = useEntityRuleset(entityId || undefined)
  const saveRules = useSaveRuleset(entityId || undefined)
  const saveAuto = useSaveRuleset(entityId || undefined)
  const accounts = useEntityAccounts(entityId || undefined)
  const upsertAccounts = useUpsertAccounts(entityId || undefined)

  const names = new Map((entities ?? []).map((e) => [e.id, e.name]))
  const selected = (batches.data ?? []).find((b) => b.id === selectedId) ?? null

  function doUpload(rows: StagingRow[] | null, p: string) {
    if (!file) return
    upload.mutate(
      { entityId, period: `${p}-01`, file, rows },
      { onSuccess: (data) => { if ((data as { status?: string })?.status === "created") { setFile(null); setMapping(null); setAmountMode(null) } } },
    )
    setPending(null)
  }

  // The period the data actually belongs to — the most common month in its dates.
  function dominantPeriod(rows: StagingRow[]): string | null {
    const counts = new Map<string, number>()
    for (const r of rows) if (r.txn_date) { const m = r.txn_date.slice(0, 7); counts.set(m, (counts.get(m) ?? 0) + 1) }
    let best: string | null = null, bestN = 0
    for (const [m, n] of counts) if (n > bestN) { best = m; bestN = n }
    return best
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setMapError(null)
    setDemoPreview(null)
    if (!file || !entityId || !period) return

    // Effective aliases = the entity ruleset's, plus any manual mapping the user set.
    const rules = eff.data?.rules ?? DEFAULT_RULES
    const aliases = { ...rules.header_aliases, ...(mapping ?? {}) }

    // Persist the mapping onto the entity's ruleset (record of how it was read);
    // abort the upload if that publish fails. The demo saves nothing.
    if (mapping && eff.data && !isDemo) {
      try {
        await saveRules.mutateAsync({
          ...eff.data.rules,
          header_aliases: aliases,
          amount_mode: amountMode ?? eff.data.rules.amount_mode,
        })
      } catch { return }
    }

    // CSV or Excel, read in the browser → typed rows for process_uploaded_rows.
    // Excel date cells arrive as YYYY-MM-DD, whatever date styles the company uses.
    if (!isReadableFile(file.name)) { setMapError("Upload a CSV or an Excel .xlsx file."); return }
    let grid: string[][]
    try {
      grid = await readFileGrid(file)
    } catch (err) {
      setMapError(err instanceof Error ? err.message : "The file could not be read."); return
    }
    const formats = isExcelFile(file.name) && !rules.date_formats.includes("YYYY-MM-DD")
      ? ["YYYY-MM-DD", ...rules.date_formats] : rules.date_formats
    const rows = gridToRows(grid, aliases, formats, amountMode ?? rules.amount_mode).rows
    if (rows.length === 0) { setMapError("No rows found under the header line."); return }

    // Required columns must be mappable, else every row errors. Force mapping first.
    if (rows.length && rows.every((r) => !r.account_code)) {
      setMapError("Couldn't find the Account code column — map it below, then upload again."); return
    }
    if (rows.length && rows.every((r) => !r.txn_date)) {
      setMapError("Couldn't read the Date column — map it (or check the date format) below, then upload again."); return
    }

    // Period is taken from the file's own dates (authoritative) so it can't
    // mismatch what you picked; reflect it in the selector.
    const filePeriod = dominantPeriod(rows) ?? period
    if (filePeriod !== period) setPeriod(filePeriod)

    // Any account codes not yet in the chart? Classify them first, then upload.
    const have = new Set((accounts.data ?? []).map((a) => a.code))
    const unknown = [...new Set(rows.map((r) => r.account_code).filter((c): c is string => !!c && !have.has(c)))]

    // The demo stops here: the file was read in the browser, nothing is sent.
    if (isDemo) { setDemoPreview({ rows, period: filePeriod, unknown: unknown.length }); return }

    if (unknown.length) { setPending({ rows, codes: unknown, period: filePeriod }); return }

    doUpload(rows, filePeriod)
  }

  async function confirmClassify(newAccounts: Account[]) {
    if (!pending) return
    try {
      await upsertAccounts.mutateAsync(newAccounts)
    } catch { return } // error surfaced via upsertAccounts.isError below
    doUpload(pending.rows, pending.period)
  }

  return (
    <div className="relative">
      <PageIntro eyebrow="Ingest" title="Upload data"
        guide={[
          ["see", <><b>Your uploads</b> (below) show <b>Done</b>, <b>Needs review</b> or <b>Failed</b> — click one to see what was checked.</>],
          ["try", <>No file at hand? Use <b>Download a sample file</b> in step 2.</>],
        ]}>
        Upload a company's monthly bookkeeping file in three steps. Every row is checked, anything unusual
        waits for your approval, and then the reports update.
      </PageIntro>

      {isDemo && (
        <OwnWorkspacePrompt compact
          title="This is a demo — files never leave your browser"
          body="Try the form with the sample file: it is read and checked here, and nothing is sent or saved. To upload for real, create an account. Your data then stays in your own private workspace, visible only to people you invite." />
      )}

      {/* Upload — only managers/admins may submit (submit_batch enforces it too).
          In the shared demo the form stays (the guided tour walks through it)
          and ends in a preview; the database would refuse the write anyway. */}
      {!canManage(role) ? (
        <div className="rounded-2xl bg-card px-6 py-6 font-mono text-xs leading-relaxed text-muted-foreground shadow-soft ring-1 ring-border">
          Your role is read-only — uploading and approving batches is for managers
          and admins. The server enforces this regardless of the UI.
        </div>
      ) : (
      <form onSubmit={submit} data-tour="ingest-upload" className="rounded-2xl bg-card p-5 shadow-soft ring-1 ring-border sm:p-7">
        <ol className="grid gap-7">
          <Step n={1} title="Pick the company and the month" done={!!entityId && !!period}>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
              <SimpleSelect
                size="default"
                className="w-full"
                aria-label="Company"
                placeholder="Choose a company…"
                value={entityId}
                onValueChange={setEntityId}
                options={(entities ?? []).map((e) => ({ value: e.id, label: e.name }))}
              />
              <MonthPicker value={period} onChange={setPeriod} />
            </div>
            {/* The company's auto-approval switch, right where files go in (also under Advanced settings). */}
            {entityId && eff.data && (
              <AutoApproveSwitch
                on={!!eff.data.rules.auto_approve}
                busy={saveAuto.isPending}
                error={saveAuto.isError ? (saveAuto.error as Error).message : null}
                onToggle={guard((next: boolean) => { if (eff.data) saveAuto.mutate({ ...eff.data.rules, auto_approve: next }) })}
              />
            )}
          </Step>

          <Step n={2} title="Choose your file" done={!!file}>
            <FilePicker file={file} accept=".csv,.tsv,.txt,.xlsx,text/csv" onPick={setFile}
              hint="CSV or Excel (.xlsx) — the first sheet is read" />
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
              <button type="button" onClick={downloadTemplate}
                className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-accent underline-offset-4 hover:underline">
                <Download className="size-4" /> Download a sample file
              </button>
              <UploadGuide />
            </div>
            {/* Column check (CSV): one line when every column is recognised; the full mapping only when needed. */}
            <IngestMapping file={file} rules={eff.data?.rules} onChange={setMapping} onAmountMode={setAmountMode} />
          </Step>

          <Step n={3} title="Upload and check" done={upload.data?.status === "created"}>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <Button type="submit" size="lg" className="h-12 px-7 text-[15px] font-semibold"
                disabled={!(!!entityId && !!period && !!file) || upload.isPending || saveRules.isPending}>
                <UploadCloud className="size-5" />
                {upload.isPending || saveRules.isPending ? "Uploading…" : "Upload"}
              </Button>
              <p className="text-sm text-muted-foreground">
                {!entityId ? "First choose a company in step 1."
                  : !period ? "Choose the month in step 1."
                  : !file ? "Choose a file in step 2."
                  : eff.data?.rules.auto_approve
                    ? "Every row is checked. Clean files go straight into the reports; anything unusual waits for you below."
                    : "Every row is checked. Anything unusual waits for your approval below."}
              </p>
            </div>
            {mapError && <p role="alert" className="mt-3 text-sm text-destructive">{mapError}</p>}
            {saveRules.isError && (
              <p role="alert" className="mt-3 text-sm text-destructive">Could not save the column choice: {(saveRules.error as Error).message}</p>
            )}
            {upload.error && <p role="alert" className="mt-3 text-sm text-destructive">{upload.error.message}</p>}
            {demoPreview && <DemoPreview data={demoPreview} />}
            {upload.data && (
              <p className="mt-3 text-sm font-semibold text-accent">
                {upload.data.status === "duplicate"
                  ? duplicateMessage(upload.data.existing)
                  : "Uploaded. It's being checked now — see it in “Your uploads” below."}
              </p>
            )}
          </Step>
        </ol>
      </form>
      )}

      {/* New account codes in the file → classify them, then the upload continues. */}
      {pending && (
        <>
          <ClassifyAccounts
            codes={pending.codes}
            busy={upsertAccounts.isPending || upload.isPending}
            onConfirm={confirmClassify}
            onCancel={() => setPending(null)}
          />
          {upsertAccounts.isError && (
            <p role="alert" className="mt-2 font-mono text-xs text-destructive">
              {(upsertAccounts.error as Error).message}
            </p>
          )}
        </>
      )}

      {/* Batches */}
      <section data-tour="ingest-batches" className="mt-12">
        <h2 data-live={`${batches.data?.length ?? 0} batches · ${(batches.data ?? []).filter((b) => b.status === "awaiting_review").length} waiting for review · ${(batches.data ?? []).filter((b) => b.status === "loaded").length} loaded`}
          className="mb-1 font-display text-2xl font-extrabold uppercase text-foreground">
          Your uploads <span className="align-middle font-mono text-xs font-normal tracking-widest text-accent">· live</span>
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Click a row to see what was checked. <b className="text-foreground">Needs review</b> waits for you — open it, then approve or reject.
        </p>
        {batches.isLoading ? (
          <LoadingNote label="loading batches…" />
        ) : batches.error ? (
          <ErrorNote message={batches.error.message} />
        ) : (batches.data?.length ?? 0) === 0 ? (
          <EmptyNote
            title="No uploads yet"
            hint={
              canManage(role)
                ? "Your first upload will appear here."
                : "Your role doesn't manage ingest batches (RLS hides them)."
            }
          />
        ) : (
          <div data-tour="batches-table" className="overflow-hidden rounded-xl bg-card shadow-soft ring-1 ring-border">
            <Table className="min-w-[640px]">
              <TableHeader className="bg-secondary/50">
                <TableRow>
                  <TableHead className="font-mono text-[11.5px] uppercase tracking-wider">File</TableHead>
                  <TableHead className="font-mono text-[11.5px] uppercase tracking-wider">Company</TableHead>
                  <TableHead className="font-mono text-[11.5px] uppercase tracking-wider">Month</TableHead>
                  <TableHead className="font-mono text-[11.5px] uppercase tracking-wider">Status</TableHead>
                  <TableHead className="font-mono text-[11.5px] uppercase tracking-wider">Result</TableHead>
                  <TableHead className="text-right font-mono text-[11.5px] uppercase tracking-wider">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {batches.data!.map((b) => (
                  <TableRow key={b.id} data-tour={b.status === "awaiting_review" ? "batch-review-row" : undefined} className={cn("cursor-pointer transition-colors hover:bg-foreground/[0.03]", selectedId === b.id && "bg-foreground/[0.04]")} onClick={() => setSelectedId((cur) => (cur === b.id ? null : b.id))}>
                    <TableCell className="max-w-40 truncate font-mono text-xs underline-offset-4 hover:underline">{b.file_name}</TableCell>
                    <TableCell className="font-mono text-xs">{names.get(b.entity_id) ?? b.entity_id.slice(0, 8)}</TableCell>
                    <TableCell className="font-mono text-xs tabular-nums">{b.period.slice(0, 7)}</TableCell>
                    <TableCell>
                      <Badge className={cn("rounded-full font-mono text-[11.5px] uppercase tracking-wider", statusTone(b.status))} title={b.status}>
                        {statusLabel(b.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-[12.5px] text-muted-foreground">
                      {isStalled(b) ? "Upload didn't finish" : summarizeStats(b.stats)}
                    </TableCell>
                    <TableCell className="text-right">
                      {b.status === "awaiting_review" && canManage(role) && (
                        <Button
                          size="xs"
                          className="font-mono text-[12px] max-sm:h-10 max-sm:px-3"
                          onClick={(e) => { e.stopPropagation(); setSelectedId(b.id) }}
                        >
                          Review
                        </Button>
                      )}
                      {isStalled(b) && canManage(role) && (
                        <Button
                          size="xs"
                          variant="outline"
                          className="font-mono text-[12px] max-sm:h-10 max-sm:px-3"
                          disabled={reject.isPending}
                          title="Withdraw this upload so the same file can be uploaded again"
                          onClick={(e) => { e.stopPropagation(); guard(() => reject.mutate(b.id))() }}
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
            canApprove={canManage(role)}
            approving={approve.isPending}
            onApprove={guard((replaces: string | null) => approve.mutate({ batchId: selected.id, replaces }))}
            onReject={guard(() => reject.mutate(selected.id, { onSuccess: () => setSelectedId(null) }))}
            rejecting={reject.isPending}
            onClose={() => setSelectedId(null)}
          />
        )}
      </section>

      {/* Advanced: how strict the checks are + the chart of accounts — folded away. */}
      {canManage(role) && !entityId && (
        <p className="mt-12 rounded-2xl bg-card/50 px-5 py-4 text-sm text-muted-foreground ring-1 ring-border">
          <b className="text-foreground">Advanced settings</b> — automatic approval, how strict the checks are and the
          company's accounts — appear here once you pick a company in step 1.
        </p>
      )}
      {canManage(role) && entityId && (
        <details className="group mt-12 rounded-2xl bg-card/50 ring-1 ring-border open:bg-card/70">
          <summary className="cursor-pointer select-none list-none px-5 py-4 text-sm font-semibold text-foreground">
            <span className="mr-2 inline-block transition group-open:rotate-90">›</span>
            Advanced settings for {names.get(entityId) ?? "this company"}
            <span className="ml-2 font-normal text-muted-foreground">— how strict the checks are, and the chart of accounts</span>
          </summary>
          <div className="px-5 pb-5">
            <IngestRules entityId={entityId} entityName={names.get(entityId)} />
            <ChartEditor entityId={entityId} entityName={names.get(entityId)} />
          </div>
        </details>
      )}
    </div>
  )
}

const TEMPLATE_CSV =
  "account_code,txn_date,debit,credit,currency,description\n" +
  "4000,2026-10-01,0,13000,EUR,Rent 10/2026 unit 3.01\n" +
  "1100,2026-10-01,13000,0,EUR,Invoice SI-2026-0123\n" +
  "5000,2026-10-12,1350,0,EUR,Electricity common areas\n" +
  "2000,2026-10-12,0,1350,EUR,Invoice PI-2026-0456\n"

const GUIDE_COLS: { col: string; desc: string }[] = [
  { col: "account_code", desc: "Account number from your chart (e.g. 4000 rental income, 5000 utilities)." },
  { col: "txn_date", desc: "Date of the entry — YYYY-MM-DD (e.g. 2026-10-12)." },
  { col: "debit / credit", desc: "The amount on ONE side; the other column is 0." },
  { col: "currency", desc: "3-letter code, e.g. EUR." },
  { col: "description", desc: "Optional note (e.g. \"Rent 10/2026 unit 3.01\")." },
]

/** "What to upload" — a plain explanation of the expected file + a template. */
/** The sample file — one click, no reading needed. */
function downloadTemplate() {
  const blob = new Blob([TEMPLATE_CSV], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = "sample-upload.csv"
  a.click()
  URL.revokeObjectURL(url)
}

/** "What should the file look like?" — folded; the columns and an example. */
function UploadGuide() {
  return (
    <details data-tour="ingest-guide" className="group w-full">
      <summary data-tour="ingest-guide-toggle" className="inline-flex cursor-pointer select-none list-none items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <span className="inline-block transition group-open:rotate-90">›</span> What should the file look like?
      </summary>
      <div className="mt-3 grid gap-4 rounded-xl border border-border bg-background/40 p-4 @min-[700px]:grid-cols-[1.2fr_1fr]">
        <ul className="space-y-1.5">
          {GUIDE_COLS.map((c) => (
            <li key={c.col} className="text-sm leading-relaxed">
              <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">{c.col}</code>
              <span className="ml-2 text-muted-foreground">{c.desc}</span>
            </li>
          ))}
          <li className="pt-1 text-sm text-muted-foreground">Different column names are fine — you can match them after choosing the file.</li>
        </ul>
        <pre className="overflow-x-auto rounded-lg bg-background p-3 font-mono text-[12.5px] leading-relaxed text-foreground/80">{TEMPLATE_CSV}</pre>
      </div>
    </details>
  )
}

/** One numbered step of the upload form: the number and the title on one line, the content under the title. */
function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <li>
      <div className="flex items-center gap-4">
        <span className={cn("grid size-9 flex-none place-items-center rounded-full text-[15px] font-bold ring-1",
          done ? "bg-accent text-accent-foreground ring-accent" : "bg-secondary text-foreground ring-border")}>
          {done ? <Check className="size-4" strokeWidth={3} /> : n}
        </span>
        <h3 className="text-lg font-semibold leading-tight text-foreground">{title}</h3>
      </div>
      <div className="mt-3 min-w-0 sm:pl-[52px]">{children}</div>
    </li>
  )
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
  return b.source === "manual"
    && (b.status === "queued" || b.status === "received")
    && Date.now() - new Date(b.created_at).getTime() > 5 * 60_000
}

function duplicateMessage(existing: UploadResult["existing"]): string {
  if (!existing) return "This file was already uploaded before — nothing new to import."
  const when = new Date(existing.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
  const where = existing.status === "awaiting_review"
    ? "it is waiting for your review below"
    : existing.status === "loaded"
      ? "it is already in the reports"
      : "it is still being checked below"
  return `This file was already uploaded on ${when} as ${existing.file_name}, and ${where}. Nothing new to import.`
}

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** A custom YYYY-MM picker (two styled selects) — replaces the native month input.
 *  Emits "YYYY-MM"; the form appends "-01" before submitting. */
function MonthPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const thisYear = new Date().getFullYear()
  const years = [thisYear - 2, thisYear - 1, thisYear, thisYear + 1]
  const [y, m] = value ? value.split("-") : ["", ""]
  return (
    <div className="grid grid-cols-2 gap-2">
      <SimpleSelect
        size="default"
        className="w-full"
        aria-label="Year"
        placeholder="Year"
        value={y}
        onValueChange={(ny) => onChange(`${ny}-${m || "01"}`)}
        options={years.map((yr) => ({ value: String(yr), label: String(yr) }))}
      />
      <SimpleSelect
        size="default"
        className="w-full"
        aria-label="Month"
        placeholder="Month"
        value={m}
        onValueChange={(nm) => onChange(`${y || thisYear}-${nm}`)}
        options={MONTH_LABELS.map((label, i) => ({ value: String(i + 1).padStart(2, "0"), label }))}
      />
    </div>
  )
}

/** A custom file control — a styled trigger + filename, hiding the native input. */
function FilePicker({ file, accept, onPick, hint }: { file: File | null; accept: string; onPick: (f: File | null) => void; hint: string }) {
  const id = useId()
  const [over, setOver] = useState(false)
  const touch = useCoarsePointer()
  return (
    <div>
      <input id={id} type="file" accept={accept} className="sr-only" onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
      <label
        htmlFor={id}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onPick(f) }}
        className={cn("flex w-full cursor-pointer items-center gap-4 rounded-xl border-2 border-dashed px-5 py-5 outline-none transition focus-within:ring-2 focus-within:ring-accent/50",
          file ? "border-accent/60 bg-accent/[0.06]" : over ? "border-accent bg-accent/[0.08]" : "border-line-hi bg-background/40 hover:border-accent/60")}
      >
        <span className={cn("grid size-11 flex-none place-items-center rounded-lg", file ? "bg-accent text-accent-foreground" : "bg-secondary text-foreground")}>
          {file ? <Check className="size-5" strokeWidth={3} /> : <UploadCloud className="size-5" />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold text-foreground">{file ? file.name : `${touch ? "Tap" : "Click"} to choose a file`}</span>
          <span className="block text-sm text-muted-foreground">{file ? `${touch ? "Tap" : "Click"} to choose a different file` : touch ? hint : `or drag it here · ${hint}`}</span>
        </span>
      </label>
    </div>
  )
}

/** On / off for "clean files go straight into the reports" — saved at once as a
 *  new version of the company's checking rules. */
function AutoApproveSwitch({ on, busy, error, onToggle }: { on: boolean; busy: boolean; error: string | null; onToggle: (next: boolean) => void }) {
  return (
    <div className="mt-4">
      <button type="button" role="switch" aria-checked={on} disabled={busy} onClick={() => onToggle(!on)}
        data-tour="auto-approve"
        className={cn("flex w-full items-center gap-4 rounded-xl border p-4 text-left transition disabled:opacity-60",
          on ? "border-accent bg-accent/10 ring-1 ring-accent/40" : "border-border hover:border-accent/60")}>
        <span aria-hidden className={cn("relative h-6 w-11 flex-none rounded-full transition", on ? "bg-accent" : "bg-secondary ring-1 ring-border")}>
          <span className={cn("absolute top-0.5 size-5 rounded-full bg-background shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
        </span>
        <span className="text-sm leading-relaxed text-muted-foreground">
          <b className="block text-[15px] font-semibold text-foreground">
            Approve clean files automatically: {busy ? "saving…" : on ? "On" : "Off"}
          </b>
          {on
            ? "A file goes straight into the reports when every row passes, debits equal credits, nothing looks unusual and each account has at least three earlier months to compare with. Anything else waits for you."
            : "Every file waits for you to approve it. Turn on to let clean files go straight into the reports."}
        </span>
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">Could not save: {error}</p>}
    </div>
  )
}

type DemoPreviewData = { rows: StagingRow[]; period: string; unknown: number }

const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 2 })

/** What the demo shows instead of uploading: the file as the database would receive it. */
function DemoPreview({ data }: { data: DemoPreviewData }) {
  const leaveTo = useLeaveDemo()
  const debit = data.rows.reduce((n, r) => n + (r.debit ?? 0), 0)
  const credit = data.rows.reduce((n, r) => n + (r.credit ?? 0), 0)
  const balanced = Math.abs(debit - credit) < 0.005
  const month = new Date(`${data.period}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
  const rowWord = data.rows.length === 1 ? "row" : "rows"
  return (
    <div role="status" className="mt-4 rounded-xl border border-accent/30 bg-accent/[0.06] p-4 sm:p-5">
      <p className="text-[15px] font-semibold text-foreground">
        Read in your browser: {data.rows.length} {rowWord} for {month}. Nothing was sent.
      </p>
      <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
        <li>Debits {eur.format(debit)} · credits {eur.format(credit)} · {balanced ? "balanced" : "not balanced, so it would wait for review"}</li>
        {data.unknown > 0 && (
          <li>{data.unknown} account {data.unknown === 1 ? "code is" : "codes are"} new to this company and would be added to its chart first.</li>
        )}
      </ul>
      <div className="mt-3 overflow-x-auto rounded-lg bg-card ring-1 ring-border">
        <table className="w-full min-w-[520px] text-left text-[13px]">
          <thead className="bg-secondary/50 font-mono text-[11.5px] uppercase tracking-wider text-muted-foreground">
            <tr><th className="px-3 py-2">Account</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Description</th><th className="px-3 py-2 text-right">Debit</th><th className="px-3 py-2 text-right">Credit</th></tr>
          </thead>
          <tbody>
            {data.rows.slice(0, 5).map((r) => (
              <tr key={r.row_num} className="border-t border-border">
                <td className="px-3 py-1.5 font-mono">{r.account_code ?? "–"}</td>
                <td className="px-3 py-1.5 font-mono">{r.txn_date ?? "–"}</td>
                <td className="max-w-[260px] truncate px-3 py-1.5">{r.description ?? ""}</td>
                <td className="px-3 py-1.5 text-right font-mono">{r.debit ? eur.format(r.debit) : ""}</td>
                <td className="px-3 py-1.5 text-right font-mono">{r.credit ? eur.format(r.credit) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.rows.length > 5 && <p className="mt-1.5 text-xs text-muted-foreground">First 5 of {data.rows.length} rows.</p>}
      <p className="mt-3 text-sm text-muted-foreground">
        In your own workspace this file would now be checked row by row and either load or wait for your approval.{" "}
        <button type="button" onClick={() => void leaveTo("/register")} className="font-semibold text-accent underline-offset-4 hover:underline">
          Create your workspace
        </button>
      </p>
    </div>
  )
}
