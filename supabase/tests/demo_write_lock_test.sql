-- pgTAP: the shared demo is read-only at the table level, registered users are
-- not affected, and the hourly reset repairs earlier demo writes.
-- Self-contained; rolls back.
begin;
create extension if not exists pgtap;
select plan(16);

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

-- --- fixture: one sample company, a demo manager and admin, a registered manager
insert into auth.users (id, email) values
  ('dddd7000-0000-4000-8000-000000000001', 'tap-lock-demo-mgr@demo.local'),
  ('dddd7000-0000-4000-8000-000000000002', 'tap-lock-demo-adm@demo.local'),
  ('dddd7000-0000-4000-8000-000000000003', 'tap-lock-real@example.com'),
  ('dddd7000-0000-4000-8000-000000000004', 'tap-lock-demo-viewer@demo.local');
select set_config('app.allow_privileged_profile_change', 'on', true);
update public.profiles set is_demo = true, role = 'manager'
  where id = 'dddd7000-0000-4000-8000-000000000001';
update public.profiles set is_demo = true, role = 'admin'
  where id = 'dddd7000-0000-4000-8000-000000000002';
update public.profiles set role = 'manager'
  where id = 'dddd7000-0000-4000-8000-000000000003';
update public.profiles set is_demo = true, role = 'viewer'
  where id = 'dddd7000-0000-4000-8000-000000000004';
select set_config('app.allow_privileged_profile_change', 'off', true);

insert into public.entities (id, name, slug, is_sample) values
  ('eeee7000-0000-4000-8000-000000000001', 'TAP Lock Sample', 'tap-lock-sample', true);
insert into public.entity_members (entity_id, user_id) values
  ('eeee7000-0000-4000-8000-000000000001', 'dddd7000-0000-4000-8000-000000000001'),
  ('eeee7000-0000-4000-8000-000000000001', 'dddd7000-0000-4000-8000-000000000002'),
  ('eeee7000-0000-4000-8000-000000000001', 'dddd7000-0000-4000-8000-000000000003'),
  ('eeee7000-0000-4000-8000-000000000001', 'dddd7000-0000-4000-8000-000000000004');
insert into public.accounts (id, entity_id, code, name, type) values
  ('aaaa7000-0000-4000-8000-000000000001', 'eeee7000-0000-4000-8000-000000000001', '5000', 'Utilities', 'expense');
insert into public.ingest_batches
  (id, entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status)
values
  ('bbbb7000-0000-4000-8000-000000000001', 'eeee7000-0000-4000-8000-000000000001',
   'dddd7000-0000-4000-8000-000000000003', 'manual', 'facility-costs-2026-10.csv',
   'ingest/f.csv', repeat('c', 64), '2026-10-01', 'awaiting_review');

-- A SECURITY DEFINER function that forgot its own demo check.
create or replace function pg_temp.unguarded_rename() returns void
language sql security definer as $$
  update public.accounts set name = 'Hacked' where id = 'aaaa7000-0000-4000-8000-000000000001'
$$;
grant execute on function pg_temp.unguarded_rename() to authenticated;

-- --- the demo manager and admin are refused, whichever path they take ---
select pg_temp.act_as('dddd7000-0000-4000-8000-000000000001');

select throws_ok(
  $$ select public.set_entity_ruleset('eeee7000-0000-4000-8000-000000000001',
       '{"auto_approve": true}'::jsonb) $$,
  '42501', null, 'demo manager cannot save checking rules');
select throws_ok(
  $$ select public.reject_batch('bbbb7000-0000-4000-8000-000000000001') $$,
  '42501', null, 'demo manager cannot reject the showcase batch');
select throws_ok(
  $$ select public.recheck_batch('bbbb7000-0000-4000-8000-000000000001') $$,
  '42501', null, 'demo manager cannot re-check the showcase batch');
