#!/usr/bin/env node
// Simulates restoring a verified executor snapshot (activities + rentabilizacao_activities)
// into a target project, preserving IDs. Simulation only: every query is a single SELECT,
// sent through the same mailbox as the CSV executor (mcp-bridge / cli-bridge --read-only).
// There is no apply mode here; applying needs a separately reviewed step.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECTS, TABLES, hash, literal, resolveProject } from './common.mjs';
import { McpTransport } from './transport.mjs';
import { fingerprint, statsSql, validateMetadata } from './snapshot.mjs';

export const RESTORE_VERSION = 'crm-restore-v1';
const BATCH_BYTES = 900000;
const HELP = `Snapshot restore simulation (no writes)
  node scripts/crm-import/restore-snapshot.mjs --project REF --snapshot DIR --source-project REF --out DIR
--project         Target project (must be active in the registry)
--snapshot        Executor cache directory with metadata.json and one JSON file per table
--source-project  Project the snapshot was captured from (recorded in the plan)
--out             Private output directory (git-ignored)`;

// Numbers keep their exact source text (no float round trip) when re-sent to the database.
export const parseExact = text => JSON.parse(text, (key, value, context) => typeof value === 'number' ? JSON.rawJSON(context.source) : value);
const b64 = value => `convert_from(decode(${literal(Buffer.from(JSON.stringify(value), 'utf8').toString('base64'))},'base64'),'UTF8')::jsonb`;

export async function readSnapshot(dir) {
  const metadata = JSON.parse(await fs.readFile(path.join(dir, 'metadata.json'), 'utf8'));
  const rows = {};
  for (const table of TABLES) {
    rows[table] = parseExact(await fs.readFile(path.join(dir, table + '.json'), 'utf8'));
    const meta = metadata.tables?.[table];
    if (!meta || rows[table].length !== meta.count || fingerprint(rows[table]) !== meta.hash)
      throw new Error(`Snapshot integrity failed for ${table}: rows/fingerprints differ from the hash computed by the source database`);
  }
  return { metadata, rows };
}

// Same rule as the generated columns of 20260913205126_activities_parceiro_canonico.sql,
// evaluated over the typed row (jsonb). Parity is covered by test-restore-snapshot.mjs.
const col = name => `(t->>${literal(name)})`;
const partner = col('Parceiro'), bu = col('BU'), activity = col('Activity name / Taxonomia'), journey = col('jornada');
const explicit = `coalesce(btrim(${partner}),'')<>'' and upper(btrim(${partner}))<>'N/A'`;
const plurix = `btrim(coalesce(${bu},''))='Plurix' and (coalesce(${activity},'') ~* '(^|_)(plu|plx|plurix)' or coalesce(${journey},'') ~* 'plurix')`;
const b2c = `btrim(coalesce(${bu},''))='B2C'`;
export const GENERATED_SQL = {
  parceiro_canonico: `case when ${explicit} then btrim(${partner}) when ${plurix} then 'Plurix' when ${b2c} then 'Proprietaria' else 'N/A' end`,
  parceiro_canonico_motivo: `case when ${explicit} then 'EXPLICIT_PARTNER' when ${plurix} then 'BU_PLURIX_SELF_ATTRIBUTION' when ${b2c} and coalesce(${activity},'') ~* 'institucional|inst(?![a-z])' then 'B2C_INSTITUTIONAL_OWN_BASE' when ${b2c} then 'B2C_CAMPAIGN_TWIN_MATCH' else 'UNRESOLVED' end`,
  parceiro_canonico_confianca: `case when ${explicit} then 'alta' when ${plurix} then 'alta' when ${b2c} then 'alta' else 'baixa' end`,
};
// Every number goes through float8, as the executor cache did in JavaScript. Origin and target
// rows that only differ by numeric scale or float rounding share this fingerprint.
export const normalizedSql = row => `md5((select jsonb_object_agg(e.key, case when jsonb_typeof(e.value)='number' then to_jsonb((e.value::text)::float8) else e.value end) from jsonb_each(${row}) e)::text)`;
const journeyKey = expr => `regexp_replace(upper(btrim(${expr})),'^JOR_AQUISICAO_','JOR_AQS_')`;

