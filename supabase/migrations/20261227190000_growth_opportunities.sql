-- Oportunidades em Meu trabalho: cards gerados por regra, decisão do Owner e histórico.
-- Só estruturas novas. As duas regras nascem em "shadow": registram o que fariam e não criam card.
-- O significado dos fatos (tipo, fonte, se é material, o que prova resolução) mora em growth_detector_rules, não no lote.
-- Ordem global de travas: execução (advisory) > regra (linha) > regra+escopo (advisory) > oportunidade > execução (linha).
begin;

create table public.growth_detector_rules (
  rule_key text primary key check (rule_key ~ '^[a-z0-9_]+(\.[a-z0-9_]+)+$'),
  active_version text not null check (active_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  status text not null default 'shadow' check (status in ('shadow','active','paused','retired')),
  entity_type text not null,
  identity text not null check (identity in ('asset_version','front')), -- como a chave é montada pelo banco
  scope_fronts jsonb not null check (jsonb_typeof(scope_fronts) = 'object' and scope_fronts <> '{}'), -- escopo > frentes permitidas
  -- fato > {type, none, sources, material, reopen, required, unless, clear}. Fato fora daqui é recusado.
  fact_specs jsonb not null check (jsonb_typeof(fact_specs) = 'object' and fact_specs <> '{}'),
  detail_states text[] not null default '{}', detail_done text, -- lista de ocorrências do grupo e o estado que conta como resolvido
  revision integer not null default 1,
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
create table public.growth_detector_rule_events (
  id bigint generated always as identity primary key, rule_key text not null references public.growth_detector_rules(rule_key),
  revision integer not null, actor_id uuid not null references auth.users(id), from_state jsonb not null, to_state jsonb not null,
  shadow_runs uuid[] not null default '{}', config_hash text not null, reason text not null, created_at timestamptz not null default clock_timestamp()
);

create table public.growth_opportunities (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null check (length(dedupe_key) <= 400),
  episode integer not null check (episode > 0),
  rule_key text not null references public.growth_detector_rules(rule_key),
  scope text not null, entity_type text not null, asset_id text, entity_id text not null,
  front_key text not null references public.daily_frentes(key),
  specialist text check (specialist in ('pool_visa','pool_plurix','seguros','mapa_crm','bases')),
  title text not null, why text not null, suggestion text not null, route text,
  recommendation_code text not null,
  facts jsonb not null, details jsonb not null default '[]', severity smallint not null check (severity between 1 and 3),
  evidence_quality text not null check (evidence_quality in ('suficiente','parcial','bloqueada')),
  evaluated_rule_version text not null, material_hash text not null,
  source_snapshot_id text not null, source_snapshot_at timestamptz not null, business_cutoff date not null,
  state text not null check (state in ('investigando','para_decidir','acompanhando','decidida','encerrada')),
  analysis jsonb, analysis_material_hash text,
  hold_reason text check (hold_reason in ('source_unavailable','inconclusive','technical_retry','attempts_exhausted')),
  retry_after timestamptz,
  decision text, decided_severity smallint, decided_facts jsonb, decided_material_hash text,
  next_check_at timestamptz,
  owner_id uuid references auth.users(id), assignment_revision integer not null default 1, task_id uuid references public.growth_development_tasks(id),
  revision integer not null default 1 check (revision > 0),
  first_detected_at timestamptz not null default now(), last_checked_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (dedupe_key, episode), check (dedupe_key like rule_key || ':%')
);
create unique index growth_opportunities_open_idx on public.growth_opportunities(dedupe_key) where state <> 'encerrada';
create index growth_opportunities_scope_idx on public.growth_opportunities(rule_key, scope) where state <> 'encerrada';

create table public.growth_opportunity_events (
  id bigint generated always as identity primary key,
  opportunity_id uuid not null references public.growth_opportunities(id),
  revision integer not null,
  kind text not null check (kind in ('detected','revised','reopened','check_due','claimed','analyzed','released','decided','confirmed','assigned','mission_created','cleared')),
  actor_id uuid references auth.users(id), execution_id uuid, request_id uuid unique,
  body jsonb not null check (jsonb_typeof(body) = 'object' and length(body::text) <= 60000),
  created_at timestamptz not null default clock_timestamp()
);
create index growth_opportunity_events_idx on public.growth_opportunity_events(opportunity_id, id desc);

create table public.growth_opportunity_prefs (
  user_id uuid not null references auth.users(id), opportunity_id uuid not null references public.growth_opportunities(id),
  following boolean not null default false, hidden_revision integer, snoozed_until timestamptz, updated_at timestamptz not null default now(),
  primary key (user_id, opportunity_id)
);

create table public.growth_opportunity_runs (
  execution_id uuid primary key, opportunity_id uuid not null references public.growth_opportunities(id),
  requested_id uuid, revision integer not null, material_hash text not null, packet jsonb not null,
  executor text not null check (executor in ('codex','claude')),
  session_id text not null check (session_id ~ '^[A-Za-z0-9._:-]{3,160}$'),
  lease_token uuid not null, lease_until timestamptz not null,
  state text not null default 'running' check (state in ('running','completed','released','failed','stale')),
  code text, result_hash text, receipt jsonb,
  started_at timestamptz not null default clock_timestamp(), finished_at timestamptz
);
create unique index growth_opportunity_runs_one_idx on public.growth_opportunity_runs(opportunity_id) where state = 'running';

create table public.growth_detector_runs (
  run_id uuid primary key, rule_key text not null references public.growth_detector_rules(rule_key), rule_version text not null, scope text not null,
  mode text not null check (mode in ('active','shadow')), status text not null check (status in ('ok','source_unavailable')),
  snapshot_id text, snapshot_at timestamptz, business_cutoff date, coverage jsonb, reason text, config_hash text not null,
  content_hash text not null, input_hash text not null, result jsonb not null, created_at timestamptz not null default clock_timestamp()
);
create index growth_detector_runs_snapshot_idx on public.growth_detector_runs(rule_key, scope, snapshot_id) where status = 'ok';
create index growth_detector_runs_idx on public.growth_detector_runs(rule_key, scope, created_at desc);

/* ---------- funções internas ---------- */
create function gaas_security.opportunity_hash(p jsonb) returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p::text, 'UTF8')), 'hex') $$;

-- Ponto único de acesso. Hoje igual ao de Tarefas e Missões: membro aprovado lê o trabalho do time.
create function gaas_security.opportunity_can_read(p_front text) returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and gaas_security.is_approved_member() $$;

-- Defesa adicional. A proteção principal é a lista fechada de campos e o dado agregado na origem.
create function gaas_security.opportunity_no_pii(p jsonb) returns void language plpgsql immutable set search_path = '' as $$
begin
  if p::text ~ '\m[0-9]{3}\.?[0-9]{3}\.?[0-9]{3}-?[0-9]{2}\M' or p::text ~* '\m[0-9a-f]{32,}\M' or p::text ~* '[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]' then
    raise exception 'opportunity_personal_data'; end if;
end $$;

create function gaas_security.opportunity_only_keys(p jsonb, p_keys text[], p_code text) returns void language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (p_keys)) then raise exception '%', p_code; end if;
end $$;

