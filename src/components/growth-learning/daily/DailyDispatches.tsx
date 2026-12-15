import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useUserRole } from '../../../context/UserRoleContext';
import { useBU } from '../../../contexts/BUContext';
import { useAppStore } from '../../../store/useAppStore';
import { CalendarModeSwitch, type CalendarMode } from './DailyCalendar';
import { MONTHS, brDate, monthEnd, monthGrid, monthStart } from './dailyModel';
import { DISPATCH_SCOPES, loadDailyDispatches, type DailyDispatch, type DispatchModeScope } from './dailyDispatchesService';
import './dailyDispatches.css';

const WEEK = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
const number = new Intl.NumberFormat('pt-BR');
const PAGE = 40;
const PREFS_KEY = 'gaas.visao-daily.disparos.filtros';
const EMPTY = { search: '', campaignId: '', channel: '', bu: '', mapping: '', group: '', partner: '', segment: '', offer: '', kind: '', status: '' };
type Filters = typeof EMPTY;
type Facet = Exclude<keyof Filters, 'search'>;
type Load = Awaited<ReturnType<typeof loadDailyDispatches>>;

export function sourceSum(rows: DailyDispatch[], key: 'base' | 'cards' | 'clicks') {
  let total = 0, observed = 0;
  for (const row of rows) {
    if (row[key] == null) continue;
    total += row[key];
    observed++;
  }
  return { value: observed ? total : null, partial: observed > 0 && observed < rows.length };
}

const metric = (value: number | null) => value == null ? 'Sem dado' : number.format(value);
const summary = (rows: DailyDispatch[], key: 'base' | 'cards' | 'clicks') => {
  const { value, partial } = sourceSum(rows, key);
  return metric(value) + (partial ? ' · parcial' : '');
};
const route = (row: DailyDispatch) => '?' + new URLSearchParams({
  view: 'operacao', section: 'structure', estrutura: 'map', journey: row.journey || row.activity,
}).toString();
const searchText = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function readFilters(): Filters {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    const filters = { ...EMPTY };
    for (const key of Object.keys(EMPTY) as (keyof Filters)[]) {
      if (typeof saved?.[key] === 'string') filters[key] = saved[key];
    }
    return filters;
  } catch {
    return { ...EMPTY };
  }
}

interface DispatchGroup {
  key: string;
  rows: DailyDispatch[];
}
export function groupDailyDispatches(rows: DailyDispatch[]): DispatchGroup[] {
  const groups = new Map<string, DispatchGroup>();
  for (const row of rows) {
    const key = JSON.stringify([row.day, row.scope, row.journey || row.activity || row.id, row.channel, row.campaignId]);
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { key, rows: [row] });
  }
  return [...groups.values()].sort((a, b) => {
    const first = a.rows[0], second = b.rows[0];
    return second.day.localeCompare(first.day) || first.journey.localeCompare(second.journey, 'pt-BR') || a.key.localeCompare(b.key);
  });
}

const MAIN_FACETS: [Facet, string][] = [['campaignId', 'Campanha'], ['channel', 'Canal'], ['bu', 'BU'], ['mapping', 'Mapeamento']];
const EXTRA_FACETS: [Facet, string][] = [['group', 'Grupo'], ['partner', 'Parceiro'], ['segment', 'Segmento'], ['offer', 'Oferta'], ['kind', 'Tipo de activity'], ['status', 'Status de origem']];
const ALL_FACETS = [...MAIN_FACETS, ...EXTRA_FACETS];

function facetValue(row: DailyDispatch, key: Facet) {
  return row[key] || (key === 'campaignId' ? '__without_campaign__' : '__missing__');
}

