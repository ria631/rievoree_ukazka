import { queryOptions, useQuery } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/lib/auth/useAuth"
import { fetchAll } from "./fetchAll"

/** An invoice from the AR/AP sub-ledger (public.invoices), RLS-filtered.
 *  AR = rent invoices to tenants, AP = supplier invoices. */
export interface Invoice {
  id: string
  entity_id: string
  kind: "ar" | "ap"
  counterparty: string
  doc_no: string | null
  issued_date: string
  due_date: string
  amount: number
  status: "open" | "paid"
  paid_date: string | null
  lease_id: string | null
  category: string | null
}

/** Open items only — what is still owed, by tenants or to suppliers. */
export const openItemsQuery = (uid: string) =>
  queryOptions({
    queryKey: ["invoices-open", uid],
    queryFn: () =>
      fetchAll<Invoice>((from, to, count) =>
        supabase
          .from("invoices")
          .select(
            "id, entity_id, kind, counterparty, doc_no, issued_date, due_date, amount, status, paid_date, lease_id, category",
            { count },
          )
          .eq("status", "open")
          .order("due_date")
          .order("id")
          .range(from, to),
      ).then((rows) => rows.map((r) => ({ ...r, amount: Number(r.amount) }))),
  })

export function useOpenItems() {
  const { user } = useAuth()
  return useQuery({ ...openItemsQuery(user?.id ?? "anon"), enabled: Boolean(user) })
}

/** Invoicing vs settlement per month (view report_invoice_monthly) — the
 *  collection track record without shipping every paid invoice to the browser. */
export interface InvoiceMonth {
  entity_id: string
  kind: "ar" | "ap"
  period: string
  invoices: number
  invoiced: number
  settled: number
  settled_on_time: number
  avg_days_to_pay: number | null
}

export const invoiceMonthlyQuery = (uid: string) =>
  queryOptions({
    queryKey: ["invoice-monthly", uid],
    queryFn: () =>
      fetchAll<InvoiceMonth>((from, to, count) =>
        supabase
          .from("report_invoice_monthly")
          .select("entity_id, kind, period, invoices, invoiced, settled, settled_on_time, avg_days_to_pay", {
            count,
          })
          .order("period")
          .order("entity_id")
          .order("kind")
          .range(from, to),
      ).then((rows) =>
        rows.map((r) => ({
          ...r,
          invoiced: Number(r.invoiced),
          settled: Number(r.settled),
          settled_on_time: Number(r.settled_on_time),
        })),
      ),
  })

export function useInvoiceMonthly() {
  const { user } = useAuth()
  return useQuery({ ...invoiceMonthlyQuery(user?.id ?? "anon"), enabled: Boolean(user) })
}
