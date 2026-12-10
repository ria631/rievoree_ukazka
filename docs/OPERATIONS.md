# Operations — deploying and running the hosted demo

Everything here runs against **your** Supabase project; nothing in the repo
touches a remote database on its own. Lines starting with `#` are comments.

## 1. Apply the migrations

```bash
supabase db push --dry-run   # review what will be sent
supabase db push             # apply
```

Locally: `supabase migration up` (pending only) or `supabase db reset` (clean
rebuild + seed). `seed.sql` is never pushed to a remote project.

Applied a migration by hand in the SQL Editor instead? Then the CLI's history
lags behind and `db push` would try to send it again. Check what the database
really has, then record it:

```bash
# 1. SQL Editor: run supabase/ops/verify_migrations_applied.sql (read-only);
#    every row must say ok = true.
# 2. Record each version the check confirmed:
supabase migration repair --status applied <version>
# 3. Remote now equals local, and only new files would be sent:
supabase migration list
supabase db push --dry-run
```

## 2. Deploy the edge functions

```bash
supabase functions deploy ingest-submit
supabase functions deploy notify-review
supabase functions deploy connector-webhook
supabase functions deploy admin-users
supabase functions deploy classify-accounts
supabase functions deploy demo-session --no-verify-jwt
```

Deploy from the repo root, so `supabase/config.toml` sets each function's
`verify_jwt`. The Google Drive connector is retired; if its functions are still
deployed, remove them with their secrets:

```bash
supabase functions delete connector-oauth
supabase functions delete connector-callback
supabase functions delete connector-sync
supabase secrets unset GOOGLE_OAUTH_CLIENT_ID GOOGLE_OAUTH_CLIENT_SECRET GOOGLE_OAUTH_REDIRECT_URI GOOGLE_OAUTH_APP_REDIRECT
# and revoke the OAuth client in Google Cloud Console → APIs & Services → Credentials
```

Secrets they read:

```bash
supabase secrets set APP_BASE_URL="https://rievoree-ukazka.vercel.app"   # invite / reset links
```

Review notice (`notify-review`): when a batch arrives for review, a trigger
calls it through `pg_net`; it logs the batch and emits `review_notified` on
the X-ray timeline. It sends no email. Its endpoint lives in Vault, never in a
migration:

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notify-review', 'edge_notify_review_url');
select vault.create_secret('<service_role JWT>', 'edge_service_role_key');
```

## 3. Auth

- **Redirect URLs** (Dashboard → Authentication → URL Configuration):
  `https://rievoree-ukazka.vercel.app/**`, nothing broader (no
  `https://*.vercel.app/**`: any Vercel project could then receive a sign-in
  link). Keep `http://localhost:5173/**` only while you develop against the
  hosted project.
- **Passwords** (Authentication → Providers → Email): minimum length 10, the
  same as the sign-up form asks for; turn on leaked-password protection if the
  plan offers it.
- **Social login**: `config.toml` enables Google and GitHub from env vars.
  ```bash
  supabase config push
  supabase secrets set \
    SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID="..." SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET="..." \
    SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID="..." SUPABASE_AUTH_EXTERNAL_GITHUB_SECRET="..."
  ```
- **SMTP** for invite / reset emails (Dashboard → Authentication → Emails →
  SMTP Settings). The built-in mailer reaches only a few addresses.

## 4. Connectors

The spreadsheet-link connector needs no secrets: Postgres fetches the public
link itself (`pg_net`) and the `connector-auto-sync` cron re-reads active links
hourly (the shared demo accounts are never synced unattended).

The shared demo shows one showcase connector (preview only). Point it at the
sample sheet the app serves itself:

```sql
select private.ensure_showcase_connector('https://rievoree-ukazka.vercel.app/samples/facility-costs-sheet.csv');
```

Links are fetched only from Google (Sheets, Drive, googleusercontent), Dropbox,
Microsoft (OneDrive, SharePoint), raw GitHub files and the app's own domain
(`private.connector_url_ok`). `pg_net` follows redirects without asking, so only
the first host can be checked, and these hosts redirect to their own file
servers. A link to another host is refused when the connector is created and
when it syncs. Connectors saved before this rule that point elsewhere:

```sql
select id, name, config ->> 'url' as url from public.connectors
where kind = 'url' and not private.connector_url_ok(private.normalize_sheet_url(config ->> 'url'));
```

The webhook answers 201 (created), 200 (duplicate: the same delivery id, or the
same file under a new one), 400 (a payload it can't read; the connector keeps
working), 401 (signature) and 409 (paused). A server fault marks the connector
as Error until the next delivery that works, or until a manager presses Resume.

Check the cron jobs:

```sql
select jobname, schedule, active from cron.job order by jobname;
```

## 5. The shared demo

