-- pgTAP: private.load_batch loads a whole batch or nothing. It raises while a
-- row has an error or a stopped account, and while debits differ from credits.
-- A re-load is idempotent. A second manual upload for the month needs a
-- reviewer, who may name the upload it replaces. Self-contained; rolled back.
begin;
create extension if not exists pgtap;
select plan(11);

-- --- fixture --------------------------------------------------------------
insert into auth.users (id, email)
values ('11111111-cccc-4ccc-8ccc-000000000001', 'tap-load@test.local');

insert into public.entities (id, name, slug)
values ('22222222-cccc-4ccc-8ccc-000000000001', 'TAP Load', 'tap-load');

insert into public.accounts (id, entity_id, code, name, type) values
  ('aaaaaaaa-cccc-4ccc-8ccc-000000001000', '22222222-cccc-4ccc-8ccc-000000000001', '1000', 'Cash', 'asset'),
  ('aaaaaaaa-cccc-4ccc-8ccc-000000004000', '22222222-cccc-4ccc-8ccc-000000000001', '4000', 'Revenue', 'revenue');

-- Batch A: a good row, a stopped row and a row with an unknown account.
insert into public.ingest_batches
  (id, entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status)
values
  ('33333333-cccc-4ccc-8ccc-0000000000a1', '22222222-cccc-4ccc-8ccc-000000000001',
   '11111111-cccc-4ccc-8ccc-000000000001', 'manual', 'a.csv',
   'ingest/22222222-cccc-4ccc-8ccc-000000000001/a.csv', repeat('e', 64), '2026-06-01', 'queued');

insert into public.journal_staging
  (batch_id, entity_id, row_num, account_code, txn_date, description, debit, credit, currency, raw)
values
  ('33333333-cccc-4ccc-8ccc-0000000000a1', '22222222-cccc-4ccc-8ccc-000000000001', 1, '1000', '2026-06-10', 'cash in', 300, 0, 'EUR', '{}'),
  ('33333333-cccc-4ccc-8ccc-0000000000a1', '22222222-cccc-4ccc-8ccc-000000000001', 2, '4000', '2026-06-11', 'sales',     0, 200, 'EUR', '{}'),
  ('33333333-cccc-4ccc-8ccc-0000000000a1', '22222222-cccc-4ccc-8ccc-000000000001', 3, '9999', '2026-06-12', 'unknown', 50, 0, 'EUR', '{}');

select private.transform_batch('33333333-cccc-4ccc-8ccc-0000000000a1');
-- Simulate the anomaly detector stopping row 2 (the z-score has its own test).
update public.journal_staging set is_anomaly = true
  where batch_id = '33333333-cccc-4ccc-8ccc-0000000000a1' and row_num = 2;

select throws_ok(
  $$ select private.load_batch('33333333-cccc-4ccc-8ccc-0000000000a1') $$,
  '22023', '2 of 3 rows still need attention — accept the stopped accounts and fix the errors, or reject the file',
  'a stopped row and an error row block the whole batch');
select is(
  (select count(*) from public.journal_entries where batch_id = '33333333-cccc-4ccc-8ccc-0000000000a1'),
  0::bigint, 'nothing was loaded');

-- The unknown row is dropped, the stopped one accepted: 300 debit vs 200 credit.
delete from public.journal_staging
  where batch_id = '33333333-cccc-4ccc-8ccc-0000000000a1' and row_num = 3;
update public.journal_staging set is_anomaly = false
  where batch_id = '33333333-cccc-4ccc-8ccc-0000000000a1' and row_num = 2;

select throws_ok(
  $$ select private.load_batch('33333333-cccc-4ccc-8ccc-0000000000a1') $$,
  '22023', 'debits (300.00) and credits (200.00) differ by 100.00 — the books would not balance',
  'an unbalanced batch is refused');

update public.journal_staging set credit = 300
  where batch_id = '33333333-cccc-4ccc-8ccc-0000000000a1' and row_num = 2;
select private.load_batch('33333333-cccc-4ccc-8ccc-0000000000a1');

select is(
  (select count(*) from public.journal_entries where batch_id = '33333333-cccc-4ccc-8ccc-0000000000a1'),
  2::bigint, 'every row of the batch is loaded');
select is(
  (select status::text from public.ingest_batches where id = '33333333-cccc-4ccc-8ccc-0000000000a1'),
  'loaded', 'batch moved to loaded');
select is(
  (select (stats ->> 'rows_loaded')::int from public.ingest_batches where id = '33333333-cccc-4ccc-8ccc-0000000000a1'),
  2, 'stats.rows_loaded = 2');

-- --- idempotency: a second load does not duplicate ------------------------
select private.load_batch('33333333-cccc-4ccc-8ccc-0000000000a1');
select is(
  (select count(*) from public.journal_entries where batch_id = '33333333-cccc-4ccc-8ccc-0000000000a1'),
  2::bigint, 're-load is idempotent');

-- --- a second upload for the month: a reviewer adds or replaces -----------
insert into public.ingest_batches
  (id, entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status)
values
  ('33333333-cccc-4ccc-8ccc-0000000000b1', '22222222-cccc-4ccc-8ccc-000000000001',
   '11111111-cccc-4ccc-8ccc-000000000001', 'manual', 'b.csv',
   'ingest/22222222-cccc-4ccc-8ccc-000000000001/b.csv', repeat('f', 64), '2026-06-01', 'queued');

insert into public.journal_staging
  (batch_id, entity_id, row_num, account_code, txn_date, description, debit, credit, currency, raw)
values
  ('33333333-cccc-4ccc-8ccc-0000000000b1', '22222222-cccc-4ccc-8ccc-000000000001', 1, '1000', '2026-06-15', 'cash in', 777, 0, 'EUR', '{}'),
  ('33333333-cccc-4ccc-8ccc-0000000000b1', '22222222-cccc-4ccc-8ccc-000000000001', 2, '4000', '2026-06-15', 'sales', 0, 777, 'EUR', '{}');

select private.transform_batch('33333333-cccc-4ccc-8ccc-0000000000b1');
select throws_ok(
  $$ select private.load_batch('33333333-cccc-4ccc-8ccc-0000000000b1') $$,
  '22023', 'Jun 2026 already has an upload in the reports — a reviewer decides whether this file adds to it or replaces it',
  'without a reviewer, a second upload for the month is not loaded');
select private.load_batch('33333333-cccc-4ccc-8ccc-0000000000b1',
                          '33333333-cccc-4ccc-8ccc-0000000000a1', true);

select is(
  (select array_agg(distinct batch_id) from public.journal_entries
   where entity_id = '22222222-cccc-4ccc-8ccc-000000000001' and period = '2026-06-01'),
  array['33333333-cccc-4ccc-8ccc-0000000000b1'::uuid], 'the replaced upload''s rows are gone, only the new batch''s remain');
select is(
  (select (stats ->> 'rows_superseded')::int from public.ingest_batches where id = '33333333-cccc-4ccc-8ccc-0000000000b1'),
  2, 'stats.rows_superseded counts the replaced rows');
select is(
  (select sum(debit) - sum(credit) from public.journal_entries
   where entity_id = '22222222-cccc-4ccc-8ccc-000000000001'),
  0::numeric, 'the books balance');

select * from finish();
rollback;
