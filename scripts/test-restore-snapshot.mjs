// Contingência GaaS · restore simulation of the 01/12 snapshot (no writes in the target).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { loadSnapshot } from './crm-import/snapshot.mjs';
import { simulateRestore, batchSql, parseExact } from './crm-import/restore-snapshot.mjs';

const P = 'jkndlhodwjrtwzodushp', ORIGIN = 'mipiwxadnpwtcgfcedym';
const MIGRATIONS = ['20261207200000_lote1_activities_executor_contract.sql','20261207200100_lote1_activities_financial_contract.sql','20261207200200_lote1_rentabilizacao_activities.sql','20261207200300_lote1_gaas_update_audit.sql','20261207200400_lote1_import_playbook.sql','20261207200500_lote1_activities_numeric_precision.sql'];
const BASE = `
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
async function database(migrations = MIGRATIONS) {
  const db = new PGlite();
  await db.exec(BASE);
  for (const file of migrations) await db.exec(await fs.readFile(path.join('supabase/migrations', file), 'utf8'));
  return db;
}
const transportOf = db => ({ projectId: P, query: async sql => (await db.exec(sql)).at(-1)?.rows ?? [] });

// Origin fixture: one row per branch of the generated partner rule, an observed zero, a template link,
// a value whose trailing zero is lost when JSON goes through a JS number, and a rentabilização link.
const SOURCE = `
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

const source = await database();
await source.exec(SOURCE);
async function snapshotDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-restore-snap-'));
  await loadSnapshot(transportOf(source), dir, P);
  return dir;
}
test.after(() => source.close());
const snap = await snapshotDir();

test('restore simulation checks counts, hashes, generated values and template links without writing', async () => {
  const db = await database();
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-restore-out-'));
  try {
    const summary = await simulateRestore({ transport: transportOf(db), projectId: P, sourceProject: ORIGIN, snapshotDir: snap, out });
    assert.equal(summary.writes, 0);
    assert.equal(summary.status, 'needs_decision');
    assert.deepEqual(summary.blockers, []);
    assert.equal(summary.checks.activities.rows, 6);
    assert.equal(summary.checks.rentabilizacao_activities.rows, 1);
    assert.equal(summary.checks.activities.generatedMismatch, 0, 'generated partner rule matches the real columns');
    assert.equal(summary.checks.activities.idCollisions + summary.checks.activities.naturalCollisions, 0);
    // 1.10 came back as 1.1 and the trigger's CAC 0.50000000000000000000 as 0.5 through the JS cache:
    // both flagged, both explained as numeric values.
    assert.equal(summary.checks.activities.mismatch, 2);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(out, 'restore-mismatch-ids.json'), 'utf8')).activities,
      ['00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000005']);
    assert.deepEqual(summary.mismatchClasses.activities, { mismatchIds: 2, withNumericValues: 2, withoutNumericValues: 0 });
    assert.equal(summary.checks.activities.typedEqualsCache, 6);
    // The read-only origin check proves the two mismatches are numeric representation only.
    const [check] = summary.originCheck;
    assert.equal(check.rows, 2);
    const sql = await fs.readFile(path.join(out, check.sqlFile), 'utf8');
    assert.match(sql, /^select /); assert.ok(!sql.includes(';'));
    assert.equal((await source.query(sql)).rows[0].normalized_hash, check.expectedHash);
    await source.exec(`update public.activities set "Taxa de Entrega"=1.2 where id='00000000-0000-0000-0000-000000000005'`);
    assert.notEqual((await source.query(sql)).rows[0].normalized_hash, check.expectedHash, 'a real value change is caught');
    await source.exec(`update public.activities set "Taxa de Entrega"=1.10 where id='00000000-0000-0000-0000-000000000005'`);
    assert.equal(summary.checks.rentabilizacao_activities.mismatch, 0);
    assert.deepEqual(summary.local.rentActivitiesId, { nonNull: 1, foundInSnapshot: 1 });
    assert.equal(summary.templates.distinct, 1);
    assert.equal(summary.templates.withTarget, 0);
    assert.ok(summary.templates.foreignKeys.some(fk => fk.includes('communication_templates')));
    assert.deepEqual(summary.decisions.map(d => d.decision), ['template_links', 'fingerprint_mismatch']);
    assert.ok(summary.schema.activities.generated.includes('parceiro_canonico'));
    assert.ok(!JSON.parse(await fs.readFile(path.join(out, 'restore-plan.json'), 'utf8')).insertColumns.activities.includes('parceiro_canonico'));
    for (const t of ['activities', 'rentabilizacao_activities'])
      assert.equal((await db.query(`select count(*)::int n from public.${t}`)).rows[0].n, 0, `${t} stays empty`);
  } finally { await db.close(); }
});

