// Detector determinístico das oportunidades: lê um snapshot JSON e imprime o lote. Nunca acessa rede nem banco.
// Uso: node detector.mjs --input snapshot.json --rule base.renovacao [--run-id <uuid>]
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const PARAMS = { warnDays: 15, stallDays: 5 }; // decidido pelo Owner em 27/12/2026
const fail = m => { throw new Error('snapshot_invalid: ' + m); };
/** Data de calendário real: 2026-02-31 é recusada em vez de virar 03/03. */
export const isDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const STATES = ['campanha', 'sem_classificacao', 'sem_card', 'card_arquivado'];
const day = s => Date.parse(s + 'T00:00:00Z') / 864e5;
const br = s => s.split('-').reverse().join('/');
const optDate = (s, where) => (s == null || s === '' ? null : isDate(s) ? s : fail('data inválida em ' + where));
/** Dias úteis já encerrados depois de `from`. Hoje não conta, porque ainda não acabou. */
export function businessDays(from, today, holidays) {
  let n = 0;
  for (let d = day(from) + 1; d < day(today); d++) { const x = new Date(d * 864e5), w = x.getUTCDay(); if (w && w !== 6 && !holidays.includes(x.toISOString().slice(0, 10))) n++; }
  return n;
}
const key = s => encodeURIComponent(s);
const uniq = (list, f, what) => { if (new Set(list.map(f)).size !== list.length) fail(what + ' repetido'); };

export const rules = {
  /** Versão disponível que vence em até 15 dias, ou já venceu. O dia da validade ainda vale. */
  'base.renovacao': {
    version: '0.3.0', scope: 'bases_credito', evaluated: s => s.assets.length, expectedSource: 'nt_rows',
    run({ today, rows, assets, holidays, business_cutoff }) {
      uniq(rows, r => r.id, 'linha'); uniq(assets, a => a.id, 'ativo');
      uniq(assets.flatMap(a => [a.current, a.next, ...(a.previous || [])].filter(Boolean)), id => id, 'versão ligada a dois ativos ou'); // uma versão, um ativo
      assets.forEach(a => { if (!/^[A-Za-z0-9_.-]{1,80}$/.test(a.id)) fail('identificador de ativo'); });
      const get = id => rows.find(r => r.id === id) || fail('linha citada não existe: ' + id);
      return assets.flatMap(a => {
        const cur = get(a.current), next = a.next ? get(a.next) : null;
        const ident = r => ({ dedupe_key: `base.renovacao:${a.id}:${key(r.id)}`, entity_type: 'base_version', asset_id: a.id, entity_id: key(r.id), front_key: a.front_key, specialist: 'bases' }), base = ident(cur);
        const F = (k, label, value, source, ref, as_of) => ({ key: k, label, value, source, ref, as_of });
        const row = (r, k, label, value) => F(k, label, value, 'nt_rows', r.id, r.updated_at);
        // Só encerra com confirmação registrada no próprio card (growth_opportunity_confirm) e data efetiva dentro do corte.
        const closed = r => (r.closures || []).flatMap(c => {
          const eff = optDate(c.effective_at, r.id);
          if (!['retirada_em', 'substituicao_confirmada_em'].includes(c.kind) || !['owner_confirmation', 'in_confirmation'].includes(c.source) || !/^confirmacao:[0-9a-f-]{36}$/.test(c.ref || '') || !eff) fail('encerramento sem prova em ' + r.id);
          return day(eff) > day(business_cutoff) ? [] : [{ ...ident(r), status: 'cleared', facts: [F(c.kind, c.kind === 'retirada_em' ? 'Base retirada em' : 'Substituição confirmada em', eff, c.source, c.ref, eff)] }];
        }).slice(0, 1);
        // Versões antigas do mesmo ativo: a obrigação aberta por elas também precisa de prova para fechar.
        const old = (a.previous || []).flatMap(id => closed(get(id))), own = closed(cur);
        if (own.length) return [...old, ...own];
        if (cur.status !== 'Disponível') return old;
        const valid = optDate(cur.valid_to, cur.id), left = valid ? day(valid) - day(today) : null;
        if (valid && left > PARAMS.warnDays) return old;
        const since = next && optDate(next.status_since, next.id), deadline = next && optDate(next.deadline, next.id);
        const expired = valid && left < 0, waiting = next && next.status !== 'Disponível';
        const stalled = Boolean(waiting && since && next.status_event && businessDays(since, today, holidays) >= PARAMS.stallDays && !(deadline && day(deadline) >= day(today)));
        const facts = [
          row(cur, 'validade', 'Validade da versão atual', valid || 'não informada'),
          next ? row(next, 'sucessora_id', 'Próxima versão', next.id) : row(cur, 'sucessora_id', 'Próxima versão', 'nenhuma cadastrada'),
          ...(next ? [
            row(next, 'sucessora_status', 'Etapa da próxima versão', next.status), row(next, 'sucessora_prazo', 'Prazo da próxima versão', deadline || 'não informado'),
            row(next, 'sucessao_confirmada', 'Sucessão confirmada', a.confirmed === true),
            ...(since && next.status_event ? [F('etapa_desde', 'Na etapa desde', since, 'nt_events', next.status_event, since)] : []),
          ] : []),
        ];
        return [...old, { ...base, status: 'open', severity: expired ? (!next || stalled ? 3 : 2) : 1, evidence_quality: valid ? 'suficiente' : 'bloqueada',
          recommendation_code: !valid ? 'informar_validade' : !next ? 'decidir_renovacao' : a.confirmed === true ? 'cobrar_previsao' : 'confirmar_uso_e_sucessao',
          title: !valid ? `${a.name}: validade não informada` : expired ? `${a.name}: base venceu em ${br(valid)}` : `${a.name}: base vence em ${br(valid)}`,
          why: !valid ? 'Sem a validade não dá para saber se a base ainda pode ser usada.' : next ? `A próxima versão está em "${next.status}".` : 'Não há próxima versão cadastrada.',
          suggestion: !valid ? 'Informar a data de validade da versão.' : !next ? 'Confirmar se a base será renovada ou retirada.' : a.confirmed === true ? 'Pedir a previsão da próxima versão.' : 'Confirmar se a versão atual está em uso e se a próxima é a substituta dela.',
          route: '?view=operacao&section=investigations', facts }];
      });
    },
  },
  /** Um card por escopo. A lista completa vai em `details`. Jornada que já estava no card continua nele até ter campanha,
   *  mesmo sem disparo na janela: ficar parada não é o mesmo que estar mapeada. `open_group` é a lista do card aberto (ou []). */
  'mapa.jornada_sem_campanha': {
    version: '0.3.0', scope: 'aquisicao', evaluated: s => s.journeys.length, expectedSource: 'activities',
    run({ journeys, front_key, business_cutoff, window_start, open_group }) {
      const id = j => j.bu + '|' + j.name;
      uniq(journeys, id, 'jornada');
      if (!isDate(window_start) || day(window_start) > day(business_cutoff)) fail('janela');
      if (!Array.isArray(open_group)) fail('open_group');
      journeys.forEach(j => { if (!STATES.includes(j.map_state) || !Number.isSafeInteger(j.recent_records) || j.recent_records < 0) fail('jornada ' + j.name); });
      const known = new Set(open_group), seen = new Set(journeys.map(id));
      open_group.forEach(g => { if (!seen.has(g)) fail('jornada do card aberto fora da foto'); });
      const todo = journeys.filter(j => j.map_state !== 'campanha' && (j.recent_records > 0 || known.has(id(j)))), done = journeys.filter(j => j.map_state === 'campanha' && known.has(id(j)));
      if (!todo.length && !done.length) return [];
      const details = [...todo, ...done].sort((a, b) => b.recent_records - a.recent_records || (id(a) < id(b) ? -1 : 1)).map(j => ({ id: id(j), state: j.map_state, count: j.recent_records }));
      const F = (k, label, value, source) => ({ key: k, label, value, source, ref: `janela ${window_start} a ${business_cutoff}`, as_of: business_cutoff });
      const base = { dedupe_key: 'mapa.jornada_sem_campanha:' + front_key, entity_type: 'journey_map_group', entity_id: front_key, front_key, specialist: 'mapa_crm', details,
        facts: [F('jornadas_sem_campanha', 'Jornadas sem campanha', todo.length, 'sfmc_journey_map'), F('registros_recentes', 'Registros de disparo na janela', todo.reduce((n, j) => n + j.recent_records, 0), 'activities')] };
      if (!todo.length) return [{ ...base, status: 'cleared' }];
      return [{ ...base, status: 'open', severity: 1, evidence_quality: 'suficiente', recommendation_code: 'revisar_previa_de_vinculo',
        title: `${todo.length} ${todo.length === 1 ? 'jornada' : 'jornadas'} sem campanha no mapa`, why: 'Os disparos delas não aparecem em nenhuma campanha.', suggestion: 'Revisar a prévia de vínculo e aprovar as jornadas de maior volume.',
        route: '?view=operacao&section=structure' }];
    },
  },
};
/** Estado de cada jornada do mesmo jeito que o app resolve: vínculo manual primeiro, regra depois.
 *  `classify` e `compileRules` vêm de structure/consumoModel.ts, para existir uma lógica só. */
