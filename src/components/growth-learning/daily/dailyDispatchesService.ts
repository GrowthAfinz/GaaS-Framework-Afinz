import { supabase } from '../../../services/supabaseClient';
import { normalizeBU, normalizeFrameworkChannel } from '../../../utils/activitySqlMapper';
import { classify, compileRules, type ConsumoRule, type JourneyMapRow } from '../structure/consumoModel';
import { addDays } from './dailyModel';

export const DISPATCH_SCOPES = {
  aquisicao: { label: 'Aquisição', table: 'activities' },
  rentabilizacao: { label: 'Rentabilização', table: 'rentabilizacao_activities' },
} as const;
export type DispatchScope = keyof typeof DISPATCH_SCOPES;
export type DispatchModeScope = DispatchScope | 'all';
type MappingStatus = 'Campanha' | 'Grupo' | 'A classificar';

export interface DailyDispatch {
  id: string;
  day: string;
  scope: DispatchScope;
  journey: string;
  activity: string;
  channel: string;
  bu: string;
  partner: string;
  segment: string;
  offer: string;
  subgroup: string;
  promo: string;
  order: string;
  templateId: string | null | undefined;
  status: string;
  time: string;
  vintage: string;
  updatedDay: string;
  kind: string;
  campaignId: string;
  campaign: string;
  group: string;
  mapping: MappingStatus;
  base: number | null;
  cards: number | null;
  proposals: number | null;
  approved: number | null;
  opened: number | null;
  clicks: number | null;
}

interface MappingData {
  cards: { id: string; title: string; archived: boolean }[];
  rules: ConsumoRule[];
  links: JourneyMapRow[];
  incomplete: boolean;
}

type Raw = Record<string, unknown> & { id: string };

const COLUMNS = [
  'id', 'jornada', 'BU', 'Canal', 'status', 'updated_at', 'Parceiro', 'Segmento', 'Subgrupos', 'Oferta', 'Promocional', 'Safra', 'Abertura', 'Cliques', 'Propostas', 'Aprovados',
  '"Activity name / Taxonomia"', '"Data de Disparo"', '"Horário de Disparo"', '"Base Acionável"', '"Cartões Gerados"', '"Ordem de disparo"',
].join(',');
const calendarDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';

export function dispatchDay(value: unknown): string {
  const raw = text(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const date = new Date(raw);
  return Number.isFinite(date.valueOf()) ? calendarDate.format(date) : '';
}

function metric(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

async function readDispatches(scope: DispatchScope, start: string, end: string, signal: AbortSignal, allowedBUs: string[]): Promise<Raw[]> {
  // A margem cobre dados legados com hora em UTC. A data civil de São Paulo é aplicada abaixo.
  const after = addDays(start, -1);
  const before = addDays(end, 2);
  const rows: Raw[] = [];
  let cursor: string | undefined;
  let withTemplate = true;
  for (;;) {
    let query = supabase.from(DISPATCH_SCOPES[scope].table).select(withTemplate ? COLUMNS + ',template_id' : COLUMNS)
      .gte('Data de Disparo', after).lt('Data de Disparo', before).order('id').limit(500).abortSignal(signal);
    if (allowedBUs.length) query = query.in('BU', allowedBUs);
    if (cursor) query = query.gt('id', cursor);
    const { data, error } = await query.returns<Raw[]>();
    if (error) {
      if (!cursor && withTemplate && ['42703', 'PGRST204'].includes(error.code) && error.message.includes('template_id')) {
        withTemplate = false;
        continue;
      }
      throw error;
    }
    if (!data?.length) return rows;
    rows.push(...data);
    cursor = data[data.length - 1].id;
  }
}

async function readMapping(signal: AbortSignal): Promise<MappingData> {
  const [cards, rules, links] = await Promise.all([
    supabase.from('crm_structure_cards').select('id,title,archived').abortSignal(signal),
    supabase.from('sfmc_consumo_rules').select('id,priority,pattern,front,card_id,group_label').abortSignal(signal),
    supabase.from('sfmc_journey_map').select('journey,card_id,front,group_label').abortSignal(signal),
  ]);
  return {
    cards: cards.data ?? [], rules: rules.data ?? [], links: links.data ?? [],
    incomplete: Boolean(cards.error || rules.error || links.error),
  };
}

function dispatchResolver(mapping: MappingData) {
  const cards = new Map(mapping.cards.filter(card => !card.archived).map(card => [card.id, card.title]));
  const rules = compileRules(mapping.rules);
  const links = new Map(mapping.links.map(link => [link.journey, link]));
  return (row: Raw, scope: DispatchScope, day: string): DailyDispatch => {
    const journey = text(row.jornada);
    const activity = text(row['Activity name / Taxonomia']);
    const manual = links.get(journey || activity);
    const rule = manual ?? classify(journey, activity, rules);
    const candidate = rule?.card_id;
    const campaign = candidate ? cards.get(candidate) ?? '' : '';
    const group = rule?.group_label || (rule?.front ? 'Sem campanha · ' + rule.front : '');
    // O grupo genérico da regra de fallback é uma pendência.
    const classifiedGroup = Boolean(group && !candidate && (manual || rule?.front)
      && !/(a classificar|sem regra)/i.test(group));
    const name = activity.toLowerCase();
    return {
      id: row.id, day, scope, journey, activity, channel: normalizeFrameworkChannel(row.Canal) || 'Sem canal',
      bu: normalizeBU(row.BU), partner: text(row.Parceiro), segment: text(row.Segmento),
      offer: text(row.Oferta), subgroup: text(row.Subgrupos), promo: text(row.Promocional),
      order: row['Ordem de disparo'] == null ? '' : String(row['Ordem de disparo']).trim(),
      templateId: 'template_id' in row ? text(row.template_id) || null : undefined, status: text(row.status), time: text(row['Horário de Disparo']), vintage: text(row.Safra),
      updatedDay: dispatchDay(row.updated_at),
      kind: /opt.?out|resposta.*sem.interesse/.test(name) ? 'Resposta de opt-out' : 'Demais activities',
      campaignId: campaign && candidate ? candidate : '', campaign, group,
      mapping: campaign ? 'Campanha' : classifiedGroup ? 'Grupo' : 'A classificar',
      base: metric(row['Base Acionável']), cards: metric(row['Cartões Gerados']),
      proposals: metric(row.Propostas), approved: metric(row.Aprovados),
      opened: metric(row.Abertura), clicks: metric(row.Cliques),
    };
  };
}

export async function loadDailyDispatches(start: string, end: string, signal: AbortSignal, allowedBUs: string[] = []) {
  const scopes = Object.keys(DISPATCH_SCOPES) as DispatchScope[];
  const [sources, mapping, coverage] = await Promise.all([
    Promise.allSettled(scopes.map(scope => readDispatches(scope, start, end, signal, allowedBUs))),
    readMapping(signal),
    supabase.from('gaas_data_coverage').select('scope,status,period_start,period_end').abortSignal(signal),
  ]);
  const failed: DispatchScope[] = [];
  const resolve = dispatchResolver(mapping);
  const rows: DailyDispatch[] = [];
  sources.forEach((result, i) => {
    const scope = scopes[i];
    if (result.status === 'rejected') {
      failed.push(scope);
      return;
    }
    for (const raw of result.value) {
      const day = dispatchDay(raw['Data de Disparo']);
      if (day >= start && day <= end) rows.push(resolve(raw, scope, day));
    }
  });
  return { rows, failed, mappingIncomplete: mapping.incomplete, coverage: coverage.data ?? [] };
}
