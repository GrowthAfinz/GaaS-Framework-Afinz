/**
 * Jornada que piorou: compara a última quinzena madura com as quatro anteriores da própria jornada.
 * Conta feita na tela, só com leitura de `activities`. Nenhuma causa é afirmada aqui.
 */
import { supabase } from '../../../services/supabaseClient';
import { addDays } from '../../../components/growth-learning/daily/dailyModel';
import { isOptOutResponse } from '../../../utils/activityLineType';

export interface DispatchRow { day: string; name: string; journey: string; channel: string; bu: string; segment: string; subgroup: string; offer: string; order: string; base: number; cards: number; cost: number }
export interface Totals { base: number; cards: number; cost: number }
export interface Point { from: string; to: string; conversion: number | null; cards: number | null; cac: number | null }
export interface ResultAlert {
  key: string; journey: string; channel: string; bu: string; from: string; to: string; cutoff: string; maturity: number;
  /** Médias por quinzena com disparo. */
  normal: { base: number; cards: number; conversion: number; cac: number | null };
  now: { base: number; cards: number; conversion: number; cac: number | null };
  points: Point[]; where: string[]; lost: number;
}
export const WINDOW = 14, PAST = 4;
export const LIMITS = { change: 0.25, minBase: 5000, minCards: 30, minExpected: 20, max: 3 };
export const maturityOf = (channel: string) => (/mail/i.test(channel) ? 30 : 15);

const sum = (rows: DispatchRow[]): Totals => rows.reduce((t, r) => ({ base: t.base + r.base, cards: t.cards + r.cards, cost: t.cost + r.cost }), { base: 0, cards: 0, cost: 0 });
const cacOf = (t: Totals) => (t.cards > 0 && t.cost > 0 ? t.cost / t.cards : null);
export const pct = (v: number) => (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: v < 0.01 ? 2 : 1, maximumFractionDigits: v < 0.01 ? 2 : 1 }) + '%';

const DIMS: [keyof DispatchRow, string][] = [['segment', 'Segmento'], ['subgroup', 'Subgrupo'], ['offer', 'Oferta'], ['order', 'Ordem']];
/** O recorte que mais explica a perda e o que não existia antes. Só entra com volume dos dois lados. */
function whereItFell(past: DispatchRow[], now: DispatchRow[], lost: number): string[] {
  const total = sum(now).base, found: { score: number; text: string }[] = [];
  for (const [dim, label] of DIMS) {
    const values = [...new Set(now.map(r => String(r[dim])).filter(Boolean))];
    if (values.length < 2) continue;
    for (const v of values) {
      const a = sum(past.filter(r => r[dim] === v)), b = sum(now.filter(r => r[dim] === v));
      if (b.base < 1000) continue;
      if (a.base === 0) { if (b.base >= total * 0.2) found.push({ score: b.base / total, text: `${label} ${v} é novo e converteu ${pct(b.cards / b.base)}` }); continue; }
      if (a.base < 1000 || !a.cards) continue;
      const gone = (a.cards / a.base) * b.base - b.cards;
      if (lost > 0 && gone >= lost * 0.4) found.push({ score: gone / lost, text: `${label} ${v}: ${pct(a.cards / a.base)} para ${pct(b.cards / b.base)}` });
    }
  }
  return found.sort((x, y) => y.score - x.score).slice(0, 2).map(f => f.text);
}

