-- ============================================================================
-- Lead e-mails: when a visitor leaves an address (the demo gate or the tour),
-- the owner gets one plain-text e-mail through Resend, sent from Postgres.
--
--   1. private.lead_notifications is the outbox: one row per lead with what
--      happened to its e-mail. No API role can read or change it.
--   2. An AFTER INSERT trigger on public.leads queues the e-mail with pg_net.
--      It never makes the lead insert fail: any error ends up as a notice or
--      as last_error on the outbox row.
--        * one e-mail per address in 7 days ('duplicate');
--        * at most 20 e-mails in 24 hours for all addresses ('capped');
--        * no key or no recipient in Vault → 'not_configured', nothing sent.
--   3. private.retry_lead_notifications (pg_cron, every 10 minutes) reads the
--      answers: 2xx → 'sent'; a timeout, 429, 5xx or no answer after 15
--      minutes → sent again with the same Idempotency-Key, up to 5 attempts;
--      any other 4xx → 'failed'.
--
-- The key and the addresses live in Vault, never in the repo:
--   resend_api_key   a Resend "Sending access" key
--   lead_notify_to   the owner's inbox
--   lead_notify_url  optional; default https://api.resend.com/emails
--   lead_notify_from optional; default X-Ray <onboarding@resend.dev>
-- The e-mail carries the address, where it was left and when. Never an IP,
-- a hash, a token or feedback text. Tour feedback gets no per-row e-mail.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. The outbox.
-- ----------------------------------------------------------------------------
create table if not exists private.lead_notifications (
  lead_id         bigint primary key references public.leads (id) on delete cascade,
  status          text not null
    check (status in ('queued', 'sent', 'failed', 'duplicate', 'capped', 'not_configured')),
  request_id      bigint,
  attempts        integer not null default 0 check (attempts between 0 and 5),
  last_error      text check (last_error is null or length(last_error) <= 300),
  created_at      timestamptz not null default now(),
  last_attempt_at timestamptz
);
create index if not exists lead_notifications_recent on private.lead_notifications (created_at desc);
create index if not exists lead_notifications_queued on private.lead_notifications (lead_id) where status = 'queued';

revoke all on table private.lead_notifications from public, anon, authenticated;

comment on table private.lead_notifications is
  'Lead e-mail outbox: what happened to the owner''s e-mail for each lead (queued, sent, failed, duplicate, capped, not_configured). Written by the leads trigger and the retry job only.';


-- ----------------------------------------------------------------------------
-- 2. Sending: one pg_net request to Resend. Returns the request id, or null
--    when the key or the recipient is missing.
-- ----------------------------------------------------------------------------
create or replace function private.send_lead_email(p_lead_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key   text;
  v_to    text;
  v_url   text;
  v_from  text;
  v_lead  public.leads;
  v_where text;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key';
  select decrypted_secret into v_to from vault.decrypted_secrets where name = 'lead_notify_to';
  if coalesce(btrim(v_key), '') = '' or coalesce(btrim(v_to), '') = '' then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'lead_notify_url';
  select decrypted_secret into v_from from vault.decrypted_secrets where name = 'lead_notify_from';

  select * into v_lead from public.leads where id = p_lead_id;
  if not found then
    raise exception 'lead % not found', p_lead_id;
  end if;

  v_where := case v_lead.source
    when 'demo' then 'opened the live demo'
    when 'tour' then 'asked to be contacted from the guided tour'
    else 'left an address on the site'
  end;

  return net.http_post(
    url => coalesce(nullif(btrim(v_url), ''), 'https://api.resend.com/emails'),
    body => jsonb_build_object(
      'from', coalesce(nullif(btrim(v_from), ''), 'X-Ray <onboarding@resend.dev>'),
      'to', jsonb_build_array(btrim(v_to)),
      'reply_to', v_lead.email,
      'subject', 'X-Ray: new contact ' || v_lead.email,
      'text', concat_ws(e'\n',
        'Someone ' || v_where || '.',
        '',
        'E-mail: ' || v_lead.email,
        'When:   ' || to_char(v_lead.created_at at time zone 'Europe/Bratislava', 'YYYY-MM-DD HH24:MI') || ' (Bratislava)',
        '',
        'Reply to this e-mail to write to them.')
    ),
    headers => jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || btrim(v_key),
      'Idempotency-Key', 'xray-lead-' || v_lead.id
    ),
    timeout_milliseconds => 10000
  );
end;
$$;

revoke all on function private.send_lead_email(bigint) from public, anon, authenticated;
comment on function private.send_lead_email(bigint) is
  'Queues the owner''s plain-text e-mail about one lead with pg_net (Resend, key from Vault, Idempotency-Key xray-lead-<id>). Returns the request id, or null when Vault has no key or no recipient.';


