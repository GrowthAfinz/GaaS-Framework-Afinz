-- Contingência GaaS · Lote 1 (Dinâmica BI) · destino jkndlhodwjrtwzodushp
--
-- Alinha public.activities ao contrato vivo do projeto de origem, capturado pelo
-- executor do CSV em 01/12/2026 (information_schema.columns, 54 colunas):
--   * textos em text (o destino recriou como varchar);
--   * "Data de Disparo" e "Data Fim" em timestamptz (o destino recriou como date);
--   * bases, propostas, aprovados, cartões e emissões em numeric (o destino usou int4);
--   * "Horário de Disparo" time, "Abertura" e "Cliques" int4 (ausentes no destino;
--     "Abertura"/"Cliques" vêm de 005_add_framework_open_click_totals.sql).
-- gaas_daily_crm_cards já usa "Data de Disparo" at time zone 'America/Sao_Paulo',
-- que pressupõe timestamptz.
--
-- A conversão só é segura com a tabela vazia: a migration falha se houver linhas.
-- A view v_aquisicao_mensal_canonico depende das colunas e é recriada com a mesma
-- definição em vigor no destino. As colunas geradas parceiro_canonico* dependem de "BU",
-- "Parceiro", jornada e "Activity name / Taxonomia"; são removidas e recriadas com a
-- definição versionada em 20260913205126_activities_parceiro_canonico.sql.

do $$
begin
  if exists (select 1 from public.activities) then
    raise exception 'public.activities não está vazia; revise a conversão de tipos antes de aplicar';
  end if;
end $$;

drop view if exists public.v_aquisicao_mensal_canonico;

-- Independente da ordem: se o contrato financeiro (20261207200100) já estiver aplicado,
-- o trigger depende de "Cartões Gerados"/"Custo Total Campanha"/"CAC" e é recriado no fim.
drop trigger if exists activities_derive_cac on public.activities;

alter table public.activities
  drop column parceiro_canonico,
  drop column parceiro_canonico_motivo,
  drop column parceiro_canonico_confianca;

alter table public.activities
  alter column status type text,
  alter column status set default 'Rascunho',
  alter column "BU" type text,
  alter column jornada type text,
  alter column "Activity name / Taxonomia" type text,
  alter column "Canal" type text,
  alter column "Data de Disparo" type timestamptz using "Data de Disparo"::timestamptz,
  alter column "Data Fim" type timestamptz using "Data Fim"::timestamptz,
  alter column "Safra" type text,
  alter column "Parceiro" type text,
  alter column "SIGLA_Parceiro" type text,
  alter column "Segmento" type text,
  alter column "SIGLA_Segmento" type text,
  alter column "Subgrupos" type text,
  alter column "Etapa de aquisição" type text,
  alter column "Perfil de Crédito" type text,
  alter column "Produto" type text,
  alter column "Oferta" type text,
  alter column "Promocional" type text,
  alter column "SIGLA_Oferta" type text,
  alter column "Oferta 2" type text,
  alter column "Promocional 2" type text,
  alter column "Base Total" type numeric,
  alter column "Base Acionável" type numeric,
  alter column "Cartões Gerados" type numeric,
  alter column "Aprovados" type numeric,
  alter column "Propostas" type numeric,
  alter column "Emissões Independentes" type numeric,
  alter column "Emissões Assistidas" type numeric,
  add column if not exists "Horário de Disparo" time,
  add column if not exists "Abertura" integer,
  add column if not exists "Cliques" integer;

