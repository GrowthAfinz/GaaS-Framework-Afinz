// Contingência GaaS · release of held restore rows: proof by reconstructed origin hash, BI pick
// for ambiguous pairs, one-transaction apply, rollback, collisions and replay.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadSnapshot } from './crm-import/snapshot.mjs';
import { planRestore, stageRestore, applyRestore } from './crm-import/restore-apply.mjs';
import { planRelease, stageRelease, applyRelease, releaseHash } from './crm-import/restore-release.mjs';
import { pgJsonText, md5Text, proveRow } from './crm-import/restore-proof.mjs';
import { parseExact } from './crm-import/restore-snapshot.mjs';
import { P, ORIGIN, database, transportOf, SOURCE } from './restore-fixture.mjs';

// Same extra origin rows as test-restore-apply: an ambiguous pair, a template without target, a kept CAC.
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
const snap = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-release-snap-'));
await loadSnapshot(transportOf(source), snap, P);
test.after(() => source.close());

const id = n => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, '0')}`;
const count = async (db, table) => (await db.query(`select count(*)::int n from public.${table}`)).rows[0].n;
const triggerState = async db => (await db.query(`select tgenabled::text s from pg_trigger where tgname='activities_derive_cac'`)).rows[0].s;

async function restored() {
  const db = await database();
  const transport = transportOf(db);
  const restoreDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-release-restore-'));
  await planRestore({ transport, projectId: P, sourceProject: ORIGIN, snapshotDir: snap, out: restoreDir });
  await stageRestore({ transport, out: restoreDir, snapshotDir: snap });
  await applyRestore({ transport, out: restoreDir });
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-release-out-'));
  const plan = () => planRelease({ transport, projectId: P, restoreDir, snapshotDir: snap, out, biMatched: new Set([id(8)]) });
  return { db, transport, out, plan };
}

test('the jsonb text serializer reproduces the hash Postgres computes', async () => {
  const rows = (await source.query(`select to_jsonb(t)::text j, md5(to_jsonb(t)::text) h from public.activities t order by id`)).rows;
  for (const r of rows) assert.equal(md5Text(pgJsonText(parseExact(r.j))), r.h);
  const tricky = (await source.query(`select '{"b":"a\\"\\\\\\n\\u0001ç","aa":[1.50,null,true],"a":{"z":0.0700}}'::jsonb::text j`)).rows[0].j;
  assert.equal(pgJsonText(parseExact(tricky)), tricky);
});

test('proof rebuilds the numeric scale lost by the cache and refuses any other change', async () => {
  const origin = (await source.query(`select to_jsonb(t) j, md5(to_jsonb(t)::text) h from public.activities t where id=$1`, [id(5)])).rows[0];
  const cached = parseExact(JSON.stringify(origin.j));
  assert.equal(JSON.stringify(cached['Taxa de Entrega']), '1.1', 'the cache lost the trailing zero');
  assert.deepEqual(proveRow(cached, origin.h), { 'Taxa de Entrega': '1.10' });
  assert.equal(proveRow({ ...cached, 'Taxa de Entrega': JSON.rawJSON('1.2') }, origin.h), null, 'a different value is never proven');
});

test('plan releases proven rows and the pair member the BI matched, and keeps the rest held', async () => {
  const { db, plan, out } = await restored();
  try {
    const summary = await plan();
    assert.equal(summary.held, 4);
    assert.deepEqual(summary.byBasis, { hash_reconstruido: 2, par_bi_hash: 1 });
    assert.deepEqual(summary.stillHeld, { duplicata_do_par: 1 });
    assert.deepEqual(summary.coverage, { restored: 9, pending: 1, pendingReasons: { duplicata_do_par: 1 }, note: '2 disparos restaurados sem vínculo de template até o catálogo voltar' });
    const decisions = JSON.parse(await fs.readFile(path.join(out, 'release-decisions.json'), 'utf8'));
    const of = n => decisions.find(d => d.id === id(n));
    assert.deepEqual(of(2).patch, { CAC: '0.50000000000000000000' }, 'CAC as Postgres divides it');
    assert.equal(of(2).templateNull, true);
    assert.deepEqual(of(5).patch, { 'Taxa de Entrega': '1.10' });
    assert.equal(of(7).hold, 'duplicata_do_par');
    assert.equal(of(8).basis, 'par_bi_hash');
    assert.equal(await count(db, 'activities'), 6, 'planning writes nothing');
  } finally { await db.close(); }
});

test('apply releases in one transaction with the origin hash, updates coverage and replays as a no-op', async () => {
  const { db, transport, out, plan } = await restored();
  try {
    await plan();
    const staged = await stageRelease({ transport, out });
    assert.equal(staged.rows, 3);
    assert.equal(await count(db, 'activities'), 6, 'staging stays private');
    const result = await applyRelease({ transport, out });
    assert.equal(result.status, 'applied');
    assert.equal(result.receipt.inserted, 3);
    assert.equal(await count(db, 'activities'), 9);
    const row2 = (await db.query(`select "CAC"::text c, template_id from public.activities where id=$1`, [id(2)])).rows[0];
    assert.deepEqual(row2, { c: '0.50000000000000000000', template_id: null });
    assert.equal((await db.query(`select "Taxa de Entrega"::text t from public.activities where id=$1`, [id(5)])).rows[0].t, '1.10');
    assert.equal((await db.query(`select count(*)::int n from public.activities where id=$1`, [id(7)])).rows[0].n, 0, 'pair duplicate stays held');
    assert.equal(await triggerState(db), 'O');
    const coverage = (await db.query(`select status, restored, pending, pending_reasons from public.gaas_data_coverage where scope='aquisicao'`)).rows[0];
    assert.deepEqual(coverage, { status: 'partial', restored: 9, pending: 1, pending_reasons: { duplicata_do_par: 1 } });
    await stageRelease({ transport, out });
    const again = await applyRelease({ transport, out });
    assert.equal(again.receipt.alreadyApplied, true);
    assert.equal(await count(db, 'activities'), 9);
    await assert.rejects(plan(), /already has a release/);
  } finally { await db.close(); }
});

test('a row that does not match its proof rolls the whole release back', async () => {
  const { db, transport, out, plan } = await restored();
  try {
    await plan();
    await stageRelease({ transport, out });
    await db.exec(`update gaas_restore.rows set payload = payload || '{"BU":"Alterado"}' where record_id='${id(5)}'`);
    await assert.rejects(applyRelease({ transport, out }), /differs from its proof for 1 rows/);
    assert.equal(await count(db, 'activities'), 6);
    assert.equal(await triggerState(db), 'O');
    assert.equal((await db.query(`select status from gaas_restore.releases`)).rows[0].status, 'staging');
    assert.equal((await db.query(`select restored from public.gaas_data_coverage where scope='aquisicao'`)).rows[0].restored, 6);
  } finally { await db.close(); }
});

test('release refuses a dispatch that already lives in activities and a changed manifest', async () => {
  const { db, transport, out, plan } = await restored();
  try {
    await plan();
    await stageRelease({ transport, out });
    await db.exec(`insert into public.activities(id,"BU","Activity name / Taxonomia",jornada,"Canal","Data de Disparo") values ('${id(99)}','B2C','AFZ_CRM_INST','JOR_AQUISICAO_B2C','WhatsApp','2026-11-05')`);
    await assert.rejects(applyRelease({ transport, out }), /Dispatch already exists/);
    await db.exec(`delete from public.activities where id='${id(99)}'`);
    await db.exec(`update gaas_restore.release_rows set patch = '{"Taxa de Entrega":1.1}' where record_id='${id(5)}'`);
    await assert.rejects(applyRelease({ transport, out }), /Staged release differs/);
    assert.equal(await count(db, 'activities'), 6);
  } finally { await db.close(); }
});

test('manifest hash matches the one the database computes', async () => {
  const decisions = [{ id: id(1), basis: 'hash_reconstruido', templateNull: false, patch: { CAC: '1.50', 'Custo total canal': '0.0100' } }, { id: id(2), basis: null }, { id: id(3), basis: 'bi_0712', templateNull: true, patch: null }];
  const db = await database();
  try {
    const row = (await db.query(`select md5(string_agg(x, ',' order by o)) h from (values
      (1, '${id(1)}:hash_reconstruido:true:' || '{"CAC": 1.50, "Custo total canal": 0.0100}'::jsonb::text),
      (2, '${id(3)}:bi_0712:true:')) v(o, x)`)).rows[0].h;
    assert.notEqual(releaseHash(decisions), row, 'template flag is part of the manifest');
    decisions[0].templateNull = true;
    assert.equal(releaseHash(decisions), row);
  } finally { await db.close(); }
});

test('writing modes need explicit authorization', async () => {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'gaas-release-cli-'));
  for (const mode of ['stage', 'apply']) {
    const run = promisify(execFile)(process.execPath, ['scripts/crm-import/restore-release.mjs', '--mode', mode, '--project', P, '--restore', out, '--out', out]);
    await assert.rejects(run, error => /needs --authorized/.test(error.stderr));
  }
});
