-- Relatórios | Seguros: funil integrado (LPs no GA4, formulários do export IN, mídia).
-- Só agregados. Nenhum CPF entra no banco, nem em hash: a dedup de pessoa acontece
-- no carregador, em memória, e aqui ficam apenas as contagens.

create table if not exists public.insurance_source_loads (
  load_id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('ga4_lp', 'in_forms', 'media_plan')),
  file_sha256 text,
  cut_date date not null,
  window_start date not null,
  window_end date not null,
  rows_read integer not null default 0,
  rows_loaded integer not null default 0,
  totals jsonb not null default '{}'::jsonb,
  notes text,
  loaded_at timestamptz not null default now(),
  active boolean not null default true,
  check (window_end >= window_start)
);
create unique index if not exists insurance_source_loads_one_active
  on public.insurance_source_loads (source) where active;

-- Sessões nas LPs e páginas de obrigado (propriedade 439540906, host cloud.relacionamento).
create table if not exists public.insurance_lp_ga4_daily (
  load_id uuid not null references public.insurance_source_loads(load_id) on delete cascade,
  session_date date not null,
  product text not null check (product in ('mulher', 'residencial', 'celular')),
  page_role text not null check (page_role in ('lp', 'typ')),
  page_path text not null,
  session_medium text not null,
  session_source text not null,
  sessions integer not null check (sessions >= 0),
  engaged_sessions integer not null check (engaged_sessions >= 0),
  primary key (session_date, page_path, session_medium, session_source)
);

-- Formulários e contratações do export de IN, por dia e recorte. Cada formulário conta
-- uma vez na data de preenchimento; cada contratação (pessoa + produto, contrato na
-- data do formulário ou depois) conta uma vez na data de confirmação. Somar recortes
-- não duplica nada.
create table if not exists public.insurance_lp_form_daily (
  load_id uuid not null references public.insurance_source_loads(load_id) on delete cascade,
  fact_date date not null,
  date_kind text not null check (date_kind in ('preenchimento', 'contratacao')),
  product text not null check (product in ('mulher', 'residencial', 'celular')),
  canal text not null,
  origem text not null,
  parceiro text not null,
  franquia text not null,
  ramo text not null,
  forms integer not null default 0,
  sftp_enviado integer not null default 0,
  sftp_historico integer not null default 0,
  sftp_nao_enviado integer not null default 0,
  sftp_pendente integer not null default 0,
  contratacoes integer not null default 0,
  contratacoes_antes integer not null default 0,
  primary key (fact_date, date_kind, product, canal, origem, parceiro, franquia, ramo)
);

-- Contagens que não se somam entre linhas (pessoas distintas, coorte), por mês e produto.
create table if not exists public.insurance_lp_form_monthly (
  load_id uuid not null references public.insurance_source_loads(load_id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  product text not null check (product in ('mulher', 'residencial', 'celular')),
  forms integer not null,
  pessoas integer not null,
  contratacoes_mes integer not null,
  contratacoes_coorte integer not null,
  contratacoes_antes integer not null,
  primary key (month, product)
);

create table if not exists public.insurance_lp_form_motivos (
  load_id uuid not null references public.insurance_source_loads(load_id) on delete cascade,
  product text not null check (product in ('mulher', 'residencial', 'celular')),
  motivo text not null,
  forms integer not null,
  primary key (product, motivo)
);

-- Investimento de mídia por mês e produto.
create table if not exists public.insurance_media_monthly (
  load_id uuid not null references public.insurance_source_loads(load_id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  product text not null check (product in ('mulher', 'residencial', 'celular')),
  platform text not null,
  spend numeric(14, 2) not null check (spend >= 0),
  primary key (month, product, platform)
);

-- Meses em que uma fonte cobre só parte do que aconteceu.
create table if not exists public.insurance_source_coverage (
  source text not null check (source in ('crm', 'ga4_lp', 'in_forms', 'media_plan')),
  product text not null check (product in ('mulher', 'residencial', 'celular')),
  month date not null check (extract(day from month) = 1),
  status text not null check (status in ('parcial', 'sem_coleta')),
  reason text not null,
  primary key (source, product, month)
);

insert into public.insurance_source_coverage (source, product, month, status, reason)
select 'ga4_lp', 'mulher', m::date, 'parcial',
       'Tag do GA4 quebrada em /seguro-mulher; a medida das CloudPages do SFMC fica como fonte própria'
from generate_series('2026-06-01'::date, '2026-11-01'::date, interval '1 month') m
on conflict do nothing;

do $$
declare t text;
begin
  foreach t in array array['insurance_source_loads','insurance_lp_ga4_daily','insurance_lp_form_daily',
    'insurance_lp_form_monthly','insurance_lp_form_motivos','insurance_media_monthly','insurance_source_coverage']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select gaas_security.is_approved_member()))', t || '_read', t);
  end loop;
end $$;
