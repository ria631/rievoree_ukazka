# Demo walkthrough — X-Ray Financial Reporting Engine

A 3–5 minute self-guided tour. **Live:** https://rievoree-ukazka.vercel.app
(or run locally — see README). Everything below is read-only unless you create
your own account.

---

## The 3-minute path (what to look at, in order)

1. **Landing → Open the live demo** (just an email, no password). You land on
   the Overview as a read-only visitor. Nothing you do here is saved.

2. **Press X (or the lime X-RAY pill, bottom-right) → Calls.** Every number on the page
   came from Postgres through one instrumented fetch; the panel logs each call
   with its status and timing. This is the whole point — the backend runs in
   the open.

3. **X-RAY → RLS.** Click **Run as Viewer**, then **Manager**, then **Admin**.
   The identical query `select id, name from entities` returns **1 / 2 / 4**
   rows — the database decides, by `auth.uid()`, not the frontend. This runs in
   an isolated session, so your own view doesn't change.

4. **Overview / P&L / Rent roll / Receivables & payables / Cash budget / Forecast / Journal.**
   The books of a four-building property group (office, retail, flats,
   logistics), RLS-filtered to the companies your role can see. Every journal
   document balances (debits = credits); open invoices tie to the receivables /
   payables accounts; the cash budget's actuals are the tagged bank lines; the
   forecast is built lease by lease from the rent roll, in the browser.

5. **Switch role to see the machinery** (top bar → *Viewer / Manager / Admin*,
   in the ☰ menu on a phone):
   - **Manager** → **Upload data**: the batch at *Needs review* shows the flagged
     anomaly and why. Upload and Approve open a read-only notice in the demo;
     with your own account the file is validated, z-score-screened and, once
     approved, flows into the reports. **Connectors**: press *Sync now* on the
     sample cost sheet (a CSV standing in for a shared Google Sheet) — the
     database fetches and reads it live (a preview on the demo) — plus the HMAC
     webhook path.
   - **Admin** → **Users**: in the demo the page says what an admin does here
     (invite by email, roles, company access, password and two-factor resets,
     deactivation). With your own account it is the real member list and invite
     form; every access change runs through a database function that checks
     your rights first.

   These role logins are shared demo accounts, read-only at the table level:
   the database refuses every write they attempt, so you can explore safely.
   To actually upload and approve, **create your own account** — you get a
   private workspace.

---

## Run it locally

```bash
export SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=x SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=x \
       SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID=x SUPABASE_AUTH_EXTERNAL_GITHUB_SECRET=x
supabase start          # Postgres, Auth, Storage, Edge Functions, Realtime + seed
npm run dev             # http://localhost:5173
```

CSV and Excel uploads are read in the browser and need no worker. The Docker ETL
worker is optional (it serves the queue in the local stack):
`docker compose --env-file .env.local up -d --build`.

> **Clean slate:** `supabase db reset` re-applies migrations + seed (4 companies,
> 24 months of deterministic history, the live anomaly batch, demo users).

---

## What proves the flow actually ran

- With your own account, **P&L** and **Journal** gain the new period's rows
  after you approve a batch (an upload shows in the journal as one "UP"
  document per batch).
- **X-ray → Pipeline** streams `approved → refresh_enqueued → mv_refreshed`
  events over Realtime (the async trigger chain + pg_cron, made visible).
- **X-ray → Calls** lists every request you triggered, timed at the fetch seam.
- **X-ray → SQL / Arch** show the real policies behind the calls and which
  layers were exercised this session.