- **The only way in is the email gate.** "Open the demo" asks for an email
  and calls the `demo-session` edge function, which records the email in
  `public.leads` (source `demo`), rate-limits per hashed address
  (`public.demo_session_gate`: 8 entries / 120 role switches per 10 min) and
  mints a session for the demo identity with the service role — no password.
  The role switch, the guided tour and the X-ray RLS tab get their sessions the
  same way. The demo accounts' passwords are random and unknown, so the sign-in
  form and the Auth API can't open them.
- **Limits** (migration `20261207000004`):
  - the gate also stops everyone together at 300 entries per 10 minutes;
  - the function answers browsers only from the site and from localhost; more
    origins go in the `DEMO_ALLOWED_ORIGINS` secret, comma-separated;
  - the address for the per-address limit comes from `cf-connecting-ip`, and
    only without it from the first `x-forwarded-for` entry. Each log line says
    which (`address_from`: `cf`, `forwarded`, `none`), never the address. In
    Edge Functions → demo-session → Logs it should read `cf`. If it reads
    `none`, every visitor shares one bucket: the per-address limit then acts
    like the global one;
  - anon can no longer write anything. The tour's email box and feedback go
    through `public.request_contact` (one lead per address a day, 30 an hour in
    total) and `public.send_tour_feedback` (200 an hour), signed-in sessions only;
  - a sandbox account can own up to 3 companies, names up to 80 characters;
  - the demo accounts' email can't be changed (trigger `demo_email_lock`).
- **A demo session that ends by itself** (its refresh token revoked elsewhere)
  reopens once with the email the visitor gave, unless they pressed "Leave demo".
- **Switching an existing project over** (order matters — the live site keeps
  working at every step):
  1. `supabase db push` (adds the gate),
  2. `supabase functions deploy demo-session --no-verify-jwt`,
  3. merge and let Vercel deploy the app that uses it,
  4. run `supabase/ops/lock_demo_passwords.sql` once in the SQL Editor.
- **Leads:** Table Editor → `leads`, or
  ```sql
  select email, source, created_at from public.leads order by created_at desc;
  ```
  The demo gate says the email comes to your inbox through Resend (section 12),
  only to follow up about the project, and is deleted on request:
  `delete from public.leads where lower(email) = lower('<address>');` (this also
  removes its row in the e-mail outbox).
- Demo identities (`*@demo.local`) are read-only in the database
  (`profiles.is_demo`); `reset_demo_state()` runs hourly. Locally, `seed.sql`
  still gives them the password `demo123456` (for local testing only).
- A demo identity lists only demo identities (migration `20261121000001`).
  Real accounts should not be members of the sample companies at all — check:
  ```sql
  select p.email, e.name
  from public.entity_members em
  join public.entities e on e.id = em.entity_id and e.is_sample
  join public.profiles p on p.id = em.user_id and not p.is_demo;
  ```
  and, if that lists anyone, remove those memberships:
  ```sql
  delete from public.entity_members em
  using public.entities e, public.profiles p
  where e.id = em.entity_id and e.is_sample
    and p.id = em.user_id and not p.is_demo;
  ```
- Turn on two-factor for every real `super_admin` account.

## 6. Keep the free-tier project awake

`.github/workflows/keepalive.yml` makes one read-only request a day so a free
Supabase project isn't paused while nobody visits. Add two repository secrets
(Settings → Secrets and variables → Actions): `SUPABASE_URL` and
`SUPABASE_ANON_KEY` — the same public values the frontend uses. Without them
the job skips.

## 7. Smoke tests after a deploy

One read-only script checks what a visitor can't see: functions refuse callers
without a session, the demo function answers browsers only from the site, the
retired Drive functions are gone, anonymous requests read no table, missing
chunks return 404 and assets are cached. It sends no data. (The local stack's
gateway adds its own `Access-Control-Allow-Origin: *`, so the origin check only
means something against the hosted project.)

```bash
SUPABASE_URL='https://<project-ref>.supabase.co' SUPABASE_ANON_KEY='<anon key>' \
  bash scripts/prod-smoke.sh   # exits non-zero on the first broken check
```

Then by hand:

- `/` loads with the dark hero; **Open the live demo** asks for an email (it is
  stored in `public.leads`, so use an address of your own) and lands on the
  Overview.
- Press **X** → **RLS** → *Run as* Viewer / Manager / Admin returns 1 / 2 / 4.
- Switch to **Admin** → **Users** shows the "lives in your own workspace" card
  and no member list (the demo never fetches it).
- Switch to **Manager** → **Connectors** → **Sync now** shows the sheet preview;
  **Upload data** → **Approve** opens the read-only notice.
