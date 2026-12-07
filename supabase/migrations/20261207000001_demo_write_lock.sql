-- ============================================================================
-- The shared demo is read-only at the table level.
--
-- Until now only uploads (ingest_batches INSERT), loads (journal_entries
-- INSERT) and connectors refused demo identities. The demo manager and admin
-- could still change checking rules, edit the chart of accounts, reject or
-- re-check the showcase batch, remove members and deactivate other demo users,
-- all through RPCs that only check the role. Guarding each RPC leaves
-- the next one open, so the guard moves to the tables: every write by a demo
-- identity to shared data raises 42501, whichever function issues it.
--
-- Not affected: registered users, the seed (postgres), pg_cron jobs and the
-- service role. They have no demo profile behind auth.uid().
-- Still allowed for demo: the sheet-link preview (writes pipeline_events and a
-- private fetch row only) and the demo gate's own bookkeeping.
--
-- reset_demo_state() also repairs what demo visitors changed before this lock.
-- Test: supabase/tests/demo_write_lock_test.sql
-- ============================================================================

create or replace function private.block_demo_row_writes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select private.is_demo_user()) then
    raise exception 'the shared demo is read-only — register to make changes'
      using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function private.block_demo_row_writes() from public, anon, authenticated;

-- Replace the INSERT-only triggers from migration 36 with full ones.
drop trigger if exists ingest_batches_block_demo on public.ingest_batches;
drop trigger if exists journal_entries_block_demo on public.journal_entries;
drop function if exists private.block_demo_writes();

do $$
declare
  t text;
begin
  foreach t in array array[
    'entities', 'entity_members', 'accounts', 'validation_rulesets',
    'ingest_batches', 'journal_staging', 'journal_entries'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_demo_read_only', t);
    execute format(
      'create trigger %I before insert or update or delete on public.%I
         for each row execute function private.block_demo_row_writes()',
      t || '_demo_read_only', t);
  end loop;
end;
$$;

-- profiles: a demo identity may not touch another profile, nor its own role,
-- activity or staff flags.
create or replace function private.block_demo_profile_writes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select private.is_demo_user())
     and (tg_op = 'DELETE'
          or old.id is distinct from (select auth.uid())
          or new.role is distinct from old.role
          or new.is_active is distinct from old.is_active
          or new.is_platform_staff is distinct from old.is_platform_staff
          or new.is_demo is distinct from old.is_demo) then
    raise exception 'the shared demo is read-only — register to make changes'
      using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke all on function private.block_demo_profile_writes() from public, anon, authenticated;

drop trigger if exists profiles_demo_read_only on public.profiles;
create trigger profiles_demo_read_only
  before update or delete on public.profiles
  for each row execute function private.block_demo_profile_writes();

-- ----------------------------------------------------------------------------
-- reset_demo_state(): the 20261121000002 body, plus a repair block for writes
-- demo visitors made before the lock above existed.
-- ----------------------------------------------------------------------------
create or replace function private.reset_demo_state()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.allow_privileged_profile_change', 'on', true);
  update public.profiles set role = 'super_admin', is_platform_staff = false
    where lower(email) = 'super@demo.local';
  update public.profiles set role = 'admin', is_platform_staff = false
    where lower(email) = 'admin@demo.local';
  update public.profiles set role = 'manager', is_platform_staff = false
    where lower(email) = 'manager@demo.local';
  update public.profiles set role = 'viewer', is_platform_staff = false
    where lower(email) in ('viewer@demo.local', 'demo@demo.local');
  update public.profiles set is_platform_staff = false
    where is_demo and is_platform_staff;
  update public.profiles set is_active = true
    where is_demo and not is_active;
  -- Drop anything a visitor owned via a demo account (sandboxes cascade to
  -- their accounts/journal/batches/connectors/members).
  delete from public.entities e
   using public.profiles p
   where e.owner_id = p.id and p.is_demo;
  -- Restore demo memberships to the showcase entities (matches seed.sql).
  insert into public.entity_members (entity_id, user_id)
  select e.id, p.id
  from public.profiles p
  join public.entities e on (
    (lower(p.email) in ('manager@demo.local') and e.slug in ('northwind', 'acme'))
    or (lower(p.email) = 'viewer@demo.local' and e.slug = 'northwind')
    or (lower(p.email) in ('demo@demo.local', 'admin@demo.local', 'super@demo.local') and e.is_sample)
  )
  where p.is_demo
  on conflict (entity_id, user_id) do nothing;
  -- Remove demo memberships that aren't part of the seed shape.
  delete from public.entity_members em
  using public.profiles p, public.entities e
  where em.user_id = p.id and p.is_demo and em.entity_id = e.id
    and not (
      (lower(p.email) = 'manager@demo.local' and e.slug in ('northwind', 'acme'))
      or (lower(p.email) = 'viewer@demo.local' and e.slug = 'northwind')
      or (lower(p.email) in ('demo@demo.local', 'admin@demo.local', 'super@demo.local') and e.is_sample)
    );

  -- Checking rules saved by a demo identity: remove them, then reactivate the
  -- newest remaining version of any company left without an active ruleset
  -- (or let it fall back to the global default when none remains).
  delete from public.validation_rulesets r
   using public.profiles p
   where r.created_by = p.id and p.is_demo;
  update public.validation_rulesets r
     set is_active = true
   where r.entity_id is not null
     and r.version = (select max(v.version) from public.validation_rulesets v
                       where v.entity_id = r.entity_id)
     and not exists (select 1 from public.validation_rulesets a
                      where a.entity_id = r.entity_id and a.is_active);

  -- A showcase batch rejected by a demo identity goes back to review.
  update public.ingest_batches b
     set status = 'awaiting_review', updated_at = now()
    from public.entities e
   where e.id = b.entity_id and e.is_sample
     and b.status = 'rejected'
     and exists (select 1 from public.pipeline_events pe
                   join public.profiles p on p.id = pe.actor
                  where pe.batch_id = b.id and pe.stage = 'rejected' and p.is_demo);

  -- Keep the X-ray Pipeline tab alive for demo visitors — honestly: queue a
  -- real refresh of each sample company's latest period through the same
  -- queue a load uses. pg_cron performs it within a minute and logs a genuine
  -- mv_refreshed (with its measured duration); nothing here is a fake event.
  with latest as (
    select je.entity_id, max(je.period) as period
    from public.journal_entries je
    join public.entities e on e.id = je.entity_id and e.is_sample
    group by je.entity_id
  ),
  enqueue as (
    insert into public.report_refresh_queue (entity_id, period)
    select entity_id, period from latest
    on conflict (entity_id, period) do nothing
  )
  insert into public.pipeline_events (entity_id, stage, detail)
  select entity_id, 'refresh_enqueued',
         jsonb_build_object('periods', jsonb_build_array(period), 'reason', 'hourly demo reset')
  from latest;
end;
$$;

revoke all on function private.reset_demo_state() from public, anon, authenticated;
