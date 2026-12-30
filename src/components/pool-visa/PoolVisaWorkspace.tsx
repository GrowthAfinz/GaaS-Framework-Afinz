import React, { useEffect, useMemo, useState } from 'react';
import type { VitrineSnapshot } from './vitrine/model';
import { PoolVisaVitrine } from './vitrine/PoolVisaVitrine';
import { ReportDailyModeControl, ReportKpiStrip, ReportWorkspaceHeader, type ReportView } from '../relatorio/ReportWorkspace';
import { ReportTimeSeriesChart } from '../relatorio/ReportTimeSeriesChart';
import { ReportDataTable } from '../relatorio/ReportDataTable';
import {
  aggregatePool, coverageLabel, dateRange, filterPoolRows, poolTotals,
  type PoolAggregate, type PoolDimensionKey, type PoolDispatchRow, type PoolFilters,
} from './poolVisaModel';
import {
  POOL_GROUP_LABELS, byDay, byMonth, knownGroupsAndCells, lpByPeriod, lpTotals, originsForChannels,
  type LpFilters, type LpTotals, type PoolCellKey, type PoolGroupKey,
} from './poolVisaLpModel';
import { POOL_FIELD_BY_KEY, formatPoolMetric, type PoolMetricField } from './poolVisaFields';
import { fetchPoolVisaDispatches, fetchPoolVisaLp, fetchPoolVisaVitrine, type PoolVisaLoad, type PoolVisaLpLoad } from './poolVisaService';
import { MetricCell, PartialBadge } from './PoolVisaExplorer';
import { BrandRankingCard, CellMatrixCard, DualTimeline, LpQualityCard, PartnerRankingCard, WhatsAppPiecesCard } from './PoolVisaLpPanels';
import { EfficiencyCard } from './PoolVisaEfficiency';
import {
  DIRECT_ATTRIBUTION_LABELS, LP_CHANNELS, costByPeriod, costRatio, crmCostSummary, cumulativeRatios, lpByChannel, lpDispatchMarks, reassignDirect, sumCost,
  type DirectAttribution, type LpChannel,
} from './poolVisaCostModel';

const VIEWS: ReportView[] = ['performance', 'daily', 'monthly', 'xlsx'];
const CHART_METRICS = ['sent', 'delivered', 'opens', 'clicks'] as const;
const fmtDate = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '—');
const fmtMonth = (ym: string) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' });
const nf = (n: number) => n.toLocaleString('pt-BR');

const metric = (key: string) => POOL_FIELD_BY_KEY.get(key) as PoolMetricField;

/** Camadas de dado e o que se sabe de cada uma. Texto de estado, sem número externo. */
const LAYERS = [
  { key: 'sfmc', title: 'Comunicação · SFMC', state: 'Integrado', tone: 'ok', text: 'Enviados, entregues, aberturas e cliques por disparo, via importação para rentabilizacao_activities. Sem célula, sem custo e sem template vinculado.' },
  { key: 'ga4', title: 'LP dinâmica · GA4', state: 'Integrado', tone: 'ok', text: 'Sessões e cliques em /black afinz, carregados do GA4 para pool_visa_lp_*. O GA4 não tem BU. Grupo e célula entraram no clique_oferta em 26/11 e dependem da troca dos links do Pool; antes disso aparecem como não definido. O WhatsApp chega quase todo como tráfego direto, e pelo desenho o e-mail leva direto às ofertas.' },
  { key: 'vitrine', title: 'Vitrine e safra', state: 'Fonte SFMC', tone: 'pending', text: 'O calendário lê posições e briefing de extrações datadas no Supabase. A população por célula fica nas extensões do SFMC.' },
  { key: 'negocio', title: 'Uso do cartão e compras', state: 'Sem fonte', tone: 'missing', text: 'Compra no estabelecimento ou na categoria da oferta depende da medição da IN e ainda não chegou ao GaaS. É a única fonte que mede ganho contra os controles. Clique não é compra.' },
] as const;

const maxDate = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
const minDate = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);

