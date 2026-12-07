-- ============================================================================
-- Abuse limits: nothing anonymous or scripted can fill the database, spam the
-- lead list, hold up everyone's reports or get past the demo gate's limits.
--
--   1. leads and tour_feedback take no direct inserts any more. The tour's
--      e-mail goes through request_contact, its feedback through
--      send_tour_feedback: signed-in callers only (the demo is signed in),
--      validated, one lead per address a day, an hourly ceiling.
--   2. An account owns at most 3 companies. The report roll-up is refreshed
--      CONCURRENTLY where a user call refreshes it, so reports stay readable.
--   3. The demo gate also has a ceiling for all addresses together.
--   4. A shared demo account's e-mail cannot be changed.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. Leads and tour feedback.
-- ----------------------------------------------------------------------------
drop policy if exists leads_insert on public.leads;
drop policy if exists tour_feedback_insert on public.tour_feedback;
revoke insert on public.leads from anon, authenticated;
revoke insert on public.tour_feedback from anon, authenticated;

alter table public.leads
  add constraint leads_source_len check (source is null or length(source) <= 32) not valid;
alter table public.tour_feedback
  add constraint tour_feedback_step_len check (step is null or length(step) <= 64) not valid;
do $$
begin
  alter table public.leads validate constraint leads_source_len;
  alter table public.tour_feedback validate constraint tour_feedback_step_len;
exception when check_violation then
  raise notice 'older rows exceed the new length limits; the limits apply to new rows';
end;
$$;

comment on table public.leads is
  'E-mails visitors leave: the demo gate (source demo) and the tour (source tour, via request_contact). No API role can insert, read, change or delete rows directly.';
comment on table public.tour_feedback is
  'Guided-tour feedback, written only by send_tour_feedback. No API role can insert, read, change or delete rows directly.';

