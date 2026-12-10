import { useState } from "react"
import { UploadCloud } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SimpleSelect } from "@/components/ui/select"
import { useDemoGuard } from "@/lib/demoReadOnly"
import { useUploadBatch } from "@/lib/data/useBatches"
import { useEntityRuleset, useSaveRuleset, DEFAULT_RULES } from "@/lib/data/useRuleset"
import { useEntityAccounts, useUpsertAccounts, type Account } from "@/lib/data/useAccounts"
import type { StagingRow, AmountMode } from "@/lib/data/parseCsv"
import { IngestMapping } from "@/components/IngestMapping"
import { ClassifyAccounts } from "@/components/ClassifyAccounts"
import { AutoApproveSwitch, FilePicker, MonthPicker, SampleFileButton, Step, UploadGuide } from "./FormParts"
import { DemoPreview, type DemoPreviewData } from "./DemoPreview"
import { duplicateMessage, readUpload } from "./readUpload"

/**
 * The three-step upload: company and month, the file, then upload and check.
 * The file is read in the browser; account codes the company doesn't have yet
 * are classified first, then the upload continues (useUploadBatch). The shared
 * demo stops after reading and shows what would be sent.
 */
export function UploadForm({
  entities,
  entityId,
  onEntity,
  isDemo,
}: {
  entities: { id: string; name: string }[]
  entityId: string
  onEntity: (id: string) => void
  isDemo: boolean
}) {
  const upload = useUploadBatch()
  const { guard } = useDemoGuard()
  const [period, setPeriod] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [mapping, setMapping] = useState<Record<string, string[]> | null>(null)
  const [amountMode, setAmountMode] = useState<AmountMode | null>(null)
  const [pending, setPending] = useState<{ rows: StagingRow[]; codes: string[]; period: string } | null>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  const [demoPreview, setDemoPreview] = useState<DemoPreviewData | null>(null)

  const eff = useEntityRuleset(entityId || undefined)
  const saveRules = useSaveRuleset(entityId || undefined)
  const saveAuto = useSaveRuleset(entityId || undefined)
  const accounts = useEntityAccounts(entityId || undefined)
  const upsertAccounts = useUpsertAccounts(entityId || undefined)

  function doUpload(rows: StagingRow[] | null, p: string) {
    if (!file) return
    upload.mutate(
      { entityId, period: `${p}-01`, file, rows },
      {
        onSuccess: (data) => {
          if ((data as { status?: string })?.status === "created") {
            setFile(null)
            setMapping(null)
            setAmountMode(null)
          }
        },
      },
    )
    setPending(null)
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
      } catch {
        return
      }
    }

    const read = await readUpload(file, rules, aliases, amountMode ?? rules.amount_mode, period)
    if ("error" in read) {
      setMapError(read.error)
      return
    }
    const { rows, period: filePeriod } = read
    if (filePeriod !== period) setPeriod(filePeriod) // reflect the file's own month in the selector

    // Any account codes not yet in the chart? Classify them first, then upload.
    const have = new Set((accounts.data ?? []).map((a) => a.code))
    const unknown = [
      ...new Set(rows.map((r) => r.account_code).filter((c): c is string => !!c && !have.has(c))),
    ]

    // The demo stops here: the file was read in the browser, nothing is sent.
    if (isDemo) {
      setDemoPreview({ rows, period: filePeriod, unknown: unknown.length })
      return
    }

    if (unknown.length) {
      setPending({ rows, codes: unknown, period: filePeriod })
      return
    }

    doUpload(rows, filePeriod)
  }

  async function confirmClassify(newAccounts: Account[]) {
    if (!pending) return
    try {
      await upsertAccounts.mutateAsync(newAccounts)
    } catch {
      return
    } // error surfaced via upsertAccounts.isError below
    doUpload(pending.rows, pending.period)
  }

  const busy = upload.isPending || saveRules.isPending
  return (
    <>
      <form
        onSubmit={submit}
        data-tour="ingest-upload"
        className="shadow-soft rounded-2xl bg-card p-5 ring-1 ring-border sm:p-7"
      >
        <ol className="grid gap-7">
          <Step n={1} title="Pick the company and the month" done={!!entityId && !!period}>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
              <SimpleSelect
                size="default"
                className="w-full"
                aria-label="Company"
                placeholder="Choose a company…"
                value={entityId}
                onValueChange={onEntity}
                options={entities.map((e) => ({ value: e.id, label: e.name }))}
              />
              <MonthPicker value={period} onChange={setPeriod} />
            </div>
            {/* The company's auto-approval switch, right where files go in (its only place). */}
            {entityId && eff.data && (
              <AutoApproveSwitch
                on={!!eff.data.rules.auto_approve}
                busy={saveAuto.isPending}
                error={saveAuto.isError ? (saveAuto.error as Error).message : null}
                onToggle={guard((next: boolean) => {
                  if (eff.data) saveAuto.mutate({ ...eff.data.rules, auto_approve: next })
                })}
              />
            )}
          </Step>

          <Step n={2} title="Choose your file" done={!!file}>
            <FilePicker
              file={file}
              accept=".csv,.tsv,.txt,.xlsx,text/csv"
              onPick={setFile}
              hint="CSV or Excel (.xlsx) — the first sheet is read"
            />
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
              <SampleFileButton />
              <UploadGuide />
            </div>
            {/* Column check (CSV): one line when every column is recognised; the full mapping only when needed. */}
            <IngestMapping
              file={file}
              rules={eff.data?.rules}
              onChange={setMapping}
              onAmountMode={setAmountMode}
            />
          </Step>

          <Step n={3} title="Upload and check" done={upload.data?.status === "created"}>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <Button
                type="submit"
                size="lg"
                className="h-12 px-7 text-[15px] font-semibold"
                disabled={!(!!entityId && !!period && !!file) || busy}
              >
                <UploadCloud className="size-5" />
                {busy ? "Uploading…" : "Upload"}
              </Button>
              <p className="text-sm text-muted-foreground">
                {!entityId
                  ? "First choose a company in step 1."
                  : !period
                    ? "Choose the month in step 1."
                    : !file
                      ? "Choose a file in step 2."
                      : eff.data?.rules.auto_approve
                        ? "Every row is checked. Clean files go straight into the reports; anything unusual waits for you below."
                        : "Every row is checked. Anything unusual waits for your approval below."}
              </p>
            </div>
            {mapError && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {mapError}
              </p>
            )}
            {saveRules.isError && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                Could not save the column choice: {(saveRules.error as Error).message}
              </p>
            )}
            {upload.error && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {upload.error.message}
              </p>
            )}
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
    </>
  )
}
