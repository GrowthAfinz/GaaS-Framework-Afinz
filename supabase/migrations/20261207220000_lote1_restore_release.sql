-- Contingência GaaS · Lote 1 · liberação de linhas seguradas da restauração de 01/12
--
-- A restauração (20261207210000) deixou linhas de Aquisição seguradas em gaas_restore.rows.
-- Uma liberação devolve parte delas às tabelas operacionais com o ID original, depois que
-- cada uma ganhou uma base de prova:
--   hash_reconstruido  o texto numérico da origem foi reconstruído (só escala, mesmo valor) e
--                      o hash da linha gravada tem de ser igual ao que o banco de origem calculou;
--   par_bi_hash        par ambíguo em que a Dinâmica BI casou só esta linha, com hash reconstruído;
--   bi_0712, par_bi    a Dinâmica BI de 07/12 confirma o disparo, sem prova de hash: a linha
--                      gravada tem de ser igual ao payload segurado.
--
-- gaas_restore.apply_release grava numa única transação: confere banco, plano, manifesto e
-- contagens; exige que cada linha esteja segurada no run de origem, que o ID não exista nas
-- tabelas operacionais e que nenhum outro disparo vivo tenha a mesma identidade; suspende o
-- trigger de CAC só durante a inserção; confere cada linha gravada e atualiza a cobertura.
-- Reexecutar uma liberação aplicada não grava nada.

create table if not exists gaas_restore.releases (
  id uuid primary key,
  run_id uuid not null references gaas_restore.runs(id),
  plan_id text not null unique,
  database_id text not null,
  expected jsonb not null,
  release_hash text not null,
  coverage jsonb not null,
  status text not null default 'staging' check (status in ('staging', 'applied')),
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  receipt jsonb
);

create table if not exists gaas_restore.release_rows (
  release_id uuid not null references gaas_restore.releases(id),
  record_id uuid not null,
  basis text not null check (basis in ('hash_reconstruido', 'par_bi_hash', 'bi_0712', 'par_bi')),
  template_null boolean not null,
  patch jsonb,
  primary key (release_id, record_id)
);

revoke all on all tables in schema gaas_restore from public, anon, authenticated;
grant all on all tables in schema gaas_restore to service_role;

create or replace function gaas_restore.release_hash(p_release uuid)
returns text language sql stable set search_path = '' as $$
  select md5(coalesce(string_agg(r.record_id::text || ':' || r.basis || ':' || r.template_null::text
    || ':' || coalesce(r.patch::text, ''), ',' order by r.record_id), ''))
  from gaas_restore.release_rows r where r.release_id = p_release
$$;

-- Identidade do disparo usada para recusar colisões: jornada canônica, activity, canal e data.
create or replace function gaas_restore.dispatch_key(p_journey text, p_activity text, p_channel text, p_date text)
returns text language sql stable set search_path = '' as $$
  select regexp_replace(upper(btrim(coalesce(p_journey, ''))), '^JOR_AQUISICAO_', 'JOR_AQS_') || '|'
    || lower(btrim(coalesce(p_activity, ''))) || '|' || coalesce(p_channel, '') || '|' || coalesce(p_date::timestamptz::text, '')
$$;