-- ----------------------------------------------------------------------------
-- 3. The trigger: dedupe, cap, send. Fail-soft.
-- ----------------------------------------------------------------------------
create or replace function private.queue_lead_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email  text := lower(btrim(new.email));
  v_status text;
  v_req    bigint;
  v_error  text;
begin
  begin
    -- Inserts from the gate and the tour can run at the same time.
    perform pg_advisory_xact_lock(hashtext('lead_notifications'));

    if exists (
      select 1
      from private.lead_notifications n
      join public.leads l on l.id = n.lead_id
      where lower(l.email) = v_email
        and n.status in ('queued', 'sent', 'failed')
        and n.created_at > now() - interval '7 days'
    ) then
      v_status := 'duplicate';
    elsif (
      select count(*) from private.lead_notifications
      where status in ('queued', 'sent', 'failed') and created_at > now() - interval '24 hours'
    ) >= 20 then
      v_status := 'capped';
    else
      begin
        v_req := private.send_lead_email(new.id);
        v_status := case when v_req is null then 'not_configured' else 'queued' end;
      exception when others then
        -- The retry job sends it again (request_id stays null).
        v_status := 'queued';
        v_error := left(sqlerrm, 300);
      end;
    end if;

    insert into private.lead_notifications (lead_id, status, request_id, attempts, last_error, last_attempt_at)
    values (new.id, v_status, v_req,
            case when v_status = 'queued' then 1 else 0 end,
            v_error,
            case when v_status = 'queued' then now() end);
  exception when others then
    raise notice 'lead e-mail: suppressed error for lead %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

revoke all on function private.queue_lead_email() from public, anon, authenticated;

drop trigger if exists leads_queue_email on public.leads;
create trigger leads_queue_email
  after insert on public.leads
  for each row execute function private.queue_lead_email();


-- ----------------------------------------------------------------------------
-- 4. Retries: read pg_net's answers, send again or settle.
-- ----------------------------------------------------------------------------
create or replace function private.retry_lead_notifications()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n     private.lead_notifications;
  v_r     record;
  v_req   bigint;
  v_retry boolean;
  v_error text;
begin
  for v_n in
    select * from private.lead_notifications where status = 'queued' order by lead_id
  loop
    begin
      v_retry := false;
      v_error := null;

      if v_n.request_id is null then
        v_retry := true;
        v_error := v_n.last_error;
      else
        select * into v_r from net._http_response where id = v_n.request_id;
        if not found then
          if v_n.last_attempt_at is null or v_n.last_attempt_at < now() - interval '15 minutes' then
            v_retry := true;
            v_error := 'no answer within 15 minutes';
          end if;
        elsif v_r.status_code between 200 and 299 then
          update private.lead_notifications
            set status = 'sent', last_error = null
            where lead_id = v_n.lead_id;
        elsif coalesce(v_r.timed_out, false) or v_r.status_code is null
              or v_r.status_code = 429 or v_r.status_code >= 500 then
          v_retry := true;
          v_error := left(coalesce(
            case when coalesce(v_r.timed_out, false) then 'timed out' end,
            'HTTP ' || v_r.status_code || ': ' || coalesce(v_r.content, ''),
            v_r.error_msg,
            'no answer'), 300);
        else
          update private.lead_notifications
            set status = 'failed',
                last_error = left('HTTP ' || v_r.status_code || ': ' || left(coalesce(v_r.content, ''), 200), 300)
            where lead_id = v_n.lead_id;
        end if;
      end if;

      if v_retry then
        if v_n.attempts >= 5 then
          update private.lead_notifications
            set status = 'failed', last_error = left(coalesce(v_error, 'no answer'), 300)
            where lead_id = v_n.lead_id;
        else
          v_req := private.send_lead_email(v_n.lead_id);
          if v_req is null then
            update private.lead_notifications
              set status = 'not_configured', last_error = null
              where lead_id = v_n.lead_id;
          else
            update private.lead_notifications
              set request_id = v_req, attempts = attempts + 1, last_attempt_at = now(), last_error = v_error
              where lead_id = v_n.lead_id;
          end if;
        end if;
      end if;
    exception when others then
      raise notice 'retry_lead_notifications: lead %: %', v_n.lead_id, sqlerrm;
    end;
  end loop;
end;
$$;

revoke all on function private.retry_lead_notifications() from public, anon, authenticated;
comment on function private.retry_lead_notifications() is
  'Cron (lead-email-retry, every 10 min): 2xx → sent; timeout, 429, 5xx or no answer after 15 min → send again with the same Idempotency-Key while attempts < 5; any other 4xx → failed.';

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron unavailable: retry_lead_notifications installed, scheduling skipped.';
    return;
  end if;

  execute 'create extension if not exists pg_cron';

  if exists (select 1 from cron.job where jobname = 'lead-email-retry') then
    perform cron.unschedule('lead-email-retry');
  end if;
  perform cron.schedule(
    'lead-email-retry',
    '*/10 * * * *',
    $job$select private.retry_lead_notifications();$job$
  );
end;
$$;
