-- Contingência GaaS · Lote 1 (Dinâmica BI) · destino jkndlhodwjrtwzodushp
--
-- Corrige o que 20261207200000 deixou passar: o destino recriou custos, CAC, taxas e
-- "% Otimização de base" com precisão fixa (numeric(5,2), numeric(10,2), numeric(12,2)).
-- A origem usa numeric sem limite: a foto verificada de 01/12/2026 traz custos unitários de
-- canal com mais de 2 casas, taxas com 4 casas e CAC calculado pelo trigger com 20 casas. Com o limite,
-- qualquer gravação (restauração ou CSV) arredondaria para 2 casas sem erro.
-- A conferência anterior comparava information_schema.udt_name, que não mostra a precisão.
--
-- Ampliar numeric(p,s) para numeric não perde valor, então não há trava de tabela vazia.
-- A view e o trigger dependem das colunas e são recriados com a definição de 20261207200000.

drop view if exists public.v_aquisicao_mensal_canonico;
drop trigger if exists activities_derive_cac on public.activities;

alter table public.activities
  alter column "% Otimização de base" type numeric,
  alter column "Custo Unitário Oferta" type numeric,
  alter column "Custo Total da Oferta" type numeric,
  alter column "Custo unitário do canal" type numeric,
  alter column "Custo total canal" type numeric,
  alter column "Custo Total Campanha" type numeric,
  alter column "CAC" type numeric,
  alter column "Taxa de Entrega" type numeric,
  alter column "Taxa de Abertura" type numeric,
  alter column "Taxa de Clique" type numeric,
  alter column "Taxa de Proposta" type numeric,
  alter column "Taxa de Aprovação" type numeric,
  alter column "Taxa de Finalização" type numeric,
  alter column "Taxa de Conversão" type numeric;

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
