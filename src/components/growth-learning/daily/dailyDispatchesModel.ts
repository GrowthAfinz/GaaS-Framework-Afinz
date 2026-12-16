import { useEffect, useMemo, useState } from 'react';
import { useUserRole } from '../../../context/UserRoleContext';
import { useBU } from '../../../contexts/BUContext';
import { useAppStore } from '../../../store/useAppStore';
import { dailyTopicColor, monthEnd, monthStart, weekRange } from './dailyModel';
import { loadDailyDispatches, type DailyDispatch, type DispatchModeScope } from './dailyDispatchesService';

const PREFS_KEY = 'gaas.visao-daily.disparos.filtros';
export const MAIN_DISPATCH_FILTERS = [
  ['campaignId', 'Campanha'], ['channel', 'Canal'], ['bu', 'BU'], ['mapping', 'Mapeamento'],
] as const;
export const MORE_DISPATCH_FILTERS = [
  ['partner', 'Parceiro'], ['segment', 'Segmento'], ['subgroup', 'Subgrupos'], ['promo', 'Promocional'], ['offer', 'Oferta'],
  ['order', 'Ordem do disparo'], ['template', 'Template ID'], ['group', 'Grupo'], ['kind', 'Tipo de activity'], ['status', 'Status de origem'],
] as const;
export const DISPATCH_FILTERS = [...MAIN_DISPATCH_FILTERS, ...MORE_DISPATCH_FILTERS];
export type DispatchFacet = typeof DISPATCH_FILTERS[number][0];
type Criteria = Partial<Record<DispatchFacet, string[]>>;
type Load = Awaited<ReturnType<typeof loadDailyDispatches>>;
type DispatchRange = 'all' | 'today' | 'week';
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export interface DispatchJourney { key: string; label: string; rows: DailyDispatch[] }
export interface DispatchCampaign {
  key: string;
  label: string;
  color: string;
  journeys: Map<string, DispatchJourney>;
  activityCount: number;
  optOutCount: number;
}
export interface DispatchDayGroup { day: string; campaigns: Map<string, DispatchCampaign>; rows: DailyDispatch[] }

export function groupDispatchDays(rows: DailyDispatch[]) {
  const days = new Map<string, DispatchDayGroup>();
  for (const row of rows) {
    let day = days.get(row.day);
    if (!day) {
      day = { day: row.day, campaigns: new Map(), rows: [] };
      days.set(row.day, day);
    }
    day.rows.push(row);
    const label = row.campaign || (row.mapping === 'Grupo' ? row.group : 'A classificar');
    const key = row.campaignId ? 'card:' + row.campaignId : row.mapping === 'Grupo' ? 'group:' + label : 'unmapped';
    let campaign = day.campaigns.get(key);
    if (!campaign) {
      campaign = {
        key, label, color: key.startsWith('card:') ? dailyTopicColor(row.campaignId) : '#64748b',
        journeys: new Map(), activityCount: 0, optOutCount: 0,
      };
      day.campaigns.set(key, campaign);
    }
    if (row.kind === 'Resposta de opt-out') campaign.optOutCount++;
    else campaign.activityCount++;
    const jkey = JSON.stringify([row.scope, row.journey || row.activity || row.id]);
    let journey = campaign.journeys.get(jkey);
    if (!journey) {
      journey = { key: jkey, label: row.journey || row.activity || 'Sem jornada ou activity', rows: [] };
      campaign.journeys.set(jkey, journey);
    }
    journey.rows.push(row);
  }
  return days;
}

export function sourceSum(rows: DailyDispatch[], key: 'base' | 'cards' | 'clicks') {
  let total = 0, observed = 0;
  for (const row of rows) {
    const value = row[key];
    if (value == null) continue;
    total += value;
    observed++;
  }
  return { value: observed ? total : null, partial: observed > 0 && observed < rows.length };
}

const TEMPLATE_STATES = {
  filled: 'Preenchido',
  empty: 'Não preenchido',
  unavailable: 'Campo indisponível na origem',
} as const;

export function dispatchFacet(row: DailyDispatch, key: DispatchFacet) {
  if (key === 'template') {
    const state = row.templateId === undefined ? 'unavailable' : row.templateId ? 'filled' : 'empty';
    return { key: state, label: TEMPLATE_STATES[state] };
  }
  if (key === 'campaignId') return { key: row.campaignId || '__without_campaign__', label: row.campaign || 'Sem campanha vinculada' };
  return { key: row[key] || '__missing__', label: row[key] || 'Sem informação' };
}

function readFilters(): { search: string; criteria: Criteria } {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    const criteria: Criteria = {};
    for (const [key] of DISPATCH_FILTERS) {
      const saved = prefs.criteria?.[key] ?? prefs[key];
      if (typeof saved === 'string' && saved) criteria[key] = [saved];
      else if (Array.isArray(saved)) criteria[key] = saved.filter(item => typeof item === 'string');
    }
    return { search: typeof prefs.search === 'string' ? prefs.search : '', criteria };
  } catch {
    return { search: '', criteria: {} };
  }
}

