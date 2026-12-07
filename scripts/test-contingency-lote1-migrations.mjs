// Contingência GaaS · Lote 1: applies the Lote 1 migrations over the destination's current
// activities shape (catalog of jkndlhodwjrtwzodushp on 2026-12-07) and checks the result
// against the origin's live contract captured by the executor on 2026-12-01.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { PGlite } from '@electric-sql/pglite';
import { hash } from './crm-import/common.mjs';
import { statsSql, validateMetadata, loadSnapshot } from './crm-import/snapshot.mjs';
import { buildPlan, profileFor } from './crm-import/plan.mjs';
import { stageSql, stageHashSql, applySql } from './crm-import/sql.mjs';
import { assertVerified } from './activities-csv.mjs';

const P = 'jkndlhodwjrtwzodushp';
const MIGRATIONS = [
  '20261207200000_lote1_activities_executor_contract.sql',
  '20261207200100_lote1_activities_financial_contract.sql',
  '20261207200200_lote1_rentabilizacao_activities.sql',
  '20261207200300_lote1_gaas_update_audit.sql',
  '20261207200400_lote1_import_playbook.sql',
  '20261207200500_lote1_activities_numeric_precision.sql',
];
// Origin live contract (information_schema udt_name), executor cache metadata of 2026-12-01.
const TEXT = ['status','BU','jornada','Activity name / Taxonomia','Canal','Safra','Parceiro','SIGLA_Parceiro','Segmento','SIGLA_Segmento','Subgrupos','Etapa de aquisição','Perfil de Crédito','Produto','Oferta','Promocional','SIGLA_Oferta','Oferta 2','Promocional 2'];
const NUMERIC = ['Base Total','Base Acionável','% Otimização de base','Custo Unitário Oferta','Custo Total da Oferta','Custo unitário do canal','Custo total canal','Custo Total Campanha','CAC','Taxa de Entrega','Taxa de Abertura','Taxa de Clique','Taxa de Proposta','Taxa de Aprovação','Taxa de Finalização','Taxa de Conversão','Cartões Gerados','Aprovados','Propostas','Emissões Independentes','Emissões Assistidas'];
const ORIGIN_COMMON = Object.fromEntries([
  ['id','uuid'],['prog_gaas','bool'],['created_at','timestamptz'],['updated_at','timestamptz'],
  ['Data de Disparo','timestamptz'],['Data Fim','timestamptz'],['Ordem de disparo','int4'],['Horário de Disparo','time'],['Abertura','int4'],['Cliques','int4'],
  ...TEXT.map(c => [c,'text']), ...NUMERIC.map(c => [c,'numeric']),
]);
const ORIGIN = {
  activities: { ...ORIGIN_COMMON, template_id:'text', parceiro_canonico:'text', parceiro_canonico_motivo:'text', parceiro_canonico_confianca:'text' },
  rentabilizacao_activities: { ...ORIGIN_COMMON, activities_id:'uuid' },
  gaas_update_runs: { id:'uuid',created_at:'timestamptz',updated_at:'timestamptz',created_by:'uuid',source_type:'text',source_label:'text',status:'text',pasted_row_count:'int4',detected_blocks:'jsonb',summary:'jsonb',warnings:'jsonb',error_message:'text',domain:'text' },
  gaas_update_candidates: { id:'uuid',run_id:'uuid',metric_id:'uuid',activity_id:'uuid',created_at:'timestamptz',updated_at:'timestamptz',created_by:'uuid',status:'text',match_count:'int4',field_to_review:'text',suggestion:'text',confidence:'numeric',previous_dispatches_count:'int4',suggested_dispatch_order:'text',dispatch_order_basis:'text',excel_tsv_row:'text',proposed_activity_update:'jsonb',review_notes:'text',reviewed_by:'uuid',reviewed_at:'timestamptz',applied_at:'timestamptz',domain:'text',target_table:'text',target_record_id:'text',operation_type:'text',idempotency_key:'text',before_payload:'jsonb',after_payload:'jsonb',validation_after_save:'jsonb' },
};

