-- ============================================================================
-- Auto-approve clean uploads — a company setting (rules.auto_approve).
--
-- Until now every batch stopped at awaiting_review and waited for a person,
-- even when the checks found nothing. With auto_approve on in the company's
-- checking rules, a batch loads into the reports on its own — but only when
-- the check really ran and found nothing:
--
--   * no row has a validation error,
--   * no row was stopped as unusual,
--   * every account had enough history to be judged (min_history_periods
--     earlier months in the trailing window — a fresh company is never
--     auto-approved), and an account whose history is flat (stddev 0) still
--     matches that flat value,
--   * debits equal credits.
--
-- Anything else waits for a person exactly as before. The approval is recorded
-- in pipeline_events ('approved', detail.auto = true). Fail-soft: if loading
-- fails (e.g. a newer version of a sheet's month is already loaded), the batch
-- simply stays awaiting_review — the upload itself never fails because of this.
--
-- notify_review is redefined only to skip the "please review" message for a
-- batch that was auto-approved a moment earlier (same function otherwise).
-- ============================================================================

create or replace function private.auto_approve_clean_batch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rules     jsonb;
  v_min_hist  integer;
  v_trailing  integer;
  v_valid     integer;
  v_errors    integer;
  v_flagged   integer;
  v_debit     numeric;
  v_credit    numeric;
  v_unjudged  integer;
  v_result    jsonb;
begin
  select rules into v_rules from public.validation_rulesets where id = new.ruleset_id;
  if not coalesce((v_rules ->> 'auto_approve')::boolean, false) then
    return null;
  end if;
  if coalesce((new.stats ->> 'flagged_accounts')::integer, 1) <> 0 then
    return null;
  end if;

  v_min_hist := coalesce((v_rules -> 'zscore' ->> 'min_history_periods')::integer, 3);
  v_trailing := coalesce((v_rules -> 'zscore' ->> 'trailing_months')::integer, 12);

  select count(*) filter (where s.validation_errors is null),
         count(*) filter (where s.validation_errors is not null),
         count(*) filter (where s.is_anomaly),
         coalesce(sum(s.debit)  filter (where s.validation_errors is null), 0),
         coalesce(sum(s.credit) filter (where s.validation_errors is null), 0)
    into v_valid, v_errors, v_flagged, v_debit, v_credit
  from public.journal_staging s
  where s.batch_id = new.id;

  if v_valid = 0 or v_errors > 0 or v_flagged > 0 or abs(v_debit - v_credit) >= 0.01 then
    return null;
  end if;

  -- Could every account be judged? Same history window as detect_anomalies.
  with cur as (
    select s.account_id, sum(coalesce(s.debit, 0) - coalesce(s.credit, 0)) as m
    from public.journal_staging s
    where s.batch_id = new.id and s.validation_errors is null and s.account_id is not null
    group by s.account_id
  ),
  hist as (
    select je.account_id, je.period, sum(je.debit - je.credit) as m
    from public.journal_entries je
    where je.entity_id = new.entity_id
      and je.period <  new.period
      and je.period >= (new.period - make_interval(months => v_trailing))::date
    group by je.account_id, je.period
  ),
  st as (
    select account_id, count(*) as n, avg(m) as mean, stddev_samp(m) as sd
    from hist group by account_id
  )
  select count(*) into v_unjudged
  from cur c
  left join st on st.account_id = c.account_id
  where coalesce(st.n, 0) < v_min_hist
     or ((st.sd is null or st.sd = 0)
         and abs(c.m - st.mean) > 0.01 * abs(st.mean) + 1);

  if v_unjudged > 0 then
    return null;
  end if;

  begin
    v_result := private.load_batch(new.id);

    update public.journal_staging
      set review_status = 'approved', reviewed_at = now()
    where batch_id = new.id and validation_errors is null and is_anomaly = false;

    insert into public.pipeline_events (entity_id, batch_id, stage, actor, detail)
    values (new.entity_id, new.id, 'approved', null,
            coalesce(v_result, '{}'::jsonb) || jsonb_build_object('auto', true));
  exception when others then
    raise notice 'auto_approve_clean_batch: left batch % for review: %', new.id, sqlerrm;
  end;

  return null;
end;
$$;

comment on function private.auto_approve_clean_batch() is
  'AFTER-UPDATE trigger fn: when detect_anomalies stamps flagged_accounts = 0 on an awaiting_review batch and the company ruleset has auto_approve, load it — only if every row passed, every account had enough history, and debits = credits. Fail-soft.';
revoke all on function private.auto_approve_clean_batch() from public, anon, authenticated;

drop trigger if exists ingest_batches_auto_approve on public.ingest_batches;
create trigger ingest_batches_auto_approve
after update on public.ingest_batches
for each row
when (
  new.status = 'awaiting_review'
  and new.stats ? 'flagged_accounts'
  and not coalesce(old.stats ? 'flagged_accounts', false)
)
execute function private.auto_approve_clean_batch();

create or replace function private.notify_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url     text;
  v_key     text;
  v_flagged integer := coalesce((new.stats ->> 'flagged_accounts')::integer, 0);
  v_payload jsonb;
begin
  -- Auto-approved a moment earlier (ingest_batches_auto_approve fires first,
  -- triggers run in name order): nothing waits for a person, so no "please
  -- review" message.
  if (select b.status from public.ingest_batches b where b.id = new.id) = 'loaded' then
    return null;
  end if;

  -- Endpoint config from Vault. Identical everywhere; only the values differ →
  -- that difference IS the local≠remote guard. Provisioned out-of-band.
  select decrypted_secret into v_url
    from vault.decrypted_secrets where name = 'edge_notify_review_url';
  select decrypted_secret into v_key
    from vault.decrypted_secrets where name = 'edge_service_role_key';

  -- Not configured → skip, visibly-but-soft. NEVER raise (see header: fail-soft).
  if v_url is null or v_key is null then
    raise notice 'notify_review: Vault endpoint not configured, skipping (batch %)', new.id;
    return null;
  end if;

  v_payload := jsonb_build_object(
    'batch_id',         new.id,
    'entity_id',        new.entity_id,
    'period',           new.period,
    'status',           new.status,
    'flagged_accounts', v_flagged,
    'rows_total',       (new.stats ->> 'rows_total')::integer,
    'rows_invalid',     (new.stats ->> 'rows_invalid')::integer
  );

  -- Async POST. pg_net enqueues into net.http_request_queue and its background
  -- worker sends only AFTER this transaction commits — so a rolled-back ETL txn
  -- sends nothing (no phantom notification), and the call never blocks the
  -- worker. The bearer is the service_role JWT (passes the edge fn's verify_jwt).
  perform net.http_post(
    url     => v_url,
    body    => v_payload,
    headers => jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_key
    )
  );

  -- X-ray timeline: "the DB asked for a review notification." The edge fn emits
  -- the matching review_notified once the round-trip actually completes, so the
  -- panel shows request → delivered (mirrors refresh_enqueued → mv_refreshed).
  insert into public.pipeline_events (entity_id, batch_id, stage, detail)
  values (new.entity_id, new.id, 'review_notify_requested',
          jsonb_build_object('flagged_accounts', v_flagged));

  return null; -- AFTER trigger
exception
  -- Fail-soft backstop: ANY error is swallowed so the worker's ETL transaction
  -- survives intact. The plpgsql exception block is a savepoint, so a failure
  -- here also unwinds the http_post enqueue + event insert together (all-or-
  -- nothing for this side effect), never the surrounding ETL work.
  when others then
    raise notice 'notify_review: suppressed error for batch %: %', new.id, sqlerrm;
    return null;
end;
$$;

revoke all on function private.notify_review() from public;