export function batchSql(table, batch, generated) {
  const naturalMatch = table === 'activities'
    ? `${journeyKey('d.jornada')}=${journeyKey(`t->>'jornada'`)} and`
    : '';
  const generatedChecks = generated.length
    ? `,'generatedMismatch',count(*) filter (where ${generated.map(name => `(${GENERATED_SQL[name]}) is distinct from t->>${literal(name)}`).join(' or ')})`
    : `,'generatedMismatch',0`;
  return `select q.result from (with src as (select r.value->'data' as data, r.value->>'fingerprint' as fp from jsonb_array_elements(${b64(batch)}) r(value)), `
    + `typed as (select s.*, to_jsonb(jsonb_populate_record(null::public.${table}, s.data)) as t from src s) `
    + `select jsonb_build_object('rows',count(*),'exact',count(*) filter (where md5(t::text)=fp),`
    + `'mismatchIds',coalesce((select jsonb_agg(x.id) from (select data->>'id' id from typed where md5(t::text) is distinct from fp order by 1) x),'[]'::jsonb),`
    + `'normalized',coalesce((select jsonb_object_agg(data->>'id',${normalizedSql('t')}) from typed where md5(t::text) is distinct from fp),'{}'::jsonb),`
    + `'typedEqualsCache',count(*) filter (where t = data),`
    + `'droppedKeys',coalesce((select jsonb_agg(distinct k) from typed, jsonb_object_keys(data) k where not t ? k),'[]'::jsonb),`
    + `'idCollisions',(select count(*) from public.${table} d join typed on d.id=(typed.t->>'id')::uuid),`
    + `'naturalCollisions',(select count(*) from typed where exists (select 1 from public.${table} d where ${naturalMatch} lower(btrim(d."Activity name / Taxonomia"))=lower(btrim(t->>'Activity name / Taxonomia')) and d."Canal"=t->>'Canal' and d."Data de Disparo"=(t->>'Data de Disparo')::timestamptz))`
    + `${generatedChecks}) as result from typed) q`;
}

function batches(rows) {
  const out = []; let current = [], size = 0;
  for (const row of rows) {
    const bytes = Buffer.byteLength(JSON.stringify(row), 'utf8');
    if (current.length && size + bytes > BATCH_BYTES) { out.push(current); current = []; size = 0; }
    current.push(row); size += bytes;
  }
  if (current.length) out.push(current);
  return out;
}

// Rows whose numbers may have been rewritten by a float round trip before the snapshot was saved.
const numericColumns = new Set(['Base Total','Base Acionável','% Otimização de base','Custo Unitário Oferta','Custo Total da Oferta','Custo unitário do canal','Custo total canal','Custo Total Campanha','CAC','Taxa de Entrega','Taxa de Abertura','Taxa de Clique','Taxa de Proposta','Taxa de Aprovação','Taxa de Finalização','Taxa de Conversão','Cartões Gerados','Aprovados','Propostas','Emissões Independentes','Emissões Assistidas']);
const hasNumericValue = data => Object.entries(data).some(([k, v]) => numericColumns.has(k) && JSON.isRawJSON(v));

// Same dispatch identity as the executor: canonical journey (activities only), activity, channel, date.
export const dispatchKey = (table, d) => [table === 'activities' ? String(d.jornada ?? '').trim().toUpperCase().replace(/^JOR_AQUISICAO_/, 'JOR_AQS_') : '', String(d['Activity name / Taxonomia'] ?? '').trim().toLowerCase(), d.Canal, d['Data de Disparo']].join('\u0001');

function localChecks(rows) {
  const ids = {}, natural = {}, result = {};
  for (const table of TABLES) {
    const seen = new Set(); let duplicates = 0;
    for (const { data } of rows[table]) { if (seen.has(data.id)) duplicates++; seen.add(data.id); }
    ids[table] = seen;
    const keyOf = d => dispatchKey(table, d);
    const groups = new Map();
    for (const { data } of rows[table]) groups.set(keyOf(data), (groups.get(keyOf(data)) ?? 0) + 1);
    natural[table] = [...groups.values()].filter(n => n > 1);
    result[table] = { rows: rows[table].length, duplicateIds: duplicates, naturalKeyGroupsWithRepeats: natural[table].length, rowsInRepeatedGroups: natural[table].reduce((a, n) => a + n, 0) };
  }
  const crossTableIds = [...ids.activities].filter(id => ids.rentabilizacao_activities.has(id)).length;
  const linked = rows.rentabilizacao_activities.filter(r => r.data.activities_id);
  return { tables: result, crossTableIds, rentActivitiesId: { nonNull: linked.length, foundInSnapshot: linked.filter(r => ids.activities.has(r.data.activities_id)).length } };
}

