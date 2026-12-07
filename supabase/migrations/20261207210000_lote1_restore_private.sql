-- Contingência GaaS · Lote 1 · restauração da foto verificada de 01/12/2026 no destino
--
-- gaas_restore é privado: sem uso nem grant para anon/authenticated e fora da API.
-- Guarda cada linha da foto com a decisão do plano (restaurar, restaurar com template nulo
-- ou segurar), o hash da origem e o template_id original. Linhas seguradas ficam só aqui,
-- fora das tabelas operacionais.
--
-- gaas_restore.apply_run grava numa única transação: confere banco, plano e staging, exige
-- as tabelas operacionais vazias, suspende o trigger de CAC só durante a inserção (para
-- preservar o CAC da origem) e o reativa antes do fim, confere o hash reconstruído de cada
-- linha e falha inteira se algo não bater. Reexecutar um run aplicado não grava nada.
--
-- public.gaas_data_coverage diz às telas até onde vai o histórico de cada frente.

create schema if not exists gaas_restore;
revoke all on schema gaas_restore from public, anon, authenticated;
grant usage on schema gaas_restore to service_role;

create table if not exists gaas_restore.runs (
  id uuid primary key,
  plan_id text not null unique,
  project_id text not null,
  database_id text not null,
  source_project text not null,
  snapshot_at timestamptz not null,
  expected jsonb not null,
  stage_hash text not null,
  coverage jsonb not null,
  status text not null default 'staging' check (status in ('staging', 'applied')),
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  receipt jsonb
);

create table if not exists gaas_restore.rows (
  run_id uuid not null references gaas_restore.runs(id),
  target_table text not null check (target_table in ('activities', 'rentabilizacao_activities')),
  record_id uuid not null,
  decision text not null check (decision in ('restore', 'restore_template_null', 'hold')),
  reasons text[] not null default '{}',
  source_fingerprint text not null,
  original_template_id text,
  payload jsonb not null,
  primary key (run_id, target_table, record_id)
);

revoke all on all tables in schema gaas_restore from public, anon, authenticated;
grant all on all tables in schema gaas_restore to service_role;

create table if not exists public.gaas_data_coverage (
  scope text primary key check (scope in ('aquisicao', 'rentabilizacao')),
  status text not null check (status in ('partial', 'complete')),
  snapshot_at timestamptz not null,
  period_start date,
  period_end date,
  restored integer not null,
  pending integer not null,
  pending_reasons jsonb not null default '{}'::jsonb,
  note text,
  run_id uuid,
  updated_at timestamptz not null default now()
);
alter table public.gaas_data_coverage enable row level security;
revoke all on public.gaas_data_coverage from public, anon, authenticated;
grant select on public.gaas_data_coverage to authenticated;
grant all on public.gaas_data_coverage to service_role;
drop policy if exists gaas_data_coverage_read on public.gaas_data_coverage;
create policy gaas_data_coverage_read on public.gaas_data_coverage
  for select to authenticated using (gaas_security.is_approved_member());

create or replace function gaas_restore.stage_hash(p_run uuid)
returns text language sql stable set search_path = '' as $$
  select md5(coalesce(string_agg(r.target_table || ':' || r.record_id::text || ':' || r.decision || ':' || r.source_fingerprint
    || ':' || coalesce(r.original_template_id, ''), ',' order by r.target_table, r.record_id), ''))
  from gaas_restore.rows r where r.run_id = p_run
$$;