- Webhook connector (from a registered account):
  ```bash
  URL='https://<project-ref>.supabase.co/functions/v1/connector-webhook?id=<connector-id>'
  SECRET='<the secret shown once>'
  BODY='account_code,txn_date,debit,credit,currency
  4000,2026-06-20,0,13000,EUR'
  SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$SECRET" | awk '{print $2}')
  curl -X POST "$URL" -H "content-type: text/csv" -H "x-signature: sha256=$SIG" --data-binary "$BODY"
  ```
  Expect `201`; a wrong signature → `401`.

## 8. Owner checklist (after a deploy that touched the database)

Things only the project owner can check, all read-only:

1. **The old demo password no longer signs in.** `supabase/ops/lock_demo_passwords.sql`
   has been run once (section 5); signing in on `/login` as
   `manager@demo.local` with the password from the git history fails.
2. **Auth redirects** list only the site (section 3).
3. **Cron jobs** — five, all active:
   ```sql
   select jobname, schedule, active from cron.job order by jobname;
   -- connector-auto-sync, housekeeping, lead-email-retry, refresh-report-mv, reset-demo-state
   ```
4. **Vault secrets** for the review notice exist (names only, never the values):
   ```sql
   select name from vault.secrets
   where name in ('edge_notify_review_url', 'edge_service_role_key');
   ```
5. **Review notices** — before notify-review checked its caller, anyone could
   add a `review_notified` event. A genuine one always follows the database's
   `review_notify_requested` for the same batch; look at the others and delete
   them:
   ```sql
   select e.id, e.batch_id, e.created_at, b.status
   from public.pipeline_events e join public.ingest_batches b on b.id = e.batch_id
   where e.stage = 'review_notified'
     and not exists (select 1 from public.pipeline_events r
                     where r.batch_id = e.batch_id and r.stage = 'review_notify_requested');
   ```
6. **Demo addresses** — after redeploying `demo-session`, open the demo once and
   check its log line says `address_from: cf` (section 5).
7. **Demo data** — after the hourly reset the sample batches are as shipped:
   ```sql
   select e.name, b.file_name, b.status
   from public.ingest_batches b join public.entities e on e.id = b.entity_id
   where e.is_sample order by e.name, b.period;
   ```

## 9. Security audit

`supabase/audit/security_audit.sql` is read-only. Run it in the SQL Editor
after a migration that touches grants, policies or functions. It returns one
table of findings (`severity · check · object · detail`):

- HIGH is a real way to read or change data you shouldn't, so fix it.
- MEDIUM may be intended; the detail says why it is listed.
- INFO is the inventory: every policy, SECURITY DEFINER function, realtime
  table and cron job.

It covers tables without RLS, what `anon` may touch, policies open to everyone,
SECURITY DEFINER functions without a pinned `search_path`, roles that bypass
RLS, secret-looking columns, public buckets, and any real account's data
inside the demo companies. HIGH must be empty.

## 10. Dependency audit

`npm audit` must report no critical or high finding, with or without dev
dependencies. Two are pinned to fixed releases through `overrides` in
`package.json`: `unzipper` 0.12.5 (inside `exceljs`; the Zip Slip fix) and
`cross-spawn` 7.1.2 (inside ESLint). Drop a pin once its parent package ships
the fix. Accepted for now (moderate, all inside `exceljs`, which only writes the
Excel exports in the visitor's browser): `uuid` < 11.1.1 (the buffer bug needs
`v3/v5/v6` with a caller-supplied buffer; exceljs calls neither), and
`archiver` → `glob` (its `ignore` patterns are never used when building an
.xlsx in the browser). npm's only offered fix downgrades exceljs to 3.4.0;
revisit when exceljs updates them.

## 11. Tests in a real browser (local stack only)

Both run against `supabase start` and the production build. Neither touches
the hosted project.

**Playwright** (`e2e/`): it opens the demo from the landing page and walks to
the X-ray on a desktop, an iPhone and an iPad. It also takes the two-minute
tour, scans 17 pages with axe (WCAG 2.1 AA, no serious or critical finding
allowed) and downloads every Excel export to read it back. It serves `dist/`
with the security headers from `vercel.json` (`scripts/e2e-serve.mjs`), so
the tests run under the site's real Content-Security-Policy. Any console
error fails the test.

```bash
supabase start
npm run build:e2e   # builds against the local stack's URL and key
npm run e2e
```

The phone projects use WebKit. In a container without WebKit, set
`E2E_MOBILE_BROWSER=chromium`. CI runs both browsers (job `e2e`) and keeps
the HTML report as the `playwright-report` artifact for 14 days. A real
iPhone is still worth a look before a client demo.

**Data flows** (`scripts/local-e2e-dataflows.mjs`) cover what a browser test
can't reach. The script signs up a fresh account and then goes through these
steps, using the same Edge Functions, Storage calls, RPCs and file parser as
the app:

