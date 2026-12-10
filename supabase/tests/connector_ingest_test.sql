-- pgTAP: connectors behave as the page says (migration 20261207000003).
--
-- An odd value is a row error, not a failed delivery; a missing currency is
-- the company's; the same file under a new delivery id is a duplicate; a
-- delivery that works clears the connector's error; an upload without a
-- Currency column reads as the base currency; a re-synced sheet month loads
-- although sheet_months still points at the version it replaces, and an older
-- version is refused once a newer one is loaded; fetch errors never quote the
-- fetched text. Self-contained; rolls back.
begin;
create extension if not exists pgtap;
select plan(13);

create or replace function pg_temp.act_as(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid::text, 'role', 'authenticated')::text, true);
end;
$$;

create or replace function pg_temp.act_owner() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  reset role;
end;
$$;

insert into auth.users (id, email) values ('dddd9000-0000-4000-8000-000000000001', 'tap-connector-ingest@example.com');
select set_config('app.allow_privileged_profile_change', 'on', true);
update public.profiles set role = 'manager' where id = 'dddd9000-0000-4000-8000-000000000001';
select set_config('app.allow_privileged_profile_change', 'off', true);
insert into public.entities (id, name, slug, owner_id, base_currency) values
  ('eeee9000-0000-4000-8000-000000000001', 'TAP Connector Ingest', 'tap-connector-ingest',
   'dddd9000-0000-4000-8000-000000000001', 'EUR');
insert into public.entity_members (entity_id, user_id) values
  ('eeee9000-0000-4000-8000-000000000001', 'dddd9000-0000-4000-8000-000000000001');
insert into public.accounts (entity_id, code, name, type) values
  ('eeee9000-0000-4000-8000-000000000001', '5000', 'Utilities', 'expense'),
  ('eeee9000-0000-4000-8000-000000000001', '2000', 'Payables', 'liability');
insert into public.connectors (id, entity_id, owner_id, kind, name, status, config, webhook_secret, last_error) values
  ('cccc9000-0000-4000-8000-000000000001', 'eeee9000-0000-4000-8000-000000000001', 'dddd9000-0000-4000-8000-000000000001',
   'webhook', 'ERP push', 'error', '{}', repeat('a', 64), 'the last delivery could not be stored'),
  ('cccc9000-0000-4000-8000-000000000002', 'eeee9000-0000-4000-8000-000000000001', 'dddd9000-0000-4000-8000-000000000001',
   'url', 'Costs sheet', 'active', '{"url":"https://docs.google.com/spreadsheets/d/x/export?format=csv"}', null, null);

-- ========================================================================
-- 1. A webhook delivery with odd values.
-- ========================================================================
create temp table r1 as
select public.ingest_connector_rows(
  'cccc9000-0000-4000-8000-000000000001', 'delivery-1', 'erp.csv', repeat('e', 64), '2026-10-01',
  '[{"account_code":"5000","txn_date":"2026-10-02","debit":"120.50","credit":"0","raw":{"Account":"5000"}},
    {"account_code":"2000","txn_date":"2026-13-40","debit":"","credit":"abc","raw":"not an object"}]'::jsonb) as r;

select is((select r ->> 'status' from r1), 'created', 'a delivery with an unreadable date and amount is still staged');
select is(
  (select jsonb_agg(jsonb_build_array(s.txn_date, s.credit, s.currency) order by s.row_num)
   from public.journal_staging s where s.batch_id = (select (r ->> 'batch_id')::uuid from r1)),
  '[["2026-10-02", 0, "EUR"], [null, null, "EUR"]]'::jsonb,
  'unreadable values become null (the transform reports them) and a missing currency is the company''s');
select is((select r ->> 'batch_status' from r1), 'awaiting_review', 'the answer says where the batch went');
select is(
  (select status::text || coalesce(last_error, '') from public.connectors where id = 'cccc9000-0000-4000-8000-000000000001'),
  'active', 'a delivery that works clears the connector''s error');

select is(
  (select public.ingest_connector_rows(
     'cccc9000-0000-4000-8000-000000000001', 'delivery-2', 'erp.csv', repeat('e', 64), '2026-10-01', '[]'::jsonb)),
  jsonb_build_object('status', 'duplicate', 'batch_id', (select r ->> 'batch_id' from r1)),
  'the same file under a new delivery id is a duplicate of the first');
select is(
  (select public.ingest_connector_rows(
     'cccc9000-0000-4000-8000-000000000001', 'delivery-1', 'erp.csv', repeat('f', 64), '2026-10-01', '[]'::jsonb)) ->> 'status',
  'duplicate', 'the same delivery id again is a duplicate');
select throws_ok(
  $$ select public.ingest_connector_rows('cccc9000-0000-4000-8000-000000000001', 'delivery-3', 'x.csv', null, null, '{}'::jsonb) $$,
  '22023', 'rows must be a JSON array', 'a payload that is not a list is the sender''s error');

