-- Relatórios | Seguros, fase CRM: mesma regra de 20261209120000, com leitura mais rápida.
-- As regras deixam de ser lidas por subconsulta correlacionada a cada linha da fonte
-- (43 mil linhas x 3 tabelas com RLS, cerca de 6 s por página via API) e passam a ser
-- agregadas uma vez por chave e ligadas por junção. A chave de cada regra é única por
-- versão, então a junção continua sem multiplicar ID. Colunas e status não mudam.

begin;

create or replace view public.insurance_crm_dispatches with (security_invoker = true) as
with rs as (select rule_version from public.insurance_crm_rule_sets where active),
src as (
  select r.id, r."jornada", r."Activity name / Taxonomia", r."Canal", r."BU", r."Data de Disparo",
    r."Base Total", r."Base Acionável", r."Abertura", r."Cliques", r."Custo unitário do canal", r."Custo total canal", r.updated_at,
    upper(btrim(r."jornada")) jk, upper(btrim(r."Activity name / Taxonomia")) ak
  from public.rentabilizacao_activities r
),
jr as materialized (
  select x.journey_key, count(*) n_journey, min(x.kind) kind, min(x.product) product, min(x.product_group) product_group
  from public.insurance_crm_journey_rules x join rs using (rule_version) group by x.journey_key
),
ar as materialized (
  select x.journey_key, x.activity_key, count(*) n_activity, min(x.product) product
  from public.insurance_crm_activity_rules x join rs using (rule_version) group by x.journey_key, x.activity_key
),
px as materialized (
  select x.prefix_key, x.product, x.product_group
  from public.insurance_crm_prefix_rules x join rs using (rule_version)
),
m as (
  select s.*, rs.rule_version,
    coalesce(jr.n_journey, 0) n_journey, jr.kind, jr.product j_product, jr.product_group j_group,
    coalesce(ar.n_activity, 0) n_activity, ar.product a_product,
    pr.n_prefix, pr.product p_product, pr.product_group p_group,
    (s.jk like '%SEGURO%MULHER%' or s.jk like '%SEG%RESIDENCI%') name_hint
  from src s cross join rs
  left join jr on jr.journey_key = s.jk
  left join ar on ar.journey_key = s.jk and ar.activity_key = s.ak
  cross join lateral (select count(*) n_prefix, min(p.product) product, min(p.product_group) product_group
    from px p where s.jk like p.prefix_key || '%') pr
),
c as (
  select m.*,
    case
      when n_journey > 1 or n_activity > 1 then 'conflito'
      when kind = 'teste' or (s_test and (n_prefix > 0 or name_hint)) then 'teste'
      when kind = 'jornada_compartilhada' and n_activity = 1 then 'classificado'
      when kind = 'jornada_compartilhada' then 'pendente_activity'
      when kind = 'jornada_exata' and n_activity > 0 then 'conflito'
      when kind = 'jornada_exata' then 'classificado'
      when n_prefix > 0 or name_hint then 'candidata'
    end crm_status
  from (select m.*, (m.jk like 'TESTE%') s_test from m) m
)
select
  c.id,
  c.rule_version,
  c.crm_status as status,
  case when c.kind = 'jornada_compartilhada' then 'jornada_activity_exata'
       when c.kind is not null then c.kind
       when c.n_prefix > 0 then 'prefixo'
       else 'nome' end as criterio,
  case when c.kind = 'jornada_compartilhada' then c.a_product
       when c.kind is not null then c.j_product
       else c.p_product end as product,
  coalesce(c.j_group, c.p_group) as product_group,
  c."jornada" as journey,
  c."Activity name / Taxonomia" as activity_name,
  c."Canal" as channel,
  c."BU" as bu,
  c."Data de Disparo" as dispatched_at,
  (c."Data de Disparo" at time zone 'America/Sao_Paulo')::date as dispatch_date,
  c."Base Total" as base_sent,
  c."Base Acionável" as base_delivered,
  c."Abertura" as opens,
  c."Cliques" as clicks,
  c."Custo unitário do canal" as channel_unit_cost,
  c."Custo total canal" as channel_cost,
  c.updated_at
from c
where c.crm_status is not null;

notify pgrst, 'reload schema';
commit;
