-- Relatórios | Seguros, fase 1: acompanhamento de CRM (comunicação) de Seguro Mulher e Seguro Residencial.
--
-- Fonte única das linhas: public.rentabilizacao_activities. Esta migration NÃO grava fatos:
-- guarda só as regras de classificação (versionadas) e uma view que classifica cada ID da
-- fonte uma única vez. Resultado comercial (LP, contratações, investimento) fica para a fase 2.
--
-- Regras crm-seguros/1, extraídas em 09/12/2026 de:
--   outputs/seguros-jornadas-crm-restaurado-20261209.csv (sha256 006ffd61bf0212b2…) · jornadas exatas
--   Downloads/Ajuste_Mapeamento_Seguros.xlsx (sha256 0219bdb8cfd0a19f…) · prefixos e jornada Serasa
--
-- Independe de growth_data, report_runs, report_live_memberships e Wiki/Loop
-- (ver Handoff-Codex-Claude-Seguros.md, caminho escolhido para a fase CRM).
-- Idempotente: reaplicar não muda regras nem contagens.

begin;

create table if not exists public.insurance_crm_rule_sets (
  rule_version text primary key,
  active boolean not null default false,
  sources jsonb not null,
  created_at timestamptz not null default now()
);
create unique index if not exists insurance_crm_rule_sets_one_active on public.insurance_crm_rule_sets (active) where active;

-- Jornada exata. kind: jornada_exata (produto e grupo do mapa), jornada_compartilhada
-- (produto vem do par jornada + Activity Name), teste (fora dos indicadores).
create table if not exists public.insurance_crm_journey_rules (
  rule_version text not null references public.insurance_crm_rule_sets(rule_version) on delete restrict,
  journey_display text not null,
  journey_key text generated always as (upper(btrim(journey_display))) stored,
  kind text not null check (kind in ('jornada_exata','jornada_compartilhada','teste')),
  product text null check (product in ('mulher','residencial')),
  product_group text not null check (product_group in ('afinz_b2c','carrinho','plurix','pos_emissao_serasa')),
  primary key (rule_version, journey_key),
  check (kind <> 'jornada_exata' or product is not null),
  check (kind <> 'jornada_compartilhada' or product is null)
);

create table if not exists public.insurance_crm_activity_rules (
  rule_version text not null references public.insurance_crm_rule_sets(rule_version) on delete restrict,
  journey_display text not null,
  journey_key text generated always as (upper(btrim(journey_display))) stored,
  activity_display text not null,
  activity_key text generated always as (upper(btrim(activity_display))) stored,
  product text not null check (product in ('mulher','residencial')),
  channel_ref text not null,
  primary key (rule_version, journey_key, activity_key)
);

-- Prefixos só descobrem jornadas novas: entram como candidatas, nunca nos indicadores.
create table if not exists public.insurance_crm_prefix_rules (
  rule_version text not null references public.insurance_crm_rule_sets(rule_version) on delete restrict,
  prefix_display text not null,
  prefix_key text generated always as (upper(btrim(prefix_display))) stored,
  product text null check (product in ('mulher','residencial')),
  product_group text not null,
  origin text not null check (origin in ('xlsx','legado_observado')),
  primary key (rule_version, prefix_key)
);

insert into public.insurance_crm_rule_sets(rule_version, active, sources) values ('crm-seguros/1', true, jsonb_build_array(
  jsonb_build_object('file','outputs/seguros-jornadas-crm-restaurado-20261209.csv','sha256_prefix','006ffd61bf0212b2','use','jornadas exatas por produto e grupo'),
  jsonb_build_object('file','Ajuste_Mapeamento_Seguros.xlsx','sha256_prefix','0219bdb8cfd0a19f','use','prefixos e Activity Names da jornada Pós-emissão Serasa')))
on conflict (rule_version) do nothing;