// Destination before Lote 1: roles, auth/gaas_security stubs and activities as rebuilt on 2026-12-07.
const DESTINATION = `
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create schema gaas_security; create function gaas_security.is_approved_member() returns boolean language sql stable as $$ select true $$;
create table public.activities (
  id uuid primary key default gen_random_uuid(), prog_gaas boolean default false, status varchar default 'Rascunho'::character varying,
  "BU" varchar, jornada varchar, "Activity name / Taxonomia" varchar, "Canal" varchar, "Data de Disparo" date, "Data Fim" date,
  "Safra" varchar, "Parceiro" varchar, "SIGLA_Parceiro" varchar, "Segmento" varchar, "SIGLA_Segmento" varchar, "Subgrupos" varchar,
  "Etapa de aquisição" varchar, "Perfil de Crédito" varchar, "Produto" varchar, "Oferta" varchar, "Promocional" varchar,
  "SIGLA_Oferta" varchar, "Oferta 2" varchar, "Promocional 2" varchar, "Ordem de disparo" integer, "Base Total" integer,
  "Base Acionável" integer, "% Otimização de base" numeric(5,2), "Custo Unitário Oferta" numeric(10,2), "Custo Total da Oferta" numeric(12,2),
  "Custo unitário do canal" numeric(10,2), "Custo total canal" numeric(12,2), "Custo Total Campanha" numeric(12,2), "CAC" numeric(10,2),
  "Taxa de Entrega" numeric(5,2), "Taxa de Abertura" numeric(5,2), "Taxa de Clique" numeric(5,2), "Taxa de Proposta" numeric(5,2),
  "Taxa de Aprovação" numeric(5,2), "Taxa de Finalização" numeric(5,2), "Taxa de Conversão" numeric(5,2), "Cartões Gerados" integer,
  "Aprovados" integer, "Propostas" integer, "Emissões Independentes" integer, "Emissões Assistidas" integer,
  created_at timestamptz default now(), updated_at timestamptz default now(), template_id text);
-- Generated as in the destination (same expressions over varchar).
alter table public.activities
  add column parceiro_canonico text generated always as (case when coalesce(btrim("Parceiro"),'')<>'' and upper(btrim("Parceiro"))<>'N/A' then btrim("Parceiro") when btrim(coalesce("BU",''))='B2C' then 'Proprietaria' else 'N/A' end) stored,
  add column parceiro_canonico_motivo text generated always as (case when btrim(coalesce("BU",''))='B2C' then 'B2C_CAMPAIGN_TWIN_MATCH' else 'UNRESOLVED' end) stored,
  add column parceiro_canonico_confianca text generated always as (case when btrim(coalesce("BU",''))='B2C' then 'alta' else 'baixa' end) stored;
create index idx_activities_parceiro_canonico on public.activities (parceiro_canonico, "Data de Disparo");
alter table public.activities enable row level security;
create view public.v_aquisicao_mensal_canonico with (security_invoker=true) as
  select date_trunc('month', a."Data de Disparo"::timestamptz)::date mes, sum(a."Cartões Gerados") cartoes from public.activities a group by 1;
create table public.crm_structure_cards(data_scope jsonb, archived boolean default false);
`;

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-lote1-'));
const bundle = await build({ entryPoints: ['src/utils/crmCsvRuntime.ts'], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
await fs.writeFile(path.join(root, 'runtime.cjs'), bundle.outputFiles[0].text);
const api = createRequire(import.meta.url)(path.join(root, 'runtime.cjs'));

async function migrated({ rows = false, order = MIGRATIONS } = {}) {
  const db = new PGlite();
  await db.exec(DESTINATION);
  if (rows) await db.exec(`insert into public.activities(jornada) values ('x')`);
  for (const file of order) await db.exec(await fs.readFile(path.join('supabase/migrations', file), 'utf8'));
  return db;
}
const columns = async (db, table) => Object.fromEntries((await db.query(
  `select column_name, udt_name from information_schema.columns where table_schema='public' and table_name=$1`, [table])).rows.map(r => [r.column_name, r.udt_name]));

test('migrations align the destination with the origin executor contract', async () => {
  const db = await migrated();
  try {
    for (const [table, expected] of Object.entries(ORIGIN)) assert.deepEqual(await columns(db, table), expected, table);
    const meta = (await db.query(statsSql)).rows[0].metadata;
    validateMetadata(meta);
    assert.equal(meta.rls.activities, true);
    assert.equal(meta.rls.rentabilizacao_activities, true);
    assert.equal((await db.query(`select count(*)::int n from public.gaas_import_rules where status='certified'`)).rows[0].n, 1);
    assert.ok((await db.query(`select 1 from pg_trigger where tgname='activities_derive_cac'`)).rows.length);
    // anon never receives table access; authenticated reaches tables only through policies.
    const anon = (await db.query(`select count(*)::int n from information_schema.role_table_grants where grantee='anon' and table_name in ('activities','rentabilizacao_activities','gaas_update_runs','gaas_update_candidates','gaas_dinamica_bi_metrics','gaas_import_rules','gaas_import_decisions','v_aquisicao_mensal_canonico')`)).rows[0].n;
    assert.equal(anon, 0);
    const gates = (await db.query(`select tablename from pg_policies where policyname='gaas_approved_member_gate' and permissive='RESTRICTIVE' order by 1`)).rows.map(r => r.tablename);
    assert.deepEqual(gates, ['gaas_dinamica_bi_metrics','gaas_import_decisions','gaas_import_rules','gaas_update_candidates','gaas_update_runs']);
    assert.ok((await db.query(`select 1 from pg_policies where tablename='rentabilizacao_activities' and qual like '%is_approved_member%'`)).rows.length);
    assert.ok((await db.query(`select 1 from pg_views where viewname='v_aquisicao_mensal_canonico'`)).rows.length);
    const generated = (await db.query(`select attname from pg_attribute where attrelid='public.activities'::regclass and attgenerated='s' order by 1`)).rows.map(r => r.attname);
    assert.deepEqual(generated, ['parceiro_canonico','parceiro_canonico_confianca','parceiro_canonico_motivo']);
    assert.ok((await db.query(`select 1 from pg_indexes where indexname='idx_activities_parceiro_canonico'`)).rows.length);
    // udt_name hides precision: the origin keeps numeric without limit.
    const limited = (await db.query(`select attrelid::regclass::text||'.'||attname c from pg_attribute where attrelid in ('public.activities'::regclass,'public.rentabilizacao_activities'::regclass) and attnum>0 and not attisdropped and atttypid='numeric'::regtype and atttypmod<>-1`)).rows;
    assert.deepEqual(limited, [], 'numeric columns keep the origin precision');
  } finally { await db.close(); }
});

test('contract migration also works after the financial contract (order applied in the destination)', async () => {
  const db = await migrated({ order: [...MIGRATIONS.slice(1, 5), MIGRATIONS[0], MIGRATIONS[5]] });
  try {
    for (const [table, expected] of Object.entries(ORIGIN)) assert.deepEqual(await columns(db, table), expected, table);
    assert.equal((await db.query(`select count(*)::int n from pg_trigger where tgname='activities_derive_cac'`)).rows[0].n, 1);
    await db.exec(`insert into public.activities("Cartões Gerados","Custo Total Campanha") values (4, 10)`);
    assert.equal(Number((await db.query(`select "CAC" c from public.activities`)).rows[0].c), 2.5);
  } finally { await db.close(); }
});

test('type conversion refuses a non-empty activities table', async () => {
  await assert.rejects(migrated({ rows: true }), /não está vazia/);
});

test('executor applies acquisition and rentabilização through the recreated contract', async () => {
  const db = await migrated();
  try {
    const transport = { query: async sql => (await db.exec(sql)).at(-1)?.rows ?? [] };
    const cache = path.join(await fs.mkdtemp(path.join(root, 'cache-')), P);
    const acq = { domain:'aquisicao', key:'a', status:'ready', confidence:99, journey:'JOR_AQS_B2C_TEST_NOV26', activityName:'afz_car_vis_aqs_sms_test', channel:'SMS', date:'2026-11-20', sent:10, delivered:9, opens:0, finalized:2, segmento:'CRM', subgrupo:'N/A', etapaAquisicao:'Aquisicao', bu:'B2C', oferta:'Padrao', promocional:'N/A' };
    const rent = { ...acq, domain:'rentabilizacao', key:'r', journey:'JOR_VBS_PROMO_DO_MES', activityName:'afz_promo_mes', channel:'E-mail', clicks:0 };
    const snapshot = await loadSnapshot(transport, cache, P);
    const { plan, summary } = buildPlan(api, { candidates:[acq, rent], importedRows:2, warnings:[] }, snapshot,
      { projectId:P, sourceHash:hash('lote1'), sourceName:'fixture.csv', parserHash:hash('runtime'), profile:profileFor(api, { today:'2026-11-24' }) });
    assert.equal(plan.changes.length, 2);
    for (const sql of stageSql(plan, summary)) await transport.query(sql);
    const stage = (await transport.query(stageHashSql(plan.runId)))[0];
    assertVerified((await transport.query(applySql(plan, stage.hash)))[0], 2);
    const a = (await db.query(`select "Data de Disparo"::text d, "Base Total"::text b, "Abertura" o, "CAC" cac, "Custo Total Campanha" c from public.activities`)).rows[0];
    assert.match(a.d, /^2026-11-20/);
    assert.equal(a.b, '10');
    assert.equal(a.o, 0, 'explicit zero is preserved');
    assert.equal((await db.query(`select parceiro_canonico p from public.activities`)).rows[0].p, 'Proprietaria');
    const r = (await db.query(`select "Cliques" k from public.rentabilizacao_activities`)).rows[0];
    assert.equal(r.k, 0);
    // Financial RPC recomputes channel cost and CAC on a later metric update.
    const id = (await db.query(`select id from public.activities`)).rows[0].id;
    await db.query(`select * from public.bulk_update_activities_from_json($1::jsonb)`, [JSON.stringify([{ id, 'Base Acionável': 1000, 'Cartões Gerados': 3 }])]);
    const after = (await db.query(`select "Custo unitário do canal"::text u, "Custo total canal"::float8 ch, "CAC"::float8 cac from public.activities`)).rows[0];
    assert.equal(Number(after.u), 0.0748, 'unit cost is not rounded to 2 decimals');
    assert.ok(Math.abs(after.ch - 1000 * 0.0748) < 1e-9, String(after.ch));
    assert.ok(Math.abs(after.cac - after.ch / 3) < 1e-9, 'CAC keeps the trigger precision');
  } finally { await db.close(); }
});
test.after(() => fs.rm(root, { recursive: true, force: true }));