export async function simulateRestore({ transport, projectId, sourceProject, snapshotDir, out, log = () => {} }) {
  const target = resolveProject(projectId);
  if (!PROJECTS[sourceProject] || sourceProject === target) throw new Error('--source-project must be a known project other than the target');
  if (transport.projectId !== undefined && transport.projectId !== target) throw new Error('Transport targets another Supabase project');
  const started = Date.now();
  const { metadata: source, rows } = await readSnapshot(snapshotDir);
  const local = localChecks(rows);

  const before = (await transport.query(statsSql, 'restore-preflight'))[0]?.metadata; validateMetadata(before);
  const targetInfo = (await transport.query(`select jsonb_build_object(`
    + `'generated',(select jsonb_object_agg(c.relname,(select coalesce(jsonb_agg(a.attname order by a.attname),'[]'::jsonb) from pg_attribute a where a.attrelid=c.oid and a.attgenerated<>'' and not a.attisdropped)) from pg_class c where c.oid in ('public.activities'::regclass,'public.rentabilizacao_activities'::regclass)),`
    + `'templateFks',(select coalesce(jsonb_agg(conrelid::regclass::text||':'||pg_get_constraintdef(oid)),'[]'::jsonb) from pg_constraint where contype='f' and conrelid in ('public.activities'::regclass,'public.rentabilizacao_activities'::regclass)),`
    + `'limitedNumeric',(select coalesce(jsonb_agg(a.attrelid::regclass::text||'.'||a.attname||' '||format_type(a.atttypid,a.atttypmod) order by a.attname),'[]'::jsonb) from pg_attribute a where a.attrelid in ('public.activities'::regclass,'public.rentabilizacao_activities'::regclass) and a.attnum>0 and not a.attisdropped and a.atttypid='numeric'::regtype and a.atttypmod<>-1),`
    + `'templateCatalog',(select count(*) from public.communication_templates)) as info`, 'restore-target-info'))[0].info;

  const columns = {}; for (const c of before.columns) (columns[c.table] ??= new Set()).add(c.name);
  const schema = {};
  for (const table of TABLES) {
    const keys = new Set(rows[table].flatMap(r => Object.keys(r.data)));
    schema[table] = {
      missingInTarget: [...keys].filter(k => !columns[table].has(k)).sort(),
      absentInSnapshot: [...columns[table]].filter(k => !keys.has(k)).sort(),
      generated: targetInfo.generated[table] ?? [],
      insertColumns: [...columns[table]].filter(k => !(targetInfo.generated[table] ?? []).includes(k)).sort(),
    };
  }

  // Template links: which template_id values have a valid target in communication_templates.
  const byTemplate = new Map();
  for (const { data } of rows.activities) if (data.template_id) byTemplate.set(data.template_id, (byTemplate.get(data.template_id) ?? 0) + 1);
  const templateIds = [...byTemplate.keys()].sort();
  const present = new Set(templateIds.length ? (await transport.query(`select template_id from public.communication_templates where template_id in (select jsonb_array_elements_text(${b64(templateIds)}))`, 'restore-template-targets')).map(r => r.template_id) : []);
  const templates = templateIds.map(id => ({ template_id: id, activities: byTemplate.get(id), targetExists: present.has(id) }));

  const checks = {}, mismatches = {}, normalized = {}, batchManifest = [];
  for (const table of TABLES) {
    const totals = { rows: 0, exact: 0, typedEqualsCache: 0, idCollisions: 0, naturalCollisions: 0, generatedMismatch: 0, droppedKeys: [] };
    const list = batches(rows[table]);
    for (let i = 0; i < list.length; i++) {
      const r = (await transport.query(batchSql(table, list[i], schema[table].generated), `restore-check:${table}:${i + 1}/${list.length}`))[0].result;
      for (const k of ['rows', 'exact', 'typedEqualsCache', 'idCollisions', 'naturalCollisions', 'generatedMismatch']) totals[k] += Number(r[k]);
      totals.droppedKeys = [...new Set([...totals.droppedKeys, ...r.droppedKeys])];
      (mismatches[table] ??= []).push(...r.mismatchIds);
      Object.assign(normalized[table] ??= {}, r.normalized);
      batchManifest.push({ table, index: i, rows: list[i].length, ids: hash(list[i].map(x => x.data.id)), fingerprints: hash(list[i].map(x => x.fingerprint)) });
      log(`${table} ${i + 1}/${list.length}`);
    }
    const mismatchRows = rows[table].length - totals.exact;
    totals.mismatch = mismatchRows;
    checks[table] = totals;
  }
  // Explain fingerprint mismatches only where a float round trip is possible.
  const sampled = {};
  for (const table of TABLES) {
    const byId = new Map(rows[table].map(r => [r.data.id, r.data]));
    const ids = mismatches[table] ?? [];
    const numeric = ids.filter(id => hasNumericValue(byId.get(id))).length;
    sampled[table] = { mismatchIds: ids.length, withNumericValues: numeric, withoutNumericValues: ids.length - numeric };
  }

  const after = (await transport.query(statsSql, 'restore-stability'))[0]?.metadata; validateMetadata(after);
  const stable = before.databaseId === after.databaseId && before.schemaHash === after.schemaHash && TABLES.every(t => before.tables[t].hash === after.tables[t].hash);

  const blockers = [];
  for (const table of TABLES) {
    if (schema[table].missingInTarget.length) blockers.push(`${table}: snapshot columns absent in target`);
    if (checks[table].droppedKeys.length) blockers.push(`${table}: keys dropped when typing`);
    if (checks[table].idCollisions) blockers.push(`${table}: ${checks[table].idCollisions} IDs already exist in target`);
    if (checks[table].naturalCollisions) blockers.push(`${table}: ${checks[table].naturalCollisions} dispatches already exist in target`);
    if (checks[table].generatedMismatch) blockers.push(`${table}: ${checks[table].generatedMismatch} generated values would change`);
    if (checks[table].typedEqualsCache !== checks[table].rows) blockers.push(`${table}: ${checks[table].rows - checks[table].typedEqualsCache} rows change value when typed`);
    if (sampled[table].withoutNumericValues) blockers.push(`${table}: ${sampled[table].withoutNumericValues} hash mismatches without numeric values to explain them`);
    if (local.tables[table].duplicateIds) blockers.push(`${table}: duplicated IDs in snapshot`);
  }
  if (targetInfo.limitedNumeric.length) blockers.push(`target numeric columns with precision limit: ${targetInfo.limitedNumeric.join(', ')}`);
  if (local.crossTableIds) blockers.push('IDs shared by both tables');
  const missingTemplates = templates.filter(t => !t.targetExists);
  const decisions = [];
  if (missingTemplates.length) decisions.push({ decision: 'template_links', rows: missingTemplates.reduce((a, t) => a + t.activities, 0), distinctTemplates: missingTemplates.length, reason: 'activities.template_id has a foreign key to communication_templates and these IDs are absent in the target', options: ['restore communication_templates first (Lote 3) and keep links', 'restore with template_id null and keep the original link in the audit for later relinking', 'hold these rows'] });
  if (TABLES.some(t => checks[t].mismatch)) decisions.push({ decision: 'fingerprint_mismatch', rows: Object.fromEntries(TABLES.map(t => [t, checks[t].mismatch])), reason: 'typed row differs from the source database fingerprint; values come from the executor cache, not from the source database' });
  if (!stable) blockers.push('Target changed during simulation');

  const plan = { version: RESTORE_VERSION, projectId: target, sourceProject,
    target: { databaseId: before.databaseId, schemaHash: before.schemaHash, rpcHash: before.rpcHash, triggerHash: before.triggerHash, tables: before.tables },
    source: { capturedLatest: Object.fromEntries(TABLES.map(t => [t, source.tables[t].latest])), tables: Object.fromEntries(TABLES.map(t => [t, { count: source.tables[t].count, hash: source.tables[t].hash }])), schemaHash: source.schemaHash, rpcHash: source.rpcHash, triggerHash: source.triggerHash },
    insertColumns: Object.fromEntries(TABLES.map(t => [t, schema[t].insertColumns])),
    templateLinks: { policy: missingTemplates.length ? 'pending_decision' : 'keep', missing: missingTemplates.map(t => t.template_id) },
    batches: batchManifest };
  plan.planId = hash(plan);
  const summary = { status: blockers.length ? 'blocked' : decisions.length ? 'needs_decision' : 'ready_for_review', planId: plan.planId, projectId: target, sourceProject,
    local, schema: Object.fromEntries(TABLES.map(t => [t, { ...schema[t], insertColumns: schema[t].insertColumns.length }])), checks, mismatchClasses: sampled,
    templates: { distinct: templateIds.length, rows: [...byTemplate.values()].reduce((a, n) => a + n, 0), targetCatalogRows: Number(targetInfo.templateCatalog), withTarget: templates.filter(t => t.targetExists).length, foreignKeys: targetInfo.templateFks },
    limitedNumeric: targetInfo.limitedNumeric, blockers, decisions, targetStable: stable, writes: 0, durationMs: Date.now() - started };
  await fs.writeFile(path.join(out, 'restore-plan.json'), JSON.stringify(plan, null, 2));
  await fs.writeFile(path.join(out, 'restore-summary.json'), JSON.stringify(summary, null, 2));
  await fs.writeFile(path.join(out, 'restore-templates.json'), JSON.stringify(templates, null, 2));
  await fs.writeFile(path.join(out, 'restore-mismatch-ids.json'), JSON.stringify(mismatches, null, 2));
  // Read-only check for the source project (not run here): equal hashes prove that every mismatch
  // is numeric representation only.
  const originChecks = [];
  for (const table of TABLES) {
    const ids = Object.keys(normalized[table] ?? {}).sort();
    if (!ids.length) continue;
    const expected = hash(ids.map(id => id + ':' + normalized[table][id]).join(','));
    const sql = `select ${literal(table)} as target_table, count(*) as rows, encode(sha256(convert_to(string_agg(t.id::text||':'||${normalizedSql('to_jsonb(t)')},',' order by t.id),'UTF8')),'hex') as normalized_hash from public.${table} t where t.id in (select jsonb_array_elements_text(${b64(ids)})::uuid)`;
    await fs.writeFile(path.join(out, `restore-origin-check-${table}.sql`), sql);
    originChecks.push({ table, rows: ids.length, expectedHash: expected, sqlFile: `restore-origin-check-${table}.sql` });
  }
  summary.originCheck = originChecks;
  await fs.writeFile(path.join(out, 'restore-summary.json'), JSON.stringify(summary, null, 2));
  return summary;
}