export function useDailyDispatches(enabled: boolean, y: number, m: number, today: string) {
  const { selectedBUs } = useBU();
  const { isBULocked, lockedBUs, loadingProfile } = useUserRole();
  const allowedBUsKey = isBULocked ? lockedBUs.join(',') : '';
  const frente = useAppStore(state => state.viewSettings.frente);
  const globalScope = frente === 'rentabilizacao' ? 'rentabilizacao' : 'aquisicao';
  const [scopeChoice, setScopeChoice] = useState<DispatchModeScope | 'global'>('global');
  const scope = scopeChoice === 'global' ? globalScope : scopeChoice;
  const [filters, setFilters] = useState(readFilters);
  const [range, setRange] = useState<DispatchRange>('all');
  const [focus, setFocus] = useState({ day: '', campaign: '' });
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: Load; error?: boolean }>();
  const start = monthStart(y, m);
  const end = monthEnd(y, m);
  const chosenDay = focus.day >= start && focus.day <= end ? focus.day : '';
  const requestKey = start + '|' + allowedBUsKey;
  const data = enabled && !loadingProfile && result?.key === requestKey ? result.data : undefined;
  const error = !loadingProfile && result?.key === requestKey && result.error;

  useEffect(() => {
    if (!enabled || loadingProfile || (isBULocked && !allowedBUsKey)) return;
    const controller = new AbortController();
    void loadDailyDispatches(start, end, controller.signal, allowedBUsKey ? allowedBUsKey.split(',') : [])
      .then(data => { if (!controller.signal.aborted) setResult({ key: requestKey, data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ key: requestKey, error: true }); });
    return () => controller.abort();
  }, [enabled, start, end, reload, loadingProfile, isBULocked, allowedBUsKey, requestKey]);
  useEffect(() => {
    if (!enabled) return;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(filters)); } catch { /* preferência local */ }
  }, [enabled, filters]);

  const inScope = useMemo(() => (data?.rows ?? []).filter(row => (scope === 'all' || row.scope === scope)
    && (isBULocked ? lockedBUs.some(bu => bu === row.bu) : selectedBUs.length === 4 || selectedBUs.some(bu => bu === row.bu))
  ), [data, scope, selectedBUs, isBULocked, lockedBUs]);
  const options = useMemo(() => {
    const map = new Map(DISPATCH_FILTERS.map(([key]) => [key, new Map<string, string>()] as const));
    // O filtro continua disponível mesmo que o recorte ainda não tenha nenhum vínculo.
    map.set('template', new Map(Object.entries(TEMPLATE_STATES)));
    for (const row of inScope) for (const [key] of DISPATCH_FILTERS) {
      const option = dispatchFacet(row, key);
      map.get(key)?.set(option.key, option.label);
    }
    return map;
  }, [inScope]);
  const filtered = useMemo(() => {
    const term = normalize(filters.search.trim());
    const [first, last] = weekRange(today);
    return inScope.filter(row =>
      (range === 'all' || (range === 'today' ? row.day === today : row.day >= first && row.day <= last))
      && (!term || normalize([row.journey, row.activity, row.campaign].join(' ')).includes(term))
      && DISPATCH_FILTERS.every(([key]) => !filters.criteria[key]?.length || filters.criteria[key]?.includes(dispatchFacet(row, key).key)));
  }, [filters, inScope, today, range]);
  const days = useMemo(() => groupDispatchDays(filtered), [filtered]);
  const failures = data?.failed.filter(key => scope === 'all' || key === scope) ?? [];
  const scopeLabels = data?.coverage.filter(row => row.status === 'partial' && (scope === 'all' || row.scope === scope)
    && row.period_start <= end && row.period_end >= start).map(row => row.scope) ?? [];

  return {
    start, scopeChoice, globalScope, setScopeChoice, range, filters, options, filtered, days, chosenDay,
    chosenCampaign: chosenDay ? focus.campaign : '', loading: !data && !error,
    error: Boolean(error) || failures.length === (scope === 'all' ? 2 : 1), failures, scopeLabels,
    mappingIncomplete: Boolean(data?.mappingIncomplete),
    updatedDay: inScope.reduce((latest, row) => row.updatedDay > latest ? row.updatedDay : latest, ''),
    setSearch: (search: string) => setFilters(prev => ({ ...prev, search })),
    setFacet: (key: DispatchFacet, values: string[]) => setFilters(prev => ({ ...prev, criteria: { ...prev.criteria, [key]: values } })),
    clearFilters: () => { setFilters({ search: '', criteria: {} }); setFocus({ day: '', campaign: '' }); },
    chooseDay: (day: string, campaign = '') => {
      setRange('all');
      setFocus(previous => previous.day === day && previous.campaign === campaign ? { day: '', campaign: '' } : { day, campaign });
    },
    changeRange: (next: DispatchRange) => { setRange(next); setFocus({ day: '', campaign: '' }); },
    moveMonth: (day = '') => { setRange('all'); setFocus({ day, campaign: '' }); },
    retry: () => { setResult(undefined); setReload(n => n + 1); },
  };
}
export type DailyDispatchState = ReturnType<typeof useDailyDispatches>;