-- Definição versionada (20260913205126_activities_parceiro_canonico.sql), sem alteração.
alter table public.activities
  add column parceiro_canonico text generated always as (
    case
      when coalesce(btrim("Parceiro"), '') <> ''
       and upper(btrim("Parceiro")) <> 'N/A' then btrim("Parceiro")
      when btrim(coalesce("BU", '')) = 'Plurix'
       and (
         coalesce("Activity name / Taxonomia", '') ~* '(^|_)(plu|plx|plurix)'
         or coalesce(jornada, '') ~* 'plurix'
       ) then 'Plurix'
      when btrim(coalesce("BU", '')) = 'B2C' then 'Proprietaria'
      else 'N/A'
    end
  ) stored,
  add column parceiro_canonico_motivo text generated always as (
    case
      when coalesce(btrim("Parceiro"), '') <> ''
       and upper(btrim("Parceiro")) <> 'N/A' then 'EXPLICIT_PARTNER'
      when btrim(coalesce("BU", '')) = 'Plurix'
       and (
         coalesce("Activity name / Taxonomia", '') ~* '(^|_)(plu|plx|plurix)'
         or coalesce(jornada, '') ~* 'plurix'
       ) then 'BU_PLURIX_SELF_ATTRIBUTION'
      when btrim(coalesce("BU", '')) = 'B2C'
       and coalesce("Activity name / Taxonomia", '') ~* 'institucional|inst(?![a-z])'
        then 'B2C_INSTITUTIONAL_OWN_BASE'
      when btrim(coalesce("BU", '')) = 'B2C' then 'B2C_CAMPAIGN_TWIN_MATCH'
      else 'UNRESOLVED'
    end
  ) stored,
  add column parceiro_canonico_confianca text generated always as (
    case
      when coalesce(btrim("Parceiro"), '') <> ''
       and upper(btrim("Parceiro")) <> 'N/A' then 'alta'
      when btrim(coalesce("BU", '')) = 'Plurix'
       and (
         coalesce("Activity name / Taxonomia", '') ~* '(^|_)(plu|plx|plurix)'
         or coalesce(jornada, '') ~* 'plurix'
       ) then 'alta'
      when btrim(coalesce("BU", '')) = 'B2C' then 'alta'
      else 'baixa'
    end
  ) stored;

create index if not exists idx_activities_parceiro_canonico
  on public.activities (parceiro_canonico, "Data de Disparo");

comment on column public.activities.parceiro_canonico is
  'Parceiro derivado pela regra canonica do Report Live; o valor bruto permanece em Parceiro.';
comment on column public.activities.parceiro_canonico_motivo is
  'Procedencia da resolucao canonica, equivalente a PartnerResolution.reason.';

comment on column public.activities.parceiro_canonico is
  'Parceiro derivado pela regra canonica do Report Live; o valor bruto permanece em Parceiro.';
comment on column public.activities.parceiro_canonico_motivo is
  'Procedencia da resolucao canonica, equivalente a PartnerResolution.reason.';
comment on column public.activities.parceiro_canonico_confianca is
  'Confianca da resolucao canonica, equivalente a PartnerResolution.confidence.';

