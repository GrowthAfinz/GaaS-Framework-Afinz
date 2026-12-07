// Contingência GaaS · restore of the 01/12 snapshot: plan, private staging and one-transaction apply.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadSnapshot } from './crm-import/snapshot.mjs';
import { planRestore, stageRestore, applyRestore } from './crm-import/restore-apply.mjs';
import { P, ORIGIN, database, transportOf, SOURCE } from './restore-fixture.mjs';

// On top of the shared origin: an ambiguous pair (journey alias), a clean row whose template has
// no target, and a CAC that differs from what the trigger would derive (no cards, CAC kept).
const EXTRA = `
insert into public.activities(id,"BU","Activity name / Taxonomia",jornada,"Canal","Data de Disparo",template_id) values
 ('00000000-0000-0000-0000-000000000007','B2C','afz_par','JOR_AQUISICAO_PAR','SMS','2026-11-08','T_ORIGEM'),
 ('00000000-0000-0000-0000-000000000008','B2C','AFZ_PAR','JOR_AQS_PAR','SMS','2026-11-08',null),
 ('00000000-0000-0000-0000-000000000009','B2C','afz_tpl','JOR_AQS_TPL','E-mail','2026-11-09','T_ORIGEM');
alter table public.activities disable trigger activities_derive_cac;
insert into public.activities(id,"BU","Activity name / Taxonomia",jornada,"Canal","Data de Disparo","Cartões Gerados","Custo Total Campanha","CAC") values
 ('00000000-0000-0000-0000-000000000010','B2C','afz_cac','JOR_AQS_CAC','SMS','2026-11-10',0,25,12.5);
alter table public.activities enable trigger activities_derive_cac;
`;
const source = await database();
await source.exec(SOURCE + EXTRA);
const snap = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-restore-apply-snap-'));
await loadSnapshot(transportOf(source), snap, P);
test.after(() => source.close());