function DispatchDetails({ rows }: { rows: DailyDispatch[] }) {
  return <div className="dd-detail">
    <p><a href={route(rows[0])}>Abrir no Mapeamento SFMC</a></p>
    <table className="dd-detail-table">
      <thead><tr><th>Activity e origem</th><th>Contexto</th><th>Base acionável</th><th>Resultado na fonte</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td><strong>{row.activity || 'Activity sem nome'}</strong><small>{DISPATCH_SCOPES[row.scope].label} · {row.status || 'Sem status'}{row.time ? ' · ' + row.time : ''}</small>
          <small title={row.id}>ID {row.id}{row.updatedDay ? ' · Atualizado ' + brDate(row.updatedDay) : ''}</small></td>
        <td><span>{[row.bu, row.partner, row.segment, row.offer, row.vintage].filter(Boolean).join(' · ') || 'Sem dimensões registradas'}</span>
          <small>{row.kind}{row.group ? ' · ' + row.group : ''}</small></td>
        <td>{metric(row.base)}</td>
        <td>{row.scope === 'aquisicao'
          ? <><span>Cartões {metric(row.cards)}</span><small>Propostas {metric(row.proposals)} · Aprovados {metric(row.approved)}</small></>
          : <><span>Cliques {metric(row.clicks)}</span><small>Aberturas {metric(row.opened)}</small></>}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

interface Props {
  y: number;
  m: number;
  today: string;
  onMonth: (delta: number | 'today') => void;
  onMode: (mode: CalendarMode) => void;
}

export function DailyDispatches({ y, m, today, onMonth, onMode }: Props) {
  const { selectedBUs } = useBU();
  const { isBULocked, lockedBUs, loadingProfile } = useUserRole();
  const allowedBUsKey = isBULocked ? lockedBUs.join(',') : '';
  const frente = useAppStore(state => state.viewSettings.frente);
  const [scopeChoice, setScopeChoice] = useState<DispatchModeScope | 'global'>('global');
  const scope = scopeChoice === 'global' ? (frente === 'rentabilizacao' ? 'rentabilizacao' : 'aquisicao') : scopeChoice;
  const [filters, setFilters] = useState<Filters>(readFilters);
  const [selectedDay, setSelectedDay] = useState('');
  const [expanded, setExpanded] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [extra, setExtra] = useState(false);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: Load; error?: boolean }>();
  const start = monthStart(y, m);
  const end = monthEnd(y, m);
  const chosenDay = selectedDay >= start && selectedDay <= end ? selectedDay : '';
  const requestKey = start + '|' + allowedBUsKey;
  const data = !loadingProfile && result?.key === requestKey ? result.data : undefined;
  const error = !loadingProfile && result?.key === requestKey && result.error;
  const loading = !data && !error;

  useEffect(() => {
    if (loadingProfile || isBULocked && !allowedBUsKey) return;
    const controller = new AbortController();
    void loadDailyDispatches(start, end, controller.signal, allowedBUsKey ? allowedBUsKey.split(',') : [])
      .then(data => { if (!controller.signal.aborted) setResult({ key: requestKey, data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ key: requestKey, error: true }); });
    return () => controller.abort();
  }, [start, end, reload, loadingProfile, isBULocked, allowedBUsKey, requestKey]);
  useEffect(() => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(filters)); } catch { /* armazenamento de preferência */ }
  }, [filters]);

  const inScope = useMemo(() => (data?.rows ?? []).filter(row =>
    (scope === 'all' || row.scope === scope)
    && (isBULocked ? lockedBUs.some(bu => bu === row.bu) : selectedBUs.length === 4 || selectedBUs.some(bu => bu === row.bu))
  ), [data, scope, selectedBUs, isBULocked, lockedBUs]);
  const options = useMemo(() => {
    const map = new Map<Facet, Map<string, string>>(ALL_FACETS.map(([key]) => [key, new Map()]));
    for (const row of inScope) for (const [key] of ALL_FACETS) {
      const value = facetValue(row, key);
      map.get(key)?.set(value, key === 'campaignId' ? row.campaign || 'Sem campanha' : row[key] || 'Sem informação');
    }
    return map;
  }, [inScope]);
  const filtered = useMemo(() => {
    const term = searchText(filters.search.trim());
    return inScope.filter(row => (!term || searchText([row.journey, row.activity, row.campaign].join(' ')).includes(term))
      && ALL_FACETS.every(([key]) => !filters[key] || facetValue(row, key) === filters[key]));
  }, [filters, inScope]);
  const byDay = useMemo(() => {
    const days = new Map<string, DailyDispatch[]>();
    for (const row of filtered) {
      const day = days.get(row.day);
      if (day) day.push(row);
      else days.set(row.day, [row]);
    }
    return days;
  }, [filtered]);
  const table = useMemo(() => groupDailyDispatches(chosenDay ? byDay.get(chosenDay) ?? [] : filtered), [byDay, filtered, chosenDay]);
  const failures = data?.failed.filter(key => scope === 'all' || key === scope) ?? [];
  const scopeLabels = data?.coverage.filter(row => row.status === 'partial' &&
    (scope === 'all' || scope === row.scope) && row.period_start <= end && row.period_end >= start) ?? [];
  const updatedDay = inScope.reduce((latest, row) => row.updatedDay > latest ? row.updatedDay : latest, '');
  const hasFilters = Object.values(filters).some(Boolean);
  const move = (delta: number | 'today') => {
    setSelectedDay(delta === 'today' ? today : '');
    setShown(PAGE);
    setExpanded('');
    onMonth(delta);
  };
  const change = (key: keyof Filters, value: string) => {
    setFilters(current => ({ ...current, [key]: value }));
    setExpanded('');
    setShown(PAGE);
  };
  const chooseDay = (day: string) => {
    setSelectedDay(day);
    setExpanded('');
    setShown(PAGE);
  };
  const retry = () => {
    setResult(undefined);
    setReload(n => n + 1);
  };
  const facet = ([key, label]: [Facet, string]) => {
    const entries = [...(options.get(key) ?? [])].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
    if (filters[key] && !options.get(key)?.has(filters[key])) entries.unshift([filters[key], 'Filtro anterior · sem registros']);
    return <label key={key}>{label}
      <select aria-label={label} value={filters[key]} onChange={event => change(key, event.target.value)}>
        <option value="">Todos</option>
        {entries.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>;
  };
  let tableBody: ReactNode;
  if (loading) tableBody = <p className="dd-empty" role="status">Carregando disparos…</p>;
  else if (error || (failures.length === (scope === 'all' ? 2 : 1))) {
    tableBody = <div className="dd-empty" role="alert">A consulta de disparos falhou. <button onClick={retry}>Tentar de novo</button></div>;
  } else if (!table.length) tableBody = <p className="dd-empty">{hasFilters ? 'Nenhum registro com os filtros aplicados.' : 'Nenhum disparo disponível neste recorte.'}</p>;
  else tableBody = <>
    <table className="dd-table">
      <thead><tr><th>Dia</th><th>Campanha / Jornada</th><th>Canal</th><th>Base acionável</th><th>Resultado</th></tr></thead>
      {table.slice(0, shown).map(group => {
        const row = group.rows[0];
        const open = expanded === group.key;
        return <tbody key={group.key}>
          <tr>
            <td>{brDate(row.day)}</td>
            <td><button type="button" className="dd-row-button" aria-expanded={open} onClick={() => setExpanded(open ? '' : group.key)}>
              <strong>{row.campaign || (row.mapping === 'Grupo' ? row.group : 'A classificar')}</strong>
              <small title={row.journey || row.activity}>{row.journey || row.activity || 'Sem jornada ou activity'}</small>
              <small>{DISPATCH_SCOPES[row.scope].label} · {number.format(group.rows.length)} registros</small>
            </button></td>
            <td><button type="button" className="dd-channel" title={'Filtrar por ' + row.channel} onClick={() => change('channel', filters.channel === row.channel ? '' : row.channel)}>{row.channel}</button></td>
            <td>{summary(group.rows, 'base')}</td>
            <td><span>{summary(group.rows, row.scope === 'aquisicao' ? 'cards' : 'clicks')}</span>
              <small>{row.scope === 'aquisicao' ? 'Cartões gerados' : 'Cliques'}</small></td>
          </tr>
          {open && <tr className="dd-details-row"><td colSpan={5}><DispatchDetails rows={group.rows} /></td></tr>}
        </tbody>;
      })}
    </table>
    {table.length > shown && <button className="dd-more" onClick={() => setShown(n => n + PAGE)}>Ver mais · {number.format(table.length - shown)} grupos</button>}
  </>;

  return <div className="dd-root">
    <header className="dd-bar"><h2>Visão Daily</h2><span>Disparos do CRM</span></header>
    <div className="dd-layout">
      <section className="dd-panel dd-calendar" aria-label="Calendário de disparos">
        <header className="dd-panel-head">
          <CalendarDays size={20} aria-hidden />
          <button className="dd-icon" aria-label="Mês anterior" onClick={() => move(-1)}><ChevronLeft size={18} /></button>
          <h3>{MONTHS[m - 1]} {y}</h3>
          <button className="dd-icon" aria-label="Próximo mês" onClick={() => move(1)}><ChevronRight size={18} /></button>
          <button className="dd-plain" onClick={() => move('today')}>Hoje</button>
          <CalendarModeSwitch mode="dispatches" onMode={onMode} />
        </header>
        <div className="dd-month-summary" aria-live="polite">
          {loading ? 'Carregando mês…' : error || failures.length === (scope === 'all' ? 2 : 1) ? 'Fonte indisponível' :
            number.format(filtered.length) + ' registros · Base acionável ' + summary(filtered, 'base')}
          {updatedDay && <span> · Atualização dos registros {brDate(updatedDay)}</span>}
        </div>
        <div className="dd-week">{WEEK.map(value => <span key={value}>{value}</span>)}</div>
        <div className="dd-grid">
          {monthGrid(y, m).flat().map(day => {
            const inMonth = day >= start && day <= end;
            const rows = byDay.get(day) ?? [];
            const journeys = new Set(rows.map(row => JSON.stringify([row.scope, row.journey || row.activity || row.id]))).size;
            const byChannel = new Map<string, DailyDispatch[]>();
            for (const row of rows) {
              const group = byChannel.get(row.channel);
              if (group) group.push(row);
              else byChannel.set(row.channel, [row]);
            }
            const channels = [...byChannel.entries()].sort((a, b) => b[1].length - a[1].length)
              .map(([label, items]) => label + ' · ' + summary(items, 'base'));
            return <button key={day} className="dd-day" disabled={!inMonth} aria-current={day === today ? 'date' : undefined}
              aria-pressed={chosenDay === day} aria-label={brDate(day) + ' · ' + (loading ? 'carregando' : journeys + ' jornadas')} onClick={() => chooseDay(chosenDay === day ? '' : day)}>
              <span className="dd-date">{Number(day.slice(8))}</span>
              {inMonth && rows.length > 0 && <><strong>{number.format(journeys)} {journeys === 1 ? 'jornada' : 'jornadas'}</strong>
                <span>Base {summary(rows, 'base')}</span>
                {channels.slice(0, 2).map(label => <small key={label} title={label}>{label}</small>)}
                {channels.length > 2 && <small title={channels.slice(2).join(' / ')}>+{channels.length - 2} canais</small>}</>}
            </button>;
          })}
        </div>
      </section>
      <section className="dd-panel dd-results" aria-label="Tabela de disparos">
        <header className="dd-panel-head">
          <h3>Disparos do CRM</h3>
          <span aria-live="polite">{chosenDay ? brDate(chosenDay) : 'Mês inteiro'}</span>
          {chosenDay && <button className="dd-plain" onClick={() => chooseDay('')}>Voltar ao mês</button>}
        </header>
        <div className="dd-toolbar">
          <label className="dd-search"><Search size={16} aria-hidden /><input type="search" aria-label="Buscar campanha, jornada ou activity" placeholder="Buscar campanha, jornada ou activity" value={filters.search} onChange={event => change('search', event.target.value)} /></label>
          <label>Frente <select aria-label="Frente" value={scopeChoice} onChange={event => { setScopeChoice(event.target.value as typeof scopeChoice); setShown(PAGE); setExpanded(''); }}>
            <option value="global">{DISPATCH_SCOPES[frente === 'rentabilizacao' ? 'rentabilizacao' : 'aquisicao'].label} (global)</option>
            <option value="all">Todas</option><option value="aquisicao">Aquisição</option><option value="rentabilizacao">Rentabilização</option>
          </select></label>
        </div>
        <div className="dd-filters">
          {MAIN_FACETS.map(facet)}
          <button type="button" className="dd-plain" aria-expanded={extra} onClick={() => setExtra(!extra)}>Mais filtros{EXTRA_FACETS.some(([key]) => filters[key]) ? ' · ativos' : ''}</button>
          {hasFilters && <button type="button" className="dd-plain" onClick={() => { setFilters({ ...EMPTY }); setExpanded(''); setShown(PAGE); }}>Limpar filtros</button>}
        </div>
        {extra && <div className="dd-filters dd-extra">{EXTRA_FACETS.map(facet)}</div>}
        {data?.mappingIncomplete && <p className="dd-note">Mapeamento incompleto. Jornadas sem vínculo disponível aparecem em “A classificar”.</p>}
        {failures.length > 0 && failures.length < 2 && scope === 'all' && <p className="dd-note" role="alert">
          Fonte indisponível: {DISPATCH_SCOPES[failures[0]].label}. <button onClick={retry}>Tentar de novo</button></p>}
        {scopeLabels.length > 0 && <p className="dd-note">Cobertura histórica parcial em {scopeLabels.map(item => item.scope === 'aquisicao' ? 'Aquisição' : item.scope).join(', ')}.</p>}
        <p className="dd-count">{number.format(table.length)} grupos de jornada</p>
        <div className="dd-scroll">{tableBody}</div>
      </section>
    </div>
  </div>;
}