async function main() {
  const args = {}; const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help') { console.log(HELP); return; }
    if (!['--project', '--snapshot', '--source-project', '--out'].includes(argv[i]) || !argv[i + 1]) throw new Error('Unexpected argument: ' + argv[i]);
    args[argv[i].slice(2)] = argv[++i];
  }
  for (const k of ['project', 'snapshot', 'source-project', 'out']) if (!args[k]) throw new Error(`--${k} is required`);
  const projectId = resolveProject(args.project), out = path.resolve(args.out);
  await fs.mkdir(out, { recursive: true });
  await fs.writeFile(path.join(out, 'status.json'), JSON.stringify({ status: 'running' }));
  try {
    const summary = await simulateRestore({ transport: new McpTransport(out, { projectId }), projectId, sourceProject: args['source-project'], snapshotDir: path.resolve(args.snapshot), out, log: line => process.stderr.write(line + '\n') });
    await fs.writeFile(path.join(out, 'status.json'), JSON.stringify({ status: 'complete' }));
    console.log(JSON.stringify({ status: summary.status, blockers: summary.blockers, decisions: summary.decisions.map(d => d.decision) }));
  } catch (error) { await fs.writeFile(path.join(out, 'status.json'), JSON.stringify({ status: 'failed', error: error.message })); throw error; }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 1; });