-- Datas estritas. Nunca repetem o valor recebido na mensagem de erro.
create function gaas_security.opportunity_day(p text) returns date language plpgsql stable set search_path = '' as $$
begin
  if coalesce(p, '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'opportunity_invalid_date'; end if;
  begin return p::date; exception when others then raise exception 'opportunity_invalid_date'; end;
end $$;
create function gaas_security.opportunity_instant(p text) returns timestamptz language plpgsql stable set search_path = '' as $$
begin
  if coalesce(p, '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:?[0-9]{2})$' then raise exception 'opportunity_invalid_date'; end if;
  begin return p::timestamptz; exception when others then raise exception 'opportunity_invalid_date'; end;
end $$;
create function gaas_security.opportunity_as_of(p text) returns date language sql stable set search_path = '' as $$
  select case when p like '%T%' then (gaas_security.opportunity_instant(p) at time zone 'America/Sao_Paulo')::date else gaas_security.opportunity_day(p) end $$;

-- Confere cada fato contra a regra e devolve os fatos com "material" preenchido pelo banco.
create function gaas_security.opportunity_check_facts(p jsonb, p_specs jsonb, p_status text, p_day date) returns jsonb language plpgsql stable set search_path = '' as $$
declare f jsonb; sp jsonb; v jsonb; k text; need boolean; res jsonb := '[]'; vals jsonb := '{}';
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) not between 1 and 60 or length(p::text) > 30000 then raise exception 'opportunity_invalid_facts'; end if;
  for f in select * from jsonb_array_elements(p) loop
    perform gaas_security.opportunity_only_keys(f, array['key','label','value','source','ref','as_of','material'], 'opportunity_invalid_facts');
    sp := p_specs->(f->>'key'); v := f->'value';
    if sp is null or vals ? (f->>'key') or (p_status = 'open' and sp->>'clear' = 'confirmed') or not (sp->'sources' ? coalesce(f->>'source', ''))
       or length(btrim(coalesce(f->>'label', ''))) not between 2 and 120 or length(btrim(coalesce(f->>'ref', ''))) not between 1 and 300
       or (f ? 'material' and f->'material' is distinct from sp->'material') or v is null then raise exception 'opportunity_invalid_facts'; end if;
    if not coalesce(case sp->>'type' when 'int' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,9}$' when 'bool' then jsonb_typeof(v) = 'boolean'
         else jsonb_typeof(v) = 'string' and length(btrim(v#>>'{}')) between 1 and 300 end, false) then raise exception 'opportunity_invalid_facts'; end if;
    if sp->>'type' = 'date' and v is distinct from sp->'none' then perform gaas_security.opportunity_day(v#>>'{}'); end if;
    if gaas_security.opportunity_as_of(f->>'as_of') > p_day then raise exception 'opportunity_invalid_date'; end if;
    vals := vals || jsonb_build_object(f->>'key', v); res := res || jsonb_build_array(f || jsonb_build_object('material', sp->'material'));
  end loop;
  if p_status = 'open' then
    for k, sp in select * from jsonb_each(p_specs) loop
      need := coalesce((sp->>'required')::boolean, false);
      if sp ? 'unless' then need := (vals->(sp->'unless'->>'key')) is distinct from (sp->'unless'->'value'); if not need and vals ? k then raise exception 'opportunity_invalid_facts'; end if; end if;
      if need and not vals ? k then raise exception 'opportunity_missing_fact'; end if;
    end loop;
  end if;
  return res;
end $$;

-- Lista de ocorrências do grupo: identificador, estado conhecido e contagem inteira não negativa.
create function gaas_security.opportunity_check_details(p jsonb, p_rule public.growth_detector_rules) returns void language plpgsql immutable set search_path = '' as $$
declare d jsonb;
begin
  if cardinality(p_rule.detail_states) = 0 then
    if p is not null and p <> '[]' then raise exception 'opportunity_invalid_details'; end if;
    return;
  end if;
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) not between 1 and 500 then raise exception 'opportunity_invalid_details'; end if;
  for d in select * from jsonb_array_elements(p) loop
    perform gaas_security.opportunity_only_keys(d, array['id','state','count'], 'opportunity_invalid_details');
    if jsonb_typeof(d->'id') is distinct from 'string' or length(btrim(d->>'id')) not between 1 and 320 or not (coalesce(d->>'state', '') = any (p_rule.detail_states))
       or jsonb_typeof(d->'count') is distinct from 'number' or (d->'count')::text !~ '^[0-9]{1,9}$' then raise exception 'opportunity_invalid_details'; end if;
  end loop;
  if (select count(*) <> count(distinct x->>'id') from jsonb_array_elements(p) x) then raise exception 'opportunity_invalid_details'; end if;
end $$;

create function gaas_security.opportunity_config_hash(p public.growth_detector_rules) returns text language sql immutable set search_path = '' as $$
  select gaas_security.opportunity_hash(jsonb_build_object('entity', p.entity_type, 'identity', p.identity, 'scopes', p.scope_fronts, 'facts', p.fact_specs, 'states', to_jsonb(p.detail_states), 'done', p.detail_done)) $$;

create function gaas_security.opportunity_material(p_facts jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(f->>'key', f->'value'), '{}') from jsonb_array_elements(p_facts) f where (f->>'material')::boolean $$;

-- Chamar com a oportunidade já travada.
create function gaas_security.opportunity_stale_runs(p_id uuid, p_code text default 'revision_changed') returns void language sql set search_path = '' as $$
  update public.growth_opportunity_runs set state = 'stale', code = p_code, finished_at = clock_timestamp() where opportunity_id = p_id and state = 'running' $$;

-- Falha técnica: 15 min, 30 min e para na terceira da mesma revisão. Chamar com a oportunidade travada.
create function gaas_security.opportunity_technical_hold(p_id uuid, p_revision integer) returns void language plpgsql set search_path = '' as $$
declare n integer;
begin
  select count(*) into n from public.growth_opportunity_runs where opportunity_id = p_id and revision = p_revision and state = 'failed';
  update public.growth_opportunities set hold_reason = case when n >= 3 then 'attempts_exhausted' else 'technical_retry' end,
    retry_after = case when n >= 3 then null else clock_timestamp() + n * interval '15 minutes' end where id = p_id and revision = p_revision;
end $$;

create function gaas_security.opportunity_expire_leases() returns void language plpgsql set search_path = '' as $$
declare o record; r public.growth_opportunity_runs;
begin
  for o in select x.id, x.revision from public.growth_opportunities x where exists (select 1 from public.growth_opportunity_runs q where q.opportunity_id = x.id and q.state = 'running' and q.lease_until <= clock_timestamp())
           order by x.id for update of x skip locked loop
    update public.growth_opportunity_runs set state = 'failed', code = 'lease_expired', finished_at = clock_timestamp()
      where opportunity_id = o.id and state = 'running' and lease_until <= clock_timestamp() returning * into r;
    if found then
      insert into public.growth_opportunity_events(opportunity_id, revision, kind, execution_id, body) values (o.id, r.revision, 'released', r.execution_id, '{"code":"lease_expired","category":"technical"}');
      perform gaas_security.opportunity_technical_hold(o.id, r.revision);
    end if;
  end loop;
end $$;

/* ---------- detector ---------- */
create function public.growth_opportunity_observe(p_run jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_run uuid; v_rule public.growth_detector_rules; v_scope text := p_run->>'scope'; v_mode text; v_status text := p_run->>'status'; prev public.growth_detector_runs; last public.growth_detector_runs;
  v_snap text := p_run->>'snapshot_id'; v_at timestamptz; v_cut date; v_day date; cov jsonb := p_run->'coverage'; cfg text; h text := gaas_security.opportunity_hash(p_run); ch text; i jsonb; items jsonb := '[]'; k text; f jsonb; sp jsonb;
  o public.growth_opportunities; z public.growth_opportunities; todo jsonb; mat jsonb; mh text; act text; v_why text[]; res jsonb := '[]'; missing jsonb; due boolean; proven boolean; sev smallint; q text; same_snapshot boolean := false;
begin
  perform gaas_security.opportunity_only_keys(p_run, array['run_id','rule_key','rule_version','scope','snapshot_id','snapshot_at','business_cutoff','status','reason','coverage','items'], 'opportunity_invalid_run');
  if length(p_run::text) > 1000000 or coalesce(p_run->>'run_id', '') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or coalesce(v_status, '') not in ('ok','source_unavailable') or jsonb_typeof(p_run->'items') is distinct from 'array'
     or jsonb_array_length(p_run->'items') > 200 or coalesce(p_run->>'rule_version', '') !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' then raise exception 'opportunity_invalid_run'; end if;
  perform gaas_security.opportunity_no_pii(p_run - 'run_id'); -- envelope inteiro, não só os itens
  v_run := (p_run->>'run_id')::uuid;
  perform pg_advisory_xact_lock(hashtextextended('growth-run:' || v_run, 0));
  select * into prev from public.growth_detector_runs where run_id = v_run;
  if found then
    if prev.input_hash <> h then raise exception 'opportunity_run_reused'; end if;
    return prev.result;
  end if;
  -- Compartilhada: trocar a versão ou pausar a regra espera as leituras em andamento.
  select * into v_rule from public.growth_detector_rules where rule_key = p_run->>'rule_key' for share;
  if not found or v_rule.status in ('paused','retired') then raise exception 'opportunity_rule_inactive'; end if;
  if v_scope is null or not v_rule.scope_fronts ? v_scope then raise exception 'opportunity_invalid_scope'; end if;
  perform pg_advisory_xact_lock(hashtextextended('growth-scope:' || v_rule.rule_key || ':' || v_scope, 0));
  v_mode := case when v_rule.status = 'active' and v_rule.active_version = p_run->>'rule_version' then 'active' else 'shadow' end;
  cfg := gaas_security.opportunity_config_hash(v_rule);

  if v_status = 'source_unavailable' then
    if jsonb_array_length(p_run->'items') > 0 or coalesce(p_run->>'reason', '') !~ '^[a-z0-9_]{3,60}$' or p_run ?| array['snapshot_id','snapshot_at','business_cutoff','coverage'] then raise exception 'opportunity_invalid_run'; end if;
    res := jsonb_build_object('run_id', v_run, 'mode', v_mode, 'status', v_status, 'items', '[]'::jsonb);
    insert into public.growth_detector_runs(run_id, rule_key, rule_version, scope, mode, status, reason, config_hash, content_hash, input_hash, result) values (v_run, v_rule.rule_key, p_run->>'rule_version', v_scope, v_mode, v_status, p_run->>'reason', cfg, '', h, res);
    return res;
  end if;

  v_at := gaas_security.opportunity_instant(p_run->>'snapshot_at'); v_cut := gaas_security.opportunity_day(p_run->>'business_cutoff'); v_day := (v_at at time zone 'America/Sao_Paulo')::date;
  if p_run ? 'reason' or coalesce(v_snap, '') !~ '^[A-Za-z0-9._:-]{3,120}$' or v_at > clock_timestamp() + interval '5 minutes' or v_cut > v_day then raise exception 'opportunity_invalid_run'; end if;
  -- Cobertura: contagens inteiras. "Completa" exige total esperado igual e a fonte de onde saiu esse total.
  perform gaas_security.opportunity_only_keys(cov, array['complete','evaluated','expected','expected_source','gap'], 'opportunity_invalid_coverage');
  if jsonb_typeof(cov->'complete') is distinct from 'boolean' or coalesce((cov->'evaluated')::text, '') !~ '^[0-9]{1,9}$' or coalesce((cov->'expected')::text, 'null') !~ '^(null|[0-9]{1,9})$'
     or (cov->>'expected')::int < (cov->>'evaluated')::int or (cov ? 'gap' and coalesce(cov->>'gap', '') !~ '^[a-z0-9_]{3,60}$') then raise exception 'opportunity_invalid_coverage'; end if;
  if (cov->>'complete')::boolean and ((cov->>'expected') is distinct from (cov->>'evaluated') or cov ? 'gap'
     or not exists (select 1 from jsonb_each(v_rule.fact_specs) s where s.value->'sources' ? coalesce(cov->>'expected_source', ''))) then raise exception 'opportunity_invalid_coverage'; end if;

  -- Valida tudo e monta a identidade antes de gravar qualquer coisa.
  for i in select * from jsonb_array_elements(p_run->'items') loop
    perform gaas_security.opportunity_only_keys(i, array['dedupe_key','status','entity_type','asset_id','entity_id','front_key','specialist','title','why','suggestion','recommendation_code','severity','evidence_quality','facts','details','route'], 'opportunity_invalid_item');
    if coalesce(i->>'status', '') not in ('open','cleared') or i->>'entity_type' is distinct from v_rule.entity_type or length(i->>'entity_id') > 300 or coalesce(i->>'entity_id', '') !~ '^[A-Za-z0-9_.%!~*''()-]+$'
       or not (v_rule.scope_fronts->v_scope) ? coalesce(i->>'front_key', '') then raise exception 'opportunity_invalid_item'; end if;
    if v_rule.identity = 'asset_version' then
      if length(i->>'asset_id') > 80 or coalesce(i->>'asset_id', '') !~ '^[A-Za-z0-9_.-]+$' then raise exception 'opportunity_invalid_item'; end if;
      k := v_rule.rule_key || ':' || (i->>'asset_id') || ':' || (i->>'entity_id');
    else
      if i ? 'asset_id' or i->>'entity_id' <> i->>'front_key' then raise exception 'opportunity_invalid_item'; end if;
      k := v_rule.rule_key || ':' || (i->>'front_key');
    end if;
    if i ? 'dedupe_key' and i->>'dedupe_key' is distinct from k then raise exception 'opportunity_invalid_item'; end if;
    i := i || jsonb_build_object('dedupe_key', k, 'facts', gaas_security.opportunity_check_facts(i->'facts', v_rule.fact_specs, i->>'status', v_day));
    perform gaas_security.opportunity_check_details(i->'details', v_rule);
    if i->>'status' = 'open' and (coalesce(i->>'severity', '') !~ '^[123]$' or coalesce(i->>'evidence_quality', '') not in ('suficiente','parcial','bloqueada') or coalesce(i->>'recommendation_code', '') !~ '^[a-z0-9_]{3,60}$'
       or length(btrim(coalesce(i->>'title', ''))) not between 5 and 160 or length(btrim(coalesce(i->>'why', ''))) not between 5 and 500 or length(btrim(coalesce(i->>'suggestion', ''))) not between 5 and 500
       or coalesce(i->>'route', '?view=') !~ '^\?view=[A-Za-z0-9_=&%.!~*''()-]*$') then raise exception 'opportunity_invalid_item'; end if;
    -- O total de pendências declarado tem que bater com a lista.
    if exists (select 1 from jsonb_array_elements(i->'facts') x where v_rule.fact_specs->(x->>'key')->>'clear' = 'zero'
       and ((x->>'value')::int <> (select count(*) from jsonb_array_elements(i->'details') d where d->>'state' <> v_rule.detail_done) or ((x->>'value')::int = 0) <> (i->>'status' = 'cleared'))) then raise exception 'opportunity_invalid_details'; end if;
    items := items || jsonb_build_array(i);
  end loop;
  if (select count(*) <> count(distinct x->>'dedupe_key') from jsonb_array_elements(items) x) then raise exception 'opportunity_duplicate_item'; end if;
  -- Uma versão pertence a um ativo só, no lote e nos casos abertos.
  if (select count(*) <> count(distinct x->>'entity_id') from jsonb_array_elements(items) x) or exists (select 1 from jsonb_array_elements(items) x join public.growth_opportunities p
      on p.rule_key = v_rule.rule_key and p.entity_id = x->>'entity_id' and p.state <> 'encerrada' where p.dedupe_key <> x->>'dedupe_key') then raise exception 'opportunity_identity_conflict'; end if;
  if (select count(*) from jsonb_array_elements(items) x where x->>'status' = 'open') > (cov->>'evaluated')::int or (select coalesce(sum(jsonb_array_length(coalesce(x->'details', '[]'))), 0) from jsonb_array_elements(items) x) > (cov->>'evaluated')::int then raise exception 'opportunity_invalid_coverage'; end if;

  -- Fotografia imutável: o mesmo identificador não muda de instante, corte, cobertura nem conteúdo.
  select coalesce(jsonb_agg(x order by x->>'dedupe_key'), '[]') into items from jsonb_array_elements(items) x;
  ch := gaas_security.opportunity_hash(jsonb_build_object('items', items, 'at', extract(epoch from v_at), 'cutoff', v_cut, 'coverage', cov, 'config', cfg));
  if exists (select 1 from public.growth_detector_runs d where d.rule_key = v_rule.rule_key and d.scope = v_scope and d.status = 'ok' and d.snapshot_id = v_snap
     and ((d.snapshot_at, d.business_cutoff) is distinct from (v_at, v_cut) or (d.rule_version = p_run->>'rule_version' and d.config_hash = cfg and d.content_hash <> ch))) then raise exception 'opportunity_snapshot_conflict'; end if;
  select * into last from public.growth_detector_runs where rule_key = v_rule.rule_key and scope = v_scope and status = 'ok' and mode = v_mode and (v_mode = 'active' or rule_version = p_run->>'rule_version') order by snapshot_at desc, created_at desc limit 1;
  if found then
    if v_at < last.snapshot_at or v_cut < last.business_cutoff then raise exception 'opportunity_stale_source'; end if;
    if v_at = last.snapshot_at and v_snap <> last.snapshot_id then raise exception 'opportunity_snapshot_conflict'; end if;
    same_snapshot := v_at = last.snapshot_at;
  end if;

  for i in select x from jsonb_array_elements(items) x order by x->>'dedupe_key' loop
    select * into o from public.growth_opportunities where dedupe_key = i->>'dedupe_key' and state <> 'encerrada' for update;
    if o.id is not null and (o.scope, o.entity_type, o.asset_id, o.entity_id, o.front_key) is distinct from (v_scope, i->>'entity_type', i->>'asset_id', i->>'entity_id', i->>'front_key') then raise exception 'opportunity_identity_conflict'; end if;
    -- O grupo não encolhe em silêncio: toda pendência já conhecida volta, resolvida ou não.
    if o.id is not null and exists (select 1 from jsonb_array_elements(o.details) d where not exists (select 1 from jsonb_array_elements(coalesce(i->'details', '[]')) n where n->>'id' = d->>'id')) then raise exception 'opportunity_group_incomplete'; end if;
    v_why := '{}'; act := null;
    if i->>'status' = 'cleared' then
      proven := false;
      for f in select * from jsonb_array_elements(i->'facts') loop
        sp := v_rule.fact_specs->(f->>'key');
        if sp->>'clear' = 'zero' then proven := (f->>'value')::int = 0; end if; -- lista e total já conferidos acima
        if sp->>'clear' = 'confirmed' then
          -- Data efetiva que já passou e confirmação registrada por pessoa neste mesmo caso.
          if f->'value' is not distinct from sp->'none' or gaas_security.opportunity_day(f->>'value') > v_cut or not exists (select 1 from public.growth_opportunity_events e join public.growth_opportunities p on p.id = e.opportunity_id
             where p.dedupe_key = i->>'dedupe_key' and (o.id is null or p.id = o.id) and e.kind = 'confirmed' and f->>'ref' = 'confirmacao:' || e.request_id and e.body->'request'->>'fact' = f->>'key' and e.body->'request'->>'date' = f->>'value' and e.body->'request'->>'source' = f->>'source') then raise exception 'opportunity_clear_without_proof'; end if;
          proven := true;
        end if;
      end loop;
      if not proven or not (cov->>'complete')::boolean then raise exception 'opportunity_clear_without_proof'; end if;
      act := case when o.id is null then 'noop' else 'cleared' end;
      if act = 'cleared' and v_mode = 'active' then
        update public.growth_opportunities set state = 'encerrada', revision = revision + 1, last_checked_at = clock_timestamp(), updated_at = clock_timestamp(), next_check_at = null, retry_after = null, hold_reason = null,
          source_snapshot_id = v_snap, source_snapshot_at = v_at, business_cutoff = v_cut where id = o.id returning * into o;
        perform gaas_security.opportunity_stale_runs(o.id);
        -- Resolve o sinal. Não conclui tarefa nem afirma resultado de negócio.
        insert into public.growth_opportunity_events(opportunity_id, revision, kind, body) values (o.id, o.revision, 'cleared', jsonb_build_object('run_id', v_run, 'snapshot_id', v_snap, 'meaning', 'condition_resolved', 'facts', i->'facts', 'details', coalesce(i->'details', '[]')));
      end if;
    else
      select coalesce(jsonb_agg(d order by d->>'id'), '[]') into todo from jsonb_array_elements(coalesce(i->'details', '[]')) d where d->>'state' <> v_rule.detail_done;
      sev := (i->>'severity')::smallint; q := i->>'evidence_quality'; mat := gaas_security.opportunity_material(i->'facts');
      mh := gaas_security.opportunity_hash(jsonb_build_object('facts', mat, 'group', jsonb_path_query_array(todo, '$[*].id'), 'severity', sev, 'quality', q, 'recommendation', i->>'recommendation_code'));
      due := o.id is not null and o.state = 'acompanhando' and o.next_check_at <= clock_timestamp();
      if o.id is null then
        select * into z from public.growth_opportunities where dedupe_key = i->>'dedupe_key' order by episode desc limit 1;
        -- Foto já avaliada, ou o mesmo caso que o Owner encerrou, não vira episódio novo.
        act := case when z.source_snapshot_at >= v_at then 'already_evaluated' when z.decision = 'encerrar' and z.material_hash = mh then 'closed_by_owner' else 'created' end;
        if act = 'created' and v_mode = 'active' then
          insert into public.growth_opportunities(dedupe_key, episode, rule_key, scope, entity_type, asset_id, entity_id, front_key, specialist, title, why, suggestion, route, recommendation_code, facts, details, severity, evidence_quality, evaluated_rule_version, material_hash, source_snapshot_id, source_snapshot_at, business_cutoff, state)
          values (i->>'dedupe_key', coalesce(z.episode, 0) + 1, v_rule.rule_key, v_scope, i->>'entity_type', i->>'asset_id', i->>'entity_id', i->>'front_key', i->>'specialist', i->>'title', i->>'why', i->>'suggestion', i->>'route', i->>'recommendation_code', i->'facts', todo, sev, q, p_run->>'rule_version', mh, v_snap, v_at, v_cut,
            case when q = 'suficiente' then 'para_decidir' else 'investigando' end) returning * into o;
          insert into public.growth_opportunity_events(opportunity_id, revision, kind, body) values (o.id, 1, 'detected', jsonb_build_object('run_id', v_run, 'snapshot_id', v_snap, 'rule_version', p_run->>'rule_version', 'material_hash', mh, 'severity', sev, 'facts', i->'facts', 'details', todo));
        end if;
      elsif o.material_hash = mh and not due then
        -- Mesmo caso: atualiza conferência e apresentação, sem revisão nem evento.
        act := 'unchanged';
        if v_mode = 'active' then
          update public.growth_opportunities set title = i->>'title', why = i->>'why', suggestion = i->>'suggestion', route = i->>'route', facts = i->'facts', details = todo, evaluated_rule_version = p_run->>'rule_version',
            source_snapshot_id = v_snap, source_snapshot_at = v_at, business_cutoff = v_cut, last_checked_at = clock_timestamp() where id = o.id;
        end if;
      else
        if o.state in ('decidida','acompanhando') then
          if sev > o.decided_severity then v_why := v_why || 'severity_increased'::text; end if;
          if due then v_why := v_why || 'check_due'::text; end if;
          v_why := v_why || array(select 'fact:' || s.key from jsonb_each(v_rule.fact_specs) s where s.value->'reopen' = 'true' and (mat->s.key) is distinct from (o.decided_facts->s.key) order by s.key);
        end if;
        act := case when due and cardinality(v_why) = 1 then 'check_due' when cardinality(v_why) > 0 then 'reopened' else 'revised' end;
        if v_mode = 'active' then
          update public.growth_opportunities set title = i->>'title', why = i->>'why', suggestion = i->>'suggestion', route = i->>'route', recommendation_code = i->>'recommendation_code', facts = i->'facts', details = todo, severity = sev, evidence_quality = q,
            evaluated_rule_version = p_run->>'rule_version', material_hash = mh, source_snapshot_id = v_snap, source_snapshot_at = v_at, business_cutoff = v_cut, revision = revision + 1, hold_reason = null, retry_after = null,
            state = case when cardinality(v_why) > 0 then 'para_decidir' when state = 'investigando' and q = 'suficiente' and decision is distinct from 'investigar' then 'para_decidir' else state end,
            next_check_at = case when cardinality(v_why) > 0 then null else next_check_at end, last_checked_at = clock_timestamp(), updated_at = clock_timestamp() where id = o.id returning * into o;
          perform gaas_security.opportunity_stale_runs(o.id);
          insert into public.growth_opportunity_events(opportunity_id, revision, kind, body) values (o.id, o.revision, act, jsonb_build_object('run_id', v_run, 'snapshot_id', v_snap, 'rule_version', p_run->>'rule_version', 'material_hash', mh, 'severity', sev, 'reasons', to_jsonb(v_why), 'facts', i->'facts', 'details', todo));
        end if;
      end if;
    end if;
    res := res || jsonb_build_array(jsonb_build_object('dedupe_key', i->>'dedupe_key', 'id', o.id, 'revision', o.revision, 'action', act, 'reasons', to_jsonb(v_why)));
  end loop;

  -- Cards abertos que o lote não citou: só avisa. Sumir da lista não prova resolução.
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'dedupe_key', p.dedupe_key) order by p.dedupe_key), '[]') into missing from public.growth_opportunities p
   where p.rule_key = v_rule.rule_key and p.scope = v_scope and p.state <> 'encerrada' and not exists (select 1 from jsonb_array_elements(items) x where x->>'dedupe_key' = p.dedupe_key);
  res := jsonb_build_object('run_id', v_run, 'mode', v_mode, 'status', 'ok', 'same_snapshot', same_snapshot, 'items', res, 'open_not_reported', missing);
  insert into public.growth_detector_runs(run_id, rule_key, rule_version, scope, mode, status, snapshot_id, snapshot_at, business_cutoff, coverage, config_hash, content_hash, input_hash, result)
  values (v_run, v_rule.rule_key, p_run->>'rule_version', v_scope, v_mode, 'ok', v_snap, v_at, v_cut, cov, cfg, ch, h, res);
  return res;
end $$;

/* ---------- agente ---------- */
create function public.growth_opportunity_claim(p_execution uuid, p_executor text, p_session text, p_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.growth_opportunities; r public.growth_opportunity_runs;
begin
  if p_execution is null or coalesce(p_executor, '') not in ('codex','claude') or coalesce(p_session, '') !~ '^[A-Za-z0-9._:-]{3,160}$' then raise exception 'opportunity_invalid_claim'; end if;
  perform gaas_security.opportunity_no_pii(to_jsonb(p_session));
  perform pg_advisory_xact_lock(hashtextextended('growth-exec:' || p_execution, 0));
  select * into r from public.growth_opportunity_runs where execution_id = p_execution;
  if found then
    if (r.executor, r.session_id, r.requested_id) is distinct from (p_executor, p_session, p_id) then raise exception 'opportunity_execution_reused'; end if;
    if r.state = 'running' and r.lease_until <= clock_timestamp() then return jsonb_build_object('status', 'expired', 'execution_id', p_execution); end if;
    if r.state <> 'running' then return jsonb_build_object('status', r.state, 'execution_id', p_execution, 'receipt', r.receipt); end if;
  else
    -- Regra antes da oportunidade: pausar espera a reserva em andamento, e a reserva enxerga a pausa.
    perform 1 from public.growth_detector_rules where status = 'active' order by rule_key for share;
    perform gaas_security.opportunity_expire_leases();
    select x.* into o from public.growth_opportunities x
     where x.state = 'investigando' and exists (select 1 from public.growth_detector_rules g where g.rule_key = x.rule_key and g.status = 'active') and (p_id is null or x.id = p_id) and x.hold_reason is distinct from 'attempts_exhausted' and (x.retry_after is null or x.retry_after <= clock_timestamp())
       and not exists (select 1 from public.growth_opportunity_runs q where q.opportunity_id = x.id and q.state = 'running')
     order by x.severity desc, x.first_detected_at, x.id limit 1 for update of x skip locked;
    if not found then return null; end if;
    -- Nova leitura já com a trava: outra reserva pode ter sido gravada entre a busca e a trava.
    if exists (select 1 from public.growth_opportunity_runs q where q.opportunity_id = o.id and q.state = 'running') then return null; end if;
    -- O pacote fica congelado: é exatamente o que o agente leu.
    insert into public.growth_opportunity_runs(execution_id, opportunity_id, requested_id, revision, material_hash, packet, executor, session_id, lease_token, lease_until)
    values (p_execution, o.id, p_id, o.revision, o.material_hash, to_jsonb(o) - 'owner_id' - 'decided_facts', p_executor, p_session, gen_random_uuid(), clock_timestamp() + interval '30 minutes') returning * into r;
    insert into public.growth_opportunity_events(opportunity_id, revision, kind, execution_id, body) values (o.id, o.revision, 'claimed', p_execution, jsonb_build_object('executor', p_executor, 'session_id', p_session));
  end if;
  return jsonb_build_object('status', 'claimed', 'execution_id', r.execution_id, 'lease_token', r.lease_token, 'lease_until', r.lease_until, 'revision', r.revision, 'packet', r.packet);
end $$;

-- Trava oportunidade e depois execução, confere o token e devolve a execução.
create function gaas_security.opportunity_lock_run(p_execution uuid, p_token uuid) returns public.growth_opportunity_runs
language plpgsql set search_path = '' as $$
declare r public.growth_opportunity_runs; oid uuid;
begin
  select opportunity_id into oid from public.growth_opportunity_runs where execution_id = p_execution;
  perform 1 from public.growth_opportunities where id = oid for update;
  select * into r from public.growth_opportunity_runs where execution_id = p_execution for update;
  if r.execution_id is null or p_token is null or r.lease_token <> p_token then raise exception 'opportunity_invalid_lease'; end if;
  return r;
end $$;

create function public.growth_opportunity_renew(p_execution uuid, p_token uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare r public.growth_opportunity_runs := gaas_security.opportunity_lock_run(p_execution, p_token); u timestamptz;
begin
  if r.state <> 'running' or r.lease_until <= clock_timestamp() then raise exception 'opportunity_invalid_lease'; end if;
  update public.growth_opportunity_runs set lease_until = clock_timestamp() + interval '30 minutes' where execution_id = p_execution returning lease_until into u;
  return u;
end $$;

create function public.growth_opportunity_complete(p_execution uuid, p_token uuid, p_result jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.growth_opportunity_runs := gaas_security.opportunity_lock_run(p_execution, p_token); o public.growth_opportunities; specs jsonb; h text := gaas_security.opportunity_hash(p_result); e jsonb; ev jsonb := '[]'; ok boolean; v text := p_result->>'verdict'; ra timestamptz; rc jsonb;
begin
  if r.receipt is not null and r.state in ('completed','stale') then
    if r.result_hash <> h then raise exception 'opportunity_result_reused'; end if;
    return r.receipt || '{"replayed":true}';
  end if;
  if r.state not in ('running','stale') or (r.state = 'running' and r.lease_until <= clock_timestamp()) then raise exception 'opportunity_invalid_lease'; end if;
  select * into o from public.growth_opportunities where id = r.opportunity_id;
  perform gaas_security.opportunity_only_keys(p_result, array['verdict','summary','suggestion','hypotheses','evidence','limitations','next_step','retry_after'], 'opportunity_invalid_result');
  if length(p_result::text) > 24000 or coalesce(v, '') not in ('confirmada','direcional','inconclusiva','bloqueada') or length(btrim(coalesce(p_result->>'summary', ''))) < 10
     or jsonb_typeof(p_result->'evidence') is distinct from 'array' or jsonb_typeof(coalesce(p_result->'hypotheses', '[]')) <> 'array' or jsonb_typeof(coalesce(p_result->'limitations', '[]')) <> 'array'
     or jsonb_path_exists(p_result, '$.hypotheses[*] ? (@.type() != "string")') or jsonb_path_exists(p_result, '$.limitations[*] ? (@.type() != "string")') then raise exception 'opportunity_invalid_result'; end if;
  perform gaas_security.opportunity_no_pii(p_result);
  select fact_specs into specs from public.growth_detector_rules where rule_key = o.rule_key;
  -- "verified" é dado pelo banco: fato do pacote ou confirmação registrada. O resto é declaração do agente.
  for e in select * from jsonb_array_elements(p_result->'evidence') loop
    ok := true;
    if e ? 'fact_key' then
      perform gaas_security.opportunity_only_keys(e, array['fact_key','value'], 'opportunity_invalid_evidence');
      if not exists (select 1 from jsonb_array_elements(r.packet->'facts') f where f->>'key' = e->>'fact_key' and f->'value' = e->'value') then raise exception 'opportunity_invalid_evidence'; end if;
    elsif e ? 'confirmation' then
      perform gaas_security.opportunity_only_keys(e, array['confirmation'], 'opportunity_invalid_evidence');
      if not exists (select 1 from public.growth_opportunity_events x where x.opportunity_id = o.id and x.kind = 'confirmed' and x.request_id::text = e->>'confirmation') then raise exception 'opportunity_invalid_evidence'; end if;
    else
      perform gaas_security.opportunity_only_keys(e, array['source','ref','as_of','statement'], 'opportunity_invalid_evidence'); ok := false;
      if not exists (select 1 from jsonb_each(specs) s where s.value->'sources' ? coalesce(e->>'source', '')) or length(btrim(coalesce(e->>'ref', ''))) not between 3 and 300 or length(btrim(coalesce(e->>'statement', ''))) not between 5 and 500 then raise exception 'opportunity_invalid_evidence'; end if;
      if gaas_security.opportunity_as_of(e->>'as_of') > (clock_timestamp() at time zone 'America/Sao_Paulo')::date then raise exception 'opportunity_invalid_date'; end if;
    end if;
    ev := ev || jsonb_build_array(e || jsonb_build_object('verified', ok));
  end loop;
  if v = 'confirmada' and ev @> '[{"verified":false}]' then raise exception 'opportunity_unverified_evidence'; end if;
  if v in ('confirmada','direcional') then
    if jsonb_array_length(p_result->'evidence') = 0 or length(btrim(coalesce(p_result->>'suggestion', ''))) not between 5 and 500 then raise exception 'opportunity_evidence_required'; end if;
  else
    ra := case when p_result ? 'retry_after' then gaas_security.opportunity_instant(p_result->>'retry_after') end;
    if length(btrim(coalesce(p_result->>'next_step', ''))) < 5 or ra is null or ra <= clock_timestamp() or ra > clock_timestamp() + interval '90 days' then raise exception 'opportunity_next_step_required'; end if;
  end if;
  if r.state = 'stale' or o.revision <> r.revision or o.state <> 'investigando' then
    rc := jsonb_build_object('status', 'stale', 'reason', coalesce(r.code, 'revision_changed'), 'id', o.id, 'analyzed_revision', r.revision, 'revision', o.revision);
    update public.growth_opportunity_runs set state = 'stale', result_hash = h, receipt = rc, finished_at = clock_timestamp() where execution_id = p_execution;
    insert into public.growth_opportunity_events(opportunity_id, revision, kind, execution_id, body) values (o.id, o.revision, 'released', p_execution, jsonb_build_object('code', 'stale_revision', 'analyzed_revision', r.revision, 'result', p_result));
    return rc || '{"replayed":false}';
  end if;
  update public.growth_opportunities set analysis = p_result || jsonb_build_object('evidence', ev), analysis_material_hash = r.material_hash, revision = revision + 1, updated_at = clock_timestamp(),
    state = case when v in ('confirmada','direcional') then 'para_decidir' else 'investigando' end,
    hold_reason = case v when 'inconclusiva' then 'inconclusive' when 'bloqueada' then 'source_unavailable' end, retry_after = ra where id = o.id returning * into o;
  rc := jsonb_build_object('status', 'completed', 'id', o.id, 'analyzed_revision', r.revision, 'revision', o.revision, 'state', o.state);
  update public.growth_opportunity_runs set state = 'completed', result_hash = h, receipt = rc, finished_at = clock_timestamp() where execution_id = p_execution;
  insert into public.growth_opportunity_events(opportunity_id, revision, kind, execution_id, body) values (o.id, o.revision, 'analyzed', p_execution, jsonb_build_object('analyzed_revision', r.revision, 'result', p_result || jsonb_build_object('evidence', ev)));
  return rc || '{"replayed":false}';
end $$;

-- category: technical (conta tentativa), source_unavailable, inconclusive (esperam p_retry) ou cancelled.
create function public.growth_opportunity_release(p_execution uuid, p_token uuid, p_category text, p_code text, p_retry timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.growth_opportunity_runs := gaas_security.opportunity_lock_run(p_execution, p_token); h text := gaas_security.opportunity_hash(jsonb_build_object('category', p_category, 'code', p_code, 'retry', extract(epoch from p_retry)));
begin
  if coalesce(p_category, '') not in ('technical','source_unavailable','inconclusive','cancelled') or coalesce(p_code, '') !~ '^[a-z0-9_.]{3,60}$' then raise exception 'opportunity_invalid_release'; end if;
  perform gaas_security.opportunity_no_pii(to_jsonb(p_code));
  if r.state in ('released','failed') and r.result_hash is not null then
    if r.result_hash <> h then raise exception 'opportunity_release_reused'; end if;
    return;
  end if;
  if r.state <> 'running' or r.lease_until <= clock_timestamp() then raise exception 'opportunity_invalid_lease'; end if;
  if p_category in ('source_unavailable','inconclusive') and (p_retry is null or p_retry <= clock_timestamp() or p_retry > clock_timestamp() + interval '90 days') then raise exception 'opportunity_retry_required'; end if;
  update public.growth_opportunity_runs set state = case when p_category = 'technical' then 'failed' else 'released' end, code = p_code, result_hash = h, finished_at = clock_timestamp() where execution_id = p_execution;
  if p_category = 'technical' then perform gaas_security.opportunity_technical_hold(r.opportunity_id, r.revision);
  elsif p_category <> 'cancelled' then update public.growth_opportunities set hold_reason = p_category, retry_after = p_retry where id = r.opportunity_id; end if;
  insert into public.growth_opportunity_events(opportunity_id, revision, kind, execution_id, body) values (r.opportunity_id, r.revision, 'released', p_execution, jsonb_build_object('category', p_category, 'code', p_code, 'retry_after', p_retry));
end $$;

/* ---------- pessoas ---------- */
-- Trava, autoriza e resolve repetição. Devolve o recibo antigo ou null para seguir.
create function gaas_security.opportunity_begin(p_id uuid, p_revision integer, p_request uuid, p_req jsonb, p_admin boolean) returns jsonb
language plpgsql set search_path = '' as $$
declare o public.growth_opportunities; e public.growth_opportunity_events;
begin
  if auth.uid() is null or not public.gaas_can_edit_work() then raise exception 'opportunity_access_denied' using errcode = '42501'; end if;
  if p_request is null or p_revision is null then raise exception 'opportunity_revision_required'; end if;
  select * into o from public.growth_opportunities where id = p_id for update;
  if not found then raise exception 'opportunity_not_found'; end if;
  if not public.gaas_vault_is_admin() and (p_admin or auth.uid() is distinct from o.owner_id) then raise exception 'opportunity_access_denied' using errcode = '42501'; end if;
  select * into e from public.growth_opportunity_events where request_id = p_request;
  if found then
    if e.opportunity_id <> p_id or e.actor_id is distinct from auth.uid() or e.body->'request' is distinct from p_req then raise exception 'opportunity_request_reused'; end if;
    return (e.body->'receipt') || '{"replayed":true}';
  end if;
  if o.revision is distinct from p_revision then raise exception 'opportunity_revision_conflict'; end if;
  perform gaas_security.opportunity_no_pii(p_req - 'owner');
  return null;
end $$;

create function public.growth_opportunity_decide(p_id uuid, p_revision integer, p_request uuid, p_decision text, p_body jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.growth_opportunities; req jsonb := jsonb_build_object('action', 'decide', 'decision', p_decision, 'revision', p_revision, 'body', p_body); rc jsonb; t uuid; tf text; ot text; nxt timestamptz; st text; tb jsonb;
begin
  perform gaas_security.opportunity_only_keys(p_body, array['reason','task_id','task','replace_task_reason','confirm_partial','next_check_at','evidence'], 'opportunity_invalid_decision');
  if length(p_body::text) > 12000 then raise exception 'opportunity_invalid_decision'; end if;
  rc := gaas_security.opportunity_begin(p_id, p_revision, p_request, req, false);
  if rc is not null then return rc; end if;
  select * into o from public.growth_opportunities where id = p_id;
  if o.state = 'encerrada' or coalesce(p_decision, '') not in ('aprovar','ciente','rejeitar','acompanhar','investigar','encerrar')
     -- Já decidida: só decide de novo se a evidência mudou desde a decisão.
     or (o.state = 'decidida' and p_decision not in ('acompanhar','investigar','encerrar') and o.decided_material_hash is not distinct from o.material_hash)
     or (o.state = 'investigando' and p_decision = 'investigar') then raise exception 'opportunity_invalid_transition'; end if;
  -- Decidir no meio da investigação é permitido, mas tem que ser consciente.
  if (o.state = 'investigando' or o.evidence_quality <> 'suficiente') and p_decision in ('aprovar','ciente') and p_body->'confirm_partial' is distinct from 'true'::jsonb then raise exception 'opportunity_partial_confirmation_required'; end if;
  if p_decision in ('ciente','rejeitar','encerrar') and length(btrim(coalesce(p_body->>'reason', ''))) not between 5 and 2000 then raise exception 'opportunity_reason_required'; end if;
  if p_decision = 'encerrar' and length(btrim(coalesce(p_body->>'evidence', ''))) not between 5 and 2000 then raise exception 'opportunity_evidence_required'; end if;
  if p_decision = 'acompanhar' then
    nxt := case when p_body ? 'next_check_at' then gaas_security.opportunity_instant(p_body->>'next_check_at') end;
    if nxt is null or nxt <= clock_timestamp() then raise exception 'opportunity_next_check_required'; end if;
  end if;
  if p_decision = 'aprovar' then
    if (p_body ? 'task_id') = (p_body ? 'task') then raise exception 'opportunity_task_required'; end if;
    if o.task_id is not null then select status into ot from public.growth_development_tasks where id = o.task_id; end if;
    if ot not in ('concluida','cancelada') and (p_body->>'task_id') is distinct from o.task_id::text and length(btrim(coalesce(p_body->>'replace_task_reason', ''))) < 5 then raise exception 'opportunity_task_exists'; end if;
    if p_body ? 'task_id' then
      select id, front_key into t, tf from public.growth_development_tasks where id = (p_body->>'task_id')::uuid and status not in ('concluida','cancelada') and cardinality(acceptance_criteria) > 0 for share;
      if t is null then raise exception 'opportunity_task_unavailable'; end if;
      if tf is distinct from o.front_key then raise exception 'opportunity_task_front_mismatch'; end if;
    else
      tb := p_body->'task';
      perform gaas_security.opportunity_only_keys(tb, array['title','description','priority','due_date','owner_label','acceptance_criteria','next_action'], 'opportunity_invalid_task');
      if jsonb_typeof(tb->'acceptance_criteria') is distinct from 'array' or jsonb_array_length(tb->'acceptance_criteria') = 0 or exists (select 1 from jsonb_array_elements(tb->'acceptance_criteria') c where jsonb_typeof(c) <> 'string' or length(btrim(c#>>'{}')) < 5) then raise exception 'opportunity_task_criteria_required'; end if;
      -- Frente e origem vêm da oportunidade, nunca do navegador.
      tb := tb || jsonb_build_object('front_key', o.front_key, 'description', btrim(coalesce(tb->>'description', '') || E'\n\nOrigem: oportunidade ' || o.id || ', revisão ' || o.revision || '.'));
      t := (public.growth_save_task_tree(jsonb_build_object('task', tb))->'task'->>'id')::uuid;
      if t is null then raise exception 'opportunity_task_not_created'; end if;
    end if;
  end if;
  st := case p_decision when 'acompanhar' then 'acompanhando' when 'investigar' then 'investigando' when 'encerrar' then 'encerrada' else 'decidida' end;
  update public.growth_opportunities set state = st, decision = p_decision, decided_severity = severity, decided_facts = gaas_security.opportunity_material(facts), decided_material_hash = material_hash, next_check_at = nxt, task_id = coalesce(t, task_id),
    hold_reason = null, retry_after = null, revision = revision + 1, updated_at = clock_timestamp() where id = p_id returning * into o;
  perform gaas_security.opportunity_stale_runs(p_id);
  rc := jsonb_build_object('id', o.id, 'state', o.state, 'decision', o.decision, 'revision', o.revision, 'task_id', o.task_id);
  insert into public.growth_opportunity_events(opportunity_id, revision, kind, actor_id, request_id, body)
  values (o.id, o.revision, 'decided', auth.uid(), p_request, jsonb_build_object('request', req, 'material_hash', o.material_hash, 'evidence_quality', o.evidence_quality, 'receipt', rc));
  return rc || '{"replayed":false}';
end $$;

-- Missão explícita e à prova de repetição. Mais de uma missão legítima continua permitida (p_request diferente).
create function public.growth_opportunity_create_mission(p_id uuid, p_revision integer, p_request uuid, p_title text, p_objective text, p_agent text, p_executor text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.growth_opportunities; m public.growth_ai_missions; rc jsonb; req jsonb := jsonb_build_object('action', 'mission', 'revision', p_revision, 'title', p_title, 'objective', p_objective, 'agent', p_agent, 'executor', p_executor);
begin
  rc := gaas_security.opportunity_begin(p_id, p_revision, p_request, req, false);
  if rc is not null then return rc; end if;
  select * into o from public.growth_opportunities where id = p_id;
  if o.task_id is null or o.decision is distinct from 'aprovar' or o.state <> 'decidida' then raise exception 'opportunity_approval_required'; end if;
  -- A aprovação vale para a evidência que a pessoa viu. A tarefa já criada continua; missão nova pede nova decisão.
  if o.decided_material_hash is distinct from o.material_hash then raise exception 'opportunity_approval_outdated'; end if;
  m := public.growth_ai_create_mission(o.task_id, p_title, btrim(coalesce(p_objective, '')) || E'\n\nOrigem: oportunidade ' || o.id || ', revisão ' || o.revision || '.', p_agent, p_executor);
  rc := jsonb_build_object('id', o.id, 'revision', o.revision, 'task_id', o.task_id, 'mission_id', m.id);
  insert into public.growth_opportunity_events(opportunity_id, revision, kind, actor_id, request_id, body) values (o.id, o.revision, 'mission_created', auth.uid(), p_request, jsonb_build_object('request', req, 'receipt', rc));
  return rc || '{"replayed":false}';
end $$;

-- Registra que alguém confirmou um fato (retirada, substituição). É a única prova aceita para encerrar a base.
create function public.growth_opportunity_confirm(p_id uuid, p_revision integer, p_request uuid, p_fact text, p_date text, p_source text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.growth_opportunities; sp jsonb; rc jsonb; req jsonb := jsonb_build_object('action', 'confirm', 'revision', p_revision, 'fact', p_fact, 'date', p_date, 'source', p_source, 'note', p_note);
begin
  rc := gaas_security.opportunity_begin(p_id, p_revision, p_request, req, false);
  if rc is not null then return rc; end if;
  select * into o from public.growth_opportunities where id = p_id;
  select fact_specs->p_fact into sp from public.growth_detector_rules where rule_key = o.rule_key;
  if o.state = 'encerrada' or sp->>'clear' is distinct from 'confirmed' or not sp->'sources' ? coalesce(p_source, '') or length(btrim(coalesce(p_note, ''))) not between 5 and 500 then raise exception 'opportunity_invalid_confirmation'; end if;
  if gaas_security.opportunity_day(p_date) > (clock_timestamp() at time zone 'America/Sao_Paulo')::date then raise exception 'opportunity_invalid_date'; end if;
  rc := jsonb_build_object('id', o.id, 'revision', o.revision, 'fact', p_fact, 'date', p_date, 'ref', 'confirmacao:' || p_request);
  insert into public.growth_opportunity_events(opportunity_id, revision, kind, actor_id, request_id, body) values (o.id, o.revision, 'confirmed', auth.uid(), p_request, jsonb_build_object('request', req, 'receipt', rc));
  return rc || '{"replayed":false}';
end $$;

-- Só administrador atribui. Não muda evidência nem a revisão do card; tem contador próprio contra sobrescrita.
create function public.growth_opportunity_assign(p_id uuid, p_revision integer, p_assignment integer, p_request uuid, p_owner uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare rc jsonb; n integer; req jsonb := jsonb_build_object('action', 'assign', 'revision', p_revision, 'assignment', p_assignment, 'owner', p_owner);
begin
  rc := gaas_security.opportunity_begin(p_id, p_revision, p_request, req, true);
  if rc is not null then return rc; end if;
  if p_owner is not null and not exists (select 1 from gaas_security.approved_members m where m.user_id = p_owner and m.enabled) then raise exception 'opportunity_invalid_owner'; end if;
  update public.growth_opportunities set owner_id = p_owner, assignment_revision = assignment_revision + 1, updated_at = clock_timestamp() where id = p_id and assignment_revision = p_assignment returning assignment_revision into n;
  if n is null then raise exception 'opportunity_assignment_conflict'; end if;
  rc := jsonb_build_object('id', p_id, 'revision', p_revision, 'assignment_revision', n, 'owner_id', p_owner);
  insert into public.growth_opportunity_events(opportunity_id, revision, kind, actor_id, request_id, body) values (p_id, p_revision, 'assigned', auth.uid(), p_request, jsonb_build_object('request', req, 'receipt', rc));
  return rc || '{"replayed":false}';
end $$;

create function public.growth_opportunity_prefer(p_id uuid, p_revision integer, p_action text, p_until timestamptz default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.growth_opportunities;
begin
  select * into o from public.growth_opportunities where id = p_id;
  if o.id is null or not gaas_security.opportunity_can_read(o.front_key) then raise exception 'opportunity_access_denied' using errcode = '42501'; end if;
  if coalesce(p_action, '') not in ('follow','unfollow','dismiss','restore','snooze') or (p_action = 'snooze' and coalesce(p_until <= now(), true)) then raise exception 'opportunity_invalid_preference'; end if;
  if p_action = 'dismiss' and p_revision is distinct from o.revision then raise exception 'opportunity_revision_conflict'; end if;
  insert into public.growth_opportunity_prefs(user_id, opportunity_id) values (auth.uid(), p_id) on conflict do nothing;
  update public.growth_opportunity_prefs set following = case p_action when 'follow' then true when 'unfollow' then false else following end,
    hidden_revision = case p_action when 'dismiss' then o.revision when 'restore' then null else hidden_revision end,
    snoozed_until = case p_action when 'snooze' then p_until when 'restore' then null else snoozed_until end, updated_at = now() where user_id = auth.uid() and opportunity_id = p_id;
end $$;

-- Muda versão ou estado da regra. Ativar exige, para cada escopo, a simulação completa mais recente dessa versão com o contrato atual.
-- Qualquer mudança invalida as investigações em andamento: elas não publicam análise depois.
create function public.growth_detector_rule_set(p_rule text, p_revision integer, p_version text, p_status text, p_shadow_runs uuid[], p_reason text) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.growth_detector_rules; n public.growth_detector_rules; s text; d public.growth_detector_runs; oid uuid; cfg text;
begin
  if auth.uid() is null or not public.gaas_vault_is_admin() then raise exception 'opportunity_access_denied' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 5 and 500 or coalesce(p_status, '') not in ('shadow','active','paused','retired') or p_version is null then raise exception 'opportunity_invalid_rule'; end if;
  perform gaas_security.opportunity_no_pii(to_jsonb(p_reason));
  select * into r from public.growth_detector_rules where rule_key = p_rule for update;
  if not found or r.revision is distinct from p_revision then raise exception 'opportunity_revision_conflict'; end if;
  cfg := gaas_security.opportunity_config_hash(r);
  if p_status = 'active' then
    for s in select jsonb_object_keys(r.scope_fronts) loop
      select * into d from public.growth_detector_runs x where x.rule_key = p_rule and x.rule_version = p_version and x.scope = s and x.mode = 'shadow' order by x.created_at desc limit 1;
      if d.run_id is null or not (d.run_id = any (coalesce(p_shadow_runs, '{}'))) or d.status <> 'ok' or not (d.coverage->>'complete')::boolean or d.config_hash <> cfg
         or exists (select 1 from public.growth_detector_runs a where a.rule_key = p_rule and a.scope = s and a.mode = 'active' and a.status = 'ok' and a.snapshot_at > d.snapshot_at) then raise exception 'opportunity_shadow_required'; end if;
    end loop;
  end if;
  update public.growth_detector_rules set active_version = p_version, status = p_status, revision = revision + 1, updated_by = auth.uid(), updated_at = clock_timestamp() where rule_key = p_rule returning * into n;
  for oid in select x.id from public.growth_opportunities x where x.rule_key = p_rule and exists (select 1 from public.growth_opportunity_runs q where q.opportunity_id = x.id and q.state = 'running') order by x.id for update of x loop
    perform gaas_security.opportunity_stale_runs(oid, 'rule_changed');
  end loop;
  insert into public.growth_detector_rule_events(rule_key, revision, actor_id, from_state, to_state, shadow_runs, config_hash, reason)
  values (p_rule, n.revision, auth.uid(), jsonb_build_object('version', r.active_version, 'status', r.status), jsonb_build_object('version', n.active_version, 'status', n.status), coalesce(p_shadow_runs, '{}'), cfg, p_reason);
  return n.revision;
end $$;

-- Resumo seguro para a tela. "conference" fala só da versão vigente; a conferência anterior vem à parte, com data.
create function public.growth_detector_status() returns table (rule_key text, scope text, rule_status text, active_version text, rule_revision integer, conference text, last_at timestamptz, last_reason text, ok_at timestamptz, ok_cutoff date, previous_ok_at timestamptz, previous_ok_version text)
language sql stable security definer set search_path = '' as $$
  select g.rule_key, s.scope, g.status, g.active_version, g.revision,
    case when g.status in ('paused','retired') then 'regra_pausada' when g.status = 'shadow' then 'em_simulacao' when a.run_id is null then 'nao_conferido_versao_atual'
         when a.status <> 'ok' then 'fonte_indisponivel' when not (a.coverage->>'complete')::boolean then 'cobertura_parcial' else 'conferido' end,
    a.created_at, a.reason, k.created_at, k.business_cutoff, p.created_at, p.rule_version
  from public.growth_detector_rules g cross join lateral jsonb_object_keys(g.scope_fronts) s(scope)
  left join lateral (select * from public.growth_detector_runs d where d.rule_key = g.rule_key and d.scope = s.scope and d.mode = 'active' and d.rule_version = g.active_version order by d.created_at desc limit 1) a on true
  left join lateral (select * from public.growth_detector_runs d where d.rule_key = g.rule_key and d.scope = s.scope and d.mode = 'active' and d.rule_version = g.active_version and d.status = 'ok' and (d.coverage->>'complete')::boolean order by d.created_at desc limit 1) k on true
  left join lateral (select * from public.growth_detector_runs d where d.rule_key = g.rule_key and d.scope = s.scope and d.mode = 'active' and d.rule_version <> g.active_version and d.status = 'ok' and (d.coverage->>'complete')::boolean order by d.created_at desc limit 1) p on true
  where gaas_security.opportunity_can_read(null) order by 1, 2 $$;

/* ---------- acesso ---------- */
do $$ declare t text; f record; begin
  foreach t in array array['growth_detector_rules','growth_detector_rule_events','growth_opportunities','growth_opportunity_events','growth_opportunity_prefs','growth_opportunity_runs','growth_detector_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'public' and (p.proname like 'growth_opportunity\_%' or p.proname like 'growth_detector\_%')) or (n.nspname = 'gaas_security' and p.proname like 'opportunity\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
  end loop;
end $$;
grant select on public.growth_opportunities, public.growth_opportunity_events, public.growth_opportunity_prefs, public.growth_detector_rules, public.growth_detector_rule_events, public.growth_detector_runs to authenticated;
grant select on public.growth_detector_rules, public.growth_opportunities to service_role;
grant execute on function gaas_security.opportunity_can_read(text) to authenticated;
create policy growth_opportunities_read on public.growth_opportunities for select to authenticated using (gaas_security.opportunity_can_read(front_key));
create policy growth_opportunity_events_read on public.growth_opportunity_events for select to authenticated using (exists (select 1 from public.growth_opportunities o where o.id = opportunity_id));
create policy growth_opportunity_prefs_read on public.growth_opportunity_prefs for select to authenticated using (user_id = (select auth.uid()) and exists (select 1 from public.growth_opportunities o where o.id = opportunity_id));
create policy growth_detector_rules_read on public.growth_detector_rules for select to authenticated using ((select public.gaas_vault_is_admin()));
create policy growth_detector_rule_events_read on public.growth_detector_rule_events for select to authenticated using ((select public.gaas_vault_is_admin()));
create policy growth_detector_runs_read on public.growth_detector_runs for select to authenticated using ((select public.gaas_vault_is_admin()));
grant execute on function public.growth_opportunity_observe(jsonb), public.growth_opportunity_claim(uuid,text,text,uuid), public.growth_opportunity_renew(uuid,uuid),
  public.growth_opportunity_complete(uuid,uuid,jsonb), public.growth_opportunity_release(uuid,uuid,text,text,timestamptz) to service_role;
grant execute on function public.growth_opportunity_decide(uuid,integer,uuid,text,jsonb), public.growth_opportunity_create_mission(uuid,integer,uuid,text,text,text,text), public.growth_opportunity_confirm(uuid,integer,uuid,text,text,text,text), public.growth_opportunity_assign(uuid,integer,integer,uuid,uuid),
  public.growth_opportunity_prefer(uuid,integer,text,timestamptz), public.growth_detector_rule_set(text,integer,text,text,uuid[],text), public.growth_detector_status() to authenticated;

insert into public.growth_detector_rules(rule_key, active_version, entity_type, identity, scope_fronts, fact_specs, detail_states, detail_done) values
 ('base.renovacao', '0.3.0', 'base_version', 'asset_version', '{"bases_credito":["aq"]}', '{
   "validade": {"type":"date","none":"não informada","sources":["nt_rows"],"material":true,"reopen":true,"required":true},
   "sucessora_id": {"type":"text","sources":["nt_rows"],"material":true,"reopen":true,"required":true},
   "sucessora_status": {"type":"text","sources":["nt_rows"],"material":true,"unless":{"key":"sucessora_id","value":"nenhuma cadastrada"}},
   "sucessora_prazo": {"type":"date","none":"não informado","sources":["nt_rows"],"material":true,"reopen":true,"unless":{"key":"sucessora_id","value":"nenhuma cadastrada"}},
   "sucessao_confirmada": {"type":"bool","sources":["nt_rows"],"material":true,"unless":{"key":"sucessora_id","value":"nenhuma cadastrada"}},
   "etapa_desde": {"type":"date","sources":["nt_events"],"material":true},
   "retirada_em": {"type":"date","sources":["owner_confirmation","in_confirmation"],"material":true,"clear":"confirmed"},
   "substituicao_confirmada_em": {"type":"date","sources":["owner_confirmation","in_confirmation"],"material":true,"clear":"confirmed"}}', '{}', null),
 ('mapa.jornada_sem_campanha', '0.3.0', 'journey_map_group', 'front', '{"aquisicao":["aq"]}', '{
   "jornadas_sem_campanha": {"type":"int","sources":["sfmc_journey_map"],"material":false,"required":true,"clear":"zero"},
   "registros_recentes": {"type":"int","sources":["activities"],"material":false,"required":true}}', '{campanha,sem_classificacao,sem_card,card_arquivado}', 'campanha');
notify pgrst, 'reload schema';
commit;
