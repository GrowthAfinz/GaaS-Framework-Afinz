// Contingência GaaS · restore simulation of the 01/12 snapshot (no writes in the target).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadSnapshot } from './crm-import/snapshot.mjs';
import { simulateRestore, batchSql, parseExact } from './crm-import/restore-snapshot.mjs';

import { P, ORIGIN, MIGRATIONS, database, transportOf, SOURCE } from './restore-fixture.mjs';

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
