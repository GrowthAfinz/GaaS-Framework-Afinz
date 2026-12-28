/**
 * Radar de réguas: junta as jornadas de nome diferente na mesma régua, compara períodos maduros e separa
 * volume, mistura e conversão. Mesmas regras do script da skill gaas-radar-reguas. Só leitura e nenhuma causa afirmada.
 */
import { addDays } from '../../../components/growth-learning/daily/dailyModel';
import { isOptOutResponse } from '../../../utils/activityLineType';

export interface DispatchRow { day: string; name: string; journey: string; channel: string; bu: string; partner: string; segment: string; order: string; base: number; cards: number; cost: number }
interface Row extends DispatchRow { key: string; step: string }
export interface Totals { base: number; cards: number; cost: number; conversion: number | null; cac: number | null }
export interface Parts { diff: number; volume: number; mix: number; fresh: number; conversion: number }
export interface Compare { from: string; to: string; pastFrom: string; pastTo: string; past: Totals; now: Totals; parts: Parts }
export type Period = '30' | '90' | '180' | 'onda';
export type Rhythm = 'continua' | 'ondas' | 'mista' | 'pontual';
export interface Situation { chave: string; situacao: string; desde?: string; motivo?: string }
/** O que a skill escreve na nota da Wiki: situações confirmadas por pessoas e a leitura em texto. */
export interface RadarNote { lido_em?: string; dados_ate?: string; situacoes: Situation[]; vinculos: { jornada: string; chave: string }[]; ritmos: { chave: string; ritmo: Rhythm }[]; leituras: Record<string, string>; avisos: string[] }
export interface Regua {
  key: string; name: string; segment: string; bu: string; partner: string; rhythm: Rhythm; situation: Situation | null; compare: Partial<Record<Period, Compare>>;
  first: string; last: string; stopped: string | null; question: string | null; months: { to: string; t: Totals }[]; journeys: string[];
}
export interface Radar { cutoff: string; mature: string; reguas: Regua[]; total: Record<'todas' | 'ativas', Record<'30' | '90' | '180', Compare>>; unknown: number }

export const EMPTY_NOTE: RadarNote = { situacoes: [], vinculos: [], ritmos: [], leituras: {}, avisos: [] };
export const MATURITY = 30, WAVE_GAP = 6, STOP_RECENT = 120, NEW_DAYS = 60, HISTORY = 730;
const NAMES: Record<string, string> = { CRM: 'Topo de funil', Base_Proprietaria: 'Topo base própria', Negados: 'Repescagem', Aprovados_nao_convertidos: 'Upgrade', Recencia_de_Compra: 'Recência de compra', Leads_Parceiros: 'Leads de parceiros' };
const between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function reguaName(segment: string, journey: string): string {
  const j = journey.toUpperCase();
  if (segment === 'Abandonados') return j.includes('21D') ? 'Carrinho 21D' : j.includes('_SAB_') ? 'Carrinho sábado' : j.includes('_IT_') ? 'Carrinho instabilidade' : 'Carrinho diário';
  return NAMES[segment] || segment.replace(/_/g, ' ') || 'Sem segmento';
}
/** Número do toque dentro da régua. "?" quando o nome e a ordem não dizem. */
export function stepOf(name: string, order: string): string {
  const m = /disp(\d{1,2})(?!\d)/i.exec(name) || /_d(\d{1,2})(?!\d)/i.exec(name);
  if (m) return String(Number(m[1]));
  return /^\d+$/.test(order) && Number(order) > 0 && Number(order) < 60 ? order : '?';
}
export const matches = (pattern: string, key: string) => { const k = key.split('|'); return pattern.split('|').every((p, i) => p === '*' || p === k[i]); };

export const sum = (rows: DispatchRow[]): Totals => {
  let base = 0, cards = 0, cost = 0;
  for (const r of rows) { base += r.base; cards += r.cards; cost += r.cost; }
  return { base, cards, cost, conversion: base > 0 ? cards / base : null, cac: cards > 0 && cost > 0 ? cost / cards : null };
};
const pick = <T extends DispatchRow>(rows: T[], from: string, to: string) => rows.filter(r => r.day >= from && r.day <= to);
const cell = (r: Row) => `${r.channel}|${r.step}`;