export function mapStates({ journeys, links, rules: ruleRows, cards }, { classify, compileRules }) {
  const compiled = compileRules(ruleRows), manual = new Map(links.map(l => [l.journey, l])), byId = new Map(cards.map(c => [c.id, c]));
  return journeys.map(j => {
    const hit = manual.get(j.name) ?? classify(j.name, '', compiled), card = hit?.card_id ? byId.get(hit.card_id) : null;
    return { ...j, map_state: !hit ? 'sem_classificacao' : !hit.card_id ? 'sem_card' : card && !card.archived ? 'campanha' : 'card_arquivado' };
  });
}
export function detect(s, ruleKey, runId = randomUUID()) {
  const rule = rules[ruleKey];
  if (!rule) throw new Error('rule_unknown: ' + ruleKey);
  const head = { run_id: runId, rule_key: ruleKey, rule_version: rule.version, scope: rule.scope };
  if (s.source_ok !== true) return { ...head, status: 'source_unavailable', reason: s.reason || 'unknown', items: [] };
  if (!isDate(s.today) || !isDate(s.business_cutoff) || !s.snapshot_id || Number.isNaN(Date.parse(s.snapshot_at)) || !Array.isArray(s.holidays) || !s.holidays.every(isDate)) fail('cabeçalho');
  if (day(s.business_cutoff) > day(s.today)) fail('corte depois da foto');
  const evaluated = rule.evaluated(s), expected = s.expected[ruleKey] ?? null;
  if (expected !== null && (!Number.isSafeInteger(expected) || expected < evaluated)) fail('total esperado');
  const complete = expected === evaluated;
  return { ...head, snapshot_id: s.snapshot_id, snapshot_at: s.snapshot_at, business_cutoff: s.business_cutoff, status: 'ok',
    coverage: complete ? { complete, evaluated, expected, expected_source: rule.expectedSource } : { complete, evaluated, expected }, items: rule.run(s) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = n => { const i = process.argv.indexOf('--' + n); return i < 0 ? undefined : process.argv[i + 1]; };
  console.log(JSON.stringify(detect(JSON.parse(readFileSync(arg('input'), 'utf8')), arg('rule'), arg('run-id')), null, 2));
}