-- ========================================================================
-- 2. An upload without a Currency column.
-- ========================================================================
insert into public.ingest_batches
  (id, entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status)
values ('bbbb9000-0000-4000-8000-000000000001', 'eeee9000-0000-4000-8000-000000000001',
        'dddd9000-0000-4000-8000-000000000001', 'manual', 'no-currency.csv',
        'ingest/eeee9000-0000-4000-8000-000000000001/1.csv', repeat('1', 64), '2026-09-01', 'queued');
select pg_temp.act_as('dddd9000-0000-4000-8000-000000000001');
select public.process_uploaded_rows('bbbb9000-0000-4000-8000-000000000001',
  '[{"account_code":"5000","txn_date":"2026-09-03","debit":10,"credit":0,"currency":null,"raw":{}},
    {"account_code":"2000","txn_date":"2026-09-03","debit":0,"credit":10,"currency":" usd ","raw":{}}]'::jsonb);
select pg_temp.act_owner();
select is(
  (select array_agg(currency::text order by row_num) from public.journal_staging where batch_id = 'bbbb9000-0000-4000-8000-000000000001'),
  array['EUR', 'USD']::text[],
  'an upload without a currency reads as the base currency; a given one is cleaned up');

-- ========================================================================
-- 3. A sheet month synced again.
-- ========================================================================
create or replace function pg_temp.sheet_version(p_id uuid, p_ext text, p_amount numeric, p_age interval) returns void
language plpgsql as $$
begin
  insert into public.ingest_batches
    (id, entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status, created_at)
  values (p_id, 'eeee9000-0000-4000-8000-000000000001', 'dddd9000-0000-4000-8000-000000000001', 'url',
          'costs-2026-11.csv', 'connector/sheet/' || p_ext, md5(p_ext) || md5(p_ext), '2026-11-01', 'queued', now() - p_age);
  insert into public.connector_files (connector_id, entity_id, external_id, file_name, batch_id)
  values ('cccc9000-0000-4000-8000-000000000002', 'eeee9000-0000-4000-8000-000000000001', p_ext, 'costs-2026-11.csv', p_id);
  insert into public.journal_staging
    (batch_id, entity_id, row_num, account_code, txn_date, description, debit, credit, currency, raw)
  values (p_id, 'eeee9000-0000-4000-8000-000000000001', 1, '5000', '2026-11-04', 'power', p_amount, 0, 'EUR', '{}'),
         (p_id, 'eeee9000-0000-4000-8000-000000000001', 2, '2000', '2026-11-04', 'power', 0, p_amount, 'EUR', '{}');
  perform private.transform_batch(p_id);
end;
$$;

-- Version 1 arrived an hour ago and is loaded; sheet_months points at it.
select pg_temp.sheet_version('bbbb9000-0000-4000-8000-000000000011', '1-v1', 300, interval '1 hour');
select private.load_batch('bbbb9000-0000-4000-8000-000000000011');
insert into private.sheet_months (connector_id, period, content_hash, batch_id)
values ('cccc9000-0000-4000-8000-000000000002', '2026-11-01', 'v1', 'bbbb9000-0000-4000-8000-000000000011');

-- Version 2 arrives; auto-approval loads it before sheet_months is updated.
select pg_temp.sheet_version('bbbb9000-0000-4000-8000-000000000012', '2-v2', 450, interval '0');
select is(
  (select private.load_batch('bbbb9000-0000-4000-8000-000000000012')),
  '{"rows_loaded": 2, "rows_superseded": 2}'::jsonb,
  'the new version of a month loads while sheet_months still points at the old one, and replaces it');
select is(
  (select sum(debit) from public.journal_entries
   where entity_id = 'eeee9000-0000-4000-8000-000000000001' and period = '2026-11-01'),
  450::numeric, 'only the new version is in the reports');
select throws_ok(
  $$ select private.load_batch('bbbb9000-0000-4000-8000-000000000011') $$,
  '22023', 'a newer version of Nov 2026 from this sheet is already loaded — reject this one',
  'the older version is refused once the newer one is loaded');

-- ========================================================================
-- 4. A fetch answer that isn't a usable CSV.
-- ========================================================================
select is(
  (select private.process_url_fetch(row(-1, 'cccc9000-0000-4000-8000-000000000002', null, false, now())::private.url_fetches,
     200, E'secret-token-123,other\nx,y\n', '{}'::jsonb, false, null)) ->> 'message',
  'no rows found — the first line must be a header with an account column and a date column',
  'the error does not quote what the link returned');
select ok(
  (select last_error from public.connectors where id = 'cccc9000-0000-4000-8000-000000000002') not like '%secret-token%',
  'neither does the error kept on the connector');

select * from finish();
rollback;