/** Diferença de cartões = volume + mistura (canal e passo) + passos novos + conversão. Sempre soma certo. */
export function decompose(past: Row[], now: Row[]): Parts {
  const a = sum(past), b = sum(now), diff = Math.round(b.cards - a.cards);
  if (!a.base || !b.base) return { diff, volume: diff, mix: 0, fresh: 0, conversion: 0 };
  const c0 = a.cards / a.base; let mix = 0, fresh = 0;
  for (const k of new Set([...past, ...now].map(cell))) {
    const x = sum(past.filter(r => cell(r) === k)), y = sum(now.filter(r => cell(r) === k));
    if (!x.base) { fresh += y.cards - y.base * c0; mix += y.base * c0; } else mix += b.base * (y.base / b.base - x.base / a.base) * (x.cards / x.base);
  }
  const volume = Math.round((b.base - a.base) * c0), m = Math.round(mix) || 0, f = Math.round(fresh) || 0;
  return { diff, volume, mix: m, fresh: f, conversion: diff - volume - m - f };
}
function compare(rows: Row[], pastFrom: string, pastTo: string, from: string, to: string): Compare {
  const p = pick(rows, pastFrom, pastTo), n = pick(rows, from, to);
  return { from, to, pastFrom, pastTo, past: sum(p), now: sum(n), parts: decompose(p, n) };
}
const window = (rows: Row[], mature: string, n: number) => compare(rows, addDays(mature, 1 - 2 * n), addDays(mature, -n), addDays(mature, 1 - n), mature);

/** Onda = dias de envio separados por menos de 6 dias, sem olhar o nome da jornada. */
export function waves(rows: DispatchRow[]): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (const d of [...new Set(rows.filter(r => r.base > 0).map(r => r.day))].sort()) {
    const last = out[out.length - 1];
    if (last && between(last.to, d) < WAVE_GAP) last.to = d; else out.push({ from: d, to: d });
  }
  return out;
}
function rhythmOf(rows: Row[]): Rhythm {
  const days = [...new Set(rows.filter(r => r.base > 0).map(r => r.day))].sort();
  if (days.length < 3) return 'pontual';
  const last = days[days.length - 1], start = days[0] > addDays(last, -181) ? days[0] : addDays(last, -181), recent = days.filter(d => d >= start);
  const weeks = Math.floor(between(start, last) / 7) + 1, active = new Set(recent.map(d => Math.floor(between(start, d) / 7))).size;
  if (active / weeks >= 0.85 && recent.length / weeks >= 4) return 'continua';
  return waves(rows).length >= 3 ? 'ondas' : 'mista';
}
/** Contínua: 2 semanas abaixo de 20% do normal. Em ondas: silêncio maior que qualquer intervalo já visto. */
function stoppedSince(rows: Row[], rhythm: Rhythm, cutoff: string): string | null {
  if (rhythm === 'pontual') return null;
  if (rhythm === 'continua') {
    const w = Array.from({ length: 26 }, (_, i) => sum(pick(rows, addDays(cutoff, -7 * i - 6), addDays(cutoff, -7 * i))).base);
    for (let i = 15; i >= 0; i--) {
      const s = w.slice(i + 2, i + 10).sort((x, y) => x - y), normal = (s[3] + s[4]) / 2;
      if (normal >= 50 && Math.max(...w.slice(0, i + 2)) < 0.2 * normal) { let k = i + 1; while (k + 1 < w.length && w[k + 1] < 0.2 * normal) k++; return addDays(cutoff, -7 * k - 6); }
    }
    return null;
  }
  const o = waves(rows), gaps = o.slice(1).map((x, i) => between(o[i].to, x.from)), silence = o.length ? between(o[o.length - 1].to, cutoff) : 0;
  return gaps.length >= 3 && silence >= 21 && silence > Math.max(...gaps) ? o[o.length - 1].to : null;
}

export function buildRadar(input: DispatchRow[], note: RadarNote = EMPTY_NOTE): Radar | null {
  const link = new Map(note.vinculos.map(v => [v.jornada, v.chave])); let unknown = 0;
  const rows: Row[] = input.filter(r => !isOptOutResponse(r.name)).map(r => {
    const key = link.get(r.journey) || [r.bu || 'Sem BU', r.partner || 'N/A', reguaName(r.segment, r.journey)].join('|');
    if (key.includes('|N/A|') || key.startsWith('Sem BU') || key.endsWith('Sem segmento')) unknown++;
    return { ...r, key, step: stepOf(r.name, r.order) };
  });
  const cutoff = rows.reduce((m, r) => (r.day > m ? r.day : m), '');
  if (!cutoff) return null;
  const mature = addDays(cutoff, -MATURITY), groups = new Map<string, Row[]>();
  for (const r of rows) { const g = groups.get(r.key); if (g) g.push(r); else groups.set(r.key, [r]); }
  const reguas = [...groups].map(([key, list]): Regua => {
    const [bu, partner, name] = key.split('|'), rhythm = note.ritmos.find(x => matches(x.chave, key))?.ritmo || rhythmOf(list), situation = note.situacoes.find(s => matches(s.chave, key)) || null;
    const sent = list.filter(r => r.base > 0).map(r => r.day).sort(), first = sent[0] || '', last = sent[sent.length - 1] || '';
    const c: Regua['compare'] = { 30: window(list, mature, 30), 90: window(list, mature, 90), 180: window(list, mature, 180) };
    const done = waves(list).filter(w => w.to <= mature), a = done[done.length - 2], b = done[done.length - 1];
    if (rhythm === 'ondas' && a && b) c.onda = compare(list, a.from, a.to, b.from, b.to);
    const stopped = stoppedSince(list, rhythm, cutoff), known = situation !== null;
    const isNew = Boolean(first) && between(first, cutoff) <= NEW_DAYS, recentStop = stopped && between(stopped, cutoff) <= STOP_RECENT;
    return {
      key, name, segment: name.startsWith('Carrinho') ? 'Carrinho' : name, bu, partner, rhythm, situation, compare: c, first, last, stopped,
      question: known ? null : isNew ? 'nova' : recentStop ? 'parou' : null,
      months: Array.from({ length: 12 }, (_, i) => { const to = addDays(mature, -30 * (11 - i)); return { to, t: sum(pick(list, addDays(to, -29), to)) }; }),
      journeys: [...new Set(pick(list, addDays(mature, -89), cutoff).map(r => r.journey))].sort(),
    };
  });
  const paused = new Set(reguas.filter(r => r.situation && r.situation.situacao !== 'ativa').map(r => r.key)), active = rows.filter(r => !paused.has(r.key));
  const all = (z: Row[]) => ({ 30: window(z, mature, 30), 90: window(z, mature, 90), 180: window(z, mature, 180) });
  return { cutoff, mature, reguas, total: { todas: all(rows), ativas: all(active) }, unknown };
}

