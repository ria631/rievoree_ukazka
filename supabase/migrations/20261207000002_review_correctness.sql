-- ============================================================================
-- Review correctness: what a reviewer approves is exactly what reaches the
-- books, the books always balance, and an upload cannot get stuck.
--
-- 1. load_batch loads the whole file or nothing. Every row must be loadable
--    (no errors, no stopped account) and debits must equal credits; otherwise
--    it raises before anything is deleted or inserted. Approve and
--    auto-approval both go through it.
--    A manual upload adds to its month unless the reviewer names the earlier
--    upload it replaces (approve_batch(batch, replaces)). Two different files
--    for one month (a ledger and a cost list) are not versions of each other.
--    Auto-approval leaves a file for review when its month already has a
--    loaded upload, so a person decides between add and replace. A sheet
--    month still replaces the same sheet's earlier version of that month.
-- 2. accept_flagged_account: a reviewer accepts a stopped account ("the number
--    is right"); its rows then load with the rest. Logged in pipeline_events.
-- 3. batch_load_preview: what Approve will do — rows, totals, what blocks it,
--    which upload it replaces on its own (sheet months) and which loaded
--    uploads of the month the reviewer may choose to replace. The replaced set
--    comes from the same function load_batch deletes by, so they never differ.
-- 4. reject_batch frees a webhook delivery's claim, so the sender can send the
--    corrected delivery again (a spreadsheet month keeps its content hash, so
--    the unchanged month is not re-imported every ten minutes).
-- 5. Stuck uploads: submit_batch takes over a manual batch that never received
--    its rows (older than two minutes), process_uploaded_rows refuses rejected
--    and failed batches, and housekeeping marks such batches failed after an
--    hour, which frees the file hash.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Which earlier batches' journal rows loading this batch replaces.
--    A spreadsheet month replaces the same sheet's earlier versions of that
--    month; a month whose sheet was deleted replaces nothing; a manual upload
--    replaces only the upload the reviewer named; a webhook delivery replaces
--    the company's earlier deliveries of the same month.
-- ----------------------------------------------------------------------------
create or replace function private.batches_replaced_by(p_batch_id uuid, p_replaces uuid default null)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_batch public.ingest_batches;
  v_sheet uuid;
begin
  select * into v_batch from public.ingest_batches where id = p_batch_id;
  if not found then
    return;
  end if;

  select cf.connector_id into v_sheet
  from public.connector_files cf
  join public.connectors c on c.id = cf.connector_id
  where cf.batch_id = p_batch_id and c.kind::text = 'url'
  limit 1;

  if v_sheet is not null then
    return query
      select cf.batch_id
      from public.connector_files cf
      join public.ingest_batches b on b.id = cf.batch_id
      where cf.connector_id = v_sheet
        and b.period = v_batch.period
        and cf.batch_id <> p_batch_id;
  elsif v_batch.source::text = 'url' then
    return;
  elsif v_batch.source::text = 'manual' then
    if p_replaces is not null and p_replaces <> p_batch_id then
      return next p_replaces;
    end if;
    return;
  else
    return query
      select b.id
      from public.ingest_batches b
      where b.entity_id = v_batch.entity_id
        and b.period = v_batch.period
        and b.source = v_batch.source
        and b.id <> p_batch_id;
  end if;
end;
$$;

revoke all on function private.batches_replaced_by(uuid, uuid) from public, anon, authenticated;


-- ----------------------------------------------------------------------------
-- 2. load_batch: the whole file or nothing, and only when it balances.
-- ----------------------------------------------------------------------------
drop function if exists private.load_batch(uuid);
create or replace function private.load_batch(
  p_batch_id uuid,
  p_replaces uuid default null,
  p_reviewed boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch    public.ingest_batches;
  v_sheet    uuid;
  v_total    integer;
  v_blocked  integer;
  v_debit    numeric;
  v_credit   numeric;
  v_deleted  integer;
  v_loaded   integer;
begin
  select * into v_batch from public.ingest_batches where id = p_batch_id;
  if not found then
    raise exception 'load_batch: batch % not found', p_batch_id using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(
    hashtext(v_batch.entity_id::text || '|' || v_batch.period::text)
  );

  -- An older version of a sheet's month, once its newer version is loaded.
  select cf.connector_id into v_sheet
  from public.connector_files cf
  join public.connectors c on c.id = cf.connector_id
  where cf.batch_id = p_batch_id and c.kind::text = 'url'
  limit 1;

  if v_sheet is not null and exists (
    select 1 from private.sheet_months sm
    join public.ingest_batches b on b.id = sm.batch_id
    where sm.connector_id = v_sheet and sm.period = v_batch.period
      and sm.batch_id <> p_batch_id and b.status = 'loaded'
  ) then
    raise exception 'a newer version of % from this sheet is already loaded — reject this one',
      to_char(v_batch.period, 'Mon YYYY') using errcode = '22023';
  end if;

  -- Add or replace is a reviewer's decision for a manual upload.
  if p_replaces is not null and not exists (
    select 1 from public.ingest_batches r
    where r.id = p_replaces and r.id <> p_batch_id
      and r.entity_id = v_batch.entity_id and r.period = v_batch.period
      and r.source::text = 'manual' and r.status = 'loaded'
      and v_batch.source::text = 'manual'
  ) then
    raise exception 'only a loaded upload of the same company and month can be replaced'
      using errcode = '22023';
  end if;
  if v_batch.source::text = 'manual' and not coalesce(p_reviewed, false) and exists (
    select 1 from public.ingest_batches o
    where o.entity_id = v_batch.entity_id and o.period = v_batch.period
      and o.source::text = 'manual' and o.status = 'loaded' and o.id <> p_batch_id
  ) then
    raise exception '% already has an upload in the reports — a reviewer decides whether this file adds to it or replaces it',
      to_char(v_batch.period, 'Mon YYYY') using errcode = '22023';
  end if;

  -- The whole file or nothing.
  select count(*)::int,
         (count(*) filter (where s.validation_errors is not null
                              or coalesce(s.is_anomaly, false)
                              or s.account_id is null
                              or s.txn_date is null))::int,
         coalesce(sum(coalesce(s.debit, 0)), 0),
         coalesce(sum(coalesce(s.credit, 0)), 0)
    into v_total, v_blocked, v_debit, v_credit
  from public.journal_staging s
  where s.batch_id = p_batch_id;

  if v_total = 0 then
    raise exception 'this file has no rows to load' using errcode = '22023';
  end if;
  if v_blocked > 0 then
    raise exception '% of % rows still need attention — accept the stopped accounts and fix the errors, or reject the file',
      v_blocked, v_total using errcode = '22023';
  end if;
  if abs(v_debit - v_credit) >= 0.01 then
    raise exception 'debits (%) and credits (%) differ by % — the books would not balance',
      v_debit, v_credit, abs(v_debit - v_credit) using errcode = '22023';
  end if;

  update public.ingest_batches set status = 'loading', updated_at = now() where id = p_batch_id;

  with superseded as (
    delete from public.journal_entries je
    where je.entity_id = v_batch.entity_id
      and je.period = v_batch.period
      and (je.batch_id = p_batch_id
           or je.batch_id in (select private.batches_replaced_by(p_batch_id, p_replaces)))
    returning 1
  )
  select count(*) into v_deleted from superseded;

  with promoted as (
    insert into public.journal_entries
      (entity_id, account_id, batch_id, txn_date, description, debit, credit, currency)
    select s.entity_id, s.account_id, s.batch_id, s.txn_date, s.description,
           coalesce(s.debit, 0), coalesce(s.credit, 0), s.currency
    from public.journal_staging s
    where s.batch_id = p_batch_id
    returning 1
  )
  select count(*) into v_loaded from promoted;

  update public.ingest_batches
    set status = 'loaded',
        stats = stats || jsonb_build_object('rows_loaded', v_loaded, 'rows_superseded', v_deleted),
        updated_at = now()
  where id = p_batch_id;

  return jsonb_build_object('rows_loaded', v_loaded, 'rows_superseded', v_deleted);
end;
$$;

comment on function private.load_batch(uuid, uuid, boolean) is
  'Load a batch into journal_entries: all of its rows or none. Raises unless every row passed, no account is stopped and debits = credits. Replaces the journal rows of private.batches_replaced_by(batch, replaces). Without p_reviewed a manual upload for a month that already has one is refused, so auto-approval leaves it for a person. Advisory-locked on (entity, period).';
revoke all on function private.load_batch(uuid, uuid, boolean) from public, anon, authenticated;


-- ----------------------------------------------------------------------------
-- 2b. approve_batch: the reviewer may name the upload this file replaces.
-- ----------------------------------------------------------------------------
drop function if exists public.approve_batch(uuid);
create or replace function public.approve_batch(p_batch_id uuid, p_replaces uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_batch  public.ingest_batches;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  select * into v_batch from public.ingest_batches where id = p_batch_id for update;
  if not found then
    raise exception 'approve_batch: batch % not found', p_batch_id using errcode = 'P0002';
  end if;

  if not coalesce(
    (select private.is_admin())
    or (
      (select private.user_role()) in ('manager', 'admin')
      and v_batch.entity_id in (select private.my_entity_ids())
    ),
    false
  ) then
    raise exception 'not authorized to approve batches for entity %', v_batch.entity_id
      using errcode = '42501';
  end if;

  if v_batch.status is distinct from 'awaiting_review' then
    raise exception 'batch % is not awaiting_review (status=%)', p_batch_id, v_batch.status
      using errcode = '22023';
  end if;

  v_result := private.load_batch(p_batch_id, p_replaces, true);

  update public.journal_staging
    set review_status = 'approved', reviewed_by = coalesce(reviewed_by, v_uid), reviewed_at = now()
  where batch_id = p_batch_id;

  insert into public.pipeline_events (entity_id, batch_id, stage, actor, detail)
  values (v_batch.entity_id, p_batch_id, 'approved', v_uid,
          v_result || jsonb_strip_nulls(jsonb_build_object('replaces', p_replaces)));

  return jsonb_build_object('status', 'approved', 'batch_id', p_batch_id) || v_result;
end;
$$;

comment on function public.approve_batch(uuid, uuid) is
  'Manager/admin of the company approves a batch waiting for review: loads all of its rows (see private.load_batch). p_replaces names a loaded upload of the same month that this file replaces; without it the file adds to the month.';
revoke all on function public.approve_batch(uuid, uuid) from public, anon;
grant execute on function public.approve_batch(uuid, uuid) to authenticated;


-- ----------------------------------------------------------------------------
-- 3. Accept a stopped account: the reviewer checked it and the number is right.
-- ----------------------------------------------------------------------------
create or replace function public.accept_flagged_account(p_batch_id uuid, p_account_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_batch public.ingest_batches;
  v_rows  integer;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  perform private.deny_if_demo();

  select * into v_batch from public.ingest_batches where id = p_batch_id for update;
  if not found then
    raise exception 'batch % not found', p_batch_id using errcode = 'P0002';
  end if;
  if not coalesce((select private.can_manage_entity(v_batch.entity_id)), false) then
    raise exception 'not authorized to review batches for entity %', v_batch.entity_id
      using errcode = '42501';
  end if;
  if v_batch.status is distinct from 'awaiting_review' then
    raise exception 'batch % is not waiting for review', p_batch_id using errcode = '22023';
  end if;

  update public.journal_staging
    set is_anomaly = false, reviewed_by = v_uid, reviewed_at = now()
  where batch_id = p_batch_id
    and account_code = p_account_code
    and coalesce(is_anomaly, false);
  get diagnostics v_rows = row_count;

  if v_rows = 0 then
    raise exception 'nothing is stopped for account % in this batch', p_account_code
      using errcode = '22023';
  end if;

  insert into public.pipeline_events (entity_id, batch_id, stage, actor, detail)
  values (v_batch.entity_id, p_batch_id, 'anomaly_accepted', v_uid,
          jsonb_build_object('account_code', p_account_code, 'rows', v_rows));

  return jsonb_build_object('accepted_rows', v_rows, 'account_code', p_account_code);
end;
$$;

comment on function public.accept_flagged_account(uuid, text) is
  'Reviewer accepts a stopped account of a batch waiting for review: its rows load with the rest on Approve. Manager+ of the company, not the shared demo. A re-check scores the rows again.';
revoke all on function public.accept_flagged_account(uuid, text) from public, anon;
grant execute on function public.accept_flagged_account(uuid, text) to authenticated;


-- ----------------------------------------------------------------------------
-- 4. What Approve will do, before anyone presses it.
-- ----------------------------------------------------------------------------
create or replace function public.batch_load_preview(p_batch_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_batch      public.ingest_batches;
  v_counts     jsonb;
  v_replaces   jsonb;
  v_candidates jsonb := '[]'::jsonb;
begin
  select * into v_batch from public.ingest_batches where id = p_batch_id;
  if not found
     or not coalesce((select private.can_manage_entity(v_batch.entity_id)), false) then
    raise exception 'batch % not found', p_batch_id using errcode = 'P0002';
  end if;

  select jsonb_build_object(
           'rows',    count(*),
           'errors',  count(*) filter (where s.validation_errors is not null
                                          or s.account_id is null or s.txn_date is null),
           'stopped', count(*) filter (where s.validation_errors is null
                                          and coalesce(s.is_anomaly, false)),
           'debit',   coalesce(sum(coalesce(s.debit, 0)), 0),
           'credit',  coalesce(sum(coalesce(s.credit, 0)), 0))
    into v_counts
  from public.journal_staging s
  where s.batch_id = p_batch_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'batch_id', b.id, 'file_name', b.file_name, 'rows', r.n) order by b.created_at), '[]'::jsonb)
    into v_replaces
  from (
    select je.batch_id, count(*) as n
    from public.journal_entries je
    where je.entity_id = v_batch.entity_id
      and je.period = v_batch.period
      and je.batch_id in (select private.batches_replaced_by(p_batch_id))
    group by je.batch_id
  ) r
  join public.ingest_batches b on b.id = r.batch_id;

  -- A manual upload: the loaded uploads of the month the reviewer may replace.
  if v_batch.source::text = 'manual' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'batch_id', b.id, 'file_name', b.file_name, 'rows', r.n, 'loaded_at', b.updated_at)
             order by b.updated_at desc), '[]'::jsonb)
      into v_candidates
    from public.ingest_batches b
    join lateral (select count(*) as n from public.journal_entries je
                  where je.batch_id = b.id and je.entity_id = b.entity_id and je.period = b.period) r on true
    where b.entity_id = v_batch.entity_id and b.period = v_batch.period
      and b.source::text = 'manual' and b.status = 'loaded' and b.id <> p_batch_id;
  end if;

  return v_counts
    || jsonb_build_object(
         'candidates', v_candidates,
         'balanced', abs((v_counts ->> 'debit')::numeric - (v_counts ->> 'credit')::numeric) < 0.01,
         'replaces', v_replaces,
         'replaced_rows', (select coalesce(sum((x ->> 'rows')::int), 0) from jsonb_array_elements(v_replaces) x));
