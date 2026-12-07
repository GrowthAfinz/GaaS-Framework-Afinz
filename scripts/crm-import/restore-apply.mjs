#!/usr/bin/env node
// Restore of a verified executor snapshot, with IDs preserved, in three explicit modes:
//   plan   read only: re-runs the simulation and decides every row (restore, restore with
//          template null, hold) with its reasons and their intersections;
//   stage  writes only to the private schema gaas_restore (needs --authorized);
//   apply  calls gaas_restore.apply_run, one transaction, then checks the reconstructed
//          hashes read only (needs --authorized).
// Rows with a numeric hash divergence or in an ambiguous dispatch pair are held: they stay in
// gaas_restore.rows and never reach the operational tables.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TABLES, hash, literal, md5, resolveProject, uuid } from './common.mjs';
import { McpTransport } from './transport.mjs';
import { databaseIdExpression } from './snapshot.mjs';
import { dispatchKey, readSnapshot, simulateRestore } from './restore-snapshot.mjs';

export const APPLY_VERSION = 'crm-restore-apply-v1';
export const REASONS = { mismatch: 'hash_divergente', ambiguous: 'par_ambiguo', template: 'template_sem_destino' };
const BATCH_BYTES = 900000;
const b64 = value => `convert_from(decode(${literal(Buffer.from(JSON.stringify(value), 'utf8').toString('base64'))},'base64'),'UTF8')::jsonb`;
const HELP = `Snapshot restore (plan, stage, apply)
  node scripts/crm-import/restore-apply.mjs --mode plan  --project REF --source-project REF --snapshot DIR --out DIR
  node scripts/crm-import/restore-apply.mjs --mode stage --project REF --snapshot DIR --out DIR --authorized
  node scripts/crm-import/restore-apply.mjs --mode apply --project REF --out DIR --authorized
plan is read only. stage writes only to gaas_restore. apply writes the operational tables in one transaction.`;

