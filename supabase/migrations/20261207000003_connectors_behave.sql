-- ============================================================================
-- Connectors behave as the page says, and every file reads the same way.
--
--   1. try_date / try_numeric: a value that isn't a date or a number becomes
--      null, so one odd cell is a row error instead of a failed delivery.
--   2. ingest_connector_rows: the same file under a new delivery id is a
--      duplicate (not a crash), a missing currency is the company's own, a
--      delivery that works clears the connector's error, and the answer says
--      whether auto-approval already loaded the batch.
--   3. process_uploaded_rows: a file without a Currency column means the
--      company's base currency (it used to fail every row).
--   4. load_batch: a sheet month refuses only when a NEWER version of it is
--      loaded. The old check looked at sheet_months, which points at the new
--      version only after auto-approval has run, so a re-synced month never
--      loaded automatically.
--   5. Spreadsheet links only from Google, Dropbox, Microsoft, GitHub and this
--      app. pg_net follows redirects without asking, so only the first host
--      can be checked; these hosts redirect to their own file servers.
--   6. process_url_fetch: errors never quote the fetched text; a month that
--      auto-approval loaded is reported as "loaded".
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. Lenient casts.
-- ----------------------------------------------------------------------------
create or replace function private.try_date(p text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p is null or btrim(p) !~ '^\d{4}-\d{1,2}-\d{1,2}$' then
    return null;
  end if;
  return btrim(p)::date;
exception when others then
  return null;
end;
$$;

create or replace function private.try_numeric(p text)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p is null or btrim(p) !~ '^[+-]?(\d+(\.\d*)?|\.\d+)$' then
    return null;
  end if;
  return btrim(p)::numeric;
exception when others then
  return null;
end;
$$;

revoke all on function private.try_date(text), private.try_numeric(text) from public, anon, authenticated;


-- ----------------------------------------------------------------------------
-- 2. Connector deliveries.
-- ----------------------------------------------------------------------------
create or replace function public.ingest_connector_rows(
  p_connector_id uuid,
  p_external_id  text,
  p_file_name    text,
  p_file_hash    text,
  p_period       date,
  p_rows         jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn      public.connectors;
  v_base      text;
  v_batch_id  uuid;
  v_existing  uuid;
  v_period    date;
  v_hash      text;
  v_transform jsonb;
  v_detect    jsonb;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'rows must be a JSON array' using errcode = '22023';
  end if;
  if coalesce(btrim(p_external_id), '') = '' then
    raise exception 'a delivery id is required' using errcode = '22023';
  end if;
  select * into v_conn from public.connectors where id = p_connector_id;
  if not found then
    raise exception 'connector % not found', p_connector_id using errcode = 'P0002';
  end if;
  select base_currency into v_base from public.entities where id = v_conn.entity_id;

  v_period := date_trunc('month', coalesce(p_period, now())::timestamp)::date;
  v_hash   := coalesce(nullif(p_file_hash, ''), 'conn-' || md5(p_external_id || v_period::text));

  -- The same delivery again, or the same file under a new delivery id.
  select batch_id into v_existing
  from public.connector_files
  where connector_id = p_connector_id and external_id = p_external_id;
  if not found then
    select id into v_existing
    from public.ingest_batches
    where entity_id = v_conn.entity_id and file_hash = v_hash
      and status not in ('rejected', 'failed');
  end if;
  if v_existing is not null then
    return jsonb_build_object('status', 'duplicate', 'batch_id', v_existing);
  end if;

  begin
    insert into public.ingest_batches
      (entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status)
    values (
      v_conn.entity_id, v_conn.owner_id, v_conn.kind::text::public.ingest_source,
      coalesce(p_file_name, 'connector-import.csv'),
      'connector/' || p_connector_id::text || '/' || p_external_id,
      v_hash, v_period, 'queued'
    )
    returning id into v_batch_id;

    insert into public.connector_files (connector_id, entity_id, external_id, file_name, batch_id)
    values (p_connector_id, v_conn.entity_id, p_external_id, p_file_name, v_batch_id);
  exception when unique_violation then
    -- A concurrent delivery of the same file won the race.
    select id into v_existing
    from public.ingest_batches
    where entity_id = v_conn.entity_id and file_hash = v_hash
      and status not in ('rejected', 'failed');
    if v_existing is null then
      select batch_id into v_existing
      from public.connector_files
      where connector_id = p_connector_id and external_id = p_external_id;
    end if;
    return jsonb_build_object('status', 'duplicate', 'batch_id', v_existing);
  end;

  insert into public.pipeline_events (entity_id, batch_id, stage, detail)
  values (v_conn.entity_id, v_batch_id, 'connector_file_received',
          jsonb_build_object('connector_id', p_connector_id, 'kind', v_conn.kind, 'external_id', p_external_id));

  -- A value that doesn't read as a date or a number becomes null, and the
  -- transform reports it on that row; a missing currency is the company's.
  insert into public.journal_staging
    (batch_id, entity_id, row_num, account_code, txn_date, description, debit, credit, currency, raw)
  select
    v_batch_id, v_conn.entity_id, t.ord::int,
    nullif(btrim(t.r ->> 'account_code'), ''),
    private.try_date(t.r ->> 'txn_date'),
    nullif(t.r ->> 'description', ''),
    private.try_numeric(t.r ->> 'debit'),
    private.try_numeric(t.r ->> 'credit'),
    coalesce(nullif(upper(btrim(t.r ->> 'currency')), ''), v_base),
    case when jsonb_typeof(t.r -> 'raw') = 'object' then t.r -> 'raw' else '{}'::jsonb end
  from jsonb_array_elements(p_rows) with ordinality as t(r, ord);

  v_transform := private.transform_batch(v_batch_id);
  v_detect    := private.detect_anomalies(v_batch_id);

  update public.ingest_queue set status = 'done'
  where batch_id = v_batch_id and status <> 'done';

  -- A delivery that worked clears an earlier error.
  update public.connectors
    set last_sync_at = now(), last_error = null,
        status = case when status = 'error' then 'active'::public.connector_status else status end
  where id = p_connector_id;

  return jsonb_build_object(
           'status', 'created', 'batch_id', v_batch_id,
           'batch_status', (select b.status from public.ingest_batches b where b.id = v_batch_id))
         || coalesce(v_transform, '{}'::jsonb) || coalesce(v_detect, '{}'::jsonb);
end;
$$;

revoke all on function public.ingest_connector_rows(uuid, text, text, text, date, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_connector_rows(uuid, text, text, text, date, jsonb) to service_role;


-- ----------------------------------------------------------------------------
-- 3. Uploads without a Currency column.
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
  v_base      text;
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

  select base_currency into v_base from public.entities where id = v_batch.entity_id;

  delete from public.journal_staging where batch_id = p_batch_id;

  insert into public.journal_staging
    (batch_id, entity_id, row_num, account_code, txn_date, description, debit, credit, currency, raw)
  select
    p_batch_id, v_batch.entity_id, t.ord::int,
    nullif(t.r ->> 'account_code', ''),
    private.try_date(t.r ->> 'txn_date'),
    nullif(t.r ->> 'description', ''),
    private.try_numeric(t.r ->> 'debit'),
    private.try_numeric(t.r ->> 'credit'),
    coalesce(nullif(upper(btrim(t.r ->> 'currency')), ''), v_base),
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
-- 4. A sheet month's newer version, judged by when it arrived.
-- ----------------------------------------------------------------------------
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

  -- An older version of a sheet's month, once a newer version is loaded.
  -- Compared by when each version arrived: sheet_months points at the new
  -- version only after it is staged, which is after auto-approval ran.
  -- (Two versions from one transaction tie; then sheet_months decides.)
  select cf.connector_id into v_sheet
  from public.connector_files cf
  join public.connectors c on c.id = cf.connector_id
  where cf.batch_id = p_batch_id and c.kind::text = 'url'
  limit 1;

  if v_sheet is not null and exists (
    select 1 from public.connector_files cf
    join public.ingest_batches b on b.id = cf.batch_id
    where cf.connector_id = v_sheet and b.period = v_batch.period
      and b.id <> p_batch_id and b.status = 'loaded'
      and (b.created_at > v_batch.created_at
           or (b.created_at = v_batch.created_at and exists (
                 select 1 from private.sheet_months sm
                 where sm.connector_id = v_sheet and sm.period = v_batch.period and sm.batch_id = b.id)))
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
-- 5. Which hosts a spreadsheet link may point at.
-- ----------------------------------------------------------------------------
create or replace function private.connector_url_ok(p_url text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    length(p_url) <= 2000
    and p_url ~* '^https://[a-z0-9.-]+(:443)?([/?#][^[:space:]]*)?$'
    and lower(substring(p_url from '^https://([^/:?#]+)')) ~ ('^('
      || 'docs\.google\.com|drive\.google\.com|([a-z0-9-]+\.)*googleusercontent\.com'
      || '|(www\.)?dropbox\.com|([a-z0-9-]+\.)*dropboxusercontent\.com'
      || '|onedrive\.live\.com|1drv\.ms|([a-z0-9-]+\.)*sharepoint\.com'
      || '|raw\.githubusercontent\.com|gist\.githubusercontent\.com'
      || '|rievoree-ukazka\.vercel\.app'
      || ')$'),
    false)
$$;

create or replace function private.connector_url_hint()
returns text
language sql
immutable
set search_path = ''
as $$
  select 'paste an https link to a Google Sheet, a Dropbox or OneDrive / SharePoint file, or a raw GitHub file — other hosts are not fetched'::text
$$;

revoke all on function private.connector_url_ok(text), private.connector_url_hint() from public, anon, authenticated;

create or replace function private.start_url_fetch(p_connector_id uuid, p_by uuid, p_dry boolean)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_id  bigint;
begin
  select private.normalize_sheet_url(config ->> 'url') into v_url from public.connectors where id = p_connector_id;
  if not private.connector_url_ok(v_url) then
    raise exception '%', private.connector_url_hint() using errcode = '22023';
  end if;
  v_id := net.http_get(
    url := v_url,
    headers := jsonb_build_object('Accept', 'text/csv, text/plain;q=0.9, */*;q=0.5',
                                  'User-Agent', 'rievoree-xray-connector/1.0'),
    timeout_milliseconds := 20000);
  insert into private.url_fetches (request_id, connector_id, requested_by, dry_run)
  values (v_id, p_connector_id, p_by, p_dry);
  return v_id;
end;
$$;

create or replace function public.create_connector(
  p_entity_id uuid,
  p_kind      public.connector_kind,
  p_name      text,
  p_config    jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_id     uuid;
  v_secret text;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'name required' using errcode = '22023';
  end if;
  if not (select private.can_manage_entity(p_entity_id)) then
    raise exception 'not authorized to add a connector for entity %', p_entity_id
      using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_config, '{}'::jsonb)) <> 'object' then
    raise exception 'config must be a JSON object' using errcode = '22023';
  end if;

  if p_kind::text = 'webhook' then
    -- 256-bit hex secret. Returned now and never again (column is not selectable).
    v_secret := encode(extensions.gen_random_bytes(32), 'hex');
    insert into public.connectors (entity_id, owner_id, kind, name, status, config, webhook_secret)
    values (p_entity_id, v_uid, p_kind, trim(p_name), 'active', '{}'::jsonb, v_secret)
    returning id into v_id;
  elsif p_kind::text = 'url' then
    if not private.connector_url_ok(private.normalize_sheet_url(p_config ->> 'url')) then
      raise exception '%', private.connector_url_hint() using errcode = '22023';
    end if;
    insert into public.connectors (entity_id, owner_id, kind, name, status, config)
    values (p_entity_id, v_uid, p_kind, trim(p_name), 'active',
            jsonb_build_object('url', private.normalize_sheet_url(p_config ->> 'url')))
    returning id into v_id;
  else
    raise exception 'Google Drive connectors are retired — use a spreadsheet link (Google Sheets → Share → Publish to web → CSV)'
      using errcode = '22023';
  end if;

  insert into public.pipeline_events (entity_id, stage, actor, detail)
  values (p_entity_id, 'connector_created', v_uid,
          jsonb_build_object('connector_id', v_id, 'kind', p_kind, 'name', trim(p_name)));

  return jsonb_build_object('id', v_id, 'kind', p_kind, 'status', 'active', 'webhook_secret', v_secret);
end;
$$;


-- ----------------------------------------------------------------------------
-- 6. Fetch results: no quoted text, auto-loaded months named as such.
-- ----------------------------------------------------------------------------
create or replace function private.process_url_fetch(
  p_fetch     private.url_fetches,
  p_status    integer,
  p_content   text,
  p_headers   jsonb,
  p_timed_out boolean,
  p_error     text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn     public.connectors;
  v_base     text;
  v_loc      text := coalesce(p_headers ->> 'location', p_headers ->> 'Location');
  v_err      text;
  v_rows     jsonb;
  v_n        int := 0;
  v_main     text;
  v_summary  jsonb;
  v_slug     text;
  v_batches  jsonb := '[]'::jsonb;
  v_created  int := 0;
  v_first    uuid;
  m          record;
  v_last     private.sheet_months;
  v_res      jsonb;
  v_stamp    text;
begin
  select * into v_conn from public.connectors where id = p_fetch.connector_id;
  if not found then
    return jsonb_build_object('status', 'error', 'message', 'connector no longer exists');
  end if;
  select base_currency into v_base from public.entities where id = v_conn.entity_id;

  v_err := case
    when coalesce(p_timed_out, false) then 'the link did not answer within 20 s'
    when p_status is null then 'could not fetch the link: ' || coalesce(p_error, 'network error')
    when p_status not between 200 and 299 then 'the link answered HTTP ' || p_status
    when v_loc ~* '^[a-z]+://' and not private.connector_url_ok(v_loc)
      then 'the link redirected away from the allowed hosts'
    when coalesce(p_content, '') ~* '^[[:space:]]*<(!doctype html|html)'
      then 'the link returned a web page, not a CSV file — share the sheet as "Anyone with the link" (or File → Share → Publish to web → CSV)'
    when length(coalesce(p_content, '')) > 2000000 then 'the file is larger than 2 MB'
    when array_length(regexp_split_to_array(coalesce(p_content, ''), E'\n'), 1) > 5001 then 'the file has more than 5,000 rows'
  end;
  if v_err is null then
    v_rows := private.parse_csv_rows(p_content);
    v_n := jsonb_array_length(v_rows);
    if v_n = 0 then
      v_err := 'no rows found — the first line must be a header with an account column and a date column';
    end if;
  end if;
  if v_err is null then
    -- No currency in the sheet → the company's own currency.
    select jsonb_agg(case when r ->> 'currency' is null
                          then jsonb_set(r, '{currency}', to_jsonb(coalesce(v_base, 'EUR')))
                          else r end order by o)
      into v_rows
    from jsonb_array_elements(v_rows) with ordinality as t(r, o);

    -- The month most rows fall in (rows without a date go with it, to be flagged).
    select left(r ->> 'txn_date', 7) into v_main
    from jsonb_array_elements(v_rows) r where r ->> 'txn_date' is not null
    group by 1 order by count(*) desc, 1 desc limit 1;
    v_main := coalesce(v_main, to_char(now(), 'YYYY-MM'));

    if (select count(distinct coalesce(left(r ->> 'txn_date', 7), v_main))
        from jsonb_array_elements(v_rows) r) > 24 then
      v_err := 'the sheet spans more than 24 months — keep at most two years per link';
    end if;
  end if;

  if v_err is not null then
    if not p_fetch.dry_run then
      -- Stays active: the next hourly tick simply tries again.
      update public.connectors set last_error = v_err, last_sync_at = now() where id = v_conn.id;
    end if;
    insert into public.pipeline_events (entity_id, stage, actor, detail)
    values (v_conn.entity_id, 'connector_error', p_fetch.requested_by,
            jsonb_build_object('connector_id', v_conn.id, 'error', v_err));
    return jsonb_build_object('status', 'error', 'message', v_err);
  end if;

  select jsonb_build_object(
    'rows', v_n,
    'period', v_main,
    'debit',  coalesce(sum((r ->> 'debit')::numeric), 0),
    'credit', coalesce(sum((r ->> 'credit')::numeric), 0),
    'missing_dates', count(*) filter (where r ->> 'txn_date' is null),
    'unknown_accounts', coalesce(jsonb_agg(distinct r ->> 'account_code') filter (
      where not exists (select 1 from public.accounts a
                        where a.entity_id = v_conn.entity_id and a.code = r ->> 'account_code')), '[]'::jsonb),
    'sample', (select jsonb_agg(s.r - 'raw') from (select r2 as r from jsonb_array_elements(v_rows) r2 limit 8) s),
    'months', (
      select jsonb_agg(jsonb_build_object('period', mm.period, 'rows', mm.n, 'debit', mm.dr, 'credit', mm.cr) order by mm.period)
      from (select coalesce(left(r3 ->> 'txn_date', 7), v_main) as period, count(*) as n,
                   coalesce(sum((r3 ->> 'debit')::numeric), 0) as dr, coalesce(sum((r3 ->> 'credit')::numeric), 0) as cr
            from jsonb_array_elements(v_rows) r3 group by 1) mm)
  ) into v_summary
  from jsonb_array_elements(v_rows) r;

  insert into public.pipeline_events (entity_id, stage, actor, detail)
  values (v_conn.entity_id, 'connector_poll', p_fetch.requested_by,
          jsonb_build_object('connector_id', v_conn.id, 'kind', 'url', 'rows', v_n,
                             'mode', case when p_fetch.dry_run then 'preview' else 'sync' end));

  if p_fetch.dry_run then
    return v_summary || jsonb_build_object('status', 'preview');
  end if;

  v_slug  := trim(both '-' from lower(regexp_replace(v_conn.name, '[^a-zA-Z0-9]+', '-', 'g')));
  v_stamp := to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS');

  -- One batch per month whose rows changed since this sheet's last version.
  for m in
    select g.period, jsonb_agg(g.r order by g.o) as rows
    from (select coalesce(left(r ->> 'txn_date', 7), v_main) as period, r, o
          from jsonb_array_elements(v_rows) with ordinality as t(r, o)) g
    group by g.period
    order by g.period
  loop
    declare
      v_hash   text := encode(extensions.digest(m.rows::text, 'sha256'), 'hex');
      v_period date := (m.period || '-01')::date;
    begin
      select * into v_last from private.sheet_months
      where connector_id = v_conn.id and period = v_period;
      if found and v_last.content_hash = v_hash then
        v_batches := v_batches || jsonb_build_array(jsonb_build_object(
          'period', m.period, 'status', 'unchanged', 'rows', jsonb_array_length(m.rows)));
        continue;
      end if;

      v_res := public.ingest_connector_rows(
        v_conn.id,
        'sheet:' || m.period || ':' || v_hash || ':' || v_stamp,
        v_slug || '-' || m.period || '.csv',
        v_hash || '@' || v_conn.id || '@' || v_stamp,   -- versions of a month may repeat content
        v_period, m.rows);

      insert into private.sheet_months (connector_id, period, content_hash, batch_id, updated_at)
      values (v_conn.id, v_period, v_hash, (v_res ->> 'batch_id')::uuid, now())
      on conflict (connector_id, period) do update
        set content_hash = excluded.content_hash, batch_id = excluded.batch_id, updated_at = now();

      v_created := v_created + 1;
      v_first := coalesce(v_first, (v_res ->> 'batch_id')::uuid);
      -- "loaded": auto-approval took it straight into the reports.
      v_batches := v_batches || jsonb_build_array(jsonb_build_object(
        'period', m.period,
        'status', case when v_res ->> 'batch_status' = 'loaded' then 'loaded' else 'created' end,
        'rows', jsonb_array_length(m.rows),
        'batch_id', v_res ->> 'batch_id'));
    exception when others then
      v_batches := v_batches || jsonb_build_array(jsonb_build_object(
        'period', m.period, 'status', 'error', 'message', sqlerrm));
    end;
  end loop;

  if exists (select 1 from jsonb_array_elements(v_batches) b where b ->> 'status' = 'error') then
    update public.connectors
      set last_error = (select string_agg((b ->> 'period') || ': ' || (b ->> 'message'), '; ')
                        from jsonb_array_elements(v_batches) b where b ->> 'status' = 'error'),
          last_sync_at = now()
    where id = v_conn.id;
  else
    update public.connectors set last_sync_at = now(), last_error = null where id = v_conn.id;
  end if;

  return v_summary || jsonb_build_object(
    'status', case when v_created > 0 then 'created'
                   when exists (select 1 from jsonb_array_elements(v_batches) b where b ->> 'status' = 'error') then 'error'
                   else 'unchanged' end,
    'message', (select string_agg((b ->> 'period') || ': ' || (b ->> 'message'), '; ')
                from jsonb_array_elements(v_batches) b where b ->> 'status' = 'error'),
    'batch_id', v_first,
    'batches', v_batches);
end;
$$;

revoke all on function private.process_url_fetch(private.url_fetches, integer, text, jsonb, boolean, text)
  from public, anon, authenticated;
