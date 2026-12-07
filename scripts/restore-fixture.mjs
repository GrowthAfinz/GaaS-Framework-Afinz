// Shared PGlite fixture for the snapshot restore tests: destination shape before Lote 1,
// Lote 1 migrations and a small origin with every case the restore has to decide.
import fs from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';

export const P = 'jkndlhodwjrtwzodushp', ORIGIN = 'mipiwxadnpwtcgfcedym';
export const MIGRATIONS = ['20261207200000_lote1_activities_executor_contract.sql','20261207200100_lote1_activities_financial_contract.sql','20261207200200_lote1_rentabilizacao_activities.sql','20261207200300_lote1_gaas_update_audit.sql','20261207200400_lote1_import_playbook.sql','20261207200500_lote1_activities_numeric_precision.sql','20261207210000_lote1_restore_private.sql','20261207220000_lote1_restore_release.sql'];
export const BASE = `
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create schema gaas_security; create function gaas_security.is_approved_member() returns boolean language sql stable as $$ select true $$;
create table public.activities (id uuid primary key default gen_random_uuid(), prog_gaas boolean default false, status varchar default 'Rascunho', "BU" varchar, jornada varchar, "Activity name / Taxonomia" varchar, "Canal" varchar, "Data de Disparo" date, "Data Fim" date, "Safra" varchar, "Parceiro" varchar, "SIGLA_Parceiro" varchar, "Segmento" varchar, "SIGLA_Segmento" varchar, "Subgrupos" varchar, "Etapa de aquisição" varchar, "Perfil de Crédito" varchar, "Produto" varchar, "Oferta" varchar, "Promocional" varchar, "SIGLA_Oferta" varchar, "Oferta 2" varchar, "Promocional 2" varchar, "Ordem de disparo" integer, "Base Total" integer, "Base Acionável" integer, "% Otimização de base" numeric(5,2), "Custo Unitário Oferta" numeric(10,2), "Custo Total da Oferta" numeric(12,2), "Custo unitário do canal" numeric(10,2), "Custo total canal" numeric(12,2), "Custo Total Campanha" numeric(12,2), "CAC" numeric(10,2), "Taxa de Entrega" numeric(5,2), "Taxa de Abertura" numeric(5,2), "Taxa de Clique" numeric(5,2), "Taxa de Proposta" numeric(5,2), "Taxa de Aprovação" numeric(5,2), "Taxa de Finalização" numeric(5,2), "Taxa de Conversão" numeric(5,2), "Cartões Gerados" integer, "Aprovados" integer, "Propostas" integer, "Emissões Independentes" integer, "Emissões Assistidas" integer, created_at timestamptz default now(), updated_at timestamptz default now(), template_id text);
alter table public.activities
  add column parceiro_canonico text generated always as (case when coalesce(btrim("Parceiro"),'')<>'' and upper(btrim("Parceiro"))<>'N/A' then btrim("Parceiro") when btrim(coalesce("BU",''))='B2C' then 'Proprietaria' else 'N/A' end) stored,
  add column parceiro_canonico_motivo text generated always as (case when btrim(coalesce("BU",''))='B2C' then 'B2C_CAMPAIGN_TWIN_MATCH' else 'UNRESOLVED' end) stored,
  add column parceiro_canonico_confianca text generated always as (case when btrim(coalesce("BU",''))='B2C' then 'alta' else 'baixa' end) stored;
create index idx_activities_parceiro_canonico on public.activities (parceiro_canonico, "Data de Disparo");
alter table public.activities enable row level security;
create view public.v_aquisicao_mensal_canonico with (security_invoker=true) as
  select date_trunc('month', a."Data de Disparo"::timestamptz)::date mes, sum(a."Cartões Gerados") cartoes from public.activities a group by 1;
create table public.crm_structure_cards(data_scope jsonb, archived boolean default false);
create table public.communication_templates(template_id text primary key);
alter table public.activities add constraint activities_template_id_fkey foreign key (template_id) references public.communication_templates(template_id);
`;
export async function database(migrations = MIGRATIONS) {
  const db = new PGlite();
  await db.exec(BASE);
  for (const file of migrations) await db.exec(await fs.readFile(path.join('supabase/migrations', file), 'utf8'));
  return db;
}
export const transportOf = db => ({ projectId: P, query: async sql => (await db.exec(sql)).at(-1)?.rows ?? [] });

// Origin fixture: one row per branch of the generated partner rule, an observed zero, a template link,
// a value whose trailing zero is lost when JSON goes through a JS number, and a rentabilização link.
export const SOURCE = `
insert into public.communication_templates values ('T_ORIGEM');
insert into public.activities(id,"BU","Parceiro","Activity name / Taxonomia",jornada,"Canal","Data de Disparo","Cartões Gerados","Custo Total Campanha",template_id,"Taxa de Entrega") values
 ('00000000-0000-0000-0000-000000000001','B2B2C','Dia','afz_dia_x','JOR_AQS_DIA','SMS','2026-11-01',0,0,null,null),
 ('00000000-0000-0000-0000-000000000002','Plurix','N/A','afz_plu_topo','JOR_AQS_X','E-mail','2026-11-02',3,1.5,'T_ORIGEM',null),
 ('00000000-0000-0000-0000-000000000003','Plurix',null,'afz_y','JOR_PLURIX_Y','E-mail','2026-11-03',null,null,null,null),
 ('00000000-0000-0000-0000-000000000004','B2C',' ','afz_institucional_z','JOR_AQS_B2C','Push','2026-11-04',null,null,null,null),
 ('00000000-0000-0000-0000-000000000005','B2C',null,'afz_crm_inst','JOR_AQS_B2C','WhatsApp','2026-11-05',null,null,null,1.10),
 ('00000000-0000-0000-0000-000000000006','Seguros','N/A','afz_seg','JOR_SEG','SMS','2026-11-06',null,null,null,null);
update public.activities set "Custo unitário do canal"=0.0748 where id='00000000-0000-0000-0000-000000000003';
insert into public.rentabilizacao_activities(id,activities_id,"BU",jornada,"Activity name / Taxonomia","Canal","Data de Disparo") values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Plurix','JOR_VBS','afz_promo','E-mail','2026-11-07');
`;

