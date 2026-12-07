#!/usr/bin/env node
// Forwards the executor mailbox to a Supabase project through the operator's own Supabase CLI
// login (`supabase db query --linked`). Use it when the agent's Supabase connector has no
// access to the target project. It forwards the executor's SQL byte for byte; it never
// rewrites a request, stores credentials or links the repository checkout.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveProject } from './common.mjs';
import { nextRequest } from './mcp-bridge.mjs';

const HELP = `CLI bridge for the CRM CSV executor
  node scripts/crm-import/cli-bridge.mjs --out DIRECTORY --project REF [--read-only]
--out        Same directory given to scripts/activities-csv.mjs
--project    Supabase project ref; must equal the executor's --project
--read-only  Refuse anything other than a single SELECT (simulation)`;

// Simulation guard: the executor only emits single SELECT statements without --apply.
export function isSingleSelect(sql) {
  return typeof sql === 'string' && /^\s*select\b/i.test(sql) && !sql.includes(';');
}

// Project-scoped CLI workdir outside the repository, so the checkout's own link
// (supabase/.temp/project-ref) is never changed.
export async function cliWorkdir(projectId, base = os.tmpdir()) {
  const ref = resolveProject(projectId);
  const dir = path.join(base, 'gaas-crm-cli', ref);
  await fs.mkdir(path.join(dir, 'supabase', '.temp'), { recursive: true });
  await fs.writeFile(path.join(dir, 'supabase', 'config.toml'), `project_id = "${ref}"\n`);
  await fs.writeFile(path.join(dir, 'supabase', '.temp', 'project-ref'), ref);
  return dir;
}

function runCli(workdir, file) {
  return new Promise(resolve => {
    execFile('supabase', ['db', 'query', '--linked', '--workdir', workdir, '--output', 'json', '--agent', 'yes', '-f', file],
      { maxBuffer: 512 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => resolve({ error, stdout, stderr }));
  });
}

// The response file keeps the CLI JSON as produced. Failures become an explicit error
// envelope so the executor fails closed (sqlRows rejects isError).
export function responseFor({ error, stdout, stderr }) {
  const start = stdout.indexOf('{');
  if (!error && start >= 0) {
    try { const parsed = JSON.parse(stdout.slice(start)); if (Array.isArray(parsed.rows)) return stdout.slice(start); } catch { /* reported below */ }
  }
  return JSON.stringify({ isError: true, message: String(stderr || stdout || error?.message || 'Supabase CLI failed').slice(0, 4000) });
}

export async function forward({ out, projectId, readOnly, run = runCli, workdir, log = () => {} }) {
  const dir = workdir ?? await cliWorkdir(projectId);
  for (;;) {
    let status;
    try { status = JSON.parse(await fs.readFile(path.join(out, 'status.json'), 'utf8')).status; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const request = await nextRequest(out, projectId);
    if (!request) {
      if (status === 'complete' || status === 'failed') return status;
      await new Promise(resolve => setTimeout(resolve, 150));
      continue;
    }
    if (readOnly && !isSingleSelect(request.sql)) {
      await fs.writeFile(request.responsePath, JSON.stringify({ isError: true, message: 'Read-only bridge refused a non-SELECT request: ' + request.purpose }));
      throw new Error('Read-only bridge refused request ' + request.id + ' (' + request.purpose + ')');
    }
    const sqlFile = request.responsePath.replace(/\.response\.json$/, '.request.sql');
    await fs.writeFile(sqlFile, request.sql);
    const started = Date.now();
    const result = await run(dir, sqlFile);
    const body = responseFor(result);
    await fs.writeFile(request.responsePath + '.tmp', body);
    await fs.rename(request.responsePath + '.tmp', request.responsePath);
    log(JSON.stringify({ forwarded: request.id, purpose: request.purpose, projectId: request.projectId, ms: Date.now() - started, ok: !body.startsWith('{"isError"') }));
  }
}

async function main() {
  const args = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--help') { console.log(HELP); return; }
    if (key === '--read-only') { args.readOnly = true; continue; }
    if (!['--out', '--project'].includes(key) || !argv[i + 1]) throw new Error('Unexpected argument: ' + key);
    args[key.slice(2)] = argv[++i];
  }
  if (!args.out) throw new Error('--out is required');
  const status = await forward({ out: path.resolve(args.out), projectId: args.project, readOnly: Boolean(args.readOnly), log: line => process.stderr.write(line + '\n') });
  console.log(JSON.stringify({ executor: status }));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 1; });
