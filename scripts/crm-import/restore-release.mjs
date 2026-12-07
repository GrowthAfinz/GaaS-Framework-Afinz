#!/usr/bin/env node
// Release of held restore rows back to activities, with the original IDs, in three explicit modes:
//   plan   read only: proves each held row against the origin fingerprint (numeric scale only),
//          matches it with the Dinâmica BI and decides release or hold, with reasons;
//   stage  writes only to gaas_restore.releases / release_rows (needs --authorized);
//   apply  calls gaas_restore.apply_release, one transaction, then checks read only (needs --authorized).
// Ambiguous pairs release at most the one row the BI matched; the other stays held.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash, literal, md5, resolveProject, uuid } from './common.mjs';
import { McpTransport } from './transport.mjs';
import { databaseIdExpression } from './snapshot.mjs';
import { readSnapshot } from './restore-snapshot.mjs';
import { readPlan } from './restore-apply.mjs';
import { proveRow, pgJsonText } from './restore-proof.mjs';

export const RELEASE_VERSION = 'crm-restore-release-v1';
const BATCH_BYTES = 900000;
const b64 = value => `convert_from(decode(${literal(Buffer.from(JSON.stringify(value), 'utf8').toString('base64'))},'base64'),'UTF8')::jsonb`;
const HELP = `Release of held restore rows (plan, stage, apply)
  node scripts/crm-import/restore-release.mjs --mode plan  --project REF --restore DIR --snapshot DIR --csv FILE --out DIR
  node scripts/crm-import/restore-release.mjs --mode stage --project REF --restore DIR --out DIR --authorized
  node scripts/crm-import/restore-release.mjs --mode apply --project REF --restore DIR --out DIR --authorized
--restore is the output directory of restore-apply (plan and decisions of the applied run).
plan is read only. stage writes only to gaas_restore. apply writes activities in one transaction.`;

const dispatchKey = d => [String(d.jornada ?? '').trim().toUpperCase().replace(/^JOR_AQUISICAO_/, 'JOR_AQS_'), String(d['Activity name / Taxonomia'] ?? '').trim().toLowerCase(), d.Canal, d['Data de Disparo']].join('\u0001');
const patchRaw = patch => patch && Object.keys(patch).length ? Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, JSON.rawJSON(v)])) : null;