/** Passos (canal + número do toque) de uma régua no período escolhido. */
export function stepsOf(input: DispatchRow[], key: string, c: Compare, note: RadarNote): { channel: string; step: string; past: Totals; now: Totals }[] {
  const link = new Map(note.vinculos.map(v => [v.jornada, v.chave]));
  const rows = input.filter(r => !isOptOutResponse(r.name) && (link.get(r.journey) || [r.bu || 'Sem BU', r.partner || 'N/A', reguaName(r.segment, r.journey)].join('|')) === key).map(r => ({ ...r, key, step: stepOf(r.name, r.order) }));
  const p = pick(rows, c.pastFrom, c.pastTo), n = pick(rows, c.from, c.to);
  return [...new Set([...p, ...n].map(cell))].map(k => { const [channel, step] = k.split('|'); return { channel, step, past: sum(p.filter(r => cell(r) === k)), now: sum(n.filter(r => cell(r) === k)) }; })
    .filter(s => s.past.base || s.now.base).sort((x, y) => (Number(x.step) || 99) - (Number(y.step) || 99) || x.channel.localeCompare(y.channel));
}

/** Régua grande que inverte ou esconde o movimento do total. */
export function maskOf(radar: Radar, period: '30' | '90' | '180'): { regua: Regua; withIt: number; without: number } | null {
  const t = radar.total.ativas[period]; if (!t.past.cards) return null;
  const withIt = t.now.cards / t.past.cards - 1;
  return radar.reguas.filter(r => !r.situation || r.situation.situacao === 'ativa').flatMap(regua => {
    const c = regua.compare[period]!, rest = t.past.cards - c.past.cards; if (rest <= 0 || c.now.cards < 0.15 * t.now.cards) return [];
    const without = (t.now.cards - c.now.cards) / rest - 1; return Math.abs(without - withIt) >= 0.15 ? [{ regua, withIt, without }] : [];
  }).sort((a, b) => Math.abs(b.without - b.withIt) - Math.abs(a.without - a.withIt))[0] || null;
}

/** Lê o bloco de dados da nota. Nota ausente, quebrada ou com campo de tipo errado não derruba a tela. */
export function parseNote(markdown: string | null | undefined): RadarNote | null {
  const m = /```json radar\s*\n([\s\S]*?)\n```/.exec((markdown || '').replace(/\r\n/g, '\n')); if (!m) return null;
  try {
    const j = JSON.parse(m[1]) as Record<string, unknown>, obj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v), list = (v: unknown) => (Array.isArray(v) ? v.filter(obj) : []), str = (v: unknown) => (typeof v === 'string' ? v : undefined);
    if (!obj(j)) return null;
    return {
      lido_em: str(j.lido_em), dados_ate: str(j.dados_ate), avisos: Array.isArray(j.avisos) ? j.avisos.filter((x): x is string => typeof x === 'string') : [],
      situacoes: list(j.situacoes).filter(s => str(s.chave) && str(s.situacao)).map(s => ({ chave: str(s.chave)!, situacao: str(s.situacao)!, desde: str(s.desde), motivo: str(s.motivo) })),
      vinculos: list(j.vinculos).filter(s => str(s.jornada) && str(s.chave)).map(s => ({ jornada: str(s.jornada)!, chave: str(s.chave)! })),
      ritmos: list(j.ritmos).filter(s => str(s.chave) && ['continua', 'ondas', 'mista', 'pontual'].includes(String(s.ritmo))).map(s => ({ chave: str(s.chave)!, ritmo: s.ritmo as Rhythm })),
      leituras: obj(j.leituras) ? Object.fromEntries(Object.entries(j.leituras).filter((e): e is [string, string] => typeof e[1] === 'string')) : {},
    };
  } catch { return null; }
}
