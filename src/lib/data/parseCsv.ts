/**
 * Reads an upload in the browser: a CSV file, or the first sheet of an Excel
 * workbook, into the rows process_uploaded_rows takes. The reading rules
 * (separators, amounts, dates, header names) are in
 * supabase/functions/_shared/csv.ts, which the webhook connector uses too, so
 * a file reads the same whichever way it arrives.
 */
import {
  parseCsvGrid,
  rowsFromGrid,
  type AmountMode,
  type ParsedRow,
} from "../../../supabase/functions/_shared/csv.ts"

export { BUILTIN_ALIASES, mapColumns, parseCsvGrid } from "../../../supabase/functions/_shared/csv.ts"
export type { AmountMode }
export type StagingRow = ParsedRow

export const isExcelFile = (name: string) => /\.xlsx$/i.test(name)
export const isReadableFile = (name: string) => /\.(csv|tsv|txt|xlsx)$/i.test(name)

/** The file as a grid of text cells, header row first. */
export async function readFileGrid(file: File): Promise<string[][]> {
  if (isExcelFile(file.name)) {
    const { readXlsxGrid } = await import("./readXlsx")
    return readXlsxGrid(await file.arrayBuffer())
  }
  return parseCsvGrid(await file.text())
}

export function gridToRows(
  grid: string[][],
  aliases: Record<string, string[]>,
  dateFormats: string[],
  amountMode: AmountMode,
): { rows: StagingRow[]; mappedFields: string[] } {
  const { rows, mappedFields } = rowsFromGrid(grid, { aliases, dateFormats, amountMode })
  return { rows, mappedFields }
}

export function parseCsvToRows(
  text: string,
  aliases: Record<string, string[]>,
  dateFormats: string[],
  amountMode: AmountMode,
): { rows: StagingRow[]; mappedFields: string[] } {
  return gridToRows(parseCsvGrid(text), aliases, dateFormats, amountMode)
}