end;
$$;

comment on function public.batch_load_preview(uuid) is
  'Read-only: rows, errors, stopped rows, debit/credit totals of a batch, the earlier uploads it replaces on its own (sheet months, webhooks) and, for a manual upload, the loaded uploads of the month a reviewer may choose to replace. Manager+ of the company.';
revoke all on function public.batch_load_preview(uuid) from public, anon;
grant execute on function public.batch_load_preview(uuid) to authenticated;


-- ----------------------------------------------------------------------------
-- 5. reject_batch frees a webhook delivery's claim.
-- ----------------------------------------------------------------------------
create or replace function public.reject_batch(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch public.ingest_batches;
begin
  select * into v_batch from public.ingest_batches where id = p_batch_id for update;
  if not found then
    raise exception 'batch % not found', p_batch_id using errcode = 'P0002';
  end if;
  if not coalesce((select private.can_manage_entity(v_batch.entity_id)), false) then
    raise exception 'not authorized to reject batches for entity %', v_batch.entity_id
      using errcode = '42501';
  end if;
  if v_batch.status = 'loaded' then
    raise exception 'batch % is already loaded and cannot be rejected', p_batch_id
      using errcode = '22023';
  end if;

  update public.ingest_batches
    set status = 'rejected', updated_at = now()
  where id = p_batch_id;

  delete from public.connector_files cf
  using public.connectors c
  where cf.batch_id = p_batch_id
    and c.id = cf.connector_id
    and c.kind::text = 'webhook';

  insert into public.pipeline_events (entity_id, batch_id, stage, actor, detail)
  values (v_batch.entity_id, p_batch_id, 'rejected', (select auth.uid()), '{}'::jsonb);

  return jsonb_build_object('status', 'rejected', 'batch_id', p_batch_id);
end;
$$;

revoke all on function public.reject_batch(uuid) from public, anon;
grant execute on function public.reject_batch(uuid) to authenticated;


-- ----------------------------------------------------------------------------
-- 6. submit_batch: a manual upload that never received its rows does not block
--    the same file forever.
-- ----------------------------------------------------------------------------
create or replace function public.submit_batch(
  p_entity_id    uuid,
  p_storage_path text,
  p_file_name    text,
  p_file_hash    text,
  p_period       date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_batch_id uuid;
  v_existing public.ingest_batches;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if p_entity_id is null then
    raise exception 'entity_id is required' using errcode = '22023';
  end if;
  if coalesce(p_file_name, '') = '' then
    raise exception 'file_name is required' using errcode = '22023';
  end if;
  if p_file_hash is null or p_file_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'file_hash must be a sha-256 hex digest' using errcode = '22023';
  end if;
  if p_storage_path is null
     or p_storage_path not like ('ingest/' || p_entity_id::text || '/%') then
    raise exception 'storage_path must be under ingest/%/', p_entity_id
      using errcode = '22023';
  end if;
  if p_period is null then
    raise exception 'period is required' using errcode = '22023';
  end if;

  if not coalesce(
    (select private.is_admin())
    or (
      (select private.user_role()) in ('manager', 'admin')
      and p_entity_id in (select private.my_entity_ids())
    ),
    false
  ) then
    raise exception 'not authorized to submit a batch for entity %', p_entity_id
      using errcode = '42501';
  end if;

  select * into v_existing
  from public.ingest_batches
  where entity_id = p_entity_id
    and file_hash = p_file_hash
    and status not in ('rejected', 'failed')
  limit 1
  for update;

  if found then
    if v_existing.source::text = 'manual'
       and v_existing.status in ('received', 'queued')
       and v_existing.created_at < now() - interval '2 minutes'
       and not exists (select 1 from public.journal_staging s where s.batch_id = v_existing.id)
    then
      update public.ingest_batches
        set status = 'failed',
            error_summary = 'the upload did not finish; the same file was uploaded again',
            updated_at = now()
      where id = v_existing.id;
      insert into public.pipeline_events (entity_id, batch_id, stage, actor, detail)
      values (p_entity_id, v_existing.id, 'failed', v_uid, '{"reason": "stalled upload replaced"}'::jsonb);
    else
      return jsonb_build_object('status', 'duplicate', 'batch_id', v_existing.id);
    end if;
  end if;

  begin
    insert into public.ingest_batches
      (entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status)
    values
      (p_entity_id, v_uid, 'manual', p_file_name, p_storage_path, p_file_hash,
       date_trunc('month', p_period::timestamp)::date, 'queued')
    returning id into v_batch_id;
  exception
    when unique_violation then
      select id into v_batch_id
      from public.ingest_batches
      where entity_id = p_entity_id
        and file_hash = p_file_hash
        and status not in ('rejected', 'failed')
      limit 1;
      return jsonb_build_object('status', 'duplicate', 'batch_id', v_batch_id);
  end;

  insert into public.ingest_queue (batch_id, job_type, payload)
  values (v_batch_id, 'process_batch', '{}'::jsonb);

  return jsonb_build_object('status', 'created', 'batch_id', v_batch_id);
end;
$$;

revoke all on function public.submit_batch(uuid, text, text, text, date) from public, anon;
grant execute on function public.submit_batch(uuid, text, text, text, date) to authenticated;


-- ----------------------------------------------------------------------------
-- 7. process_uploaded_rows: never into a rejected or failed batch.
-- ----------------------------------------------------------------------------
create or replace function public.process_uploaded_rows(
  p_batch_id uuid,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_batch     public.ingest_batches;
  v_transform jsonb;
  v_detect    jsonb;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'rows must be a JSON array' using errcode = '22023';
  end if;

  select * into v_batch from public.ingest_batches where id = p_batch_id for update;
  if not found then
    raise exception 'batch % not found', p_batch_id using errcode = 'P0002';
  end if;

  if not coalesce(
       (select private.is_admin())
       or ((select private.user_role()) in ('manager', 'admin')
            and v_batch.entity_id in (select private.my_entity_ids())),
       false)
  then
    raise exception 'not authorized to process batches for entity %', v_batch.entity_id
      using errcode = '42501';
  end if;

  if v_batch.status in ('loaded', 'loading', 'approved') then
    raise exception 'batch % is already loaded', p_batch_id using errcode = '22023';
  end if;
  if v_batch.status in ('rejected', 'failed') then
    raise exception 'this upload was %; upload the file again', v_batch.status using errcode = '22023';
  end if;

  delete from public.journal_staging where batch_id = p_batch_id;

  insert into public.journal_staging
    (batch_id, entity_id, row_num, account_code, txn_date, description, debit, credit, currency, raw)
  select
    p_batch_id, v_batch.entity_id, t.ord::int,
    nullif(t.r ->> 'account_code', ''),
    case when coalesce(t.r ->> 'txn_date', '') = '' then null else (t.r ->> 'txn_date')::date end,
    nullif(t.r ->> 'description', ''),
    case when coalesce(t.r ->> 'debit', '')  = '' then null else (t.r ->> 'debit')::numeric  end,
    case when coalesce(t.r ->> 'credit', '') = '' then null else (t.r ->> 'credit')::numeric end,
    nullif(t.r ->> 'currency', ''),
    coalesce(t.r -> 'raw', '{}'::jsonb)
  from jsonb_array_elements(p_rows) with ordinality as t(r, ord);

  v_transform := private.transform_batch(p_batch_id);
  v_detect    := private.detect_anomalies(p_batch_id);

  update public.ingest_queue set status = 'done'
  where batch_id = p_batch_id and status <> 'done';

  return coalesce(v_transform, '{}'::jsonb) || coalesce(v_detect, '{}'::jsonb);
end;
$$;

revoke all on function public.process_uploaded_rows(uuid, jsonb) from public, anon;
grant execute on function public.process_uploaded_rows(uuid, jsonb) to authenticated;


-- ----------------------------------------------------------------------------
-- 8. Housekeeping: a manual upload that never received its rows fails after an
--    hour (frees its file hash). The rest as before.
-- ----------------------------------------------------------------------------
create or replace function private.run_housekeeping()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_retention constant interval := interval '30 days';
begin
  update public.ingest_batches b
    set status = 'failed',
        error_summary = 'the upload did not finish',
        updated_at = now()
  where b.source::text = 'manual'
    and b.status in ('received', 'queued')
    and b.created_at < now() - interval '1 hour'
    and not exists (select 1 from public.journal_staging s where s.batch_id = b.id);

  delete from public.ingest_batches
   where status in ('rejected', 'failed')
     and updated_at < now() - v_retention;

  delete from public.pipeline_events
   where created_at < now() - v_retention;

  delete from public.ingest_queue
   where status in ('done', 'failed')
     and created_at < now() - v_retention;
end;
$$;

comment on function private.run_housekeeping() is
  'Cron-driven daily: fail manual uploads that never received their rows (>1h), purge >30d terminal batches (cascades to staging+queue), >30d pipeline_events, and >30d done/failed queue jobs of surviving batches.';
revoke all on function private.run_housekeeping() from public, anon, authenticated;
