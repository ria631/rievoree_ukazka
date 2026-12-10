-- Which migrations has the hosted database actually received?
--
-- Migrations reach production by hand (SQL Editor), so
-- supabase_migrations.schema_migrations may be incomplete. Each row below looks
-- for an object or a line of code that only that migration creates. Read-only;
-- run it in the SQL Editor after applying migrations and read the `ok` column.
-- Add a row whenever a migration is added.

with fn as (
  select n.nspname || '.' || p.proname as name, p.prosrc as body
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private')
),
checks (migration, ok) as (values
  ('20260626000003_invoices',
    to_regclass('public.invoices') is not null),
  ('20260626000004_self_serve_provisioning',
    exists (select 1 from fn where name = 'public.provision_account')),
  ('20260626000005_ruleset_rpc',
    exists (select 1 from fn where name = 'public.set_entity_ruleset')),
  ('20260626000006_entity_management',
    exists (select 1 from fn where name = 'public.create_my_entity')),
  ('20260626000007_scoped_admin',
    exists (select 1 from fn where name = 'public.submit_batch')),
  ('20260626000008_process_uploaded_rows',
    exists (select 1 from fn where name = 'public.process_uploaded_rows')),
  ('20260626000009_manage_accounts',
    exists (select 1 from fn where name = 'public.upsert_accounts')),
  ('20260628000001_connectors',
    to_regclass('public.connectors') is not null),
  ('20260628000002_user_management',
    exists (select 1 from fn where name = 'public.list_org_members')),
  ('20260628000003_connector_cron',
    exists (select 1 from fn where name = 'private.run_connector_syncs')),
  ('20260629000001_user_mgmt_company_scope',
    exists (select 1 from fn where name = 'private.shares_entity_with')),
  ('20260630000001_review_reject_recheck',
    exists (select 1 from fn where name = 'public.recheck_batch')),
  ('20260701000001_simulate_connector_sync',
    -- dropped again by 20261016000003; nothing of it is left to find
    exists (select 1 from fn where name = 'private.connector_url_ok')),
  ('20261013000001_security_hardening_demo_lockdown',
    exists (select 1 from fn where name = 'private.enforce_frozen_profile_columns')),
  ('20261013000002_tour_feedback',
    to_regclass('public.tour_feedback') is not null),
  ('20261013000003_demo_block_ingest_writes',
    -- replaced by the table-level lock of 20261207000001
    exists (select 1 from fn where name = 'private.block_demo_row_writes')
      or exists (select 1 from pg_catalog.pg_trigger where tgname = 'ingest_batches_block_demo')),
  ('20261015000001_real_estate_reporting',
    to_regclass('public.leases') is not null and to_regclass('public.cash_budget') is not null),
  ('20261016000001_journal_documents_mv',
    to_regclass('private.mv_journal_documents') is not null),
  ('20261016000002_connector_kind_url',
    exists (select 1 from pg_catalog.pg_enum e join pg_catalog.pg_type t on t.oid = e.enumtypid
            where t.typname = 'connector_kind' and e.enumlabel = 'url')),
  ('20261016000003_sheet_link_connector',
    exists (select 1 from fn where name = 'private.connector_url_ok')),
  ('20261019000001_generator_safeupdate',
    exists (select 1 from fn where name = 'private.generate_property_books' and body like '%where true%')),
  ('20261019000002_demo_never_staff',
    exists (select 1 from fn where name = 'private.is_super_admin' and body like '%not p.is_demo%')),
  ('20261031000001_sheet_link_months',
    to_regclass('private.sheet_months') is not null),
  ('20261121000001_demo_sees_only_demo_profiles',
    exists (select 1 from fn where name = 'public.list_org_members' and body like '%mp.is_demo%')),
  ('20261121000002_demo_reset_queues_refresh',
    exists (select 1 from fn where name = 'private.reset_demo_state' and body like '%report_refresh_queue%')),
  ('20261122000001_revoke_leftover_anon_grants',
    -- anon keeps at most INSERT on the two landing boxes (20261207000004 drops those too)
    not exists (select 1 from information_schema.role_table_grants
                where grantee = 'anon' and table_schema = 'public'
                  and (table_name, privilege_type) not in
                      (('leads', 'INSERT'), ('tour_feedback', 'INSERT')))),
  ('20261122000002_demo_gate',
    to_regclass('private.demo_gate_log') is not null),
  ('20261203000001_auto_approve_clean_batches',
    exists (select 1 from pg_catalog.pg_trigger where tgname = 'ingest_batches_auto_approve')
      and exists (select 1 from fn where name = 'private.notify_review')),
  ('20261207000001_demo_write_lock',
    exists (select 1 from pg_catalog.pg_trigger where tgname = 'profiles_demo_read_only')
      and exists (select 1 from pg_catalog.pg_trigger where tgname = 'journal_staging_demo_read_only')
      and exists (select 1 from fn where name = 'private.reset_demo_state' and body like '%validation_rulesets%')),
  ('20261207000002_review_correctness',
    exists (select 1 from fn where name = 'public.batch_load_preview')
      and exists (select 1 from fn where name = 'private.load_batch' and body like '%The whole file or nothing%')),
  ('20261207000003_connectors_behave',
    exists (select 1 from fn where name = 'private.try_numeric')
      and exists (select 1 from fn where name = 'private.connector_url_hint')
      and exists (select 1 from fn where name = 'public.ingest_connector_rows' and body like '%batch_status%')
      and exists (select 1 from fn where name = 'private.load_batch' and body like '%b.created_at > v_batch.created_at%')),
  ('20261207000004_abuse_limits',
    exists (select 1 from fn where name = 'public.request_contact')
      and exists (select 1 from fn where name = 'public.send_tour_feedback')
      and exists (select 1 from fn where name = 'public.create_my_entity' and body like '%54000%')
      and exists (select 1 from pg_catalog.pg_trigger where tgname = 'demo_email_lock')
      and not exists (select 1 from information_schema.role_table_grants
                      where grantee = 'anon' and table_schema = 'public')),
  ('20261210000001_lead_notifications',
    to_regclass('private.lead_notifications') is not null
      and exists (select 1 from pg_catalog.pg_trigger where tgname = 'leads_queue_email')
      and exists (select 1 from fn where name = 'private.retry_lead_notifications'))
)
select migration, ok from checks order by migration;
