import { useState } from "react"
import { FileSpreadsheet, Loader2 } from "lucide-react"
import { downloadReport, type ReportSpec } from "@/lib/excel/report"

/** "Export to Excel" in a report page's header. The spec is built on click, so
 *  the file always matches what the page shows at that moment. */
export function ExportButton({ build, disabled }: { build: () => ReportSpec | null; disabled?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function go() {
    const spec = build()
    if (!spec) return
    setBusy(true)
    setErr(null)
    try {
      await downloadReport(spec)
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Export failed")
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        onClick={() => void go()}
        disabled={disabled || busy}
        data-tour="export-excel"
        className="inline-flex h-[42px] items-center gap-2 rounded-md border border-accent/50 bg-accent/10 px-3.5 text-sm font-semibold text-accent transition hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />}
        {busy ? "Preparing…" : "Export to Excel"}
      </button>
      {err && (
        <span role="alert" className="mt-1 text-[13px] text-destructive">
          {err}
        </span>
      )}
    </span>
  )
}