insert into public.insurance_crm_journey_rules(rule_version, journey_display, kind, product, product_group) values
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_MULHER_ABRI26','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_MULHER_MAIO26','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_MULHER_MAR26','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_MULHER_SEM1','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_MULHER_SEM2','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_MULHER_SEM3','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_MULHER_SEM4','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_RESIDENCIA24H_MAI26','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_RESIDENCIA24H_MAR26','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_RESIDENCIAL','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_RESIDENCIAL24H_SEM1','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_RESIDENCIAL24H_SEM2','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_RESIDENCIAL24H_SEM3','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_RESIDENCIAL24H_SEM4','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_CARRINHO_B2C_SEGURO_MULHER_JUN26','jornada_exata','mulher','carrinho'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_CARRINHO_B2C_SEGURO_MULHER_MAR26','jornada_exata','mulher','carrinho'),
  ('crm-seguros/1','JOR_SEG_AFINZ_MULHER_SEM1_NOV26','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_AFINZ_MULHER_SEM2_DEZ26','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_AFINZ_MULHER_SEM2_OUT26','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_AFINZ_MULHER_SEM3_OUT26','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_AFINZ_MULHER_SEM4_NOV26','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_AFINZ_RESIDENCIAL24H_SEM1_DEZ26','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_AFINZ_RESIDENCIAL24H_SEM1_OUT26','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_AFINZ_RESIDENCIAL24H_SEM2_OUT26','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_AFINZ_RESIDENCIAL24H_SEM3_NOV26','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_AFINZ_RESIDENCIAL24H_SEM4_NOV26','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_B2C_RESIDENCIAL24H_SEM1_OUT','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_MULHER_B2C_SEM1_ OUT26','jornada_exata','mulher','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_PLURIX_MULHER_SEM1_NOV26','jornada_exata','mulher','plurix'),
  ('crm-seguros/1','JOR_SEG_PLURIX_MULHER_SEM1_OUT','jornada_exata','mulher','plurix'),
  ('crm-seguros/1','JOR_SEG_PLURIX_MULHER_SEM2_NOV26','jornada_exata','mulher','plurix'),
  ('crm-seguros/1','JOR_SEG_PLURIX_MULHER_SEM2_OUT','jornada_exata','mulher','plurix'),
  ('crm-seguros/1','JOR_SEG_PLURIX_MULHER_SEM3_DEZ26','jornada_exata','mulher','plurix'),
  ('crm-seguros/1','JOR_SEG_PLURIX_MULHER_SEM3_OUT26','jornada_exata','mulher','plurix'),
  ('crm-seguros/1','JOR_SEG_PLURIX_MULHER_SEM4_OUT26','jornada_exata','mulher','plurix'),
  ('crm-seguros/1','JOR_SEG_PLURIX_RESIDENCIAL _SEM1_NOV26','jornada_exata','residencial','plurix'),
  ('crm-seguros/1','JOR_SEG_PLURIX_RESIDENCIAL _SEM1_OUT','jornada_exata','residencial','plurix'),
  ('crm-seguros/1','JOR_SEG_PLURIX_RESIDENCIAL _SEM2_OUT','jornada_exata','residencial','plurix'),
  ('crm-seguros/1','JOR_SEG_PLURIX_RESIDENCIAL _SEM3_OUT','jornada_exata','residencial','plurix'),
  ('crm-seguros/1','JOR_SEG_PLURIX_RESIDENCIAL _SEM4_NOV26','jornada_exata','residencial','plurix'),
  ('crm-seguros/1','JOR_SEG_RESIDENCIAL24H_AFINZ_SEM1','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_RESIDENCIAL24H_AFINZ_SEM2','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','JOR_SEG_RESIDENCIAL24H_AFINZ_SEM3','jornada_exata','residencial','afinz_b2c'),
  ('crm-seguros/1','TESTE_JOR_RENTABILIZACAO_B2C_SEGURO_LP','teste',null,'afinz_b2c'),
  ('crm-seguros/1','teste_JOR_RENTABILIZACAO_CARRINHO_B2C_SEGURO_MULHER_MAR26','teste','mulher','carrinho'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','jornada_compartilhada',null,'pos_emissao_serasa')
on conflict (rule_version, journey_key) do nothing;

insert into public.insurance_crm_activity_rules(rule_version, journey_display, activity_display, product, channel_ref) values
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_wpp_nov_pbfemsegmulher_diario','mulher','WhatsApp'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbfemsegmulher1_diario','mulher','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbfemsegmulher2_diario','mulher','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbfemsegmulher3_diario','mulher','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbfemsegmulher4_diario','mulher','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_mulher1_diario','mulher','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_mulher2_diario','mulher','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_mulher3_diario','mulher','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_mulher4_diario','mulher','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_mulherrep1_diario','mulher','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_mulherrep2_diario','mulher','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_mulherrep3_diario','mulher','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_mulherrep4_diario','mulher','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_wpp_nov_pbfemsegresidencial_diario','residencial','WhatsApp'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_wpp_nov_pbnfemsegresidencial_diario','residencial','WhatsApp'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbfemsegresidencial1_diario','residencial','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbfemsegresidencial2_diario','residencial','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbfemsegresidencial3_diario','residencial','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbfemsegresidencial4_diario','residencial','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbnfemsegresidencial1_diario','residencial','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbnfemsegresidencial2_diario','residencial','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbnfemsegresidencial3_diario','residencial','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_sms_nov_pbnfemsegresidencial4_diario','residencial','SMS'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbfemres1_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbfemres2_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbfemres3_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbfemres4_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbfemresrep1_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbfemresrep2_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbfemresrep3_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbfemresrep4_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbnfemres1_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbnfemres2_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbnfemres3_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbnfemres4_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbnfemresrep1_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbnfemresrep2_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbnfemresrep3_diario','residencial','E-mail'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO_RESIDENCIAL24H_SEM1_4','afz_seg_vis_rnt_email_nov_pbnfemresrep4_diario','residencial','E-mail')
on conflict (rule_version, journey_key, activity_key) do nothing;