create or replace function gaas_restore.apply_release(p_release uuid, p_plan text, p_database text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  rel gaas_restore.releases;
  cols text;
  pcols text;
  n bigint;
  bad bigint;
  v_receipt jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('gaas_restore.apply_run'));
  select * into rel from gaas_restore.releases where id = p_release for update;
  if not found then raise exception 'Release not found'; end if;
  if rel.plan_id is distinct from p_plan then raise exception 'Release plan differs from the staged release'; end if;
  if rel.status = 'applied' then
    return rel.receipt || jsonb_build_object('alreadyApplied', true);
  end if;
  if (select system_identifier::text from pg_control_system()) is distinct from p_database
     or rel.database_id is distinct from p_database then
    raise exception 'Database identity changed: plan prepared for another database';
  end if;
  if (select status from gaas_restore.runs where id = rel.run_id) is distinct from 'applied' then
    raise exception 'The restore run of this release is not applied';
  end if;
  if gaas_restore.release_hash(p_release) is distinct from rel.release_hash then
    raise exception 'Staged release differs from the plan';
  end if;
  if (select jsonb_object_agg(basis, c) from (select basis, count(*) c from gaas_restore.release_rows
        where release_id = p_release group by 1) x) is distinct from rel.expected then
    raise exception 'Staged release counts differ from the plan';
  end if;

  -- Só linhas seguradas do run de origem, ainda fora das tabelas operacionais.
  if exists (select 1 from gaas_restore.release_rows l
              left join gaas_restore.rows r on r.run_id = rel.run_id and r.target_table = 'activities' and r.record_id = l.record_id
             where l.release_id = p_release and (r.record_id is null or r.decision <> 'hold')) then
    raise exception 'Release has rows that are not held in the restore run';
  end if;
  if exists (select 1 from gaas_restore.release_rows l join public.activities a on a.id = l.record_id where l.release_id = p_release) then
    raise exception 'Released ID already exists in activities';
  end if;
  if exists (select 1 from gaas_restore.release_rows l
               join gaas_restore.rows r on r.run_id = rel.run_id and r.target_table = 'activities' and r.record_id = l.record_id
              where l.release_id = p_release
              group by gaas_restore.dispatch_key(r.payload->>'jornada', r.payload->>'Activity name / Taxonomia', r.payload->>'Canal', r.payload->>'Data de Disparo')
             having count(*) > 1) then
    raise exception 'Release has two rows for the same dispatch';
  end if;
  if exists (select 1 from gaas_restore.release_rows l
               join gaas_restore.rows r on r.run_id = rel.run_id and r.target_table = 'activities' and r.record_id = l.record_id
               join public.activities a on gaas_restore.dispatch_key(a.jornada, a."Activity name / Taxonomia", a."Canal", a."Data de Disparo"::text)
                 = gaas_restore.dispatch_key(r.payload->>'jornada', r.payload->>'Activity name / Taxonomia', r.payload->>'Canal', r.payload->>'Data de Disparo')
              where l.release_id = p_release) then
    raise exception 'Dispatch already exists in activities';
  end if;

  select string_agg(quote_ident(a.attname), ',' order by a.attnum), string_agg('p.' || quote_ident(a.attname), ',' order by a.attnum)
    into cols, pcols
    from pg_attribute a
   where a.attrelid = 'public.activities'::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';

  -- CAC da origem é preservado: o trigger recalcularia o valor.
  alter table public.activities disable trigger activities_derive_cac;
  execute format(
    'insert into public.activities (%s) select %s from gaas_restore.release_rows l '
    || 'join gaas_restore.rows r on r.run_id = $2 and r.target_table = ''activities'' and r.record_id = l.record_id, '
    || 'jsonb_populate_record(null::public.activities, r.payload || coalesce(l.patch, ''{}''::jsonb) '
    || '|| case when l.template_null then ''{"template_id":null}''::jsonb else ''{}''::jsonb end) p '
    || 'where l.release_id = $1', cols, pcols)
  using p_release, rel.run_id;
  get diagnostics n = row_count;
  alter table public.activities enable trigger activities_derive_cac;

  -- Prova por linha: hash da origem quando reconstruído; senão, igual ao payload segurado.
  select count(*) into bad
    from gaas_restore.release_rows l
    join gaas_restore.rows r on r.run_id = rel.run_id and r.target_table = 'activities' and r.record_id = l.record_id
    left join public.activities a on a.id = l.record_id
   where l.release_id = p_release
     and case when l.basis in ('hash_reconstruido', 'par_bi_hash')
           then md5((to_jsonb(a) || case when l.template_null then jsonb_build_object('template_id', r.original_template_id) else '{}'::jsonb end)::text)
                is distinct from r.source_fingerprint
           else (to_jsonb(a) || case when l.template_null then jsonb_build_object('template_id', r.original_template_id) else '{}'::jsonb end)
                  - array['parceiro_canonico', 'parceiro_canonico_motivo', 'parceiro_canonico_confianca']
                is distinct from to_jsonb(jsonb_populate_record(null::public.activities, r.payload))
                  - array['parceiro_canonico', 'parceiro_canonico_motivo', 'parceiro_canonico_confianca']
         end;
  if bad > 0 then raise exception 'Released row differs from its proof for % rows', bad; end if;

  update public.gaas_data_coverage c set
    status = case when (rel.coverage->>'pending')::int > 0 then 'partial' else 'complete' end,
    restored = (rel.coverage->>'restored')::int, pending = (rel.coverage->>'pending')::int,
    pending_reasons = coalesce(rel.coverage->'pendingReasons', '{}'::jsonb), note = rel.coverage->>'note', updated_at = now()
   where c.scope = 'aquisicao' and c.run_id = rel.run_id;
  if not found then raise exception 'Coverage of the restore run not found'; end if;

  v_receipt := jsonb_build_object('releaseId', p_release, 'planId', p_plan, 'runId', rel.run_id, 'inserted', n, 'proofMismatch', bad,
    'triggerEnabled', (select tgenabled <> 'D' from pg_trigger where tgname = 'activities_derive_cac' and tgrelid = 'public.activities'::regclass),
    'appliedAt', now());
  update gaas_restore.releases set status = 'applied', applied_at = now(), receipt = v_receipt where id = p_release;
  return v_receipt || jsonb_build_object('alreadyApplied', false);
end;
$$;

revoke all on function gaas_restore.release_hash(uuid) from public, anon, authenticated;
revoke all on function gaas_restore.dispatch_key(text, text, text, text) from public, anon, authenticated;
revoke all on function gaas_restore.apply_release(uuid, text, text) from public, anon, authenticated;
grant execute on function gaas_restore.apply_release(uuid, text, text) to service_role;