export const PoolVisaWorkspace: React.FC<{ poolSelector: React.ReactNode; period: { start: string | null; end: string | null }; onPeriodChange: (period: { start: string | null; end: string | null }) => void }> = ({ poolSelector, period, onPeriodChange }) => {
  const [view, setView] = useState<ReportView | 'vitrine'>(() => new URLSearchParams(window.location.search).get('aba') === 'vitrine' ? 'vitrine' : 'performance');
  const [load, setLoad] = useState<PoolVisaLoad | null>(null);
  const [lp, setLp] = useState<PoolVisaLpLoad | null>(null);
  const [error, setError] = useState('');
  const [lpError, setLpError] = useState('');
  const [busy, setBusy] = useState(true);
  const [filters, setFilters] = useState<PoolFilters>({ start: period.start, end: period.end, bu: 'all', channels: [], includeOptout: false });
  const [group, setGroup] = useState<PoolGroupKey | null>(null);
  const [cell, setCell] = useState<PoolCellKey | null>(null);
  const [chartMetric, setChartMetric] = useState<(typeof CHART_METRICS)[number]>('sent');
  const [split, setSplit] = useState<'channel' | 'bu'>('channel');
  const [accumulated, setAccumulated] = useState(false);
  const [directMode, setDirectMode] = useState<DirectAttribution>('none');
  const [hypOpen, setHypOpen] = useState(false);

  const [vitrine, setVitrine] = useState<VitrineSnapshot[]>([]);
  const [vitrineError, setVitrineError] = useState('');
  const refresh = () => {
    setVitrineError('');
    setBusy(true);
    setError('');
    setLpError('');
    Promise.allSettled([fetchPoolVisaDispatches(), fetchPoolVisaLp(), fetchPoolVisaVitrine()])
      .then(([sf, lpResult, vitrineResult]) => {
        let min: string | null = null;
        let max: string | null = null;
        if (sf.status === 'fulfilled') {
          setLoad(sf.value);
          const r = dateRange(sf.value.rows);
          min = r.min; max = r.max;
        } else setError(sf.reason instanceof Error ? sf.reason.message : String(sf.reason));
        if (lpResult.status === 'fulfilled') {
          setLp(lpResult.value);
          for (const d of [...lpResult.value.traffic.map((r) => r.date), ...lpResult.value.events.map((r) => r.date)]) { min = minDate(min, d); max = maxDate(max, d); }
        } else setLpError(lpResult.reason instanceof Error ? lpResult.reason.message : String(lpResult.reason));
        if (vitrineResult.status === 'fulfilled') setVitrine(vitrineResult.value);
        else setVitrineError(vitrineResult.reason instanceof Error ? vitrineResult.reason.message : String(vitrineResult.reason));
        setFilters((f) => ({ ...f, start: f.start ?? min, end: f.end ?? max }));
      })
      .finally(() => setBusy(false));
  };
  useEffect(refresh, []);

  const all = load?.rows ?? [];
  const rows = useMemo(() => filterPoolRows(all, filters), [all, filters]);
  const totals = useMemo(() => poolTotals(rows), [rows]);
  const channels = useMemo(() => [...new Set(all.map((r) => r.channel))].sort(), [all]);
  const fullRange = useMemo(() => {
    const r = dateRange(all);
    let { min, max } = r;
    for (const d of [...(lp?.traffic ?? []).map((x) => x.date), ...(lp?.events ?? []).map((x) => x.date)]) { min = minDate(min, d); max = maxDate(max, d); }
    return { min, max };
  }, [all, lp]);
  const lastUpdate = useMemo(() => all.reduce<string | null>((m, r) => (r.updatedAt && (!m || r.updatedAt > m) ? r.updatedAt : m), null), [all]);
  const optoutCount = useMemo(() => filterPoolRows(all, { ...filters, includeOptout: true }).filter((r) => r.kind === 'optout').length, [all, filters]);
  const buLabel = filters.bu === 'all' ? 'Afinz + Plurix' : filters.bu;

  const traffic = lp?.traffic ?? [];
  const events = lp?.events ?? [];
  const lpBlocked = filters.bu !== 'all';
  const lpFilters: LpFilters = useMemo(() => ({ start: filters.start, end: filters.end, origins: originsForChannels(filters.channels), group, cell }), [filters.start, filters.end, filters.channels, group, cell]);
  const lpTot = useMemo(() => lpTotals(traffic, events, lpFilters), [traffic, events, lpFilters]);
  const lpCostsAvailable = Boolean(lp?.coverage && filters.start && filters.end &&
    filters.start >= lp.coverage.start && filters.end <= lp.coverage.end && !lpBlocked && !group && !cell);
  const crmCost = useMemo(() => crmCostSummary(rows, traffic, events, lpFilters), [rows, traffic, events, lpFilters]);
  const marks = useMemo(() => lpDispatchMarks(rows), [rows]);
  const byChannel = useMemo(() => lpByChannel(traffic, events, lpFilters, directMode, marks), [traffic, events, lpFilters, directMode, marks]);
  const costChannels = useMemo(() => aggregatePool(rows.filter((r) => r.kind === 'disparo'), ['channel']), [rows]);
  const money = (value: number | null) => formatPoolMetric(value, 'currency');
  const hypActive = directMode !== 'none';
  const known = useMemo(() => knownGroupsAndCells(events), [events]);
  const lpReady = Boolean(lp);

  const kpi = (key: string, label: string) => {
    const f = metric(key);
    const c = f.coverage?.(totals);
    return { label, value: <span>{formatPoolMetric(f.value(totals), f.format)}<PartialBadge label={c ? coverageLabel(c) : null} /></span> };
  };
  const lpKpi = (label: string, value: number | null, title: string) => ({
    label,
    value: !lpReady ? <span className="text-sm text-slate-400">sem leitura</span>
      : lpBlocked ? <span className="text-sm text-slate-400" title="O GA4 não identifica BU">sem BU no GA4</span>
        : value === null ? <span className="text-sm text-slate-400" title="Visita não tem grupo nem célula">n/d com filtro</span>
          : <span title={title}>{nf(value)}</span>,
  });
  /** KPI de custo que depende da LP: indisponível fora da cobertura do GA4, sem BU ou com filtro de grupo e célula. */
  const execKpi = (label: string, value: number | null, title: string) => ({
    label,
    value: !lpReady ? <span className="text-sm text-slate-400">sem leitura</span>
      : lpBlocked ? <span className="text-sm text-slate-400" title="O GA4 não identifica BU">sem BU no GA4</span>
        : !lpCostsAvailable ? <span className="text-sm text-slate-400" title={`Disponível com o período dentro da cobertura do GA4${lp?.coverage ? ` (${fmtDate(lp.coverage.start)} a ${fmtDate(lp.coverage.end)})` : ''} e sem filtro de grupo e célula.`}>n/d no recorte</span>
          : <span title={title}>{money(value)}</span>,
  });

  const groupCellTitle = 'Vale só para os dados da LP (GA4). Fica disponível quando os links do Pool levarem grupo e célula até a LP.';

  return (
    <section className="space-y-6" aria-label="Relatórios do Pool Visa">
      <ReportWorkspaceHeader
        title="Relatórios | Pools de Oferta" titleAction={poolSelector}
        view={view === 'vitrine' ? null : view}
        extraView={<button type="button" aria-current={view === 'vitrine' ? 'page' : undefined} onClick={() => setView('vitrine')} className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${view === 'vitrine' ? 'bg-white text-slate-900 shadow-sm' : 'text-white/80 hover:bg-white/15 hover:text-white'}`}>Vitrine Pool</button>}
        onViewChange={setView}
        views={VIEWS}
        description={<>{buLabel} · Pool Shopping Afinz (PSA) · SFMC{lastUpdate ? ` atualizado em ${new Date(lastUpdate).toLocaleDateString('pt-BR')}` : ''}{lp?.lastRun ? ` · GA4 lido em ${new Date(lp.lastRun.createdAt).toLocaleDateString('pt-BR')}` : ''}</>}
        summaryStrip={
          <>
            <ReportKpiStrip items={[
              kpi('sent', 'Enviados'), kpi('delivered', 'Entregues'),
              { label: 'Custo de canal', value: <span title={crmCost.total.estimated ? `Inclui estimativa (tarifa × entregues) em ${crmCost.total.estimated} de ${crmCost.total.total} linhas` : 'Custo registrado na fonte'}>{money(crmCost.total.value)}</span> },
              execKpi('Custo CRM por acesso à LP', crmCost.costPerAccess, `Custo de SMS e WhatsApp (${money(crmCost.lpChannels.value)}) ÷ ${crmCost.lpSessions === null ? 'n/d' : nf(crmCost.lpSessions)} sessões na LP vindas de SMS, WhatsApp ou Direto. O e-mail fica fora: ele leva direto às ofertas.`),
              kpi('clicks', 'Cliques na comunicação'),
              lpKpi('LP · Sessões', lpTot.sessions, 'Soma diária de sessões em /black afinz (GA4), todas as origens'),
              lpKpi('LP · Cliques em ofertas', lpTot.offerClicks, 'Eventos clique_oferta: contagem de eventos, não de pessoas'),
              execKpi('Custo CRM por clique em oferta', crmCost.costPerOfferClick, `Custo total (${money(crmCost.total.value)}) ÷ (${nf(crmCost.commClicks)} cliques na comunicação + ${nf(crmCost.lpOfferClicks)} cliques em oferta na LP). Soma os dois caminhos até a oferta do parceiro; o clique do e-mail conta qualquer link da mensagem.`),
            ]} />
            {view !== 'vitrine' && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-x border-b border-slate-200 bg-white px-4 py-2">
                <label className="flex h-9 items-center gap-2 text-xs font-semibold text-slate-600">De
                  <input type="date" value={filters.start ?? ''} min={fullRange.min ?? undefined} max={filters.end ?? undefined} onChange={(e) => { setFilters({ ...filters, start: e.target.value || null }); onPeriodChange({ ...period, start: e.target.value || null }); }} className="h-8 rounded-lg border border-slate-200 px-2 text-xs" />
                </label>
                <label className="flex h-9 items-center gap-2 text-xs font-semibold text-slate-600">Até
                  <input type="date" value={filters.end ?? ''} min={filters.start ?? undefined} onChange={(e) => { setFilters({ ...filters, end: e.target.value || null }); onPeriodChange({ ...period, end: e.target.value || null }); }} className="h-8 rounded-lg border border-slate-200 px-2 text-xs" />
                </label>
                <div className="flex h-9 items-center rounded-xl border border-slate-200 bg-white p-1 shadow-sm" role="group" aria-label="BU">
                  {(['all', 'Afinz', 'Plurix'] as const).map((bu) => (
                    <button key={bu} type="button" aria-pressed={filters.bu === bu} onClick={() => setFilters({ ...filters, bu })} className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${filters.bu === bu ? 'bg-cyan-600 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50'}`}>
                      {bu === 'all' ? 'Afinz + Plurix' : bu}
                    </button>
                  ))}
                </div>
                <div className="flex h-9 flex-wrap items-center gap-1.5" role="group" aria-label="Canais">
                  <span className="text-xs font-semibold text-slate-600">Canal</span>
                  {channels.map((ch) => {
                    const on = filters.channels.includes(ch);
                    return (
                      <button key={ch} type="button" aria-pressed={on} onClick={() => setFilters({ ...filters, channels: on ? filters.channels.filter((c) => c !== ch) : [...filters.channels, ch] })} className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${on ? 'border-cyan-600 bg-cyan-50 text-cyan-800' : 'border-slate-200 text-slate-500 hover:border-slate-300'}`}>
                        {ch}
                      </button>
                    );
                  })}
                  {filters.channels.length > 0 && <button type="button" onClick={() => setFilters({ ...filters, channels: [] })} className="text-[11px] text-slate-400 underline">todos</button>}
                </div>
                <label className="flex h-9 items-center gap-2 text-xs font-semibold text-slate-600" title={groupCellTitle}>Grupo
                  <select aria-label="Grupo do Pool (LP)" value={group ?? ''} disabled={!known.groups.length} onChange={(e) => setGroup((e.target.value || null) as PoolGroupKey | null)} className="h-8 rounded-lg border border-slate-200 px-2 text-xs disabled:bg-slate-50 disabled:text-slate-400">
                    <option value="">Todos</option>
                    {known.groups.map((g) => <option key={g} value={g}>{POOL_GROUP_LABELS[g]}</option>)}
                  </select>
                </label>
                <label className="flex h-9 items-center gap-2 text-xs font-semibold text-slate-600" title={groupCellTitle}>Célula
                  <select aria-label="Célula do Pool (LP)" value={cell ?? ''} disabled={!known.cells.length} onChange={(e) => setCell((e.target.value || null) as PoolCellKey | null)} className="h-8 rounded-lg border border-slate-200 px-2 text-xs disabled:bg-slate-50 disabled:text-slate-400">
                    <option value="">Todas</option>
                    {known.cells.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="flex h-9 items-center gap-2 text-xs text-slate-600" title="Linhas com token optout no nome: respostas automáticas de opt-out do WhatsApp, não disparos do Pool.">
                  <input type="checkbox" checked={filters.includeOptout} onChange={(e) => setFilters({ ...filters, includeOptout: e.target.checked })} />
                  Incluir respostas de opt-out ({optoutCount})
                </label>
                {(filters.start !== fullRange.min || filters.end !== fullRange.max) && (
                  <button type="button" onClick={() => { setFilters({ ...filters, start: fullRange.min, end: fullRange.max }); onPeriodChange({ start: fullRange.min, end: fullRange.max }); }} className="text-xs font-semibold text-cyan-700 underline">Todo o histórico do Pool</button>
                )}
                {(group || cell) && <p className="basis-full text-[11px] text-slate-500">Filtro de grupo e célula aplicado só aos cliques da LP. A comunicação SFMC não tem célula e segue sem esse filtro.</p>}
              </div>
            )}
          </>
        }
      />

      {view === 'vitrine' ? <div className="space-y-3">
        {vitrineError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{vitrineError}</p>}
        {vitrine.length > 0
          ? <PoolVisaVitrine snapshots={vitrine} events={events} lpReady={lpReady} dispatches={all} />
          : !vitrineError && <p className="p-3 text-sm text-slate-600">{busy ? 'Carregando vitrines…' : 'Aguardando a primeira carga do briefing e das posições do SFMC.'}</p>}
        <button type="button" onClick={refresh} disabled={busy} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-cyan-800 disabled:opacity-50">Recarregar dados da vitrine</button>
      </div> : <>
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}{load ? ' Mostrando a última leitura carregada.' : ''}</div>}
      {lpError && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">Dados da LP (GA4) indisponíveis: {lpError}. A comunicação SFMC segue normal.</div>}
      {busy && !load && <p role="status" className="text-sm text-slate-500">Carregando os disparos do Pool…</p>}



      {load && !rows.length && view !== 'xlsx' && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {all.length
            ? <>Nenhum disparo do Pool entre {fmtDate(filters.start)} e {fmtDate(filters.end)} com esses filtros. O histórico vai de {fmtDate(fullRange.min)} a {fmtDate(fullRange.max)}.</>
            : <>Ainda não há disparos das jornadas do Pool Visa carregados em rentabilizacao_activities. Assim que a importação trouxer as jornadas, eles aparecem aqui.</>}
        </div>
      )}

      {load && view === 'performance' && (rows.length > 0 || traffic.length > 0) && (
        <div className="space-y-6">
          {filters.start && filters.end && <DualTimeline rows={rows} traffic={traffic} lpFilters={lpFilters} lpBlocked={lpBlocked || !lpReady} start={filters.start} end={filters.end}
            hypothesis={{ active: hypActive && lpCostsAvailable, label: DIRECT_ATTRIBUTION_LABELS[directMode], reassign: (day, o) => reassignDirect(day, o, directMode, marks) }}
            attribution={lpReady && !lpBlocked ? (
              <details open={hypOpen} onToggle={(e) => setHypOpen((e.target as HTMLDetailsElement).open)} className="group rounded-lg border border-slate-200 bg-slate-50 text-xs">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2">
                  <span className="font-bold text-slate-800">Hipótese de atribuição do Direto</span>
                  <span className={`font-semibold ${hypActive ? 'text-amber-700' : 'text-slate-500'}`}>{hypActive ? DIRECT_ATTRIBUTION_LABELS[directMode] : 'desligada'} <span className="inline-block transition-transform group-open:rotate-180">▾</span></span>
                </summary>
                <div className="space-y-2 border-t border-slate-200 px-3 py-2">
                  <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="Hipótese do Direto">
                    {(Object.keys(DIRECT_ATTRIBUTION_LABELS) as DirectAttribution[]).map((m) => (
                      <label key={m} className="flex items-center gap-1.5 font-semibold text-slate-700">
                        <input type="radio" name="pool-direct-mode" checked={directMode === m} onChange={() => setDirectMode(m)} /> {DIRECT_ATTRIBUTION_LABELS[m]}
                      </label>
                    ))}
                  </div>
                  <p className="text-slate-600">O Direto chega sem UTM. Com a hipótese ligada, ele aparece no gráfico com hachura no canal atribuído e entra no custo por canal abaixo. Os totais da LP e os KPIs do topo não mudam. "Canal CRM do último disparo" manda o Direto de cada dia para o SMS ou o WhatsApp disparado por último até aquele dia.</p>
                  {hypActive && !lpCostsAvailable && <p className="text-amber-700">Fora da cobertura do GA4 ou com filtro de grupo e célula: a hipótese não é aplicada.</p>}
                </div>
              </details>
            ) : undefined} />}
          {costChannels.length > 0 && <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-label="Custos por canal">
            <div className="px-5 pb-2 pt-4">
              <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Detalhe por canal{hypActive && lpCostsAvailable ? ' · com hipótese do Direto' : ''}</p>
              <h3 className="text-base font-bold text-slate-900">Custo e resposta por canal</h3>
              <p className="mt-0.5 text-xs text-slate-500">Custo registrado ou tarifa vigente × entregues. Acesso e clique na LP são do mesmo período, sem vínculo individual com o disparo.</p>
            </div>
            <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-xs">
              <thead className="bg-slate-50"><tr>{['Canal', 'Custo', 'Custo por mil entregues', 'Cliques na comunicação', 'Custo por clique na comunicação', 'Acessos à LP', 'Custo por acesso', 'Cliques em oferta na LP', 'Custo por clique em oferta'].map((label, i) => <th scope="col" className={`px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-slate-500 ${i ? 'text-right' : 'text-left'}`} key={label}>{label}</th>)}</tr></thead>
              <tbody>{costChannels.map((cost) => {
                const channel = cost.dims.channel;
                const isLp = (LP_CHANNELS as readonly string[]).includes(channel);
                const c = sumCost(rows.filter((r) => r.kind === 'disparo' && r.channel === channel));
                const lpm = isLp && lpCostsAvailable ? byChannel[channel as LpChannel] : null;
                const sessions = lpm ? lpm.sessions + (hypActive ? lpm.hypSessions : 0) : null;
                const offerClicks = lpm ? lpm.offerClicks + (hypActive ? lpm.hypOfferClicks : 0) : null;
                const usesHyp = Boolean(hypActive && lpm && (lpm.hypSessions || lpm.hypOfferClicks));
                const vol = (n: number | null) => (n === null ? '—' : <>{nf(Math.round(n))}{usesHyp && <small className="ml-1 text-amber-700">hipótese</small>}</>);
                return <tr key={cost.key} className="border-t border-slate-100">
                  <th scope="row" className="px-3 py-2 text-left font-bold text-slate-900">{channel}</th>
                  <td className="px-3 py-2 text-right">{money(c.value)}{c.estimated > 0 && <small className="block text-slate-500">{c.estimated === c.known ? 'estimado' : 'inclui estimativa'}</small>}</td>
                  <td className="px-3 py-2 text-right">{money(cost.costPerThousand)}</td>
                  <td className="px-3 py-2 text-right">{cost.clicks.value === null ? <span className="text-slate-400">não informa</span> : nf(cost.clicks.value)}</td>
                  <td className="px-3 py-2 text-right">{money(cost.messageCpc)}</td>
                  <td className="px-3 py-2 text-right">{isLp ? vol(sessions) : <span className="text-slate-400">não passa pela LP</span>}</td>
                  <td className="px-3 py-2 text-right font-bold">{isLp ? money(costRatio(c, sessions)) : '—'}</td>
                  <td className="px-3 py-2 text-right">{isLp ? vol(offerClicks) : '—'}</td>
                  <td className="px-3 py-2 text-right font-bold">{isLp ? money(costRatio(c, offerClicks)) : '—'}</td>
                </tr>;
              })}</tbody>
            </table></div>
            <p className="px-5 py-3 text-[11px] text-slate-500">{hypActive && lpCostsAvailable ? 'Acessos e cliques incluem o Direto atribuído pela hipótese.' : 'Sem hipótese, SMS e WhatsApp contam só o tráfego com UTM. O WhatsApp chega quase todo como Direto, então o custo dele por acesso fica inflado.'} SMS e WhatsApp não informam clique na comunicação.</p>
          </section>}
          {rows.length > 0 && <EfficiencyCard snapshots={vitrine} rows={rows} events={events} lpFilters={lpFilters} lpBlocked={lpBlocked} lpReady={lpReady} />}
          {lpReady && (
            <div className="grid gap-6 lg:grid-cols-2">
              <BrandRankingCard events={events} lpFilters={lpFilters} lpBlocked={lpBlocked} />
              <PartnerRankingCard events={events} lpFilters={lpFilters} lpBlocked={lpBlocked} />
            </div>
          )}
          <WhatsAppPiecesCard rows={rows} />
          {lpReady && <CellMatrixCard events={events} lpFilters={lpFilters} lpBlocked={lpBlocked} />}
          {lpReady && !lpBlocked && <LpQualityCard traffic={traffic} events={events} lpFilters={lpFilters} lastRun={lp?.lastRun ?? null} />}
          {rows.length > 0 && <Overview rows={rows} />}
        </div>
      )}
      {load && rows.length > 0 && (view === 'daily' || view === 'monthly') && (
        <TimeView
          rows={rows}
          lp={lpReady ? { traffic, events, filters: lpFilters, blocked: lpBlocked, coverage: lp?.coverage ?? null } : null}
          grain={view === 'daily' ? 'date' : 'month'}
          chartMetric={chartMetric}
          onChartMetric={setChartMetric}
          split={split}
          onSplit={setSplit}
          accumulated={accumulated}
          onAccumulated={setAccumulated}
        />
      )}
      {view === 'xlsx' && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-8 py-16 text-center">
          <p className="text-3xl" aria-hidden="true">🚧</p>
          <p className="mt-3 text-sm font-semibold text-slate-700">Ainda faremos algo aqui...</p>
        </div>
      )}

      {view === 'performance' && <CoveragePanel load={load} />}
      </>}
    </section>
  );
};

const aggCols = (keys: string[]) => keys.map((k) => {
  const f = metric(k);
  return { key: k, label: f.label, render: (r: PoolAggregate) => <MetricCell field={f} row={r} />, csv: (r: PoolAggregate) => f.value(r) };
});

const Overview: React.FC<{ rows: PoolDispatchRow[] }> = ({ rows }) => {
  const mix = useMemo(() => aggregatePool(rows, ['bu', 'channel']).sort((a, b) => a.dims.bu.localeCompare(b.dims.bu) || a.dims.channel.localeCompare(b.dims.channel)), [rows]);
  return (
    <ReportDataTable
      title="Mix por BU e canal"
      kicker="Overview · comunicação SFMC"
      rows={mix}
      rowKey={(r) => r.key}
      firstLabel="BU · Canal"
      firstValue={(r) => `${r.dims.bu} · ${r.dims.channel}`}
      columns={aggCols(['dispatches', 'sent', 'delivered', 'deliveryRate', 'opens', 'openRate', 'clicks', 'ctrDelivered', 'ctor', 'channelCost', 'messageCpc', 'costPerThousand'])}
      minWidth={1000}
    />
  );
};

/** Disparos por dia, BU, canal e toque. Só aparece no Diário. */
const DispatchByTouchTable: React.FC<{ rows: PoolDispatchRow[] }> = ({ rows }) => {
  const timeline = useMemo(() => aggregatePool(rows, ['date', 'bu', 'channel', 'touch', 'kind']).sort((a, b) => a.dims.date.localeCompare(b.dims.date) || a.dims.bu.localeCompare(b.dims.bu)), [rows]);
  const cols = aggCols;
  return (
      <ReportDataTable
        title="Disparos por dia e toque"
        kicker="Diário · comunicação SFMC"
        rows={timeline}
        rowKey={(r) => r.key}
        firstLabel="Data"
        firstValue={(r) => fmtDate(r.dims.date)}
        columns={[
          { key: 'bu', label: 'BU', render: (r) => r.dims.bu, csv: (r) => r.dims.bu },
          { key: 'channel', label: 'Canal', render: (r) => r.dims.channel, csv: (r) => r.dims.channel },
          { key: 'touch', label: 'Toque', render: (r) => r.dims.touch, csv: (r) => r.dims.touch },
          { key: 'kind', label: 'Tipo', render: (r) => r.dims.kind, csv: (r) => r.dims.kind },
          { key: 'pieces', label: 'Peças', render: (r) => r.dispatches, csv: (r) => r.dispatches },
          ...cols(['sent', 'delivered', 'deliveryRate', 'opens', 'clicks', 'channelCost', 'messageCpc']),
        ]}
        csvName="pool-visa-linha-do-tempo.csv"
        minWidth={1000}
      />
  );
};

interface PeriodRow { key: string; sf: PoolAggregate | null; lp: LpTotals | null }

const TimeView: React.FC<{
  rows: PoolDispatchRow[];
  lp: { traffic: PoolVisaLpLoad['traffic']; events: PoolVisaLpLoad['events']; filters: LpFilters; blocked: boolean; coverage: PoolVisaLpLoad['coverage'] } | null;
  grain: 'date' | 'month';
  chartMetric: (typeof CHART_METRICS)[number];
  onChartMetric: (m: (typeof CHART_METRICS)[number]) => void;
  split: 'channel' | 'bu';
  onSplit: (s: 'channel' | 'bu') => void;
  accumulated: boolean;
  onAccumulated: (v: boolean) => void;
}> = ({ rows, lp, grain, chartMetric, onChartMetric, split, onSplit, accumulated, onAccumulated }) => {
  const field = metric(chartMetric);
  const periodRows = useMemo<PeriodRow[]>(() => {
    const sf = new Map(aggregatePool(rows, [grain]).map((a) => [a.dims[grain], a]));
    const lpMap = lp && !lp.blocked ? lpByPeriod(lp.traffic, lp.events, lp.filters, grain === 'date' ? byDay : byMonth) : new Map<string, LpTotals>();
    return [...new Set([...sf.keys(), ...lpMap.keys()])].sort().map((k) => ({ key: k, sf: sf.get(k) ?? null, lp: lpMap.get(k) ?? null }));
  }, [rows, lp, grain]);
  const chart = useMemo(() => {
    const cells = aggregatePool(rows, [grain, split] as PoolDimensionKey[]);
    const series = [...new Set(cells.map((c) => c.dims[split]))].sort();
    const periods = [...new Set(cells.map((c) => c.dims[grain]))].sort();
    const running: Record<string, number | null> = {};
    const data = periods.map((p) => {
      const point: Record<string, string | number | null> = { label: grain === 'date' ? fmtDate(p).slice(0, 5) : fmtMonth(p) };
      for (const s of series) {
        const c = cells.find((x) => x.dims[grain] === p && x.dims[split] === s);
        const v = c ? field.value(c) : null;
        if (accumulated) {
          if (v !== null) running[s] = (running[s] ?? 0) + v;
          point[s] = running[s] ?? null;
        } else point[s] = v;
      }
      return point;
    });
    return { data, series };
  }, [rows, grain, split, field, accumulated]);
  const singleMonth = grain === 'month' && periodRows.length === 1;
  // Custo acumulado até cada período: o acesso e o clique na LP chegam dias depois do disparo.
  const costCum = useMemo(() => {
    const keyOf = grain === 'date' ? byDay : byMonth;
    const empty = { start: null, end: null, origins: null, group: null, cell: null };
    const periods = costByPeriod(rows, lp?.traffic ?? [], lp?.events ?? [], lp?.filters ?? empty, keyOf);
    for (const r of periodRows) if (!periods.has(r.key)) periods.set(r.key, { key: r.key, total: { value: null, known: 0, total: 0, estimated: 0 }, lpChannels: { value: null, known: 0, total: 0, estimated: 0 }, commCost: { value: null, known: 0, total: 0, estimated: 0 }, commClicks: 0, lpSessions: 0, lpOfferClicks: 0 });
    return cumulativeRatios([...periods.values()]);
  }, [rows, lp, grain, periodRows]);
  const sfCols = ['sent', 'delivered', 'deliveryRate', 'opens', 'openRate', 'clicks', 'ctrDelivered', 'channelCost'].map((k) => {
    const f = metric(k);
    return {
      key: k, label: f.label,
      render: (r: PeriodRow) => (r.sf ? <MetricCell field={f} row={r.sf} /> : k === 'sent' ? <span className="text-slate-400">sem disparo</span> : null),
      csv: (r: PeriodRow) => (r.sf ? f.value(r.sf) : null),
    };
  });
  const covered = (key: string) => {
    const c = lp?.coverage;
    if (!c) return false;
    return grain === 'date' ? key >= c.start && key <= c.end : key >= c.start.slice(0, 7) && key <= c.end.slice(0, 7);
  };
  // Período fora das cargas do GA4 é desconhecido (n/d), não zero.
  const lpVal = (r: PeriodRow, k: keyof LpTotals) => (lp?.blocked || !lp ? null : r.lp ? r.lp[k] : covered(r.key) ? 0 : null);
  const lpCostOk = (key: string) => Boolean(lp && !lp.blocked && !lp.filters.group && !lp.filters.cell && lp.coverage && key >= (grain === 'date' ? lp.coverage.start : lp.coverage.start.slice(0, 7)));
  const costCol = (k: 'cost' | 'costPerCommClick' | 'costPerAccess' | 'costPerLpOfferClick' | 'costPerOfferClick', label: string, needsLp: boolean) => ({
    key: `cum_${k}`, label,
    render: (r: PeriodRow) => {
      const v = costCum.get(r.key)?.[k] ?? null;
      if (needsLp && !lpCostOk(r.key)) return <span className="text-slate-400">{lp?.blocked ? 'sem BU' : 'n/d'}</span>;
      return v === null ? <span className="text-slate-400">—</span> : <span className="font-semibold text-slate-800">{formatPoolMetric(v, 'currency')}</span>;
    },
    csv: (r: PeriodRow) => (needsLp && !lpCostOk(r.key) ? null : costCum.get(r.key)?.[k] ?? null),
  });
  const lpCol = (k: keyof LpTotals, label: string) => ({
    key: `lp_${k}`, label,
    render: (r: PeriodRow) => {
      const v = lpVal(r, k);
      return v === null ? <span className="text-slate-400">{lp?.blocked ? 'sem BU' : 'n/d'}</span> : <span className="text-violet-800">{nf(v)}</span>;
    },
    csv: (r: PeriodRow) => lpVal(r, k),
  });

  return (
    <div className="space-y-6">
      <ReportTimeSeriesChart
        title={grain === 'date' ? 'Evolução por dia de disparo' : 'Evolução por mês'}
        kicker={grain === 'date' ? 'Diário · comunicação SFMC' : 'Mensal · comunicação SFMC'}
        description={
          <>
            Só aparecem dias com disparo registrado. Barra ausente = canal sem disparo naquele dia ou métrica não informada pela fonte (o SMS não informa abertura nem clique; o WhatsApp não informa clique).
            {singleMonth && ' Há um único mês com dados do Pool no recorte, então ainda não existe comparação mês a mês.'}
          </>
        }
        data={chart.data}
        xKey="label"
        series={chart.series}
        formatValue={(v) => v.toLocaleString('pt-BR')}
        labelPrefix={grain === 'date' ? 'Dia' : 'Mês'}
        controls={
          <>
            <select aria-label="Métrica do gráfico" value={chartMetric} onChange={(e) => onChartMetric(e.target.value as (typeof CHART_METRICS)[number])} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm">
              {CHART_METRICS.map((k) => <option key={k} value={k}>{metric(k).label}</option>)}
            </select>
            <div className="flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
              {(['channel', 'bu'] as const).map((s) => (
                <button key={s} type="button" aria-pressed={split === s} onClick={() => onSplit(s)} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${split === s ? 'bg-cyan-600 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50'}`}>
                  {s === 'channel' ? 'Por canal' : 'Por BU'}
                </button>
              ))}
            </div>
            <ReportDailyModeControl accumulated={accumulated} onChange={onAccumulated} />
          </>
        }
      />
      <ReportDataTable
        title={grain === 'date' ? 'Resultados por dia' : 'Resultados por mês'}
        kicker="Comunicação SFMC, LP GA4 e custo do CRM acumulado até o período"
        rows={periodRows}
        rowKey={(r) => r.key}
        firstLabel={grain === 'date' ? 'Dia' : 'Mês'}
        firstValue={(r) => (grain === 'date' ? fmtDate(r.key) : fmtMonth(r.key))}
        columns={[
          ...sfCols,
          lpCol('sessions', 'LP · Sessões'),
          lpCol('offerClicks', 'LP · Cliques em ofertas'),
          lpCol('visaClicks', 'LP · Cliques site Visa'),
          costCol('cost', 'Custo CRM acumulado', false),
          costCol('costPerCommClick', 'Custo por clique na comunicação (acum.)', false),
          costCol('costPerAccess', 'Custo por acesso à LP (acum.)', true),
          costCol('costPerLpOfferClick', 'Custo por clique em oferta na LP (acum.)', true),
          costCol('costPerOfferClick', 'Custo CRM por clique em oferta (acum.)', true),
        ]}
        csvName={grain === 'date' ? 'pool-visa-diario.csv' : 'pool-visa-mensal.csv'}
        minWidth={1900}
      />
      <p className="-mt-4 text-[11px] text-slate-500">Custos por acesso e por clique são acumulados até o dia (ou mês), porque o acesso à LP chega dias depois do disparo. Acesso à LP conta SMS, WhatsApp e Direto, contra o custo de SMS e WhatsApp; clique em oferta do CRM soma o clique na comunicação e o clique em oferta na LP, contra o custo total.</p>
      {grain === 'date' && <DispatchByTouchTable rows={rows} />}
    </div>
  );
};

const CoveragePanel: React.FC<{ load: PoolVisaLoad | null }> = ({ load }) => (
  <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Fontes e cobertura">
    <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Fontes e cobertura</p>
    <h3 className="text-base font-bold text-slate-900">O que esta página mede e o que ainda não mede</h3>
    <p className="mt-1 text-xs text-slate-500">
      Cada camada tem fonte e grão próprios. Esta página não calcula taxa entre camadas (por exemplo, sessões na LP ÷ enviados), porque não existe chave comum nem janela definida.
      {load && ` Leitura feita em ${new Date(load.fetchedAt).toLocaleString('pt-BR')}.`}
      {load && load.discarded > 0 && ` ${load.discarded} linha(s) da fonte ignorada(s) por data inválida.`}
    </p>
    <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {LAYERS.map((l) => (
        <div key={l.key} className="rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-slate-800">{l.title}</p>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${l.tone === 'ok' ? 'bg-emerald-50 text-emerald-700' : l.tone === 'pending' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>{l.state}</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">{l.text}</p>
        </div>
      ))}
    </div>
  </section>
);