insert into public.insurance_crm_prefix_rules(rule_version, prefix_display, product, product_group, origin) values
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_MULHER_','mulher','afinz_b2c','xlsx'),
  ('crm-seguros/1','JOR_SEG_MULHER_B2C_','mulher','afinz_b2c','xlsx'),
  ('crm-seguros/1','JOR_SEG_AFINZ_MULHER_','mulher','afinz_b2c','xlsx'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_CARRINHO_B2C_SEGURO_MULHER_','mulher','carrinho','xlsx'),
  ('crm-seguros/1','JOR_SEG_PLURIX_MULHER','mulher','plurix','xlsx'),
  ('crm-seguros/1','JOR_SEG_PLURIX_RESIDENCIAL','residencial','plurix','xlsx'),
  ('crm-seguros/1','JOR_SEG_RESIDENCIAL24H','residencial','afinz_b2c','xlsx'),
  ('crm-seguros/1','JOR_SEG_AFINZ_RESIDENCIAL24H','residencial','afinz_b2c','xlsx'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_RESIDENCIAL','residencial','afinz_b2c','xlsx'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_RESIDENCIAL24H','residencial','afinz_b2c','xlsx'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_SEGURO_RESIDENCIA','residencial','afinz_b2c','legado_observado'),
  ('crm-seguros/1','JOR_RENTABILIZACAO_B2C_POS_EMISSAO_SERASA_SEGURO',null,'pos_emissao_serasa','legado_observado')
on conflict (rule_version, prefix_key) do nothing;

-- Uma linha por ID de rentabilizacao_activities que alguma regra alcança. Cada regra é lida
-- por subconsulta agregada, então o vínculo nunca multiplica o ID. status:
--   classificado       entra nos indicadores
--   pendente_activity  jornada compartilhada com Activity Name novo ou vazio
--   conflito           mais de uma regra para a mesma linha (nunca agregar)
--   candidata          só bateu prefixo ou nome; aguarda revisão do mapa
--   teste              fora dos indicadores
create or replace view public.insurance_crm_dispatches with (security_invoker = true) as
with rs as (select rule_version from public.insurance_crm_rule_sets where active),
src as (
  select r.id, r."jornada", r."Activity name / Taxonomia", r."Canal", r."BU", r."Data de Disparo",
    r."Base Total", r."Base Acionável", r."Abertura", r."Cliques", r."Custo unitário do canal", r."Custo total canal", r.updated_at,
    upper(btrim(r."jornada")) jk, upper(btrim(r."Activity name / Taxonomia")) ak
  from public.rentabilizacao_activities r
),
m as (
  select s.*, rs.rule_version,
    jr.n_journey, jr.kind, jr.product j_product, jr.product_group j_group,
    ar.n_activity, ar.product a_product,
    pr.n_prefix, pr.product p_product, pr.product_group p_group,
    (s.jk like '%SEGURO%MULHER%' or s.jk like '%SEG%RESIDENCI%') name_hint
  from src s cross join rs
  cross join lateral (select count(*) n_journey, min(kind) kind, min(product) product, min(product_group) product_group
    from public.insurance_crm_journey_rules x where x.rule_version = rs.rule_version and x.journey_key = s.jk) jr
  cross join lateral (select count(*) n_activity, min(product) product
    from public.insurance_crm_activity_rules x where x.rule_version = rs.rule_version and x.journey_key = s.jk and x.activity_key = s.ak) ar
  cross join lateral (select count(*) n_prefix, min(product) product, min(product_group) product_group
    from public.insurance_crm_prefix_rules x where x.rule_version = rs.rule_version and s.jk like x.prefix_key || '%') pr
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

comment on view public.insurance_crm_dispatches is 'Seguros fase CRM: uma linha por ID de rentabilizacao_activities alcançado pelas regras ativas (insurance_crm_*). Só status=classificado entra nos indicadores.';

alter table public.insurance_crm_rule_sets enable row level security;
alter table public.insurance_crm_journey_rules enable row level security;
alter table public.insurance_crm_activity_rules enable row level security;
alter table public.insurance_crm_prefix_rules enable row level security;

revoke all on public.insurance_crm_rule_sets, public.insurance_crm_journey_rules, public.insurance_crm_activity_rules, public.insurance_crm_prefix_rules, public.insurance_crm_dispatches from public, anon, authenticated;
grant select on public.insurance_crm_rule_sets, public.insurance_crm_journey_rules, public.insurance_crm_activity_rules, public.insurance_crm_prefix_rules, public.insurance_crm_dispatches to authenticated;
grant all on public.insurance_crm_rule_sets, public.insurance_crm_journey_rules, public.insurance_crm_activity_rules, public.insurance_crm_prefix_rules to service_role;
grant select on public.insurance_crm_dispatches to service_role;

drop policy if exists insurance_crm_rule_sets_read on public.insurance_crm_rule_sets;
create policy insurance_crm_rule_sets_read on public.insurance_crm_rule_sets for select to authenticated using ((select gaas_security.is_approved_member()));
drop policy if exists insurance_crm_journey_rules_read on public.insurance_crm_journey_rules;
create policy insurance_crm_journey_rules_read on public.insurance_crm_journey_rules for select to authenticated using ((select gaas_security.is_approved_member()));
drop policy if exists insurance_crm_activity_rules_read on public.insurance_crm_activity_rules;
create policy insurance_crm_activity_rules_read on public.insurance_crm_activity_rules for select to authenticated using ((select gaas_security.is_approved_member()));
drop policy if exists insurance_crm_prefix_rules_read on public.insurance_crm_prefix_rules;
create policy insurance_crm_prefix_rules_read on public.insurance_crm_prefix_rules for select to authenticated using ((select gaas_security.is_approved_member()));

notify pgrst, 'reload schema';
commit;
