/** Lê o GaaS, roda as regras e mostra o que apareceria. Só grava com --gravar.
 *  Uso: node scripts/oportunidades/rodar.mjs --workdir <pasta com supabase/ ligada ao projeto> --projeto <ref> [--versoes arquivo.json] [--gravar] */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { detect, rules } from './detector.mjs';
import { buildSnapshot } from './foto.mjs';

const arg = n => { const i = process.argv.indexOf('--' + n); return i < 0 ? undefined : process.argv[i + 1]; };
const workdir = arg('workdir'), project = arg('projeto'), write = process.argv.includes('--gravar');
if (!workdir || !project) throw new Error('Informe --workdir e --projeto.');
const linked = readFileSync(join(workdir, 'supabase', '.temp', 'project-ref'), 'utf8').trim();
if (linked !== project) throw new Error(`A pasta está ligada a ${linked}, não a ${project}.`);
const tmp = mkdtempSync(join(tmpdir(), 'oportunidades-'));
const query = file => { const t = execFileSync('supabase', ['db', 'query', '--linked', '--workdir', workdir, '-o', 'json', '-f', file], { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'pipe'] }); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)).rows[0].r; };
const observe = run => {
  const body = JSON.stringify(run); if (body.includes('$lote$')) throw new Error('Lote inválido.');
  const file = join(tmp, run.run_id + '.sql'); writeFileSync(file, `select public.growth_opportunity_observe($lote$${body}$lote$::jsonb) as r;`); return query(file);
};
try {
  let read;
  try { read = query(fileURLToPath(new URL('./leitura.sql', import.meta.url))); }
  catch (e) {
    if (write) for (const k of Object.keys(rules)) observe(detect({ source_ok: false, reason: 'leitura_falhou' }, k, randomUUID()));
    throw e;
  }
  const app = await import('../../src/components/growth-learning/structure/consumoModel.ts');
  const versions = arg('versoes') ? JSON.parse(readFileSync(arg('versoes'), 'utf8')) : [];
  const photo = buildSnapshot(read, versions, app);
  for (const k of Object.keys(rules)) {
    const run = detect(photo, k, randomUUID());
    console.log(`\n${k}: ${run.coverage.evaluated} avaliados, corte ${run.business_cutoff}`);
    for (const i of run.items) console.log(`  ${i.status === 'cleared' ? 'resolvido' : 'gravidade ' + i.severity}: ${i.title || i.entity_id}`);
    if (write) { const r = observe(run); console.log(`  gravado em modo ${r.mode}: ${r.items.map(i => i.action).join(', ') || 'nenhum caso'}`); }
  }
  if (!write) console.log('\nNada foi gravado. Use --gravar para registrar.');
} finally { rmSync(tmp, { recursive: true, force: true }); }