export function findResultAlerts(rows: DispatchRow[]): ResultAlert[] {
  const valid = rows.filter(r => r.journey && !isOptOutResponse(r.name));
  const cutoff = valid.reduce((m, r) => (r.day > m ? r.day : m), '');
  if (!cutoff) return [];
  const groups = new Map<string, DispatchRow[]>();
  for (const r of valid) { const k = [r.bu, r.journey, r.channel].join('|'); groups.set(k, [...(groups.get(k) || []), r]); }
  const out: ResultAlert[] = [];
  for (const [key, list] of groups) {
    const { journey, channel, bu } = list[0], maturity = maturityOf(channel), to = addDays(cutoff, -maturity);
    const slice = (i: number) => { const end = addDays(to, -WINDOW * i), from = addDays(end, 1 - WINDOW); return { from, to: end, rows: list.filter(r => r.day >= from && r.day <= end) }; };
    const slices = Array.from({ length: PAST + 1 }, (_, i) => slice(i)), nowRows = slices[0].rows, pastRows = slices.slice(1).flatMap(s => s.rows);
    const b = sum(nowRows), a = sum(pastRows);
    if (b.base < LIMITS.minBase || a.base < LIMITS.minBase || a.cards < LIMITS.minCards) continue;
    const t0 = a.cards / a.base, t1 = b.cards / b.base, c0 = cacOf(a), c1 = cacOf(b), expected = t0 * b.base;
    if (expected < LIMITS.minExpected) continue;
    if (!(t1 <= t0 * (1 - LIMITS.change) || (c0 != null && c1 != null && c1 >= c0 * (1 + LIMITS.change)))) continue;
    const n = slices.slice(1).filter(s => sum(s.rows).base > 0).length || 1, lost = expected - b.cards;
    out.push({
      key, journey, channel, bu, from: slices[0].from, to, cutoff, maturity, lost,
      normal: { base: a.base / n, cards: a.cards / n, conversion: t0, cac: c0 }, now: { base: b.base, cards: b.cards, conversion: t1, cac: c1 },
      points: [...slices].reverse().map(s => { const t = sum(s.rows); return { from: s.from, to: s.to, conversion: t.base >= 1000 ? t.cards / t.base : null, cards: t.base > 0 ? t.cards : null, cac: cacOf(t) }; }),
      where: whereItFell(pastRows, nowRows, lost),
    });
  }
  return out.sort((x, y) => y.lost - x.lost).slice(0, LIMITS.max);
}

export function resultTitle(r: ResultAlert): string {
  if (r.now.conversion <= r.normal.conversion * (1 - LIMITS.change)) return r.now.cards > r.normal.cards ? 'Conversão caiu, mas vieram mais cartões' : `Conversão caiu de ${pct(r.normal.conversion)} para ${pct(r.now.conversion)}`;
  return r.now.cards > r.normal.cards ? 'CAC subiu, mas vieram mais cartões' : 'CAC subiu e vieram menos cartões';
}

const PAGE = 1000;
/** 101 dias antes do último disparo: maturação do e-mail (30), a quinzena atual e as quatro anteriores. */
export async function loadDispatches(today: string): Promise<DispatchRow[]> {
  const until = `${addDays(today, 1)}T00:00:00-03:00`;
  const last = await supabase.from('activities').select('"Data de Disparo"').lt('Data de Disparo', until).order('Data de Disparo', { ascending: false }).limit(1);
  if (last.error) throw last.error;
  const day = (v: unknown) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(String(v)));
  const top = (last.data?.[0] as Record<string, string> | undefined)?.['Data de Disparo'];
  if (!top) return [];
  const since = `${addDays(day(top), -101)}T00:00:00-03:00`, num = (v: unknown) => Number(v) || 0, txt = (v: unknown) => (v == null ? '' : String(v).trim());
  const out: DispatchRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('activities')
      .select('id,"Activity name / Taxonomia",jornada,"Canal","BU","Segmento","Subgrupos","Oferta","Ordem de disparo","Base Acionável","Cartões Gerados","Custo Total Campanha","Data de Disparo"')
      .not('jornada', 'is', null).not('Etapa de aquisição', 'is', null).gte('Data de Disparo', since).lt('Data de Disparo', until).order('id').range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data || []) as Record<string, unknown>[];
    out.push(...rows.map(r => ({
      day: day(r['Data de Disparo']), name: txt(r['Activity name / Taxonomia']), journey: txt(r.jornada), channel: txt(r['Canal']), bu: txt(r['BU']), segment: txt(r['Segmento']), subgroup: txt(r['Subgrupos']), offer: txt(r['Oferta']),
      order: txt(r['Ordem de disparo']), base: num(r['Base Acionável']), cards: num(r['Cartões Gerados']), cost: num(r['Custo Total Campanha']),
    })));
    if (rows.length < PAGE) return out;
  }
}