- the sample books are set up and the password-reset email arrives in Mailpit;
- a CSV upload reaches review, its preview balances and Approve loads it;
- the same file again is refused as a duplicate (409);
- unusual amounts are flagged and Reject keeps them out of the books;
- with looser rules, Recheck clears the flags;
- an Excel upload is read from real date cells and loads;
- a webhook with a wrong signature gets 401, the right one 201, and the same
  delivery again 200;
- a spreadsheet link to an unknown host is refused, and a Google link is
  stored as its CSV export;
- with auto-approve on, a clean month loads by itself.

One hop is simulated: the local database can't fetch a Google Sheet from the
internet, so the script writes the sheet's HTTP answer into pg_net's response
table and lets the app's own `collect_url_sync` process it. The script stops
on the first failure and refuses an API URL that isn't local.

```bash
supabase start
npm run e2e:flows   # about 5 s; prints one line per flow
```

**Lighthouse** (mobile preset, 12.8, production build served compressed by
`scripts/e2e-serve.mjs`, 9 Dec 2026):

| Page | Performance | Accessibility | Best practices | SEO | LCP | CLS |
| --- | --- | --- | --- | --- | --- | --- |
| `/` | 95 | 100 | 100 | 100 | 1.3 s | 0 |
| `/dashboard` (demo) | 54–69 | 100 | 100 | 69 | 3.9–6.2 s | 0 |
| `/pl` (demo) | 73 | 100 | 100 | 69 | 4.5 s | 0 |

The landing page meets its targets (LCP under 4 s, CLS under 0.05). On the
app pages, the largest text is the page summary, and it waits for the
report data. Under Lighthouse's slow-4G model, each request to Supabase costs
about 0.7 s, so the data sets LCP. SEO is 69 on the app pages because
`robots.txt` keeps them out of search on purpose. To measure again, first
enter the demo once in a Chromium profile. Then point Lighthouse at that
profile and pass `--disable-storage-reset`, so the demo session survives
between runs.

## 12. Lead e-mails

When someone leaves an address (the demo gate or the tour), the database sends
you one plain-text e-mail through Resend: the address, where it was left and
when, with Reply-To set to the visitor. Never an IP, a hash, a token or
feedback text. The lead is saved even when the e-mail fails. Migration
`20261210000001_lead_notifications.sql`; tests in
`supabase/tests/lead_notify_test.sql`.

**Set up once** (the key goes only into Vault, never into the repo or a chat):

1. Sign up at resend.com with the address the site shows and create an API key
   with **Sending access** only.
2. SQL Editor:
   ```sql
   select vault.create_secret('<the Resend key>', 'resend_api_key');
   select vault.create_secret('<your inbox>', 'lead_notify_to');
   ```
   Optional: `lead_notify_from` (default `X-Ray <onboarding@resend.dev>`;
   Resend's test sender only delivers to the address the Resend account was
   made with, so verify a domain in Resend before sending from your own) and
   `lead_notify_url` (default `https://api.resend.com/emails`).
3. Smoke test with another address of yours (one not used in the last 7 days):
   ```sql
   insert into public.leads (email, source) values ('<test address>', 'tour');
   -- wait ~10 s, then read Resend's answer (the cron job does this every 10 min):
   select private.retry_lead_notifications();
   select status, attempts, last_error from private.lead_notifications
   order by lead_id desc limit 1;            -- sent, and the e-mail is in your inbox
   delete from public.leads where email = '<test address>';   -- removes the outbox row too
   ```
4. In Gmail, add a filter for `onboarding@resend.dev` (never send to spam).

**Limits:** one e-mail per address in 7 days (`duplicate`), 20 e-mails in 24
hours for everyone together (`capped`), up to 5 attempts per e-mail. Statuses:
`queued` (sent to pg_net, waiting for Resend's answer), `sent`, `failed`,
`duplicate`, `capped`, `not_configured`.

**Troubleshooting:**

```sql
select status, last_error from private.lead_notifications order by lead_id desc limit 5;
```

- `not_configured`: a secret is missing. Check the names (never the values):
  `select name from vault.secrets where name in ('resend_api_key', 'lead_notify_to');`
- `failed` with `HTTP 401` or `403`: the key is wrong or revoked. Replace it:
  `select vault.update_secret((select id from vault.secrets where name = 'resend_api_key'), '<new key>');`
- `failed` with `HTTP 422`: Resend refused the sender or the recipient (the
  test sender only writes to the Resend account's own address).
- `queued` with a `last_error`: Resend did not answer, or answered 429 or 5xx;
  the cron job sends it again with the same Idempotency-Key, so a slow first
  attempt never arrives twice.

**Stop:** delete the key (`delete from vault.secrets where name = 'resend_api_key';`)
and new leads are only marked `not_configured`. `select cron.unschedule('lead-email-retry');`
stops the retries. Tour feedback never sends a per-row e-mail; it is anonymous
free text.
