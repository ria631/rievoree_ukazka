-- pgTAP: lead e-mails (migration 20261210000001).
--
-- A new lead queues one e-mail to the owner through pg_net, with the key from
-- Vault. Without a key nothing is sent; the same address twice in 7 days and
-- more than 20 e-mails a day are held back; the retry job settles answers; a
-- failing mailer never fails the lead insert; no API role reads the outbox.
-- Self-contained; rolls back, so pg_net never sends anything.
begin;
create extension if not exists pgtap;
select plan(25);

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

-- The outbox row of the newest lead with this address.
create or replace function pg_temp.note(p_email text) returns private.lead_notifications
language sql as $$
  select n.* from private.lead_notifications n
  join public.leads l on l.id = n.lead_id
  where l.email = p_email
  order by n.lead_id desc limit 1
$$;

-- The request pg_net would send for that lead, body decoded.
create or replace function pg_temp.request(p_email text)
returns table (url text, headers jsonb, body jsonb)
language sql as $$
  select q.url, q.headers, convert_from(q.body, 'UTF8')::jsonb
  from net.http_request_queue q
  where q.id = (pg_temp.note(p_email)).request_id
$$;

-- pg_net's answer to a lead's request, as the background worker would store it.
create or replace function pg_temp.answer(p_email text, p_status integer, p_content text, p_timed_out boolean)
returns void
language plpgsql as $$
declare
  v_req bigint := (pg_temp.note(p_email)).request_id;
begin
  delete from net.http_request_queue where id = v_req;
  insert into net._http_response (id, status_code, content, timed_out)
  values (v_req, p_status, p_content, p_timed_out);
end;
$$;

delete from vault.secrets where name in ('resend_api_key', 'lead_notify_to', 'lead_notify_url', 'lead_notify_from');
delete from private.lead_notifications;
create temp table queue_before as select count(*) as n from net.http_request_queue;


-- (a) Not configured: the lead is stored, nothing is sent ---------------------
select lives_ok(
  $$insert into public.leads (email, source) values ('tap-lead-a@example.com', 'demo')$$,
  'without Vault secrets the lead insert still commits');
select is((pg_temp.note('tap-lead-a@example.com')).status, 'not_configured',
  'without a key the outbox says not_configured');
select is((select count(*) from net.http_request_queue), (select n from queue_before),
  'without a key pg_net gets no request');


-- (b) Configured: one request with the lead as reply-to ------------------------
select vault.create_secret('test-key-not-real', 'resend_api_key');
select vault.create_secret('owner@example.com', 'lead_notify_to');
select vault.create_secret('http://127.0.0.1:9/emails', 'lead_notify_url');

insert into public.leads (email, source) values ('tap-lead-b@example.com', 'tour');

select is(
  (select row(n.status, n.request_id is not null, n.attempts) from pg_temp.note('tap-lead-b@example.com') n),
  row('queued'::text, true, 1),
  'a new lead is queued with one attempt and a pg_net request');
select is((select url from pg_temp.request('tap-lead-b@example.com')), 'http://127.0.0.1:9/emails',
  'the request goes to the configured URL');
select is(
  (select headers ->> 'Idempotency-Key' from pg_temp.request('tap-lead-b@example.com')),
  'xray-lead-' || (select id from public.leads where email = 'tap-lead-b@example.com'),
  'the Idempotency-Key is xray-lead-<lead id>');
select is((select headers ->> 'Authorization' from pg_temp.request('tap-lead-b@example.com')),
  'Bearer test-key-not-real', 'the key comes from Vault');
select is(
  (select row(body ->> 'reply_to', body -> 'to') from pg_temp.request('tap-lead-b@example.com')),
  row('tap-lead-b@example.com'::text, '["owner@example.com"]'::jsonb),
  'the owner receives it and a reply goes to the lead');
select is(
  (select array_agg(k order by k) from pg_temp.request('tap-lead-b@example.com'), jsonb_object_keys(body) k),
  array['from', 'reply_to', 'subject', 'text', 'to'],
  'the e-mail has only from, to, reply_to, subject and text');
select ok(
  (select body ->> 'text' like '%tap-lead-b@example.com%' and body ->> 'text' like '%guided tour%'
   from pg_temp.request('tap-lead-b@example.com')),
  'the text names the address and where it was left');

