-- pgTAP: the review actions. Approve refuses a batch with a stopped account
-- until the reviewer accepts it; the preview lists the uploads a file may
-- replace, and it replaces one only when the reviewer names it;
-- reject frees a webhook delivery; a stalled upload does not block the same
-- file; housekeeping fails stalled uploads. Self-contained; rolls back.
begin;
create extension if not exists pgtap;
select plan(17);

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

-- --- fixture: a manager and a viewer of one company -------------------------
insert into auth.users (id, email) values
  ('dddd8000-0000-4000-8000-000000000001', 'tap-review-mgr@example.com'),
  ('dddd8000-0000-4000-8000-000000000002', 'tap-review-viewer@example.com');
select set_config('app.allow_privileged_profile_change', 'on', true);
update public.profiles set role = 'manager' where id = 'dddd8000-0000-4000-8000-000000000001';
update public.profiles set role = 'viewer'  where id = 'dddd8000-0000-4000-8000-000000000002';
select set_config('app.allow_privileged_profile_change', 'off', true);

insert into public.entities (id, name, slug) values
  ('eeee8000-0000-4000-8000-000000000001', 'TAP Review', 'tap-review');
insert into public.entity_members (entity_id, user_id) values
  ('eeee8000-0000-4000-8000-000000000001', 'dddd8000-0000-4000-8000-000000000001'),
  ('eeee8000-0000-4000-8000-000000000001', 'dddd8000-0000-4000-8000-000000000002');
insert into public.accounts (entity_id, code, name, type) values
  ('eeee8000-0000-4000-8000-000000000001', '5000', 'Utilities', 'expense'),
  ('eeee8000-0000-4000-8000-000000000001', '2000', 'Payables', 'liability');

-- Batch 1: loaded earlier in the month. Batch 2: waits, utilities stopped.
insert into public.ingest_batches
  (id, entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status)
values
  ('bbbb8000-0000-4000-8000-000000000001', 'eeee8000-0000-4000-8000-000000000001',
   'dddd8000-0000-4000-8000-000000000001', 'manual', 'october-v1.csv',
   'ingest/eeee8000-0000-4000-8000-000000000001/1.csv', repeat('1', 64), '2026-10-01', 'queued'),
  ('bbbb8000-0000-4000-8000-000000000002', 'eeee8000-0000-4000-8000-000000000001',
   'dddd8000-0000-4000-8000-000000000001', 'manual', 'october-v2.csv',
   'ingest/eeee8000-0000-4000-8000-000000000001/2.csv', repeat('2', 64), '2026-10-01', 'queued');
insert into public.journal_staging
  (batch_id, entity_id, row_num, account_code, txn_date, description, debit, credit, currency, raw)
values
  ('bbbb8000-0000-4000-8000-000000000001', 'eeee8000-0000-4000-8000-000000000001', 1, '5000', '2026-10-05', 'power', 400, 0, 'EUR', '{}'),
  ('bbbb8000-0000-4000-8000-000000000001', 'eeee8000-0000-4000-8000-000000000001', 2, '2000', '2026-10-05', 'power', 0, 400, 'EUR', '{}'),
  ('bbbb8000-0000-4000-8000-000000000002', 'eeee8000-0000-4000-8000-000000000001', 1, '5000', '2026-10-06', 'power', 1600, 0, 'EUR', '{}'),
  ('bbbb8000-0000-4000-8000-000000000002', 'eeee8000-0000-4000-8000-000000000001', 2, '2000', '2026-10-06', 'power', 0, 1600, 'EUR', '{}');
select private.transform_batch('bbbb8000-0000-4000-8000-000000000001');
select private.transform_batch('bbbb8000-0000-4000-8000-000000000002');
select private.load_batch('bbbb8000-0000-4000-8000-000000000001');
update public.ingest_batches set status = 'awaiting_review'
  where id = 'bbbb8000-0000-4000-8000-000000000002';
update public.journal_staging set is_anomaly = true, anomaly_reason = 'four times the usual'
  where batch_id = 'bbbb8000-0000-4000-8000-000000000002' and account_code = '5000';

-- --- preview and accept -----------------------------------------------------
select pg_temp.act_as('dddd8000-0000-4000-8000-000000000001');

select is(
  (select public.batch_load_preview('bbbb8000-0000-4000-8000-000000000002')
     - 'debit' - 'credit' - 'replaces' - 'candidates'),
  '{"rows": 2, "errors": 0, "stopped": 1, "balanced": true, "replaced_rows": 0}'::jsonb,
  'the preview counts rows and the stopped row; a manual upload replaces nothing on its own');
select is(
  (select public.batch_load_preview('bbbb8000-0000-4000-8000-000000000002') -> 'candidates' -> 0 ->> 'file_name'),
  'october-v1.csv', 'the preview offers the month''s loaded upload to replace');
select throws_ok(
  $$ select public.approve_batch('bbbb8000-0000-4000-8000-000000000002') $$,
  '22023', null, 'Approve is refused while an account is stopped');
select is(
  (select public.accept_flagged_account('bbbb8000-0000-4000-8000-000000000002', '5000') ->> 'accepted_rows'),
  '1', 'the manager accepts the stopped account');
select throws_ok(
  $$ select public.accept_flagged_account('bbbb8000-0000-4000-8000-000000000002', '5000') $$,
  '22023', null, 'accepting it again says nothing is stopped');
select lives_ok(
  $$ select public.approve_batch('bbbb8000-0000-4000-8000-000000000002', 'bbbb8000-0000-4000-8000-000000000001') $$,
  'Approve then loads the batch, replacing the version the reviewer named');

