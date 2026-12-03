-- pgTAP: auto-approve clean batches (rules.auto_approve) — only when the check
-- really ran and found nothing. Self-contained; rolled back.
begin;
create extension if not exists pgtap;
select plan(8);

insert into auth.users (id, email)
values ('11111111-cccc-4ccc-8ccc-000000000001', 'tap-auto@test.local');

-- One company per case: accounts 1100 (receivables) and 4000 (rent), four
-- months of history (Jan–Apr 2026), an active ruleset (auto_approve on/off),
-- and a May batch with the given rent amount staged as a balanced pair.
create or replace function pg_temp.case_batch(p_n int, p_auto boolean, p_rent numeric, p_history boolean default true, p_flat_rent boolean default false)
returns uuid
language plpgsql as $$
declare
  v_ent   uuid := ('22222222-cccc-4ccc-8ccc-00000000000' || p_n)::uuid;
  v_hist  uuid := ('33333333-cccc-4ccc-8ccc-0000000000a' || p_n)::uuid;
  v_batch uuid := ('33333333-cccc-4ccc-8ccc-0000000000c' || p_n)::uuid;
  v_ar    uuid := ('aaaaaaaa-cccc-4ccc-8ccc-00000000110' || p_n)::uuid;
  v_rev   uuid := ('aaaaaaaa-cccc-4ccc-8ccc-00000000400' || p_n)::uuid;
  v_amt   numeric;
  m       int;
begin
  insert into public.entities (id, name, slug) values (v_ent, 'TAP Auto ' || p_n, 'tap-auto-' || p_n);
  insert into public.accounts (id, entity_id, code, name, type) values
    (v_ar,  v_ent, '1100', 'Trade receivables', 'asset'),
    (v_rev, v_ent, '4000', 'Rental income',     'revenue');
  insert into public.validation_rulesets (entity_id, version, rules, is_active)
  select v_ent, 1, r.rules || jsonb_build_object('auto_approve', p_auto), true
  from public.validation_rulesets r where r.entity_id is null and r.is_active limit 1;

  if p_history then
    insert into public.ingest_batches (id, entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status)
    values (v_hist, v_ent, '11111111-cccc-4ccc-8ccc-000000000001', 'manual', 'hist.csv',
            'ingest/' || v_ent || '/hist.csv', repeat(p_n::text, 64), '2026-04-01', 'loaded');
    for m in 1..4 loop
      v_amt := case when p_flat_rent then 100 else (array[90, 110, 95, 105])[m] end;
      insert into public.journal_entries (entity_id, account_id, batch_id, txn_date, description, debit, credit, currency) values
        (v_ent, v_ar,  v_hist, make_date(2026, m, 1), 'rent invoice', v_amt, 0, 'EUR'),
        (v_ent, v_rev, v_hist, make_date(2026, m, 1), 'rent',         0, v_amt, 'EUR');
    end loop;
  end if;

  insert into public.ingest_batches (id, entity_id, uploaded_by, source, file_name, storage_path, file_hash, period, status)
  values (v_batch, v_ent, '11111111-cccc-4ccc-8ccc-000000000001', 'manual', 'may.csv',
          'ingest/' || v_ent || '/may.csv', repeat(chr(96 + p_n), 64), '2026-05-01', 'queued');
  insert into public.journal_staging (batch_id, entity_id, row_num, account_code, txn_date, description, debit, credit, currency, raw) values
    (v_batch, v_ent, 1, '1100', '2026-05-01', 'rent invoice', p_rent, 0, 'EUR', '{}'),
    (v_batch, v_ent, 2, '4000', '2026-05-01', 'rent',         0, p_rent, 'EUR', '{}');

  perform private.transform_batch(v_batch);
  perform private.detect_anomalies(v_batch);
  return v_batch;
end;
$$;

-- Build every case first, in its own statement: a query does not see rows that
-- a function it calls inserts (its snapshot is older), so the checks come after.
create temp table t_cases (n int primary key, batch uuid not null);
insert into t_cases values
  (1, pg_temp.case_batch(1, true, 102)),
  (2, pg_temp.case_batch(2, true, 5000)),
  (3, pg_temp.case_batch(3, true, 102, false)),
  (4, pg_temp.case_batch(4, false, 102)),
  (5, pg_temp.case_batch(5, true, 100, true, true)),
  (6, pg_temp.case_batch(6, true, 150, true, true));

create or replace function pg_temp.case_status(p_n int) returns text
language sql as $$
  select b.status::text from public.ingest_batches b join t_cases c on c.batch = b.id where c.n = p_n
$$;

-- 1–2. On, a normal month with enough history → loaded on its own, recorded as auto.
select is(pg_temp.case_status(1),
  'loaded', 'auto-approve on: a clean month loads without a person');
select ok(exists(select 1 from public.pipeline_events
                 where batch_id = '33333333-cccc-4ccc-8ccc-0000000000c1' and stage = 'approved' and (detail ->> 'auto')::boolean),
  'the automatic approval is on the record');
select is((select count(*)::int from public.journal_entries where batch_id = '33333333-cccc-4ccc-8ccc-0000000000c1'),
  2, 'its rows are in the books');

-- 3. On, but the month is far out of line → waits for a person.
select is(pg_temp.case_status(2),
  'awaiting_review', 'auto-approve on: an unusual month still waits');

-- 4. On, but the company has no history → the check could not judge → waits.
select is(pg_temp.case_status(3),
  'awaiting_review', 'auto-approve on: no history to judge against → waits');

-- 5. Off (the default) → a clean month waits as always.
select is(pg_temp.case_status(4),
  'awaiting_review', 'auto-approve off: a clean month waits for a person');

-- 6–7. Flat history (stddev 0): the same value goes in; a different one waits.
select is(pg_temp.case_status(5),
  'loaded', 'flat history, same value → auto-approved');
select is(pg_temp.case_status(6),
  'awaiting_review', 'flat history, a different value → waits (the z-score cannot judge it)');

select * from finish();
rollback;