create or replace function gaas_restore.apply_run(p_run uuid, p_plan text, p_database text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  run gaas_restore.runs;
  t text;
  cols text;
  inserted jsonb := '{}'::jsonb;
  n bigint;
  bad bigint;
  v_receipt jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('gaas_restore.apply_run'));
  select * into run from gaas_restore.runs where id = p_run for update;
  if not found then raise exception 'Restore run not found'; end if;
  if run.plan_id is distinct from p_plan then raise exception 'Restore plan differs from the staged run'; end if;
  if run.status = 'applied' then
    return run.receipt || jsonb_build_object('alreadyApplied', true);
  end if;
  if (select system_identifier::text from pg_control_system()) is distinct from p_database
     or run.database_id is distinct from p_database then
    raise exception 'Database identity changed: plan prepared for another database';
  end if;
  if gaas_restore.stage_hash(p_run) is distinct from run.stage_hash then
    raise exception 'Staged rows differ from the plan';
  end if;
  if (select jsonb_object_agg(k, v) from (
        select target_table || ':' || decision k, count(*) v from gaas_restore.rows where run_id = p_run group by 1) x)
     is distinct from run.expected then
    raise exception 'Staged counts differ from the plan';
  end if;
  if exists (select 1 from public.activities) or exists (select 1 from public.rentabilizacao_activities) then
    raise exception 'Operational tables are not empty: restore refuses to mix with existing rows';
  end if;

  -- CAC da origem é preservado: o trigger recalcularia (e zeraria sem cartão).
  alter table public.activities disable trigger activities_derive_cac;

  foreach t in array array['activities', 'rentabilizacao_activities'] loop
    select string_agg(quote_ident(a.attname), ',' order by a.attnum) into cols
      from pg_attribute a
     where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
    execute format(
      'insert into public.%I (%s) select %s from gaas_restore.rows r, '
      || 'jsonb_populate_record(null::public.%I, case when r.decision = ''restore_template_null'' '
      || 'then r.payload || ''{"template_id":null}''::jsonb else r.payload end) p '
      || 'where r.run_id = $1 and r.target_table = $2 and r.decision <> ''hold''',
      t, cols, (select string_agg('p.' || quote_ident(a.attname), ',' order by a.attnum)
                  from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attnum > 0
                   and not a.attisdropped and a.attgenerated = ''), t)
    using p_run, t;
    get diagnostics n = row_count;
    inserted := inserted || jsonb_build_object(t, n);
  end loop;

  alter table public.activities enable trigger activities_derive_cac;

  -- Hash reconstruído: a linha gravada, com o template original de volta, tem de dar o hash da origem.
  select count(*) into bad from gaas_restore.rows r
    left join public.activities a on r.target_table = 'activities' and a.id = r.record_id
    left join public.rentabilizacao_activities b on r.target_table = 'rentabilizacao_activities' and b.id = r.record_id
   where r.run_id = p_run and r.decision <> 'hold'
     and md5((case when r.target_table = 'activities'
                then to_jsonb(a) || case when r.decision = 'restore_template_null'
                     then jsonb_build_object('template_id', r.original_template_id) else '{}'::jsonb end
                else to_jsonb(b) end)::text) is distinct from r.source_fingerprint;
  if bad > 0 then raise exception 'Reconstructed hash differs for % rows', bad; end if;
  if (select count(*) from gaas_restore.rows r where r.run_id = p_run and r.decision = 'hold'
        and (exists (select 1 from public.activities a where a.id = r.record_id)
          or exists (select 1 from public.rentabilizacao_activities b where b.id = r.record_id))) > 0 then
    raise exception 'Held rows reached operational tables';
  end if;

  insert into public.gaas_data_coverage as c (scope, status, snapshot_at, period_start, period_end, restored, pending, pending_reasons, note, run_id, updated_at)
  select x.scope, x.status, run.snapshot_at, (x.v->>'periodStart')::date, (x.v->>'periodEnd')::date,
         (x.v->>'restored')::int, (x.v->>'pending')::int, coalesce(x.v->'pendingReasons', '{}'::jsonb), x.v->>'note', p_run, now()
    from (select key as scope, case when (value->>'pending')::int > 0 then 'partial' else 'complete' end as status, value as v
            from jsonb_each(run.coverage)) x
  on conflict (scope) do update set status = excluded.status, snapshot_at = excluded.snapshot_at, period_start = excluded.period_start,
    period_end = excluded.period_end, restored = excluded.restored, pending = excluded.pending, pending_reasons = excluded.pending_reasons,
    note = excluded.note, run_id = excluded.run_id, updated_at = now();

  v_receipt := jsonb_build_object('runId', p_run, 'planId', p_plan, 'inserted', inserted, 'hashMismatch', bad,
    'triggerEnabled', (select tgenabled <> 'D' from pg_trigger where tgname = 'activities_derive_cac' and tgrelid = 'public.activities'::regclass),
    'appliedAt', now());
  update gaas_restore.runs set status = 'applied', applied_at = now(), receipt = v_receipt where id = p_run;
  return v_receipt || jsonb_build_object('alreadyApplied', false);
end;
$$;

revoke all on function gaas_restore.stage_hash(uuid) from public, anon, authenticated;
revoke all on function gaas_restore.apply_run(uuid, text, text) from public, anon, authenticated;
grant execute on function gaas_restore.apply_run(uuid, text, text) to service_role;