-- The same address again (any case) within 7 days.
insert into public.leads (email, source) values ('TAP-Lead-B@Example.com', 'demo');
select is(
  (select row(n.status, n.request_id) from pg_temp.note('TAP-Lead-B@Example.com') n),
  row('duplicate'::text, null::bigint),
  'the same address within 7 days is a duplicate and sends nothing');

-- At most 20 e-mails in 24 hours.
insert into public.leads (email, source)
select 'tap-cap-' || g || '@example.com', 'tour' from generate_series(1, 25) g;
select is((select count(*)::int from private.lead_notifications where status = 'queued'), 20,
  '25 more addresses: 20 queued in total');
select is((select count(*)::int from private.lead_notifications where status = 'capped'), 6,
  'the rest are capped');


-- (B22.2) Retries settle pg_net's answers ---------------------------------------
delete from private.lead_notifications;
insert into public.leads (email, source)
select 'tap-retry-' || g || '@example.com', 'demo' from generate_series(1, 6) g;
create temp table req_before as
  select l.email, n.request_id from private.lead_notifications n join public.leads l on l.id = n.lead_id;

select pg_temp.answer('tap-retry-1@example.com', 200, '{"id":"x"}', false);
select pg_temp.answer('tap-retry-2@example.com', 503, 'unavailable', false);
select pg_temp.answer('tap-retry-3@example.com', 422, '{"message":"Invalid reply_to"}', false);
update private.lead_notifications set last_attempt_at = now() - interval '20 minutes'
  where lead_id = (pg_temp.note('tap-retry-4@example.com')).lead_id;
update private.lead_notifications set attempts = 5
  where lead_id = (pg_temp.note('tap-retry-5@example.com')).lead_id;
select pg_temp.answer('tap-retry-5@example.com', null, null, true);

select private.retry_lead_notifications();

select is((pg_temp.note('tap-retry-1@example.com')).status, 'sent', '2xx → sent');
select is(
  (select row(n.status, n.attempts, n.request_id <> b.request_id, n.last_error like 'HTTP 503%')
   from pg_temp.note('tap-retry-2@example.com') n, req_before b where b.email = 'tap-retry-2@example.com'),
  row('queued'::text, 2, true, true),
  '5xx → sent again (second attempt, new request)');
select is(
  (select row(n.status, n.last_error) from pg_temp.note('tap-retry-3@example.com') n),
  row('failed'::text, 'HTTP 422: {"message":"Invalid reply_to"}'::text),
  'another 4xx → failed, with the status and the answer');
select is(
  (select row(n.status, n.attempts) from pg_temp.note('tap-retry-4@example.com') n),
  row('queued'::text, 2),
  'no answer after 15 minutes → sent again');
select is(
  (select row(n.status, n.last_error) from pg_temp.note('tap-retry-5@example.com') n),
  row('failed'::text, 'timed out'::text),
  'a timeout on the fifth attempt → failed');
select is(
  (select row(n.status, n.attempts, n.request_id = b.request_id)
   from pg_temp.note('tap-retry-6@example.com') n, req_before b where b.email = 'tap-retry-6@example.com'),
  row('queued'::text, 1, true),
  'a request still in flight waits');


-- (c) A failing mailer never fails the lead insert ------------------------------
delete from private.lead_notifications;
create or replace function private.send_lead_email(p_lead_id bigint) returns bigint
language plpgsql as $$ begin raise exception 'boom'; end; $$;

select lives_ok(
  $$insert into public.leads (email, source) values ('tap-lead-c@example.com', 'tour')$$,
  'a mailer that raises does not fail the lead insert');
select is(
  (select row(n.status, n.request_id, n.last_error) from pg_temp.note('tap-lead-c@example.com') n),
  row('queued'::text, null::bigint, 'boom'::text),
  'the error is kept and the retry job sends it again');


-- (d) No API role reads the outbox or runs the jobs -----------------------------
set local role anon;
select is(pg_temp.sqlstate_of('select * from private.lead_notifications'), '42501',
  'anon cannot read the outbox');
reset role;
set local role authenticated;
select is(pg_temp.sqlstate_of('select * from private.lead_notifications'), '42501',
  'authenticated cannot read the outbox');
select is(pg_temp.sqlstate_of('select private.retry_lead_notifications()'), '42501',
  'authenticated cannot run the retry job');
reset role;


-- (B22.4) Tour feedback sends no per-row e-mail ---------------------------------
select is(
  (select count(*)::int from pg_trigger where tgrelid = 'public.tour_feedback'::regclass and not tgisinternal),
  0, 'tour_feedback has no trigger');

select * from finish();
rollback;
