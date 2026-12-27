// PGlite com as migrations reais de tarefas e missões e dado sintético.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID as uuid } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { detect, isDate, businessDays, mapStates } from './oportunidades/detector.mjs';

const { PGlite } = await import(pathToFileURL(createRequire(join(process.cwd(), 'package.json')).resolve('@electric-sql/pglite')).href);
const lf = s => s.replace(/\r\n/g, '\n'), here = f => lf(readFileSync(new URL(f, import.meta.url), 'utf8'));
const mig = s => lf(readFileSync('supabase/migrations/' + readdirSync('supabase/migrations').find(f => f.endsWith(s)), 'utf8'));
const admin = '00000000-0000-4000-8000-000000000001', member = '11111111-1111-4111-8111-111111111111', outsider = '33333333-3333-4333-8333-333333333333';
const src = lf(readFileSync('scripts/test-tarefas-correcoes.mjs', 'utf8'));
const makeFixture = new Function('readFileSync', 'readdirSync', 'PGlite', src.slice(src.indexOf('const admin='), src.indexOf('\ntest(')) + '\nreturn fixture;')(readFileSync, readdirSync, PGlite);
const R1 = 'base.renovacao', R2 = 'mapa.jornada_sem_campanha', A = R1 + ':base_exemplo_a:row_a_v1';
/** Foto n: um dia depois da anterior, com a mudança pedida. */
const snap = (n = 1, change) => { const s = JSON.parse(here('./oportunidades/fixture-sintetica.json')); const d = x => new Date(Date.UTC(2026, 2, 19 + n + x)).toISOString().slice(0, 10); s.snapshot_id = 'foto-' + n; s.snapshot_at = d(0) + 'T12:00:00Z'; s.today = d(0); s.business_cutoff = d(-1); change?.(s); return s; };
const run = (n, change, rule = R1) => detect(snap(n, change), rule, uuid());
const soon = () => new Date(Date.now() + 36e5).toISOString();

