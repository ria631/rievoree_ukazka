/**
 * What the X-ray SQL tab shows: for each table or function the app calls, the
 * migration lines that define it, as cuts of the real files (needle → end).
 * No imports, so scripts/check-code-map.mjs can load it and check every cut.
 */
export interface Cut {
  file: string
  from: string // the first line of the cut contains this
  to: string | RegExp // …and the cut ends at the first line from there that matches this
}
export interface SqlEntry {
  target: string // matches the seam's CALLS target, for the "seen" tag
  pages: string[] // routes whose data goes through it ("*" = every page)
  title: string
  note: string
  cuts: Cut[]
}

const M = (name: string) => `supabase/migrations/${name}.sql`
const RE = M("20261015000001_real_estate_reporting")

export const SQL_ENTRIES: SqlEntry[] = [
  {
    target: "entities",
    pages: ["*"],
    title: "entities — row-level security",
    note: "The policy the RLS tab demonstrates: admin sees all, others only assigned entities.",
    cuts: [
      { file: M("20260605000001_identity_and_tenancy"), from: "create policy entities_select", to: ";" },
    ],
  },
  {
    target: "report_account_monthly",
    pages: ["/dashboard", "/pl", "/rent-roll", "/receivables", "/budget-flow", "/forecast", "/journal"],
    title: "report_account_monthly — tenant-filtered view",
    note: "A view over a private materialized view, run as the caller; the WHERE is the only cross-tenant barrier.",
    cuts: [
      {
        file: M("20260610000002_report_account_monthly"),
        from: "create view public.report_account_monthly",
        to: ";",
      },
      {
        file: M("20260610000003_report_view_invoker_and_grant_hardening"),
        from: "alter view public.report_account_monthly set (security_invoker",
        to: ";",
      },
    ],
  },
  {
    target: "pipeline_events",
    pages: ["/ingest", "/connectors"],
    title: "pipeline_events — RLS for the live timeline",
    note: "What scopes the PIPELINE tab: managers see their entities, admin sees all.",
    cuts: [
      {
        file: M("20260610000004_pipeline_events_and_refresh_queue"),
        from: "create policy pipeline_events_select",
        to: ";",
      },
    ],
  },
  {
    target: "approve_batch",
    pages: ["/ingest"],
    title: "approve_batch — permission gate",
    note: "FOR UPDATE locks the row before the check; coalesce(…, false) fails closed. Managers and (scoped) admins may approve their own entities.",
    cuts: [
      {
        file: M("20261207000002_review_correctness"),
        from: "select * into v_batch from public.ingest_batches where id = p_batch_id for update",
        to: "using errcode = '42501';",
      },
    ],
  },
  {
    target: "profiles",
    pages: ["/users", "/account"],
    title: "is_admin() — scoped global admin",
    note: "Cross-tenant access needs an explicit is_platform_staff flag and never applies to a demo profile — a self-registered admin stays scoped to their own entities.",
    cuts: [
      {
        file: M("20261019000002_demo_never_staff"),
        from: "create or replace function private.is_admin()",
        to: "$$;",
      },
    ],
  },
  {
    target: "leases",
    pages: ["/dashboard", "/rent-roll", "/forecast"],
    title: "properties · units · leases — the rent roll's tables",
    note: "Occupancy, WALT and the forecast are computed from these three tables; each is fenced by the same membership rule.",
    cuts: [
      { file: RE, from: "create policy properties_select", to: ";" },
      { file: RE, from: "create policy units_select", to: ";" },
      { file: RE, from: "create policy leases_select", to: ";" },
    ],
  },
  {
    target: "budgets",
    pages: ["/pl", "/forecast"],
    title: "budgets — what every P&L line is measured against",
    note: "Members see their companies' budgets; there is no client write path at all.",
    cuts: [{ file: M("20260626000002_budgets"), from: "create policy budgets_select", to: ";" }],
  },
  {
    target: "invoices",
    pages: ["/receivables", "/rent-roll"],
    title: "invoices — the open items behind receivables & payables",
    note: "The aging buckets and the sub-ledger tie-out read these rows, scoped like everything else.",
    cuts: [{ file: M("20260626000003_invoices"), from: "create policy invoices_select", to: ";" }],
  },
  {
    target: "cash_budget",
    pages: ["/budget-flow"],
    title: "cash_budget — the plan the bank lines are compared to",
    note: "Actuals come from tagged bank postings (report_cash_monthly); the plan from this table.",
    cuts: [{ file: RE, from: "create policy cash_budget_select", to: ";" }],
  },
  {
    target: "journal_documents",
    pages: ["/journal"],
    title: "journal_documents — a tenant-filtered window onto an MV",
    note: "The page pages through 4,700 documents 25 at a time; Postgres filters, sorts and slices. The MV itself is never exposed.",
    cuts: [
      {
        file: M("20261016000001_journal_documents_mv"),
        from: "create or replace view public.journal_documents",
        to: ";",
      },
    ],
  },
  {
    target: "journal_month_summary",
    pages: ["/journal"],
    title: "journal_month_summary — the debit = credit proof",
    note: "Counts and totals per month and document type, including how many documents don't balance (zero).",
    cuts: [{ file: RE, from: "create or replace view public.journal_month_summary", to: ";" }],
  },
]