select throws_ok(
  $$ select public.upsert_accounts('eeee7000-0000-4000-8000-000000000001',
       '[{"code": "5000", "name": "Hacked", "type": "expense"}]'::jsonb) $$,
  '42501', null, 'demo manager cannot edit the chart of accounts');
select throws_ok(
  $$ select pg_temp.unguarded_rename() $$,
  '42501', null, 'a definer function without its own guard is refused too');

select pg_temp.act_as('dddd7000-0000-4000-8000-000000000002');

select throws_ok(
  $$ select public.remove_org_member('eeee7000-0000-4000-8000-000000000001',
       'dddd7000-0000-4000-8000-000000000004') $$,
  '42501', null, 'demo admin cannot remove a member');
select throws_ok(
  $$ select public.admin_set_user_active('dddd7000-0000-4000-8000-000000000004', false) $$,
  '42501', null, 'demo admin cannot deactivate another demo user');
select throws_ok(
  $$ delete from public.ingest_batches where id = 'bbbb7000-0000-4000-8000-000000000001' $$,
  '42501', null, 'demo admin cannot delete a batch');

select pg_temp.act_owner();
select is(
  (select status::text from public.ingest_batches where id = 'bbbb7000-0000-4000-8000-000000000001'),
  'awaiting_review', 'the showcase batch is untouched');
select is(
  (select name from public.accounts where id = 'aaaa7000-0000-4000-8000-000000000001'),
  'Utilities', 'the account name is untouched');

-- --- a registered manager keeps working ---
select pg_temp.act_as('dddd7000-0000-4000-8000-000000000003');
select lives_ok(
  $$ select public.upsert_accounts('eeee7000-0000-4000-8000-000000000001',
       '[{"code": "5000", "name": "Utilities and energy", "type": "expense"}]'::jsonb) $$,
  'a registered manager can still edit accounts');
select lives_ok(
  $$ select public.reject_batch('bbbb7000-0000-4000-8000-000000000001') $$,
  'and reject a batch');

-- --- the reset repairs what demo visitors changed before the lock ---
select pg_temp.act_owner();
alter table public.validation_rulesets disable trigger validation_rulesets_demo_read_only;
alter table public.profiles disable trigger profiles_demo_read_only;
insert into public.validation_rulesets (entity_id, version, rules, is_active, created_by)
values ('eeee7000-0000-4000-8000-000000000001', 1, '{"auto_approve": false}', false,
        'dddd7000-0000-4000-8000-000000000003'),
       ('eeee7000-0000-4000-8000-000000000001', 2, '{"auto_approve": true}', true,
        'dddd7000-0000-4000-8000-000000000001');
select set_config('app.allow_privileged_profile_change', 'on', true);
update public.profiles set is_active = false where id = 'dddd7000-0000-4000-8000-000000000004';
select set_config('app.allow_privileged_profile_change', 'off', true);
alter table public.validation_rulesets enable trigger validation_rulesets_demo_read_only;
alter table public.profiles enable trigger profiles_demo_read_only;
insert into public.pipeline_events (entity_id, batch_id, stage, actor, detail)
values ('eeee7000-0000-4000-8000-000000000001', 'bbbb7000-0000-4000-8000-000000000001',
        'rejected', 'dddd7000-0000-4000-8000-000000000001', '{}');

select private.reset_demo_state();

select is(
  (select count(*)::int from public.validation_rulesets r join public.profiles p on p.id = r.created_by
    where p.is_demo),
  0, 'rules saved by a demo identity are removed');
select is(
  (select version from public.validation_rulesets
    where entity_id = 'eeee7000-0000-4000-8000-000000000001' and is_active),
  1, 'the newest remaining ruleset is active again');
select is(
  (select status::text from public.ingest_batches where id = 'bbbb7000-0000-4000-8000-000000000001'),
  'awaiting_review', 'a showcase batch rejected by a demo identity is back in review');
select ok(
  (select is_active from public.profiles where id = 'dddd7000-0000-4000-8000-000000000004'),
  'a deactivated demo user is active again');

select * from finish();
rollback;