const id = n => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, '0')}`;
async function prepared() {
  const db = await database();
  const transport = transportOf(db);
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-restore-apply-out-'));
  const plan = await planRestore({ transport, projectId: P, sourceProject: ORIGIN, snapshotDir: snap, out });
  return { db, transport, out, plan };
}
const count = async (db, table) => (await db.query(`select count(*)::int n from public.${table}`)).rows[0].n;
const triggerState = async db => (await db.query(`select tgenabled::text s from pg_trigger where tgname='activities_derive_cac'`)).rows[0].s;

test('plan decides all rows with reasons, intersections and reconciled counts', async () => {
  const { db, plan, out } = await prepared();
  try {
    const a = plan.reconciliation.activities;
    assert.equal(a.rows, 10);
    assert.deepEqual(a.byDecision, { restore: 5, restore_template_null: 1, hold: 4 });
    assert.deepEqual(a.byReason, { hash_divergente: 2, par_ambiguo: 2, template_sem_destino: 3 });
    assert.deepEqual(a.intersections, { sem_motivo: 5, 'hash_divergente+template_sem_destino': 1, hash_divergente: 1, 'par_ambiguo+template_sem_destino': 1, par_ambiguo: 1, template_sem_destino: 1 });
    assert.deepEqual(plan.reconciliation.rentabilizacao_activities.byDecision, { restore: 1, restore_template_null: 0, hold: 0 });
    const decisions = JSON.parse(await fs.readFile(path.join(out, 'restore-decisions.json'), 'utf8'));
    assert.equal(decisions.length, 11);
    const of = n => decisions.find(d => d.id === id(n)).decision;
    assert.deepEqual([2, 5, 7, 8].map(of), ['hold', 'hold', 'hold', 'hold']);
    assert.equal(of(9), 'restore_template_null');
    assert.deepEqual(plan.coverage.aquisicao, { restored: 6, pending: 4, pendingReasons: { hash_divergente: 2, par_ambiguo: 2 }, periodStart: '2026-11-01', periodEnd: '2026-11-10', note: '1 disparos restaurados sem vínculo de template até o catálogo voltar' });
    assert.equal(await count(db, 'activities'), 0, 'planning writes nothing');
  } finally { await db.close(); }
});

test('apply loads only clean rows in one transaction, keeps CAC and template audit, and replays as a no-op', async () => {
  const { db, transport, out } = await prepared();
  try {
    const staged = await stageRestore({ transport, out, snapshotDir: snap });
    assert.equal(staged.rows, 11);
    assert.equal(await count(db, 'activities'), 0, 'staging stays private');
    const result = await applyRestore({ transport, out });
    assert.equal(result.status, 'applied');
    assert.deepEqual(result.receipt.inserted, { activities: 6, rentabilizacao_activities: 1 });
    assert.equal(await count(db, 'activities'), 6);
    const ids = (await db.query(`select id::text from public.activities order by id`)).rows.map(r => r.id);
    assert.deepEqual(ids, [1, 3, 4, 6, 9, 10].map(id));
    const cac = (await db.query(`select "CAC"::text c from public.activities where id=$1`, [id(10)])).rows[0].c;
    assert.equal(cac, '12.5', 'origin CAC preserved while the trigger was suspended');
    assert.equal(await triggerState(db), 'O', 'trigger enabled again');
    const audit = (await db.query(`select a.template_id, r.original_template_id o from public.activities a join gaas_restore.rows r on r.record_id=a.id where a.id=$1`, [id(9)])).rows[0];
    assert.deepEqual(audit, { template_id: null, o: 'T_ORIGEM' });
    const held = (await db.query(`select count(*)::int n from gaas_restore.rows where decision='hold'`)).rows[0].n;
    assert.equal(held, 4, 'held rows kept privately');
    const coverage = (await db.query(`select status, restored, pending from public.gaas_data_coverage where scope='aquisicao'`)).rows[0];
    assert.deepEqual(coverage, { status: 'partial', restored: 6, pending: 4 });
    // Replays: staging again adds nothing, applying again writes nothing.
    await stageRestore({ transport, out, snapshotDir: snap });
    const again = await applyRestore({ transport, out });
    assert.equal(again.receipt.alreadyApplied, true);
    assert.equal(await count(db, 'activities'), 6);
    assert.equal(await count(db, 'rentabilizacao_activities'), 1);
    assert.equal((await db.query(`select count(*)::int n from gaas_restore.rows`)).rows[0].n, 11);
    await db.query(`update public.activities set "Cartões Gerados"=5, "Custo Total Campanha"=25 where id=$1`, [id(10)]);
    assert.equal(Number((await db.query(`select "CAC" c from public.activities where id=$1`, [id(10)])).rows[0].c), 5, 'trigger works after the load');
    // A later edit is caught by the post-load check if someone replays the apply.
    await assert.rejects(applyRestore({ transport, out }), /reconstructed hash/);
  } finally { await db.close(); }
});

test('a failed hash check rolls the whole load back, including the trigger suspension', async () => {
  const { db, transport, out } = await prepared();
  try {
    await stageRestore({ transport, out, snapshotDir: snap });
    await db.exec(`update gaas_restore.rows set payload = payload || '{"Canal":"Alterado"}' where record_id='${id(3)}'`);
    await assert.rejects(applyRestore({ transport, out }), /Reconstructed hash differs for 1 rows/);
    assert.equal(await count(db, 'activities'), 0);
    assert.equal(await count(db, 'rentabilizacao_activities'), 0);
    assert.equal(await triggerState(db), 'O');
    assert.equal((await db.query(`select status from gaas_restore.runs`)).rows[0].status, 'staging');
    assert.equal(await count(db, 'gaas_data_coverage'), 0);
    await db.exec(`update gaas_restore.rows set payload = payload || '{"Canal":"E-mail"}' where record_id='${id(3)}'`);
    assert.equal((await applyRestore({ transport, out })).status, 'applied', 'the same run applies after the fix');
  } finally { await db.close(); }
});

test('apply refuses to mix with existing rows, another database or a changed plan', async () => {
  const { db, transport, out } = await prepared();
  try {
    await stageRestore({ transport, out, snapshotDir: snap });
    await db.exec(`insert into public.activities(id,"Canal") values ('${id(99)}','SMS')`);
    await assert.rejects(applyRestore({ transport, out }), /not empty/);
    assert.equal(await count(db, 'activities'), 1);
    await db.exec(`delete from public.activities`);
    const planFile = path.join(out, 'restore-apply-plan.json');
    const plan = JSON.parse(await fs.readFile(planFile, 'utf8'));
    await assert.rejects(transport.query(`select gaas_restore.apply_run('${plan.runId}'::uuid,'${plan.planId}','0')`), /Database identity changed/);
    await fs.writeFile(planFile, JSON.stringify({ ...plan, expected: { ...plan.expected, 'activities:restore': 6 } }));
    await assert.rejects(applyRestore({ transport, out }), /integrity/);
    assert.equal(await count(db, 'activities'), 0);
  } finally { await db.close(); }
});

test('writing modes need explicit authorization', async () => {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-restore-apply-cli-'));
  for (const mode of ['stage', 'apply']) {
    const run = promisify(execFile)(process.execPath, ['scripts/crm-import/restore-apply.mjs', '--mode', mode, '--project', P, '--out', out]);
    await assert.rejects(run, error => /needs --authorized/.test(error.stderr));
  }
});
