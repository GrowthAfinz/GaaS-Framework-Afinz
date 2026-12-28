/** Leitura do radar: disparos de `activities` e a nota que a skill gaas-radar-reguas publica na Wiki. */
import { supabase } from '../../../services/supabaseClient';
import { addDays } from '../../../components/growth-learning/daily/dailyModel';
import { EMPTY_NOTE, HISTORY, parseNote, type DispatchRow, type RadarNote } from './reguaModel';

const PAGE = 1000, NOTE = '06-Performance/Radar-de-Reguas.md';
const COLUMNS = 'id,"Activity name / Taxonomia",jornada,"Canal","BU",parceiro_canonico,"Segmento","Ordem de disparo","Base Acionável","Cartões Gerados","Custo Total Campanha","Data de Disparo"';
const dayOf = (() => { const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }), seen = new Map<string, string>(); return (v: unknown) => { const k = String(v); let d = seen.get(k); if (!d) seen.set(k, d = f.format(new Date(k))); return d; }; })();

export async function loadDispatches(today: string): Promise<DispatchRow[]> {
  const since = `${addDays(today, -HISTORY)}T00:00:00-03:00`, until = `${addDays(today, 1)}T00:00:00-03:00`, num = (v: unknown) => Number(v) || 0, txt = (v: unknown) => (v == null ? '' : String(v).trim());
  const page = async (from: number) => {
    const r = await supabase.from('activities').select(COLUMNS, from ? undefined : { count: 'exact' }).not('Etapa de aquisição', 'is', null).gte('Data de Disparo', since).lt('Data de Disparo', until).order('id').range(from, from + PAGE - 1);
    if (r.error) throw r.error;
    return { rows: (r.data || []) as unknown as Record<string, unknown>[], count: r.count };
  };
  const first = await page(0), total = first.count ?? first.rows.length;
  const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(total / PAGE) - 1) }, (_, i) => page((i + 1) * PAGE)));
  const all = [first, ...rest].flatMap(p => p.rows);
  if (all.length < total) throw new Error('incomplete_dispatches');
  return all.map(r => ({
    day: dayOf(r['Data de Disparo']), name: txt(r['Activity name / Taxonomia']), journey: txt(r.jornada) || 'sem jornada', channel: txt(r['Canal']) || 'Sem canal', bu: txt(r['BU']), partner: txt(r.parceiro_canonico), segment: txt(r['Segmento']),
    order: txt(r['Ordem de disparo']), base: num(r['Base Acionável']), cards: num(r['Cartões Gerados']), cost: num(r['Custo Total Campanha']),
  }));
}
/** Sem a nota a tela continua funcionando, só sem as situações e a leitura da IA. */
export async function loadNote(): Promise<{ note: RadarNote; id: string | null; ok: boolean }> {
  try {
    const { data, error } = await supabase.from('gaas_vault_notes').select('id,content_markdown').eq('relative_path', NOTE).is('deleted_at', null).limit(1);
    if (error) throw error;
    const row = (data as { id: string; content_markdown: string }[] | null)?.[0], note = parseNote(row?.content_markdown);
    return { note: note || EMPTY_NOTE, id: row?.id || null, ok: Boolean(note) };
  } catch { return { note: EMPTY_NOTE, id: null, ok: false }; }
}