create view public.v_aquisicao_mensal_canonico with (security_invoker = true) as
 WITH base AS (
         SELECT date_trunc('month'::text, a."Data de Disparo"::timestamp with time zone)::date AS mes,
            a.parceiro_canonico AS parceiro,
            count(*) AS disparos,
            sum(a."Base Acionável") AS base_acionavel,
            sum(a."Propostas") AS propostas,
            sum(a."Aprovados") AS aprovados,
            sum(a."Cartões Gerados") AS cartoes,
            sum(a."Custo Total Campanha") AS custo
           FROM activities a
          WHERE a."Data de Disparo" IS NOT NULL
          GROUP BY (date_trunc('month'::text, a."Data de Disparo"::timestamp with time zone)::date), a.parceiro_canonico
        ), calc AS (
         SELECT b.mes,
            b.parceiro,
            b.disparos,
            b.base_acionavel,
            b.propostas,
            b.aprovados,
            b.cartoes,
            b.custo,
                CASE
                    WHEN b.cartoes > 0 THEN b.custo / b.cartoes::numeric
                    ELSE NULL::numeric
                END AS cac,
                CASE
                    WHEN b.aprovados > 0 THEN b.cartoes::numeric / b.aprovados::numeric
                    ELSE NULL::numeric
                END AS tx_finalizacao,
                CASE
                    WHEN b.propostas > 0 THEN b.aprovados::numeric / b.propostas::numeric
                    ELSE NULL::numeric
                END AS tx_aprovacao,
                CASE
                    WHEN b.base_acionavel > 0 THEN b.propostas::numeric / b.base_acionavel::numeric
                    ELSE NULL::numeric
                END AS tx_proposta,
            b.propostas > b.base_acionavel OR b.propostas > 0 AND (b.aprovados::numeric / b.propostas::numeric) > 0.95 AS funil_nao_padrao_no_mes
           FROM base b
        ), windowed AS (
         SELECT c.mes,
            c.parceiro,
            c.disparos,
            c.base_acionavel,
            c.propostas,
            c.aprovados,
            c.cartoes,
            c.custo,
            c.cac,
            c.tx_finalizacao,
            c.tx_aprovacao,
            c.tx_proposta,
            c.funil_nao_padrao_no_mes,
            min(c.disparos) OVER faixa_historica AS disparos_min_6m,
            max(c.disparos) OVER faixa_historica AS disparos_max_6m,
            min(c.base_acionavel) OVER faixa_historica AS base_acionavel_min_6m,
            max(c.base_acionavel) OVER faixa_historica AS base_acionavel_max_6m,
            min(c.propostas) OVER faixa_historica AS propostas_min_6m,
            max(c.propostas) OVER faixa_historica AS propostas_max_6m,
            min(c.aprovados) OVER faixa_historica AS aprovados_min_6m,
            max(c.aprovados) OVER faixa_historica AS aprovados_max_6m,
            min(c.cartoes) OVER faixa_historica AS cartoes_min_6m,
            max(c.cartoes) OVER faixa_historica AS cartoes_max_6m,
            min(c.custo) OVER faixa_historica AS custo_min_6m,
            max(c.custo) OVER faixa_historica AS custo_max_6m,
            min(c.cac) OVER faixa_historica AS cac_min_6m,
            max(c.cac) OVER faixa_historica AS cac_max_6m,
            min(c.tx_finalizacao) OVER faixa_historica AS tx_finalizacao_min_6m,
            max(c.tx_finalizacao) OVER faixa_historica AS tx_finalizacao_max_6m,
            min(c.tx_aprovacao) OVER faixa_historica AS tx_aprovacao_min_6m,
            max(c.tx_aprovacao) OVER faixa_historica AS tx_aprovacao_max_6m,
            min(c.tx_proposta) OVER faixa_historica AS tx_proposta_min_6m,
            max(c.tx_proposta) OVER faixa_historica AS tx_proposta_max_6m,
            count(*) OVER faixa_historica AS meses_observados,
            count(*) OVER janela_semantica AS funil_semantica_meses_observados,
            bool_and(c.funil_nao_padrao_no_mes) OVER janela_semantica AS funil_nao_padrao_persistente
           FROM calc c
          WINDOW faixa_historica AS (PARTITION BY c.parceiro ORDER BY c.mes RANGE BETWEEN '6 mons'::interval PRECEDING AND '1 mon'::interval PRECEDING), janela_semantica AS (PARTITION BY c.parceiro ORDER BY c.mes RANGE BETWEEN '5 mons'::interval PRECEDING AND CURRENT ROW)
        )
 SELECT mes,
    parceiro,
    disparos,
    base_acionavel,
    propostas,
    aprovados,
    cartoes,
    custo,
    cac,
    tx_finalizacao,
    tx_aprovacao,
    tx_proposta,
    funil_nao_padrao_no_mes,
    disparos_min_6m,
    disparos_max_6m,
    base_acionavel_min_6m,
    base_acionavel_max_6m,
    propostas_min_6m,
    propostas_max_6m,
    aprovados_min_6m,
    aprovados_max_6m,
    cartoes_min_6m,
    cartoes_max_6m,
    custo_min_6m,
    custo_max_6m,
    cac_min_6m,
    cac_max_6m,
    tx_finalizacao_min_6m,
    tx_finalizacao_max_6m,
    tx_aprovacao_min_6m,
    tx_aprovacao_max_6m,
    tx_proposta_min_6m,
    tx_proposta_max_6m,
    meses_observados,
    funil_semantica_meses_observados,
    funil_nao_padrao_persistente,
        CASE
            WHEN funil_semantica_meses_observados >= 4 AND funil_nao_padrao_persistente THEN 'lead_pre_qualificado'::text
            ELSE 'padrao'::text
        END AS funil_semantica
   FROM windowed w;

do $$
begin
  if to_regprocedure('public.activities_derive_cac()') is not null then
    create trigger activities_derive_cac
    before insert or update of "Cartões Gerados", "Custo Total Campanha", "CAC" on public.activities
    for each row execute function public.activities_derive_cac();
  end if;
end $$;

-- A view é security_invoker: a leitura continua sujeita à RLS de activities.
revoke all on public.v_aquisicao_mensal_canonico from public, anon, authenticated;
grant select on public.v_aquisicao_mensal_canonico to authenticated;
grant all on public.v_aquisicao_mensal_canonico to service_role;
