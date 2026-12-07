-- pgTAP: abuse limits (migration 20261207000004).
--
-- Leads and tour feedback arrive only through validated functions for
-- signed-in callers; an account owns at most 3 companies; the demo gate has a
-- ceiling for all addresses together; a shared demo account keeps its e-mail.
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

-- The SQLSTATE a statement raises as the current role, or 'ok'.
create or replace function pg_temp.sqlstate_of(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;

insert into auth.users (id, email) values
  ('dddd6000-0000-4000-8000-000000000001', 'tap-abuse@example.com');

-- ========================================================================
-- 1. No direct inserts.
-- ========================================================================
select set_config('role', 'anon', true);
select is(pg_temp.sqlstate_of($$ insert into public.leads (email, source) values ('a@b.co', 'x') $$),
  '42501', 'anon cannot insert a lead');
select is(pg_temp.sqlstate_of($$ insert into public.tour_feedback (helpful) values (true) $$),
  '42501', 'anon cannot insert tour feedback');
select is(pg_temp.sqlstate_of($$ select public.request_contact('a@b.co') $$),
  '42501', 'anon cannot call request_contact');
select pg_temp.act_owner();

select pg_temp.act_as('dddd6000-0000-4000-8000-000000000001');
select is(pg_temp.sqlstate_of($$ insert into public.leads (email, source) values ('a@b.co', 'x') $$),
  '42501', 'a signed-in user cannot insert a lead directly');
select pg_temp.act_owner();

select is(pg_temp.sqlstate_of($$ insert into public.tour_feedback (step) values (repeat('x', 65)) $$),
  '23514', 'a feedback step longer than 64 characters is refused');

-- ========================================================================
-- 2. The tour's e-mail and feedback.
-- ========================================================================
select pg_temp.act_as('dddd6000-0000-4000-8000-000000000001');
select is(public.request_contact('A@B.co '), 'ok', 'a valid address is taken');
select is(public.request_contact('a@b.co'), 'ok', 'the same address again is fine');
select is(public.request_contact('name@localhost'), 'bad_email', 'an address without a domain is refused');
select is(public.request_contact('manager@demo.local'), 'bad_email', 'a demo address is not a lead');
select is(public.send_tour_feedback(false, '  more charts please ', 'end'), 'ok', 'feedback is stored');
select is(public.send_tour_feedback(true, repeat('x', 2001), 'end'), 'too_long', 'a note over 2,000 characters is refused');
select pg_temp.act_owner();

select is(
  (select array_agg(email || ':' || source) from public.leads where email = 'a@b.co'),
  array['a@b.co:tour'], 'the address is stored once, trimmed and lower-cased, as a tour lead');

-- An hour's ceiling across everyone.
insert into public.leads (email, source)
select 'tap' || g || '@example.com', 'tour' from generate_series(1, 30) g;
select pg_temp.act_as('dddd6000-0000-4000-8000-000000000001');
select is(public.request_contact('one.more@example.com'), 'busy', 'past 30 tour leads an hour the form says busy');
select pg_temp.act_owner();

-- ========================================================================
-- 3. Up to 3 companies per account.
-- ========================================================================
select pg_temp.act_as('dddd6000-0000-4000-8000-000000000001');
select public.create_my_entity('TAP one', 'own');
select public.create_my_entity('TAP two', 'own');
select public.create_my_entity('TAP three', 'own');
select is(pg_temp.sqlstate_of($$ select public.create_my_entity('TAP four', 'own') $$),
  '54000', 'a fourth company is refused');
select pg_temp.act_owner();

-- ========================================================================
-- 4. The demo gate's overall ceiling.
-- ========================================================================
insert into private.demo_gate_log (ip_hash, kind)
select md5(g::text), 'enter' from generate_series(1, 300) g;
select set_config('role', 'service_role', true);
select is(public.demo_session_gate('enter', repeat('f', 32), 'fresh.visitor@example.com'), 'rate_limited',
  'past 300 entries in 10 minutes from all addresses the gate says rate_limited');
reset role;

-- ========================================================================
-- 5. A shared demo account keeps its e-mail.
-- ========================================================================
select is(pg_temp.sqlstate_of($$ update auth.users set email_change = 'x@y.z' where email = 'demo@demo.local' $$),
  '42501', 'a demo account''s e-mail cannot be changed');

select * from finish();
rollback;