create or replace function public.request_contact(p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if length(v_email) > 254
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     or v_email like '%@demo.local' then
    return 'bad_email';
  end if;

  perform pg_advisory_xact_lock(hashtext('request_contact'));
  if exists (select 1 from public.leads
             where email = v_email and source = 'tour' and created_at > now() - interval '1 day') then
    return 'ok';
  end if;
  if (select count(*) from public.leads
      where source = 'tour' and created_at > now() - interval '1 hour') >= 30 then
    return 'busy';
  end if;

  insert into public.leads (email, source) values (v_email, 'tour');
  return 'ok';
end;
$$;

revoke all on function public.request_contact(text) from public, anon;
grant execute on function public.request_contact(text) to authenticated;
comment on function public.request_contact(text) is
  'The tour''s "leave an e-mail": signed-in callers, a valid address (not @demo.local), one lead per address a day, at most 30 tour leads an hour. Returns ok, bad_email or busy.';

create or replace function public.send_tour_feedback(p_helpful boolean, p_note text, p_step text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_step text := nullif(btrim(coalesce(p_step, '')), '');
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if length(v_note) > 2000 or length(v_step) > 64 then
    return 'too_long';
  end if;

  perform pg_advisory_xact_lock(hashtext('send_tour_feedback'));
  if (select count(*) from public.tour_feedback where created_at > now() - interval '1 hour') >= 200 then
    return 'busy';
  end if;

  insert into public.tour_feedback (helpful, note, step) values (p_helpful, v_note, v_step);
  return 'ok';
end;
$$;

revoke all on function public.send_tour_feedback(boolean, text, text) from public, anon;
grant execute on function public.send_tour_feedback(boolean, text, text) to authenticated;
comment on function public.send_tour_feedback(boolean, text, text) is
  'Tour feedback: signed-in callers, a note up to 2,000 characters, at most 200 an hour. Returns ok, too_long or busy.';


-- ----------------------------------------------------------------------------
-- 2. Companies per account, and refreshes that don't block readers.
-- ----------------------------------------------------------------------------
create or replace function public.provision_account(
  p_mode text,
  p_role public.app_role
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_name    text;
  v_source  uuid;   -- Northwind (the chart-of-accounts template)
  v_entity  uuid;   -- the caller's personal entity
  v_created boolean := false;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  perform private.deny_if_demo();
  if p_mode not in ('demo', 'own') then
    raise exception 'mode must be demo or own' using errcode = '22023';
  end if;
  if p_role not in ('viewer', 'manager', 'admin') then
    raise exception 'role must be viewer, manager or admin' using errcode = '22023';
  end if;

  select coalesce(nullif(full_name, ''), split_part(email, '@', 1))
    into v_name
  from public.profiles where id = v_uid;

  perform set_config('app.allow_privileged_profile_change', 'on', true);
  update public.profiles set role = p_role where id = v_uid;

  delete from public.entity_members em
  using public.entities e
  where em.user_id = v_uid
    and em.entity_id = e.id
    and e.owner_id is distinct from v_uid;

  select id into v_entity from public.entities
  where owner_id = v_uid order by created_at limit 1;

  if v_entity is null then
    insert into public.entities (name, slug, base_currency, is_sample, owner_id)
    values (
      coalesce(v_name, 'My') || ' — Sandbox',
      'sandbox-' || replace(v_uid::text, '-', ''),
      'EUR', false, v_uid
    )
    returning id into v_entity;
    v_created := true;
  end if;

  insert into public.entity_members (entity_id, user_id, granted_by)
  values (v_entity, v_uid, v_uid)
  on conflict (entity_id, user_id) do nothing;

  select id into v_source from public.entities where slug = 'northwind';

  if v_source is not null then
    insert into public.accounts (entity_id, code, name, type)
    select v_entity, a.code, a.name, a.type
    from public.accounts a
    where a.entity_id = v_source
    on conflict (entity_id, code) do nothing;
  end if;

  if p_mode = 'demo'
     and not exists (select 1 from public.journal_entries where entity_id = v_entity)
  then
    perform private.generate_property_books(v_entity, 'office', v_uid);
    refresh materialized view concurrently private.mv_account_monthly;
  end if;

  return jsonb_build_object(
    'entity_id', v_entity,
    'mode', p_mode,
    'role', p_role,
    'created', v_created
  );
end;
$$;

create or replace function public.create_my_entity(
  p_name text,
  p_mode text default 'own'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_entity uuid;
  v_source uuid;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  perform private.deny_if_demo();
  if p_mode not in ('demo', 'own') then
    raise exception 'mode must be demo or own' using errcode = '22023';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'name required' using errcode = '22023';
  end if;
  if length(trim(p_name)) > 80 then
    raise exception 'keep the name under 80 characters' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('create_my_entity|' || v_uid::text));
  if (select count(*) from public.entities where owner_id = v_uid) >= 3 then
    raise exception 'an account can have up to 3 companies — delete one to add another'
      using errcode = '54000';
  end if;

  insert into public.entities (name, slug, base_currency, is_sample, owner_id)
  values (
    trim(p_name),
    'sb-' || replace(gen_random_uuid()::text, '-', ''),
    'EUR', false, v_uid
  )
  returning id into v_entity;

  insert into public.entity_members (entity_id, user_id, granted_by)
  values (v_entity, v_uid, v_uid);

  select id into v_source from public.entities where slug = 'northwind';

  if v_source is not null then
    insert into public.accounts (entity_id, code, name, type)
    select v_entity, a.code, a.name, a.type
    from public.accounts a
    where a.entity_id = v_source
    on conflict (entity_id, code) do nothing;
  end if;

  if p_mode = 'demo' then
    perform private.generate_property_books(v_entity, 'office', v_uid);
    refresh materialized view concurrently private.mv_account_monthly;
  end if;

  return jsonb_build_object('entity_id', v_entity);
end;
$$;

create or replace function public.delete_my_entity(p_entity_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  delete from public.entities where id = p_entity_id and owner_id = v_uid;
  if not found then
    raise exception 'not your entity' using errcode = '42501';
  end if;
  -- Nothing is queued for a company that no longer exists — rebuild directly,
  -- concurrently, so nobody's reports wait for it.
  refresh materialized view concurrently private.mv_account_monthly;
  refresh materialized view concurrently private.mv_journal_documents;
end;
$$;


-- ----------------------------------------------------------------------------
-- 3. The demo gate: also a ceiling for all addresses together.
-- ----------------------------------------------------------------------------
create or replace function public.demo_session_gate(p_kind text, p_ip_hash text, p_email text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_limit int;
  v_recent int;
begin
  if p_kind not in ('enter', 'switch') then
    raise exception 'kind must be enter or switch' using errcode = '22023';
  end if;
  if p_ip_hash is null or length(p_ip_hash) not between 16 and 128 then
    raise exception 'ip hash required' using errcode = '22023';
  end if;

  if p_kind = 'enter' and (
       v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
       or length(v_email) > 254
       or v_email like '%@demo.local') then
    return 'bad_email';
  end if;

  -- keep the log small: anything older than a day is no longer needed
  delete from private.demo_gate_log where created_at < now() - interval '1 day';

  v_limit := case p_kind when 'enter' then 8 else 120 end;
  select count(*) into v_recent
  from private.demo_gate_log
  where ip_hash = p_ip_hash and kind = p_kind and created_at > now() - interval '10 minutes';
  if v_recent >= v_limit then
    return 'rate_limited';
  end if;
  -- And a ceiling for everyone together: addresses can be rotated.
  if p_kind = 'enter' and (
       select count(*) from private.demo_gate_log
       where kind = 'enter' and created_at > now() - interval '10 minutes') >= 300 then
    return 'rate_limited';
  end if;

  insert into private.demo_gate_log (ip_hash, kind) values (p_ip_hash, p_kind);

  -- one lead per e-mail per day is enough
  if p_kind = 'enter' and not exists (
       select 1 from public.leads
       where lower(email) = v_email and source = 'demo' and created_at > now() - interval '1 day') then
    insert into public.leads (email, source) values (v_email, 'demo');
  end if;

  return 'ok';
end;
$$;

comment on function public.demo_session_gate(text, text, text) is
  'Demo gate for the demo-session edge function: validates the e-mail, rate-limits per hashed address (8 entries, 120 switches per 10 minutes) and overall (300 entries per 10 minutes), records the lead. Service role only.';


-- ----------------------------------------------------------------------------
-- 4. A shared demo account keeps its e-mail.
-- ----------------------------------------------------------------------------
create or replace function private.block_demo_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.email is distinct from old.email
      or (coalesce(new.email_change, '') <> '' and new.email_change is distinct from old.email_change))
     and exists (select 1 from public.profiles where id = new.id and is_demo) then
    raise exception 'the shared demo account''s e-mail is locked' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.block_demo_email_change() from public, anon, authenticated;

drop trigger if exists demo_email_lock on auth.users;
create trigger demo_email_lock
  before update on auth.users
  for each row execute function private.block_demo_email_change();