/** Decides every snapshot row. Pure: same inputs, same plan. */
export function decide({ rows, mismatchIds, missingTemplates }) {
  const mismatch = new Set(Object.entries(mismatchIds).flatMap(([t, ids]) => ids.map(id => t + ':' + id)));
  const missing = new Set(missingTemplates);
  const decisions = [], reconciliation = {};
  for (const table of TABLES) {
    const groups = new Map();
    for (const { data } of rows[table]) { const k = dispatchKey(table, data); groups.set(k, (groups.get(k) ?? 0) + 1); }
    const combos = {}, byDecision = { restore: 0, restore_template_null: 0, hold: 0 }, byReason = {};
    for (const { data, fingerprint } of rows[table]) {
      const reasons = [];
      if (mismatch.has(table + ':' + data.id)) reasons.push(REASONS.mismatch);
      if (groups.get(dispatchKey(table, data)) > 1) reasons.push(REASONS.ambiguous);
      const template = table === 'activities' && data.template_id ? String(data.template_id) : null;
      if (template && missing.has(template)) reasons.push(REASONS.template);
      const blocking = reasons.filter(r => r !== REASONS.template);
      const decision = blocking.length ? 'hold' : reasons.includes(REASONS.template) ? 'restore_template_null' : 'restore';
      decisions.push({ table, id: data.id, decision, reasons, fingerprint, originalTemplateId: template });
      const combo = reasons.length ? reasons.join('+') : 'sem_motivo';
      combos[combo] = (combos[combo] ?? 0) + 1;
      byDecision[decision]++;
      for (const r of reasons) byReason[r] = (byReason[r] ?? 0) + 1;
    }
    reconciliation[table] = { rows: rows[table].length, byDecision, byReason, intersections: combos };
    const sum = Object.values(byDecision).reduce((a, n) => a + n, 0);
    const comboSum = Object.values(combos).reduce((a, n) => a + n, 0);
    if (sum !== rows[table].length || comboSum !== rows[table].length) throw new Error(`Reconciliation does not close for ${table}`);
  }
  decisions.sort((a, b) => a.table < b.table ? -1 : a.table > b.table ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return { decisions, reconciliation };
}

export const stageManifestHash = decisions => md5(decisions.map(d => `${d.table}:${d.id}:${d.decision}:${d.fingerprint}:${d.originalTemplateId ?? ''}`).join(','));
const expectedCounts = decisions => decisions.reduce((acc, d) => { const k = `${d.table}:${d.decision}`; acc[k] = (acc[k] ?? 0) + 1; return acc; }, {});
/** Same aggregate the database computes after the load: restored rows only, id order. */
export const restoredHash = (decisions, table) => md5(decisions.filter(d => d.table === table && d.decision !== 'hold').map(d => d.id + ':' + d.fingerprint).join(','));

function coverageOf(rows, decisions) {
  const dates = table => rows[table].map(r => String(r.data['Data de Disparo'] ?? '').slice(0, 10)).filter(Boolean).sort();
  const out = {};
  for (const [table, scope] of [['activities', 'aquisicao'], ['rentabilizacao_activities', 'rentabilizacao']]) {
    const mine = decisions.filter(d => d.table === table), held = mine.filter(d => d.decision === 'hold');
    const reasons = {};
    for (const d of held) for (const r of d.reasons) if (r !== REASONS.template) reasons[r] = (reasons[r] ?? 0) + 1;
    const nulled = mine.filter(d => d.decision === 'restore_template_null').length;
    const ds = dates(table);
    out[scope] = { restored: mine.length - held.length, pending: held.length, pendingReasons: reasons, periodStart: ds[0] ?? null, periodEnd: ds.at(-1) ?? null,
      note: nulled ? `${nulled} disparos restaurados sem vínculo de template até o catálogo voltar` : null };
  }
  return out;
}

export async function planRestore({ transport, projectId, sourceProject, snapshotDir, out, log }) {
  const simulation = await simulateRestore({ transport, projectId, sourceProject, snapshotDir, out, log });
  if (simulation.blockers.length) throw new Error('Simulation has blockers: ' + simulation.blockers.join('; '));
  const mismatchIds = JSON.parse(await fs.readFile(path.join(out, 'restore-mismatch-ids.json'), 'utf8'));
  const templates = JSON.parse(await fs.readFile(path.join(out, 'restore-templates.json'), 'utf8'));
  const { metadata, rows } = await readSnapshot(snapshotDir);
  const { decisions, reconciliation } = decide({ rows, mismatchIds, missingTemplates: templates.filter(t => !t.targetExists).map(t => t.template_id) });
  const simPlan = JSON.parse(await fs.readFile(path.join(out, 'restore-plan.json'), 'utf8'));
  const snapshotAt = TABLES.map(t => metadata.tables[t].latest).sort().at(-1);
  const plan = { version: APPLY_VERSION, projectId: simulation.projectId, sourceProject, databaseId: simPlan.target.databaseId,
    simulationPlanId: simulation.planId, snapshotAt, source: simPlan.source, expected: expectedCounts(decisions),
    stageHash: stageManifestHash(decisions), restoredHash: Object.fromEntries(TABLES.map(t => [t, restoredHash(decisions, t)])),
    coverage: coverageOf(rows, decisions), decisionsHash: hash(decisions) };
  plan.planId = hash(plan);
  plan.runId = uuid('restore:' + plan.planId);
  await fs.writeFile(path.join(out, 'restore-decisions.json'), JSON.stringify(decisions));
  await fs.writeFile(path.join(out, 'restore-apply-plan.json'), JSON.stringify(plan, null, 2));
  const summary = { status: 'planned', planId: plan.planId, runId: plan.runId, reconciliation, expected: plan.expected, coverage: plan.coverage, simulation: { planId: simulation.planId, status: simulation.status } };
  await fs.writeFile(path.join(out, 'restore-apply-summary.json'), JSON.stringify(summary, null, 2));
  return summary;
}

export async function readPlan(out) {
  const plan = JSON.parse(await fs.readFile(path.join(out, 'restore-apply-plan.json'), 'utf8'));
  const decisions = JSON.parse(await fs.readFile(path.join(out, 'restore-decisions.json'), 'utf8'));
  const { planId, runId, ...rest } = plan;
  if (hash(rest) !== planId || uuid('restore:' + planId) !== runId || hash(decisions) !== plan.decisionsHash || stageManifestHash(decisions) !== plan.stageHash)
    throw new Error('Restore plan integrity check failed');
  return { plan, decisions };
}

export function runSql(plan) {
  return `insert into gaas_restore.runs(id,plan_id,project_id,database_id,source_project,snapshot_at,expected,stage_hash,coverage) values (`
    + `${literal(plan.runId)}::uuid,${literal(plan.planId)},${literal(plan.projectId)},${literal(plan.databaseId)},${literal(plan.sourceProject)},`
    + `${literal(plan.snapshotAt)}::timestamptz,${b64(plan.expected)},${literal(plan.stageHash)},${b64(plan.coverage)}) on conflict (id) do nothing`;
}
export function stageBatchSql(runId, batch) {
  return `insert into gaas_restore.rows(run_id,target_table,record_id,decision,reasons,source_fingerprint,original_template_id,payload) `
    + `select ${literal(runId)}::uuid, x->>'t', (x->>'id')::uuid, x->>'d', array(select jsonb_array_elements_text(x->'r')), x->>'f', x->>'o', x->'p' `
    + `from jsonb_array_elements(${b64(batch)}) x on conflict (run_id,target_table,record_id) do nothing`;
}
export const applyCallSql = plan => `select gaas_restore.apply_run(${literal(plan.runId)}::uuid, ${literal(plan.planId)}, ${literal(plan.databaseId)}) as receipt`;
export function postCheckSql(plan) {
  const restored = table => `(select jsonb_build_object('rows',count(*),'hash',md5(coalesce(string_agg(a.id::text||':'||md5((to_jsonb(a)||case when r.decision='restore_template_null' then jsonb_build_object('template_id',r.original_template_id) else '{}'::jsonb end)::text),',' order by a.id),''))) from public.${table} a join gaas_restore.rows r on r.run_id=${literal(plan.runId)}::uuid and r.target_table=${literal(table)} and r.record_id=a.id)`;
  return `select jsonb_build_object('databaseId',${databaseIdExpression},`
    + TABLES.map(t => `${literal(t)},jsonb_build_object('total',(select count(*) from public.${t}),'distinctIds',(select count(distinct id) from public.${t}),'restored',${restored(t)})`).join(',')
    + `,'heldInOperational',(select count(*) from gaas_restore.rows r where r.run_id=${literal(plan.runId)}::uuid and r.decision='hold' and (exists(select 1 from public.activities a where a.id=r.record_id) or exists(select 1 from public.rentabilizacao_activities b where b.id=r.record_id)))`
    + `,'templateNullStillNull',(select count(*) from gaas_restore.rows r join public.activities a on a.id=r.record_id where r.run_id=${literal(plan.runId)}::uuid and r.decision='restore_template_null' and a.template_id is null)`
    + `,'triggerEnabled',(select tgenabled<>'D' from pg_trigger where tgname='activities_derive_cac' and tgrelid='public.activities'::regclass)`
    + `,'run',(select jsonb_build_object('status',status,'appliedAt',applied_at) from gaas_restore.runs where id=${literal(plan.runId)}::uuid)`
    + `,'coverage',(select jsonb_object_agg(scope,jsonb_build_object('status',status,'restored',restored,'pending',pending,'snapshotAt',snapshot_at)) from public.gaas_data_coverage)) as result`;
}

export async function stageRestore({ transport, out, snapshotDir, log = () => {} }) {
  const { plan, decisions } = await readPlan(out);
  const { rows } = await readSnapshot(snapshotDir);
  const byKey = new Map(TABLES.flatMap(t => rows[t].map(r => [t + ':' + r.data.id, r.data])));
  await transport.query(runSql(plan), 'restore-run');
  const run = (await transport.query(`select plan_id, status from gaas_restore.runs where id=${literal(plan.runId)}::uuid`, 'restore-run-check'))[0];
  if (!run || run.plan_id !== plan.planId) throw new Error('Restore run belongs to another plan');
  let batch = [], size = 0, sent = 0;
  const flush = async () => { if (!batch.length) return; await transport.query(stageBatchSql(plan.runId, batch), `restore-stage:${sent += batch.length}/${decisions.length}`); log(`staged ${sent}/${decisions.length}`); batch = []; size = 0; };
  for (const d of decisions) {
    const item = { t: d.table, id: d.id, d: d.decision, r: d.reasons, f: d.fingerprint, o: d.originalTemplateId, p: byKey.get(d.table + ':' + d.id) };
    const bytes = Buffer.byteLength(JSON.stringify(item), 'utf8');
    if (batch.length && size + bytes > BATCH_BYTES) await flush();
    batch.push(item); size += bytes;
  }
  await flush();
  const staged = (await transport.query(`select gaas_restore.stage_hash(${literal(plan.runId)}::uuid) as hash, (select count(*) from gaas_restore.rows where run_id=${literal(plan.runId)}::uuid) as rows`, 'restore-stage-hash'))[0];
  if (staged.hash !== plan.stageHash || Number(staged.rows) !== decisions.length) throw new Error('Staged rows differ from the plan');
  const result = { status: 'staged', runId: plan.runId, planId: plan.planId, rows: Number(staged.rows), stageHash: staged.hash };
  await fs.writeFile(path.join(out, 'restore-stage-receipt.json'), JSON.stringify(result, null, 2));
  return result;
}

export async function applyRestore({ transport, out }) {
  const { plan } = await readPlan(out);
  const receipt = (await transport.query(applyCallSql(plan), 'restore-apply'))[0].receipt;
  const check = (await transport.query(postCheckSql(plan), 'restore-post-check'))[0].result;
  const problems = [];
  if (check.databaseId !== plan.databaseId) problems.push('database identity');
  for (const t of TABLES) {
    const expectedRows = (plan.expected[`${t}:restore`] ?? 0) + (plan.expected[`${t}:restore_template_null`] ?? 0);
    if (Number(check[t].total) !== expectedRows || Number(check[t].distinctIds) !== expectedRows) problems.push(`${t}: row count or duplicated IDs`);
    if (Number(check[t].restored.rows) !== expectedRows || check[t].restored.hash !== plan.restoredHash[t]) problems.push(`${t}: reconstructed hash`);
  }
  if (Number(check.heldInOperational)) problems.push('held rows in operational tables');
  if (Number(check.templateNullStillNull) !== (plan.expected['activities:restore_template_null'] ?? 0)) problems.push('template links');
  if (!check.triggerEnabled) problems.push('CAC trigger disabled');
  const result = { status: problems.length ? 'verification_failed' : 'applied', runId: plan.runId, planId: plan.planId, receipt, check, problems };
  await fs.writeFile(path.join(out, 'restore-apply-receipt.json'), JSON.stringify(result, null, 2));
  if (problems.length) throw new Error('Post-load verification failed: ' + problems.join('; '));
  return result;
}

async function main() {
  const args = {}; const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help') { console.log(HELP); return; }
    if (argv[i] === '--authorized') { args.authorized = true; continue; }
    if (!['--mode', '--project', '--snapshot', '--source-project', '--out'].includes(argv[i]) || !argv[i + 1]) throw new Error('Unexpected argument: ' + argv[i]);
    args[argv[i].slice(2)] = argv[++i];
  }
  if (!['plan', 'stage', 'apply'].includes(args.mode)) throw new Error('--mode must be plan, stage or apply');
  if (args.mode !== 'plan' && !args.authorized) throw new Error(`--mode ${args.mode} writes to the database and needs --authorized`);
  const projectId = resolveProject(args.project), out = path.resolve(args.out ?? '');
  if (!args.out) throw new Error('--out is required');
  await fs.mkdir(out, { recursive: true });
  const transport = new McpTransport(out, { projectId });
  const log = line => process.stderr.write(line + '\n');
  await fs.writeFile(path.join(out, 'status.json'), JSON.stringify({ status: 'running', mode: args.mode }));
  try {
    let result;
    if (args.mode === 'plan') result = await planRestore({ transport, projectId, sourceProject: args['source-project'], snapshotDir: path.resolve(args.snapshot), out, log });
    if (args.mode === 'stage') result = await stageRestore({ transport, out, snapshotDir: path.resolve(args.snapshot), log });
    if (args.mode === 'apply') result = await applyRestore({ transport, out });
    await fs.writeFile(path.join(out, 'status.json'), JSON.stringify({ status: 'complete', mode: args.mode }));
    console.log(JSON.stringify(result.reconciliation ? { status: result.status, reconciliation: result.reconciliation } : result));
  } catch (error) { await fs.writeFile(path.join(out, 'status.json'), JSON.stringify({ status: 'failed', mode: args.mode, error: error.message })); throw error; }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 1; });