select pg_temp.act_owner();
select is(
  (select count(*)::int from public.journal_entries
    where entity_id = 'eeee8000-0000-4000-8000-000000000001' and period = '2026-10-01'),
  2, 'both rows of the new version are in the books, the old version is replaced');
select is(
  (select count(*)::int from public.pipeline_events
    where batch_id = 'bbbb8000-0000-4000-8000-000000000002' and stage = 'anomaly_accepted'
      and actor = 'dddd8000-0000-4000-8000-000000000001'),
  1, 'the acceptance is logged with who accepted it');

-- --- a viewer can do neither ------------------------------------------------
update public.ingest_batches set status = 'awaiting_review'
  where id = 'bbbb8000-0000-4000-8000-000000000001';
update public.journal_staging set is_anomaly = true
  where batch_id = 'bbbb8000-0000-4000-8000-000000000001' and account_code = '5000';
select pg_temp.act_as('dddd8000-0000-4000-8000-000000000002');
select throws_ok(
  $$ select public.accept_flagged_account('bbbb8000-0000-4000-8000-000000000001', '5000') $$,
  '42501', null, 'a viewer cannot accept a stopped account');
select throws_ok(
  $$ select public.batch_load_preview('bbbb8000-0000-4000-8000-000000000001') $$,
  'P0002', null, 'a viewer gets no preview');

-- --- reject frees a webhook delivery ----------------------------------------
select pg_temp.act_owner();
insert into public.connectors (id, entity_id, owner_id, kind, name, webhook_secret) values
  ('cccc8000-0000-4000-8000-000000000001', 'eeee8000-0000-4000-8000-000000000001',
   'dddd8000-0000-4000-8000-000000000001', 'webhook', 'TAP hook', 'local-test-secret');
insert into public.ingest_batches
  (id, entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status)
values
  ('bbbb8000-0000-4000-8000-000000000003', 'eeee8000-0000-4000-8000-000000000001',
   'dddd8000-0000-4000-8000-000000000001', 'webhook', 'webhook-1.csv',
   'connector/cccc8000/1', repeat('3', 64), '2026-11-01', 'awaiting_review');
insert into public.connector_files (connector_id, entity_id, external_id, batch_id) values
  ('cccc8000-0000-4000-8000-000000000001', 'eeee8000-0000-4000-8000-000000000001',
   'delivery-1', 'bbbb8000-0000-4000-8000-000000000003');

select pg_temp.act_as('dddd8000-0000-4000-8000-000000000001');
select public.reject_batch('bbbb8000-0000-4000-8000-000000000003');
select pg_temp.act_owner();
select is(
  (select count(*)::int from public.connector_files where external_id = 'delivery-1'),
  0, 'rejecting a webhook batch frees its delivery, so it can be sent again');

-- --- a stalled upload does not block the same file --------------------------
insert into public.ingest_batches
  (id, entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status, created_at)
values
  ('bbbb8000-0000-4000-8000-000000000004', 'eeee8000-0000-4000-8000-000000000001',
   'dddd8000-0000-4000-8000-000000000001', 'manual', 'stalled.csv',
   'ingest/eeee8000-0000-4000-8000-000000000001/4.csv', repeat('4', 64), '2026-11-01', 'queued',
   now() - interval '10 minutes'),
  ('bbbb8000-0000-4000-8000-000000000005', 'eeee8000-0000-4000-8000-000000000001',
   'dddd8000-0000-4000-8000-000000000001', 'manual', 'fresh.csv',
   'ingest/eeee8000-0000-4000-8000-000000000001/5.csv', repeat('5', 64), '2026-11-01', 'queued',
   now()),
  ('bbbb8000-0000-4000-8000-000000000006', 'eeee8000-0000-4000-8000-000000000001',
   'dddd8000-0000-4000-8000-000000000001', 'manual', 'abandoned.csv',
   'ingest/eeee8000-0000-4000-8000-000000000001/6.csv', repeat('6', 64), '2026-11-01', 'queued',
   now() - interval '2 hours');

select pg_temp.act_as('dddd8000-0000-4000-8000-000000000001');
select is(
  (select public.submit_batch('eeee8000-0000-4000-8000-000000000001',
     'ingest/eeee8000-0000-4000-8000-000000000001/4b.csv', 'stalled.csv', repeat('4', 64), '2026-11-01') ->> 'status'),
  'created', 'the same file uploads again over a stalled upload');
select is(
  (select public.submit_batch('eeee8000-0000-4000-8000-000000000001',
     'ingest/eeee8000-0000-4000-8000-000000000001/5b.csv', 'fresh.csv', repeat('5', 64), '2026-11-01') ->> 'status'),
  'duplicate', 'an upload still in progress is a duplicate');
select throws_ok(
  $$ select public.process_uploaded_rows('bbbb8000-0000-4000-8000-000000000004',
       '[{"account_code": "5000", "txn_date": "2026-11-02", "debit": "1"}]'::jsonb) $$,
  '22023', null, 'rows cannot be added to the replaced upload');

select pg_temp.act_owner();
select is(
  (select status::text from public.ingest_batches where id = 'bbbb8000-0000-4000-8000-000000000004'),
  'failed', 'the stalled upload is marked failed');

select private.run_housekeeping();
select is(
  (select status::text from public.ingest_batches where id = 'bbbb8000-0000-4000-8000-000000000006'),
  'failed', 'housekeeping fails an upload that never received its rows');
select is(
  (select status::text from public.ingest_batches where id = 'bbbb8000-0000-4000-8000-000000000005'),
  'queued', 'and leaves a recent one alone');

select * from finish();
rollback;