/** Pure: same inputs, same decisions. held: restore decisions with decision 'hold' (activities). */
export function decideRelease({ held, rowsById, proofs, biMatched }) {
  const pairs = new Map();
  for (const h of held) if (h.reasons.includes('par_ambiguo')) { const k = dispatchKey(rowsById.get(h.id)); if (!pairs.has(k)) pairs.set(k, []); pairs.get(k).push(h.id); }
  const out = held.map(h => {
    const proven = Boolean(proofs[h.id]);
    let basis = null, hold = null;
    if (h.reasons.includes('par_ambiguo')) {
      const group = pairs.get(dispatchKey(rowsById.get(h.id)));
      const matched = group.filter(id => biMatched.has(id));
      if (group.length !== 2) hold = 'par_irregular';
      else if (matched.length === 1 && matched[0] === h.id) basis = proven ? 'par_bi_hash' : 'par_bi';
      else if (matched.length === 1) hold = 'duplicata_do_par';
      else hold = matched.length ? 'par_bi_ambiguo' : 'par_sem_bi';
    } else if (proven) basis = 'hash_reconstruido';
    else if (biMatched.has(h.id)) basis = 'bi_0712';
    else hold = 'hash_sem_prova_fora_da_bi';
    return { id: h.id, reasons: h.reasons, basis, hold, templateNull: h.reasons.includes('template_sem_destino'),
      patch: basis === 'hash_reconstruido' || basis === 'par_bi_hash' ? (proofs[h.id] ?? null) : null };
  });
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Same manifest the database computes in gaas_restore.release_hash. */
export const releaseHash = decisions => md5(decisions.filter(d => d.basis).map(d => {
  const p = patchRaw(d.patch);
  return `${d.id}:${d.basis}:${d.templateNull}:${p ? pgJsonText(p) : ''}`;
}).join(','));

/** Held rows the Dinâmica BI matches when the history includes them. */
export async function matchHeldWithBi({ api, matrix, rows, cards, exactRentJourneys, heldIds }) {
  // The engine reads plain JavaScript numbers, as in the executor; exact number text is only for proofs.
  const plain = data => JSON.parse(JSON.stringify(data));
  const result = api.processTotalCrmDinamicaBI(matrix, rows.activities.map(x => api.mapSqlToActivity(plain(x.data))),
    api.buildRentHistoryIndex(rows.rentabilizacao_activities.map(x => plain(x.data))), exactRentJourneys(api, cards));
  const matched = new Set();
  for (const c of result.candidates) { const id = c.matchedActivity?.raw?.id; if (id && heldIds.has(id)) matched.add(id); }
  return matched;
}

const liveSql = runId => `select jsonb_build_object('databaseId',${databaseIdExpression},`
  + `'runStatus',(select status from gaas_restore.runs where id=${literal(runId)}::uuid),`
  + `'held',(select coalesce(jsonb_object_agg(record_id,source_fingerprint),'{}'::jsonb) from gaas_restore.rows where run_id=${literal(runId)}::uuid and target_table='activities' and decision='hold'),`
  + `'present',(select count(*) from gaas_restore.rows r join public.activities a on a.id=r.record_id where r.run_id=${literal(runId)}::uuid and r.decision='hold'),`
  + `'releases',(select count(*) from gaas_restore.releases where run_id=${literal(runId)}::uuid),`
  + `'coverage',(select to_jsonb(c) from public.gaas_data_coverage c where scope='aquisicao' and run_id=${literal(runId)}::uuid)) as result`;
const cacSql = rows => `select coalesce(jsonb_object_agg(v.id,(v.c::numeric/v.k::numeric)::text),'{}'::jsonb) as cac from jsonb_to_recordset(${b64(rows)}) v(id text,c text,k text)`;

export async function planRelease({ transport, projectId, restoreDir, snapshotDir, out, biMatched, sourceHash = null, log = () => {} }) {
  const target = resolveProject(projectId);
  const { plan: run, decisions } = await readPlan(restoreDir);
  if (run.projectId !== target) throw new Error('Restore plan targets another project');
  const { rows } = await readSnapshot(snapshotDir);
  const held = decisions.filter(d => d.table === 'activities' && d.decision === 'hold');
  const live = (await transport.query(liveSql(run.runId), 'release-live'))[0].result;
  if (live.databaseId !== run.databaseId) throw new Error('Database identity changed');
  if (live.runStatus !== 'applied') throw new Error('Restore run is not applied');
  if (Number(live.releases)) throw new Error('This restore run already has a release; plan the next one separately');
  if (Number(live.present)) throw new Error('Held rows already reached activities');
  if (Object.keys(live.held).length !== held.length || held.some(h => live.held[h.id] !== h.fingerprint)) throw new Error('Held rows in the database differ from the restore plan');

  const rowsById = new Map(rows.activities.map(r => [r.data.id, r.data]));
  const num = v => (v === null || v === undefined ? null : JSON.isRawJSON(v) ? JSON.stringify(v) : String(v));
  const divisions = held.map(h => rowsById.get(h.id)).filter(d => num(d['Custo Total Campanha']) !== null && Number(num(d['Cartões Gerados'])) > 0)
    .map(d => ({ id: d.id, c: num(d['Custo Total Campanha']), k: num(d['Cartões Gerados']) }));
  const cac = divisions.length ? (await transport.query(cacSql(divisions), 'release-cac'))[0].cac : {};
  const proofs = {}; let done = 0;
  for (const h of held) {
    const patch = proveRow(rowsById.get(h.id), h.fingerprint, { cac: cac[h.id] });
    if (patch) proofs[h.id] = patch;
    if (++done % 500 === 0) log(`proof ${done}/${held.length}`);
  }
  const release = decideRelease({ held, rowsById, proofs, biMatched });
  const released = release.filter(d => d.basis);
  const expected = released.reduce((a, d) => { a[d.basis] = (a[d.basis] ?? 0) + 1; return a; }, {});
  const pendingReasons = release.filter(d => !d.basis).reduce((a, d) => { a[d.hold] = (a[d.hold] ?? 0) + 1; return a; }, {});
  const nulled = (run.expected['activities:restore_template_null'] ?? 0) + released.filter(d => d.templateNull).length;
  const cov = live.coverage;
  if (!cov) throw new Error('Coverage of the restore run not found');
  const coverage = { restored: Number(cov.restored) + released.length, pending: Number(cov.pending) - released.length, pendingReasons,
    note: nulled ? `${nulled} disparos restaurados sem vínculo de template até o catálogo voltar` : null };
  if (coverage.pending !== release.length - released.length) throw new Error('Coverage does not close with the held rows');
  const plan = { version: RELEASE_VERSION, projectId: target, databaseId: run.databaseId, runId: run.runId, restorePlanId: run.planId,
    biSourceHash: sourceHash, expected, releaseHash: releaseHash(release), coverage, decisionsHash: hash(release) };
  plan.planId = hash(plan);
  plan.releaseId = uuid('release:' + plan.planId);
  await fs.writeFile(path.join(out, 'release-decisions.json'), JSON.stringify(release));
  await fs.writeFile(path.join(out, 'release-plan.json'), JSON.stringify(plan, null, 2));
  const summary = { status: 'planned', planId: plan.planId, releaseId: plan.releaseId, held: held.length, proven: Object.keys(proofs).length,
    biMatched: biMatched.size, released: released.length, byBasis: expected, stillHeld: pendingReasons,
    templateNullReleased: released.filter(d => d.templateNull).length, coverage };
  await fs.writeFile(path.join(out, 'release-summary.json'), JSON.stringify(summary, null, 2));
  return summary;
}

async function readRelease(out) {
  const plan = JSON.parse(await fs.readFile(path.join(out, 'release-plan.json'), 'utf8'));
  const decisions = JSON.parse(await fs.readFile(path.join(out, 'release-decisions.json'), 'utf8'));
  const { planId, releaseId, ...rest } = plan;
  if (hash(rest) !== planId || uuid('release:' + planId) !== releaseId || hash(decisions) !== plan.decisionsHash || releaseHash(decisions) !== plan.releaseHash)
    throw new Error('Release plan integrity check failed');
  return { plan, decisions };
}

export const releaseSql = plan => `insert into gaas_restore.releases(id,run_id,plan_id,database_id,expected,release_hash,coverage) values (`
  + `${literal(plan.releaseId)}::uuid,${literal(plan.runId)}::uuid,${literal(plan.planId)},${literal(plan.databaseId)},${b64(plan.expected)},${literal(plan.releaseHash)},${b64(plan.coverage)}) on conflict (id) do nothing`;
export const releaseBatchSql = (releaseId, batch) => `insert into gaas_restore.release_rows(release_id,record_id,basis,template_null,patch) `
  + `select ${literal(releaseId)}::uuid,(x->>'id')::uuid,x->>'b',(x->>'t')::boolean,nullif(x->'p','null'::jsonb) from jsonb_array_elements(${b64(batch)}) x on conflict (release_id,record_id) do nothing`;
export const releaseCallSql = plan => `select gaas_restore.apply_release(${literal(plan.releaseId)}::uuid, ${literal(plan.planId)}, ${literal(plan.databaseId)}) as receipt`;
export const releaseCheckSql = plan => `select jsonb_build_object('databaseId',${databaseIdExpression},`
  + `'total',(select count(*) from public.activities),'distinctIds',(select count(distinct id) from public.activities),`
  + `'released',(select count(*) from gaas_restore.release_rows l join public.activities a on a.id=l.record_id where l.release_id=${literal(plan.releaseId)}::uuid),`
  + `'proofMismatch',(select count(*) from gaas_restore.release_rows l join gaas_restore.rows r on r.run_id=${literal(plan.runId)}::uuid and r.target_table='activities' and r.record_id=l.record_id join public.activities a on a.id=l.record_id where l.release_id=${literal(plan.releaseId)}::uuid and l.basis in ('hash_reconstruido','par_bi_hash') and md5((to_jsonb(a)||case when l.template_null then jsonb_build_object('template_id',r.original_template_id) else '{}'::jsonb end)::text) is distinct from r.source_fingerprint),`
  + `'stillHeldInOperational',(select count(*) from gaas_restore.rows r join public.activities a on a.id=r.record_id where r.run_id=${literal(plan.runId)}::uuid and r.decision='hold' and not exists(select 1 from gaas_restore.release_rows l where l.release_id=${literal(plan.releaseId)}::uuid and l.record_id=r.record_id)),`
  + `'duplicateDispatches',(select count(*) from (select 1 from public.activities a group by gaas_restore.dispatch_key(a.jornada,a."Activity name / Taxonomia",a."Canal",a."Data de Disparo"::text) having count(*)>1) x),`
  + `'triggerEnabled',(select tgenabled<>'D' from pg_trigger where tgname='activities_derive_cac' and tgrelid='public.activities'::regclass),`
  + `'release',(select jsonb_build_object('status',status,'appliedAt',applied_at) from gaas_restore.releases where id=${literal(plan.releaseId)}::uuid),`
  + `'coverage',(select jsonb_build_object('status',status,'restored',restored,'pending',pending,'note',note) from public.gaas_data_coverage where scope='aquisicao')) as result`;

export async function stageRelease({ transport, out, log = () => {} }) {
  const { plan, decisions } = await readRelease(out);
  await transport.query(releaseSql(plan), 'release-run');
  const rel = (await transport.query(`select plan_id from gaas_restore.releases where id=${literal(plan.releaseId)}::uuid`, 'release-run-check'))[0];
  if (!rel || rel.plan_id !== plan.planId) throw new Error('Release belongs to another plan');
  const items = decisions.filter(d => d.basis).map(d => ({ id: d.id, b: d.basis, t: d.templateNull, p: patchRaw(d.patch) }));
  let batch = [], size = 0, sent = 0;
  const flush = async () => { if (!batch.length) return; await transport.query(releaseBatchSql(plan.releaseId, batch), `release-stage:${sent += batch.length}/${items.length}`); log(`staged ${sent}/${items.length}`); batch = []; size = 0; };
  for (const item of items) {
    const bytes = Buffer.byteLength(JSON.stringify(item), 'utf8');
    if (batch.length && size + bytes > BATCH_BYTES) await flush();
    batch.push(item); size += bytes;
  }
  await flush();
  const staged = (await transport.query(`select gaas_restore.release_hash(${literal(plan.releaseId)}::uuid) as hash, (select count(*) from gaas_restore.release_rows where release_id=${literal(plan.releaseId)}::uuid) as rows`, 'release-stage-hash'))[0];
  if (staged.hash !== plan.releaseHash || Number(staged.rows) !== items.length) throw new Error('Staged release differs from the plan');
  const result = { status: 'staged', releaseId: plan.releaseId, planId: plan.planId, rows: Number(staged.rows), releaseHash: staged.hash };
  await fs.writeFile(path.join(out, 'release-stage-receipt.json'), JSON.stringify(result, null, 2));
  return result;
}

export async function applyRelease({ transport, out }) {
  const { plan } = await readRelease(out);
  const receipt = (await transport.query(releaseCallSql(plan), 'release-apply'))[0].receipt;
  const check = (await transport.query(releaseCheckSql(plan), 'release-post-check'))[0].result;
  const expected = Object.values(plan.expected).reduce((a, n) => a + n, 0);
  const problems = [];
  if (check.databaseId !== plan.databaseId) problems.push('database identity');
  if (Number(check.total) !== Number(check.distinctIds)) problems.push('duplicated IDs');
  if (Number(check.released) !== expected) problems.push('released row count');
  if (Number(check.proofMismatch)) problems.push('reconstructed hash');
  if (Number(check.stillHeldInOperational)) problems.push('held rows in activities');
  if (!check.triggerEnabled) problems.push('CAC trigger disabled');
  if (Number(check.coverage?.restored) !== plan.coverage.restored || Number(check.coverage?.pending) !== plan.coverage.pending) problems.push('coverage');
  const result = { status: problems.length ? 'verification_failed' : 'applied', releaseId: plan.releaseId, planId: plan.planId, receipt, check, problems };
  await fs.writeFile(path.join(out, 'release-apply-receipt.json'), JSON.stringify(result, null, 2));
  if (problems.length) throw new Error('Post-release verification failed: ' + problems.join('; '));
  return result;
}

async function main() {
  const args = {}; const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help') { console.log(HELP); return; }
    if (argv[i] === '--authorized') { args.authorized = true; continue; }
    if (!['--mode', '--project', '--restore', '--snapshot', '--csv', '--out'].includes(argv[i]) || !argv[i + 1]) throw new Error('Unexpected argument: ' + argv[i]);
    args[argv[i].slice(2)] = argv[++i];
  }
  if (!['plan', 'stage', 'apply'].includes(args.mode)) throw new Error('--mode must be plan, stage or apply');
  if (args.mode !== 'plan' && !args.authorized) throw new Error(`--mode ${args.mode} writes to the database and needs --authorized`);
  if (!args.out || !args.restore) throw new Error('--out and --restore are required');
  const projectId = resolveProject(args.project), out = path.resolve(args.out);
  await fs.mkdir(out, { recursive: true });
  const transport = new McpTransport(out, { projectId });
  const log = line => process.stderr.write(line + '\n');
  await fs.writeFile(path.join(out, 'status.json'), JSON.stringify({ status: 'running', mode: args.mode }));
  try {
    let result;
    if (args.mode === 'plan') {
      if (!args.snapshot || !args.csv) throw new Error('--snapshot and --csv are required for plan');
      const { runtime, exactRentJourneys } = await import('../activities-csv.mjs');
      const { api } = await runtime(out);
      const bytes = await fs.readFile(path.resolve(args.csv));
      const { rows } = await readSnapshot(path.resolve(args.snapshot));
      const { decisions } = await readPlan(path.resolve(args.restore));
      const heldIds = new Set(decisions.filter(d => d.table === 'activities' && d.decision === 'hold').map(d => d.id));
      const cards = await transport.query('select data_scope from public.crm_structure_cards where not archived', 'campaign-mapping');
      const biMatched = await matchHeldWithBi({ api, matrix: api.parseCsvBytes(bytes), rows, cards, exactRentJourneys, heldIds });
      result = await planRelease({ transport, projectId, restoreDir: path.resolve(args.restore), snapshotDir: path.resolve(args.snapshot), out, biMatched, sourceHash: hash(bytes), log });
    }
    if (args.mode === 'stage') result = await stageRelease({ transport, out, log });
    if (args.mode === 'apply') result = await applyRelease({ transport, out });
    await fs.writeFile(path.join(out, 'status.json'), JSON.stringify({ status: 'complete', mode: args.mode }));
    console.log(JSON.stringify(result));
  } catch (error) { await fs.writeFile(path.join(out, 'status.json'), JSON.stringify({ status: 'failed', mode: args.mode, error: error.message })); throw error; }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 1; });