test('restore simulation blocks on existing IDs and dispatches in the target', async () => {
  const db = await database();
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-restore-out-'));
  try {
    await db.exec(`insert into public.communication_templates values ('T_ORIGEM');
      insert into public.activities(id,"BU","Activity name / Taxonomia",jornada,"Canal","Data de Disparo") values
      ('00000000-0000-0000-0000-000000000006','Seguros','x','J','SMS','2026-01-01'),
      ('20000000-0000-0000-0000-000000000000','B2C','AFZ_CRM_INST','jor_aqs_b2c','WhatsApp','2026-11-05')`);
    const summary = await simulateRestore({ transport: transportOf(db), projectId: P, sourceProject: ORIGIN, snapshotDir: snap, out });
    assert.equal(summary.status, 'blocked');
    assert.equal(summary.checks.activities.idCollisions, 1);
    assert.equal(summary.checks.activities.naturalCollisions, 1);
    assert.equal(summary.templates.withTarget, 1);
    assert.equal((await db.query(`select count(*)::int n from public.activities`)).rows[0].n, 2);
  } finally { await db.close(); }
});

test('restore simulation refuses a tampered snapshot, the origin as target and non-SELECT batches', async () => {
  const db = await database();
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-restore-out-'));
  try {
    await assert.rejects(simulateRestore({ transport: transportOf(db), projectId: ORIGIN, sourceProject: P, snapshotDir: snap, out }), /quarant|not active|active/i);
    const bad = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-restore-bad-'));
    for (const f of await fs.readdir(snap)) await fs.copyFile(path.join(snap, f), path.join(bad, f));
    const rows = JSON.parse(await fs.readFile(path.join(bad, 'activities.json'), 'utf8'));
    rows.pop();
    await fs.writeFile(path.join(bad, 'activities.json'), JSON.stringify(rows));
    await assert.rejects(simulateRestore({ transport: transportOf(db), projectId: P, sourceProject: ORIGIN, snapshotDir: bad, out }), /integrity/);
    const sql = batchSql('activities', [{ data: { id: '00000000-0000-0000-0000-000000000009' }, fingerprint: 'x' }], []);
    assert.match(sql, /^select\b/);
    assert.ok(!sql.includes(';'));
  } finally { await db.close(); }
});

test('restore simulation blocks while the target rounds numeric columns', async () => {
  const db = await database(MIGRATIONS.slice(0, 5));
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-restore-out-'));
  try {
    const summary = await simulateRestore({ transport: transportOf(db), projectId: P, sourceProject: ORIGIN, snapshotDir: snap, out });
    assert.equal(summary.status, 'blocked');
    assert.ok(summary.limitedNumeric.includes('activities.CAC numeric(10,2)'));
    assert.ok(summary.blockers.some(b => /precision limit/.test(b)));
    assert.ok(summary.blockers.some(b => /change value when typed/.test(b)), '0.0748 would be stored as 0.07');
  } finally { await db.close(); }
});

test('exact parse keeps numeric source text', () => {
  const [row] = parseExact('[{"CAC":27.4464000,"Base":10}]');
  assert.equal(JSON.stringify(row), '{"CAC":27.4464000,"Base":10}');
});
