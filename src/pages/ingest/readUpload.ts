import type { RulesetRules } from "@/lib/data/useRuleset"
import type { UploadResult } from "@/lib/data/useBatches"
import {
  readFileGrid,
  gridToRows,
  isExcelFile,
  isReadableFile,
  type StagingRow,
  type AmountMode,
} from "@/lib/data/parseCsv"
import { dLong, localDay } from "@/lib/data/period"

/**
 * Reads the chosen file in the browser (CSV, or the first sheet of an Excel
 * workbook) into the typed rows process_uploaded_rows takes, with the
 * company's column names plus any the user matched by hand. Returns the rows
 * and the month they belong to, or what the user has to fix first.
 */
export async function readUpload(
  file: File,
  rules: RulesetRules,
  aliases: Record<string, string[]>,
  amountMode: AmountMode,
  picked: string,
): Promise<{ rows: StagingRow[]; period: string } | { error: string }> {
  if (!isReadableFile(file.name)) return { error: "Upload a CSV or an Excel .xlsx file." }
  let grid: string[][]
  try {
    grid = await readFileGrid(file)
  } catch (err) {
    return { error: err instanceof Error ? err.message : "The file could not be read." }
  }
  // Excel date cells arrive as YYYY-MM-DD, whatever date styles the company uses.
  const formats =
    isExcelFile(file.name) && !rules.date_formats.includes("YYYY-MM-DD")
      ? ["YYYY-MM-DD", ...rules.date_formats]
      : rules.date_formats
  const rows = gridToRows(grid, aliases, formats, amountMode).rows
  if (rows.length === 0) return { error: "No rows found under the header line." }

  // Required columns must be mappable, else every row errors. Force mapping first.
  if (rows.every((r) => !r.account_code)) {
    return { error: "Couldn't find the Account code column — map it below, then upload again." }
  }
  if (rows.every((r) => !r.txn_date)) {
    return {
      error: "Couldn't read the Date column — map it (or check the date format) below, then upload again.",
    }
  }
  // The period comes from the file's own dates, so it can't mismatch the month picked.
  return { rows, period: dominantPeriod(rows) ?? picked }
}

/** The period the data actually belongs to — the most common month in its dates. */
function dominantPeriod(rows: StagingRow[]): string | null {
  const counts = new Map<string, number>()
  for (const r of rows)
    if (r.txn_date) {
      const m = r.txn_date.slice(0, 7)
      counts.set(m, (counts.get(m) ?? 0) + 1)
    }
  let best: string | null = null,
    bestN = 0
  for (const [m, n] of counts)
    if (n > bestN) {
      best = m
      bestN = n
    }
  return best
}

export function duplicateMessage(existing: UploadResult["existing"]): string {
  if (!existing) return "This file was already uploaded before — nothing new to import."
  const when = dLong(localDay(new Date(existing.created_at))).replace(/ \d{4}$/, "")
  const where =
    existing.status === "awaiting_review"
      ? "it is waiting for your review below"
      : existing.status === "loaded"
        ? "it is already in the reports"
        : "it is still being checked below"
  return `This file was already uploaded on ${when} as ${existing.file_name}, and ${where}. Nothing new to import.`
}