async function setup({ active = true } = {}) {
  const { db } = await makeFixture(); await db.exec('reset role');
  if (!(await db.query("select 1 from pg_proc where proname='gaas_can_edit_work'")).rows.length)
    await db.exec('create function public.gaas_can_edit_work() returns boolean language sql stable as $$select auth.uid() is not null and (public.gaas_vault_is_admin() or gaas_security.is_approved_member())$$;grant execute on function public.gaas_can_edit_work() to authenticated,service_role;');
  await db.exec(mig('_growth_ai_operations.sql'));
  await db.exec('alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;alter default privileges in schema public grant all on tables to anon,authenticated,service_role;'); // como no Supabase
  await db.exec(mig('_growth_opportunities.sql'));
  const as = async (role, sub = '') => { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub',$1,false)", [sub]); await db.exec('set role ' + role); };
  const q = async (s, p = []) => (await db.query(s, p)).rows;
  const f = async (name, ...a) => (await q(`select public.${name}(${a.map((_, i) => '$' + (i + 1)).join(',')}) r`, a.map(x => x && typeof x === 'object' ? JSON.stringify(x) : x)))[0].r;
  const root = async s => { await db.exec('reset role'); return q(s); };
  if (active) await root("update public.growth_detector_rules set status='active'");
  const svc = () => as('service_role'), boss = () => as('authenticated', admin);
  await svc();
  const get = async id => (await root(`select * from public.growth_opportunities where id='${id}'`))[0];
  return { db, as, q, f, root, svc, boss, get };
}
const item = (r, k = A) => r.items.find(i => i.dedupe_key === k);
const C = R1 + ':base_exemplo_c:row_c_v1';
const G = ['B2C|JOR EXEMPLO (AÇÃO) SEM_CLASSIFICACAO', 'B2C|JOR_EXEMPLO_SEM_CARD'];
const good = { verdict: 'direcional', summary: 'A validade não foi informada no cadastro.', suggestion: 'Pedir a data ao responsável.', evidence: [{ fact_key: 'validade', value: 'não informada' }] };
const task = { title: 'Confirmar renovação da Base Exemplo A', acceptance_criteria: ['Previsão registrada'] };

test('detector: datas reais, dias úteis, prova de encerramento e grupo do mapa', () => {
  assert.equal(isDate('2026-02-31'), false); assert.throws(() => run(1, s => { s.rows[0].valid_to = '2026-02-31'; }), /data inválida/);
  assert.equal(businessDays('2026-03-05', '2026-03-13', []), 5, 'hoje não conta'); assert.equal(businessDays('2026-03-05', '2026-03-13', ['2026-03-09']), 4);
  assert.throws(() => run(1, s => { s.assets[0].next = 'nao_existe'; }), /não existe/);
  assert.throws(() => run(1, s => { s.rows[0].closures = [{ kind: 'retirada_em', effective_at: '2026-03-10' }]; }), /sem prova/);
  const future = s => { s.rows[0].closures = [{ kind: 'retirada_em', effective_at: '2026-12-01', source: 'owner_confirmation', ref: 'confirmacao:' + uuid() }]; };
  assert.equal(item(run(1, future)).status, 'open', 'retirada marcada para o futuro não encerra');
  const swap = done => s => { s.assets[0] = { ...s.assets[0], current: 'row_a_v2', next: null, previous: ['row_a_v1'] }; s.rows[1].status = 'Disponível'; s.rows[1].valid_to = '2026-09-30'; if (done) s.rows[0].closures = [{ kind: 'substituicao_confirmada_em', effective_at: '2026-03-19', source: 'in_confirmation', ref: 'confirmacao:' + uuid() }]; };
  assert.equal(item(run(1, swap(false))), undefined, 'trocar a versão atual não encerra a antiga sozinho'); assert.equal(item(run(1, swap(true))).status, 'cleared');
  assert.deepEqual(run(1).items.map(i => [i.entity_id, i.severity, i.evidence_quality, i.recommendation_code]), [['row_a_v1', 3, 'suficiente', 'confirmar_uso_e_sucessao'], ['row_b_v1', 1, 'suficiente', 'decidir_renovacao'], ['row_c_v1', 1, 'bloqueada', 'informar_validade']]);
  assert.equal(item(run(1, s => { s.rows[0].valid_to = '2026-03-20'; })).severity, 1, 'o dia da validade ainda vale');
  assert.equal(item(run(1, s => { s.rows[1].deadline = '2026-03-25'; })).severity, 2, 'prazo combinado no futuro não é etapa parada');
  const compileRules = r => r.map(x => ({ rule: x, re: new RegExp(x.pattern, 'i') })), classify = (j, a, c) => c.find(x => x.re.test(j))?.rule || null;
  const st = mapStates({ journeys: ['MANUAL', 'REGRA_X', 'GRUPO', 'VELHA', 'NADA'].map(name => ({ name })), links: [{ journey: 'MANUAL', card_id: 'c1' }, { journey: 'GRUPO', card_id: null, group_label: 'Grupo' }, { journey: 'VELHA', card_id: 'c2' }], rules: [{ pattern: 'regra', card_id: 'c1' }, { pattern: 'grupo', card_id: 'c1' }], cards: [{ id: 'c1', archived: false }, { id: 'c2', archived: true }] }, { classify, compileRules });
  assert.deepEqual(st.map(j => j.map_state), ['campanha', 'campanha', 'sem_card', 'card_arquivado', 'sem_classificacao'], 'vínculo manual vence a regra');
  const g = run(1, null, R2); assert.equal(g.items.length, 1); assert.match(g.items[0].title, /^2 jornadas/);
  const done = s => s.journeys.forEach(j => { j.map_state = 'campanha'; });
  assert.deepEqual(run(1, done, R2).items, [], 'sem card aberto e sem pendência: nada a dizer'); assert.equal(run(1, s => { done(s); s.open_group = G; }, R2).items[0].status, 'cleared');
  const idle = run(1, s => { s.open_group = G; s.journeys.forEach(j => { j.recent_records = 0; }); }, R2).items[0]; assert.deepEqual([idle.status, idle.details.length], ['open', 2], 'parar de disparar não resolve');
  assert.throws(() => run(1, s => { s.open_group = G; s.journeys = []; }, R2), /fora da foto/); assert.throws(() => run(1, s => { s.journeys[0].recent_records = -1; }, R2), /jornada/); assert.throws(() => run(1, s => { s.window_start = '2026-02-31'; }, R2), /janela/);
  assert.throws(() => run(1, s => { s.assets[1].current = 'row_a_v1'; }), /dois ativos/); assert.throws(() => run(1, s => { s.expected[R1] = 2; }), /total esperado/);
});

test('observar: envelope inválido não grava nada', async () => {
  const { f, root, svc, db } = await setup();
  const bad = async (re, change, rule = R1) => { const r = run(1, null, rule); change(r); await svc(); await assert.rejects(f('growth_opportunity_observe', r), re); };
  await bad(/invalid_run/, r => { r.extra = 1; });
  await bad(/invalid_scope/, r => { r.scope = 'outro'; });
  await bad(/invalid_run/, r => { r.snapshot_at = '2099-01-01T00:00:00Z'; r.business_cutoff = '2026-03-01'; });
  await bad(/invalid_coverage/, r => { r.coverage.expected = 9; }); await bad(/invalid_coverage/, r => { r.coverage = { complete: true, evaluated: -1, expected: -1, expected_source: 'nt_rows' }; r.items = []; });
  await bad(/invalid_coverage/, r => { r.coverage.evaluated = r.coverage.expected = 2.5; }); await bad(/invalid_coverage/, r => { delete r.coverage.expected_source; }); await bad(/invalid_coverage/, r => { r.coverage.evaluated = r.coverage.expected = 1; });
  await bad(/invalid_coverage/, r => { r.coverage.note = 'texto livre'; }); await bad(/personal_data/, r => { r.coverage.note = 'pessoa@exemplo.com'; }); await bad(/personal_data/, r => { r.snapshot_id = 'foto-12345678909'; });
  await bad(/invalid_date/, r => { r.business_cutoff = '2026-02-31'; }); await bad(/invalid_date/, r => { r.items[0].facts[0].value = '2026-02-31'; }); await bad(/invalid_date/, r => { r.items[0].facts[0].as_of = '2026-03-01xxxx'; }); await bad(/invalid_date/, r => { r.items[0].facts[0].as_of = '2026-08-01'; });
  await bad(/invalid_facts/, r => { r.items[0].facts[0].material = false; }); await bad(/missing_fact/, r => { r.items[0].facts.shift(); }); await bad(/missing_fact/, r => { r.items[0].facts = r.items[0].facts.filter(f => f.key !== 'sucessora_prazo'); });
  await bad(/invalid_facts/, r => { r.items[0].facts.push({ ...r.items[0].facts[0], key: 'inventado' }); }); await bad(/invalid_facts/, r => { r.items[0].facts[0].source = 'owner_confirmation'; });
  await bad(/identity_conflict/, r => { r.items[1] = { ...r.items[0], asset_id: 'outro', dedupe_key: undefined }; }); await bad(/invalid_item/, r => { r.items[0].asset_id = 'outro'; });
  await bad(/invalid_item/, r => { Object.assign(r.items[0], { entity_id: 're', front_key: 're', dedupe_key: R2 + ':re' }); }, R2); await bad(/invalid_details/, r => { r.items[0].details[0].count = -1; }, R2); await bad(/invalid_details/, r => { r.items[0].details.pop(); }, R2);
  await bad(/invalid_details/, r => { r.items[0].status = 'cleared'; }, R2); // 2 jornadas ainda sem campanha
  await bad(/duplicate_item/, r => { r.items.push(r.items[0]); });
  await bad(/invalid_item/, r => { r.items[2].front_key = 'nao_existe'; });
  await bad(/invalid_item/, r => { r.items[0].entity_id = 'row_x'; });
  await bad(/invalid_item/, r => { r.items[0].route = 'https://exemplo.com'; });
  await bad(/invalid_facts/, r => { r.items[1].facts[0].source = 'texto livre'; });
  await bad(/invalid_facts/, r => { delete r.items[1].facts[0].ref; });
  await bad(/invalid_facts/, r => { r.items[1].facts[0].cpf = '1'; });
  for (const v of ['123.456.789-09', 'a'.repeat(64), 'pessoa@exemplo.com']) await bad(/personal_data/, r => { r.items[2].facts[0].value = v; });
  const cl = (value, source = 'owner_confirmation', ref = 'confirmacao:' + uuid()) => ({ status: 'cleared', entity_type: 'base_version', asset_id: 'base_exemplo_a', entity_id: 'row_a_v1', front_key: 'aq', facts: [{ key: 'retirada_em', label: 'Retirada', value, source, ref, as_of: '2026-03-01' }] });
  await bad(/clear_without_proof/, r => { r.items[0] = cl('2026-03-10'); }); await bad(/clear_without_proof/, r => { r.items[0] = cl('2099-01-01'); }); await bad(/invalid_facts/, r => { r.items[0] = cl('2026-03-10', 'nt_rows'); });
  await bad(/clear_without_proof/, r => { r.items[0] = { ...cl('2026-03-10'), facts: r.items[0].facts }; });
  await bad(/invalid_item/, r => { r.items = [{ ...run(1).items[0], status: 'cleared' }]; }, R2); // o defeito do Codex: outra regra
  assert.equal((await root('select (select count(*) from growth_opportunities)+(select count(*) from growth_detector_runs) n'))[0].n, 0);
  await db.close();
});

test('observar: repetição, linha do tempo da fonte, revisão, encerramento e novo episódio', async () => {
  const { f, q, root, svc, boss, get, db } = await setup(); const obs = r => f('growth_opportunity_observe', r);
  const first = run(1), r1 = await obs(first); assert.deepEqual(r1.items.map(i => i.action), ['created', 'created', 'created']);
  for (const x of [r => { r.business_cutoff = '2026-03-01'; }, r => { r.coverage = { complete: false, evaluated: 4, expected: 9 }; }, r => { r.snapshot_at = '2026-03-20T13:00:00Z'; }]) { const w = run(1); x(w); await assert.rejects(obs(w), /snapshot_conflict/, 'a foto não muda de metadado'); }
  await assert.rejects(obs({ ...run(2), business_cutoff: '2026-03-01' }), /stale_source/, 'corte não anda para trás');
  assert.deepEqual(await obs(first), r1); await assert.rejects(obs({ ...first, items: [] }), /run_reused/);
  const same = await obs(run(1)); assert.equal(same.same_snapshot, true); assert.ok(same.items.every(i => i.action === 'unchanged'));
  await assert.rejects(obs(run(1, s => { s.rows[0].valid_to = '2026-03-11'; })), /snapshot_conflict/, 'mesma foto, conteúdo diferente');
  assert.ok((await obs(run(2))).items.every(i => i.action === 'unchanged' && i.revision === 1), 'passar o dia não cria revisão');
  await assert.rejects(obs(run(1)), /stale_source/);
  await obs(detect({ source_ok: false, reason: 'timeout' }, R1, uuid()));
  assert.equal((await root("select count(*)::int n from growth_opportunity_events"))[0].n, 3); await svc();
  let r = await obs(run(3, s => { s.rows[0].valid_to = '2026-03-11'; })); assert.deepEqual([item(r).action, item(r).revision], ['revised', 2]);
  const id = item(r).id;
  r = await obs(run(4, s => { s.assets.shift(); s.expected[R1] = 3; })); assert.deepEqual(r.open_not_reported.map(x => x.id), [id]); assert.notEqual((await get(id)).state, 'encerrada', 'sumir da lista não encerra'); await svc();
  await boss(); const cf = uuid(), conf = (rid, d, src = 'owner_confirmation', k = 'retirada_em') => f('growth_opportunity_confirm', id, 2, rid, k, d, src, 'Responsável confirmou a retirada');
  await assert.rejects(conf(uuid(), '2099-01-01'), /invalid_date/); await assert.rejects(conf(uuid(), '2026-03-20', 'nt_rows'), /invalid_confirmation/); await assert.rejects(conf(uuid(), '2026-03-20', 'owner_confirmation', 'validade'), /invalid_confirmation/);
  const c1 = await conf(cf, '2026-03-20'); assert.equal((await conf(cf, '2026-03-20')).replayed, true); await svc();
  const out = s => { s.rows[0].closures = [{ kind: 'retirada_em', effective_at: '2026-03-20', source: 'owner_confirmation', ref: c1.ref }]; };
  const lie = (k, v) => s => { out(s); s.rows[0].closures[0][k] = v; };
  for (const x of [lie('effective_at', '2026-03-19'), lie('source', 'in_confirmation'), lie('kind', 'substituicao_confirmada_em'), lie('ref', 'confirmacao:' + uuid())]) await assert.rejects(obs(run(5, x)), /clear_without_proof/, 'confirmação que não bate');
  await assert.rejects(obs(run(5, s => { out(s); s.expected[R1] = 9; })), /clear_without_proof/, 'cobertura parcial não encerra');
  assert.equal(item(await obs(run(5, out))).action, 'cleared');
  r = await obs(run(6)); assert.equal(item(r).action, 'created'); assert.equal((await get(item(r).id)).episode, 2);
  await db.close();
});

test('regra: shadow não cria card, versão nova não mexe em decisão', async () => {
  const { f, q, root, svc, boss, as, get, db } = await setup({ active: false }); const obs = r => f('growth_opportunity_observe', r);
  const s = await obs(run(1)); assert.equal(s.mode, 'shadow'); assert.equal(s.items[0].action, 'created'); assert.equal(s.items[0].id, null);
  assert.equal((await root('select count(*)::int n from growth_opportunities'))[0].n, 0);
  await as('authenticated', member); const set = (rev, v, st, runs = []) => f('growth_detector_rule_set', R1, rev, v, st, '{' + runs.join(',') + '}', 'Teste de política'); await assert.rejects(set(1, '0.3.0', 'active', [s.run_id]), /access_denied/);
  await boss(); await assert.rejects(set(1, '9.9.9', 'active', [s.run_id]), /shadow_required/); await assert.rejects(set(1, '0.3.0', 'active'), /shadow_required/); await set(1, '0.3.0', 'active', [s.run_id]);
  const st = async () => (await q('select * from growth_detector_status()')).find(x => x.rule_key === R1); assert.equal((await st()).conference, 'nao_conferido_versao_atual');
  await svc(); const id = item(await obs(run(1))).id;
  await boss(); await f('growth_opportunity_decide', id, 1, uuid(), 'rejeitar', { reason: 'Troca já combinada' });
  await svc(); const v = n => ({ ...run(n), rule_version: '0.4.0' });
  assert.deepEqual([(await obs(v(2))).mode, item(await obs(v(2))).action], ['shadow', 'unchanged']);
  const part = await obs({ ...v(2), coverage: { complete: false, evaluated: 4, expected: 9 }, snapshot_id: 'foto-2p', snapshot_at: '2026-03-21T12:01:00Z' });
  await boss(); await assert.rejects(set(2, '0.4.0', 'active', [part.run_id]), /shadow_required/, 'simulação parcial não ativa'); await svc(); const full = await obs({ ...v(2), snapshot_id: 'foto-2q', snapshot_at: '2026-03-21T12:02:00Z' });
  await boss(); await set(2, '0.4.0', 'active', [full.run_id]); const now = await st(); assert.deepEqual([now.active_version, now.conference, now.ok_at, now.previous_ok_version], ['0.4.0', 'nao_conferido_versao_atual', null, '0.3.0']);
  assert.equal((await q('select * from growth_detector_rule_events')).length, 2);
  await svc(); assert.equal(item(await obs(v(3))).action, 'unchanged');
  const o = await get(id); assert.deepEqual([o.state, o.revision, o.evaluated_rule_version], ['decidida', 2, '0.4.0']);
  await svc(); assert.equal((await obs(run(4))).mode, 'shadow', 'detector desatualizado não grava');
  await boss(); await set(3, '0.4.0', 'paused'); assert.equal((await st()).conference, 'regra_pausada'); await svc(); await assert.rejects(obs(v(5)), /rule_inactive/);
  await db.close();
});

test('decidir: revisão nula, transições, tarefa, repetição e missão', async () => {
  const { f, root, svc, boss, as, get, db } = await setup(); const r = await f('growth_opportunity_observe', run(1)); const id = item(r).id, c = item(r, C).id;
  const D = (...a) => f('growth_opportunity_decide', ...a), n = async t => { const x = (await root(`select count(*)::int n from public.${t}`))[0].n; await boss(); return x; };
  await as('authenticated', member); await assert.rejects(D(id, 1, uuid(), 'rejeitar', { reason: 'não é minha' }), /access_denied/);
  await svc(); await assert.rejects(D(id, 1, uuid(), 'rejeitar', { reason: 'agente' }), /permission denied/);
  const before = await n('growth_development_tasks');
  await assert.rejects(D(id, null, uuid(), 'rejeitar', { reason: 'sem revisão' }), /revision_required/); await assert.rejects(D(id, 7, uuid(), 'rejeitar', { reason: 'velha' }), /revision_conflict/);
  await assert.rejects(D(id, 1, uuid(), 'aprovar', {}), /task_required/); await assert.rejects(D(id, 1, uuid(), 'aprovar', { task: { ...task, front_key: 're' } }), /invalid_task/);
  await assert.rejects(D(id, 1, uuid(), 'aprovar', { task: { ...task, acceptance_criteria: [''] } }), /criteria/); await assert.rejects(D(id, 1, uuid(), 'aprovar', { task: { ...task, title: '' } }));
  await assert.rejects(D(id, 1, uuid(), 'rejeitar', { reason: 'falar com 123.456.789-09' }), /personal_data/);
  await assert.rejects(D(c, 1, uuid(), 'aprovar', { task }), /partial_confirmation/);
  assert.equal(await n('growth_development_tasks'), before, 'nada sobrou das tentativas');
  await assert.rejects(f('growth_opportunity_create_mission', id, 1, uuid(), 'Missão sintética', 'Investigar', 'crm', 'claude'), /approval_required/);
  const rq = uuid(), a = await D(id, 1, rq, 'aprovar', { task }), b = await D(id, 1, rq, 'aprovar', { task });
  assert.deepEqual([a.state, a.replayed, b.replayed, b.task_id], ['decidida', false, true, a.task_id]); await assert.rejects(D(id, 2, rq, 'aprovar', { task }), /request_reused/);
  await assert.rejects(D(id, 2, uuid(), 'aprovar', { task }), /invalid_transition/); assert.equal(await n('growth_development_tasks'), before + 1);
  const t = (await root(`select front_key,description from growth_development_tasks where id='${a.task_id}'`))[0]; assert.equal(t.front_key, 'aq'); assert.match(t.description, new RegExp(id));
  await boss(); const mr = uuid(), M = rid => f('growth_opportunity_create_mission', id, 2, rid, 'Missão sintética', 'Investigar a renovação', 'crm', 'claude');
  const m1 = await M(mr), m2 = await M(mr); assert.equal(m1.mission_id, m2.mission_id); assert.notEqual((await M(uuid())).mission_id, m1.mission_id); assert.equal(await n('growth_ai_missions'), 2);
  // Evidência mudou depois da aprovação: tarefa fica, missão nova pede nova decisão.
  await svc(); const soft = s => { s.rows[1].status = 'Aguardando compra'; s.rows[1].status_since = '2026-03-06'; }; const rv = await f('growth_opportunity_observe', run(2, soft)); assert.equal(item(rv).action, 'revised');
  await boss(); assert.equal((await M(mr)).mission_id, m1.mission_id, 'repetição antiga ainda devolve o recibo'); const M3 = rev => f('growth_opportunity_create_mission', id, rev, uuid(), 'Missão sintética', 'Investigar a renovação', 'crm', 'claude');
  await assert.rejects(M3(3), /approval_outdated/); assert.equal((await D(id, 3, uuid(), 'aprovar', { task_id: a.task_id })).task_id, a.task_id); assert.ok((await M3(4)).mission_id);
  // Reaberta com tarefa ainda aberta: não duplica sem motivo.
  await svc(); const rr = await f('growth_opportunity_observe', run(3, s => { soft(s); s.rows[0].valid_to = '2026-03-12'; })); assert.deepEqual([item(rr).action, item(rr).reasons], ['reopened', ['fact:validade']]);
  await boss(); await assert.rejects(D(id, 5, uuid(), 'aprovar', { task }), /task_exists/); assert.equal((await D(id, 5, uuid(), 'aprovar', { task_id: a.task_id })).task_id, a.task_id);
  const other = (await root(`insert into growth_development_tasks(task_key,title,front_key,acceptance_criteria,created_by) values('X-1','Tarefa de outra frente','re','{ok ok}','${admin}') returning id`))[0].id;
  await boss(); await D(c, 1, uuid(), 'ciente', { reason: 'Só informativo', confirm_partial: true }); assert.equal((await get(c)).task_id, null);
  const bId = r.items[1].id; await boss(); await assert.rejects(D(bId, 1, uuid(), 'aprovar', { task_id: other }), /front_mismatch/);
  await assert.rejects(f('growth_opportunity_assign', bId, 1, 1, uuid(), outsider), /invalid_owner/); const ar = uuid(); assert.equal((await f('growth_opportunity_assign', bId, 1, 1, ar, member)).assignment_revision, 2); assert.equal((await f('growth_opportunity_assign', bId, 1, 1, ar, member)).replayed, true);
  await assert.rejects(f('growth_opportunity_assign', bId, 1, 1, uuid(), admin), /assignment_conflict/);
  const shut = await setup(); const s1 = run(1), sid = item(await shut.f('growth_opportunity_observe', s1)).id; await shut.boss(); await shut.f('growth_opportunity_decide', sid, 1, uuid(), 'encerrar', { reason: 'Decisão do Owner', evidence: 'Conferência humana' }); await shut.svc();
  assert.equal(item(await shut.f('growth_opportunity_observe', { ...s1, run_id: uuid() })).action, 'already_evaluated'); assert.equal(item(await shut.f('growth_opportunity_observe', run(2))).action, 'closed_by_owner'); assert.equal(item(await shut.f('growth_opportunity_observe', run(3, s => { s.rows[0].valid_to = '2026-03-11'; }))).action, 'created'); await shut.db.close();
  await as('authenticated', member); assert.equal((await D(bId, 1, uuid(), 'rejeitar', { reason: 'Responsável decide' })).state, 'decidida');
  await db.close();
});

test('reabrir: fato material com mesma gravidade, gravidade maior e data vencida', async () => {
  const { f, root, svc, boss, get, db } = await setup(); const obs = r => f('growth_opportunity_observe', r); const id = item(await obs(run(1))).id;
  await boss(); await f('growth_opportunity_decide', id, 1, uuid(), 'rejeitar', { reason: 'Troca já combinada' }); await svc();
  let r = await obs(run(2, s => { s.rows[1].status = 'Aguardando compra'; s.rows[1].status_since = '2026-03-06'; })); assert.equal(item(r).action, 'revised'); assert.equal((await get(id)).state, 'decidida', 'andar de etapa não reabre'); await svc();
  r = await obs(run(3, s => { s.rows[1].status = 'Aguardando compra'; s.rows[1].status_since = '2026-03-06'; s.rows[1].deadline = '2026-03-12'; }));
  assert.deepEqual([item(r).action, item(r).reasons], ['reopened', ['fact:sucessora_prazo']], 'mesma gravidade 3, fato que invalida a decisão');
  await boss(); await f('growth_opportunity_decide', id, item(r).revision, uuid(), 'acompanhar', { next_check_at: soon() }); await svc();
  const keep = s => { s.rows[1].status = 'Aguardando compra'; s.rows[1].status_since = '2026-03-06'; s.rows[1].deadline = '2026-03-12'; };
  assert.equal(item(await obs(run(4, keep))).action, 'unchanged'); await root(`update growth_opportunities set next_check_at=now()-interval '1 day' where id='${id}'`); await svc();
  assert.equal(item(await obs(run(5, keep))).action, 'check_due'); await db.close();
  const z = await setup(); const e = item(await z.f('growth_opportunity_observe', run(1, s => { s.rows[0].valid_to = '2026-03-22'; }))).id;
  await z.boss(); await z.f('growth_opportunity_decide', e, 1, uuid(), 'rejeitar', { reason: 'Ainda no prazo' }); await z.svc();
  assert.deepEqual(item(await z.f('growth_opportunity_observe', run(5, s => { s.rows[0].valid_to = '2026-03-22'; }))).reasons, ['severity_increased']); await z.db.close();
});

test('reserva: pacote congelado, evidência, espera da fonte, limite de falhas', async () => {
  const { f, q, root, svc, boss, get, db } = await setup(); const r = await f('growth_opportunity_observe', run(1)), id = item(r, C).id;
  const K = (e, target = null, who = 'claude') => f('growth_opportunity_claim', e, who, 'sessao-1', target), done = (c, x) => f('growth_opportunity_complete', c.execution_id, c.lease_token, x);
  const e1 = uuid(), c1 = await K(e1); assert.equal(c1.packet.id, id); assert.equal((await K(e1)).lease_token, c1.lease_token); assert.equal(await K(uuid()), null);
  await assert.rejects(K(e1, id), /execution_reused/); await assert.rejects(K(e1, null, 'codex'), /execution_reused/); await assert.rejects(f('growth_opportunity_claim', uuid(), 'claude', 'sessão com espaço', null));
  await assert.rejects(f('growth_opportunity_renew', e1, uuid()), /invalid_lease/); await f('growth_opportunity_renew', e1, c1.lease_token);
  await assert.rejects(done(c1, { ...good, evidence: [] }), /evidence_required/); await assert.rejects(done(c1, { ...good, evidence: [{ fact_key: 'validade', value: '2026-01-01' }] }), /invalid_evidence/);
  await assert.rejects(done(c1, { ...good, evidence: [{ source: 'achismo', ref: 'xxx', as_of: '2026-03-01', statement: 'texto' }] }), /invalid_evidence/); const extra = (o = {}) => ({ ...good, evidence: [...good.evidence, { source: 'owner_confirmation', ref: 'conversa', as_of: '2026-03-01', statement: 'A base foi confirmada', ...o }] });
  await assert.rejects(done(c1, extra({ as_of: '2026-02-31xxxx' })), /invalid_date/); await assert.rejects(done(c1, extra({ as_of: '2099-01-01' })), /invalid_date/); await assert.rejects(done(c1, { ...extra(), verdict: 'confirmada' }), /unverified_evidence/); await assert.rejects(done(c1, { ...good, verdict: 'inconclusiva' }), /next_step/);
  // Owner mexe no meio: pacote continua o original e a conclusão vira stale, com recibo repetível.
  await boss(); await f('growth_opportunity_decide', id, 1, uuid(), 'acompanhar', { next_check_at: soon() }); await svc();
  assert.equal((await K(e1)).status, 'stale'); const s1 = await done(c1, good), s2 = await done(c1, good); assert.deepEqual([s1.status, s2.status, s2.replayed, s2.revision], ['stale', 'stale', true, s1.revision]); assert.equal((await get(id)).analysis, null);
  await boss(); await f('growth_opportunity_decide', id, 2, uuid(), 'investigar', {}); await svc();
  // Fonte ausente espera de verdade.
  const wait = soon(); let c = await K(uuid()); await assert.rejects(f('growth_opportunity_release', c.execution_id, c.lease_token, 'source_unavailable', 'fonte_ausente', null), /retry_required/);
  await f('growth_opportunity_release', c.execution_id, c.lease_token, 'source_unavailable', 'fonte_ausente', wait); await f('growth_opportunity_release', c.execution_id, c.lease_token, 'source_unavailable', 'fonte_ausente', wait); await assert.rejects(f('growth_opportunity_release', c.execution_id, c.lease_token, 'technical', 'fonte_ausente', null), /release_reused/); await assert.rejects(f('growth_opportunity_release', c.execution_id, c.lease_token, 'source_unavailable', 'fonte_ausente', '2027-01-20T12:00:00Z'), /release_reused/); assert.equal(await K(uuid()), null); assert.equal((await get(id)).hold_reason, 'source_unavailable');
  const pass = async () => { await root(`update growth_opportunities set retry_after=now()-interval '1 minute' where id='${id}' and retry_after is not null`); await svc(); }; await pass();
  // Inconclusiva não vai para decisão.
  c = await K(uuid()); const inc = await done(c, { verdict: 'inconclusiva', summary: 'Sem resposta do responsável ainda.', next_step: 'Conferir amanhã', retry_after: soon(), evidence: [] }); assert.equal(inc.state, 'investigando'); assert.equal(await K(uuid()), null); await pass();
  // Três falhas técnicas, a última por abandono.
  for (let i = 0; i < 3; i++) { c = await K(uuid()); assert.ok(c, 'tentativa ' + i); if (i < 2) { await f('growth_opportunity_release', c.execution_id, c.lease_token, 'technical', 'timeout', null); assert.equal(await K(uuid()), null, 'espera entre falhas'); await pass(); } else { await root(`update growth_opportunity_runs set lease_until=now()-interval '1 minute' where execution_id='${c.execution_id}'`); await svc(); await assert.rejects(done(c, good), /invalid_lease/); } }
  assert.equal(await K(uuid()), null); assert.equal((await get(id)).hold_reason, 'attempts_exhausted'); assert.equal((await root("select count(*)::int n from growth_opportunity_runs where state='running'"))[0].n, 0); await svc();
  // Fato novo libera e a conclusão boa vai para decisão.
  await f('growth_opportunity_observe', run(2, s => { s.rows[3].status = 'Disponível'; s.rows[3].valid_to = ''; s.assets[2].next = 'row_e_v1'; s.rows.push({ id: 'row_e_v1', status: 'Aguardando compra', updated_at: '2026-03-01' }); })); c = await K(uuid()); assert.ok(c);
  const ok = await done(c, good); assert.deepEqual([ok.status, ok.state], ['completed', 'para_decidir']); assert.equal((await get(id)).analysis.evidence[0].verified, true); await svc(); assert.equal((await done(c, good)).replayed, true); await assert.rejects(done(c, { ...good, summary: 'Outro resultado diferente' }), /result_reused/);
  await db.close();
});

test('acesso, preferência, estado do detector e rollback', async () => {
  const { f, q, root, svc, boss, as, db } = await setup(); const id = item(await f('growth_opportunity_observe', run(1))).id;
  const T = ['growth_opportunities', 'growth_opportunity_events', 'growth_opportunity_prefs', 'growth_opportunity_runs', 'growth_detector_runs', 'growth_detector_rules', 'growth_detector_rule_events'];
  const priv = await root(`select p.proname n, r.rolname r from pg_proc p join pg_namespace s on s.oid=p.pronamespace cross join pg_roles r where r.rolname in ('anon','authenticated','service_role') and (p.proname like 'growth_opportunity\\_%' or p.proname like 'growth_detector\\_%' or p.proname like 'opportunity\\_%') and has_function_privilege(r.rolname,p.oid,'execute') order by 2,1`);
  assert.deepEqual(priv.map(x => x.r + ':' + x.n), ['authenticated:growth_detector_rule_set', 'authenticated:growth_detector_status', 'authenticated:growth_opportunity_assign', 'authenticated:growth_opportunity_confirm', 'authenticated:growth_opportunity_create_mission', 'authenticated:growth_opportunity_decide', 'authenticated:growth_opportunity_prefer', 'authenticated:opportunity_can_read',
    'service_role:growth_opportunity_claim', 'service_role:growth_opportunity_complete', 'service_role:growth_opportunity_observe', 'service_role:growth_opportunity_release', 'service_role:growth_opportunity_renew']);
  for (const t of T) for (const r of ['anon', 'authenticated', 'service_role']) assert.equal((await root(`select has_table_privilege('${r}','public.${t}','insert,update,delete,truncate') p`))[0].p, false, r + ' ' + t);
  await as('anon'); for (const t of T) await assert.rejects(q('select * from ' + t), /permission denied/);
  await as('authenticated', outsider); assert.equal((await q('select * from growth_opportunities')).length + (await q('select * from growth_opportunity_events')).length, 0); assert.equal((await q('select * from growth_detector_status()')).length, 0); await assert.rejects(f('growth_opportunity_prefer', id, 1, 'dismiss', null), /access_denied/);
  await as('authenticated', member); assert.equal((await q('select * from growth_opportunities')).length, 3); assert.equal((await q('select * from growth_detector_runs')).length, 0); await assert.rejects(q('select * from growth_opportunity_runs'), /permission denied/);
  await assert.rejects(f('growth_opportunity_prefer', id, null, 'dismiss', null), /revision_conflict/); await f('growth_opportunity_prefer', id, 1, 'dismiss', null); assert.equal((await q('select * from growth_opportunity_prefs')).length, 1);
  const st = () => q('select rule_key,conference,last_reason,ok_cutoff::text from growth_detector_status()'); assert.deepEqual((await st()).map(x => [x.rule_key, x.conference]), [[R1, 'conferido'], [R2, 'nao_conferido_versao_atual']], 'nunca rodou é diferente de limpo');
  await svc(); await f('growth_opportunity_observe', detect({ source_ok: false, reason: 'timeout' }, R1, uuid())); await as('authenticated', member); assert.deepEqual((await st())[0], { rule_key: R1, conference: 'fonte_indisponivel', last_reason: 'timeout', ok_cutoff: '2026-03-19' });
  await svc(); await f('growth_opportunity_observe', { ...run(2), coverage: { complete: false, evaluated: 4, expected: 9 } }); await as('authenticated', member); assert.equal((await st())[0].conference, 'cobertura_parcial');
  await boss(); assert.equal((await q('select * from growth_opportunity_prefs')).length, 0); await f('growth_opportunity_decide', id, 1, uuid(), 'rejeitar', { reason: 'Decisão gravada' });
  await db.exec('reset role'); const back = here('./oportunidades/rollback.sql'); await assert.rejects(db.exec(back), /rollback_blocked/); await db.exec('rollback'); await db.close();
  const z = await setup(); await z.f('growth_opportunity_observe', run(1)); await z.db.exec('reset role'); await z.db.exec(back);
  assert.equal((await z.q("select count(*)::int n from pg_proc where proname like 'growth_opportunity%' or proname like 'growth_detector%' or proname like 'opportunity\\_%'"))[0].n + (await z.q("select count(*)::int n from pg_class where relname like 'growth_opportunit%' or relname like 'growth_detector%'"))[0].n, 0);
  await z.db.exec(mig('_growth_opportunities.sql')); await z.db.close();
});

test('mapa: grupo só fecha com cada jornada resolvida', async () => {
  const { f, svc, get, db } = await setup(); const obs = r => f('growth_opportunity_observe', r), g = (n, c) => run(n, s => { s.open_group = G; c?.(s); }, R2), one = r => r.items[0];
  const id = one(await obs(run(1, null, R2))).id; assert.equal((await get(id)).details.length, 2); await svc();
  await assert.rejects(obs(run(2, s => { s.journeys[0].recent_records = 0; }, R2)), /group_incomplete/, 'jornada parada não some');
  assert.equal(one(await obs(g(3, s => { s.journeys.forEach(j => { j.recent_records = 0; }); }))).action, 'unchanged');
  assert.equal(one(await obs(g(4, s => { s.journeys[0].map_state = 'campanha'; }))).action, 'revised'); assert.deepEqual((await get(id)).details.map(d => d.id), [G[1]]); await svc();
  const all = s => { s.open_group = [G[1]]; s.journeys.forEach(j => { j.map_state = 'campanha'; }); };
  const cut = g(5, all); cut.coverage = { complete: false, evaluated: 4, expected: 9 }; await assert.rejects(obs(cut), /clear_without_proof/);
  assert.equal(one(await obs(g(5, all))).action, 'cleared'); assert.equal((await get(id)).state, 'encerrada'); await db.close();
});

test('pausa: não entrega caso novo e invalida análise em andamento', async () => {
  const { f, root, svc, boss, get, db } = await setup(); const id = item(await f('growth_opportunity_observe', run(1)), C).id; const c = await f('growth_opportunity_claim', uuid(), 'claude', 'sessao-1', id);
  const set = async st => { const rev = (await root(`select revision from growth_detector_rules where rule_key='${R1}'`))[0].revision; await boss(); await f('growth_detector_rule_set', R1, rev, '0.3.0', st, '{}', 'Pausa de teste'); await svc(); };
  await set('paused'); assert.equal(await f('growth_opportunity_claim', uuid(), 'claude', 'sessao-1', null), null); await assert.rejects(f('growth_opportunity_renew', c.execution_id, c.lease_token), /invalid_lease/);
  const d = await f('growth_opportunity_complete', c.execution_id, c.lease_token, good); assert.deepEqual([d.status, d.reason], ['stale', 'rule_changed']); const o = await get(id); assert.deepEqual([o.state, o.analysis], ['investigando', null]); await db.close();
});

test('foto: junta versões, mantém jornada parada do card e leva a confirmação à base certa', async () => {
  const { buildSnapshot } = await import('./oportunidades/foto.mjs');
  const app = { compileRules: r => r, classify: () => null }, ref = 'confirmacao:' + uuid();
  const read = { at: '2026-12-28T12:00:00Z', today: '2026-12-28', cut: '2026-12-27', window_start: '2026-11-27',
    bases: [{ id: 'row_1', name: 'Base Um', status: 'Disponível', valid_to: '2026-12-20', deadline: '' }, { id: 'row_2', name: 'Base Um', status: 'Aguardando transferência', valid_to: '', deadline: '' }, { id: 'row_3', name: 'Base Três', status: 'Disponível', valid_to: '2027-08-01', deadline: '' }],
    dispatches: [{ name: 'JOR_X', bu: 'B2C', n: 4 }], links: null, rules: null, cards: null, open_group: ['B2C|JOR_X', 'B2C|JOR|Y'], confirmations: null };
  const v = [{ id: 'base_um', atual: 'row_1', proxima: 'row_2', confirmada: false }], s = buildSnapshot(read, v, app);
  assert.equal(s.assets.length, 2); const r = detect(s, R1, uuid()); assert.equal(r.coverage.complete, true); assert.deepEqual(r.items.map(i => [i.asset_id, i.severity, i.recommendation_code]), [['base_um', 2, 'confirmar_uso_e_sucessao']]);
  const m = detect(s, R2, uuid()).items[0]; assert.deepEqual(m.details.map(d => [d.id, d.count]), [['B2C|JOR_X', 4], ['B2C|JOR|Y', 0]]);
  const c = buildSnapshot({ ...read, confirmations: [{ entity: 'row_1', kind: 'retirada_em', effective_at: '2026-12-21', source: 'owner_confirmation', ref }] }, v, app); assert.equal(detect(c, R1, uuid()).items[0].status, 'cleared');
  assert.throws(() => buildSnapshot({ ...read, today: '2028-01-03' }, v, app), /feriados/);
});
