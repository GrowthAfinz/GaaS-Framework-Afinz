import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ReportColumnEditor, sanitizeSelection, type ReportFieldDef } from '../relatorio/ReportColumnEditor';
import { ReportKpiStrip, ReportWorkspaceHeader, type ReportView } from '../relatorio/ReportWorkspace';
import { SfmcTimeline } from './PoolVisaLpPanels';
import type { PoolPeriod } from './OfferPoolsWorkspace';
import { CAMPAIGNS, NETWORKS, PLURIX_CHANNELS, fetchPlurixPool, sumCounts, type Counts, type PlurixRow } from './poolPlurixModel';

type Filters = { network: string; campaign: string; channel: string };
type Detail = Counts & { key: string; network: string; channel: string };
const COLUMN_KEY = 'gaas.offer-pools.plurix.columns';
const DEFAULT_COLUMNS = ['network', 'channel', 'sent', 'delivered', 'reads'];
const VIEWS: ReportView[] = ['performance', 'daily', 'monthly', 'xlsx'];
const format = (value: number | null) => value?.toLocaleString('pt-BR') ?? '—';
const rate = (n: number | null, d: number | null) => n !== null && d ? (n / d).toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 }) : '—';
const field = (key: string, label: string, definition: string, kind: ReportFieldDef['kind'] = 'metric', derived = false): ReportFieldDef => ({
  key, label, definition, kind, category: kind === 'dimension' ? 'Identificação' : 'Comunicação',
  layer: 'common', source: key === 'entries' ? 'Journey Builder' : 'SFMC', grain: 'Rede e canal',
  availability: { state: derived ? 'derived' : 'available' },
});
const FIELDS = [
  field('network', 'Rede', 'Rede identificada na jornada.', 'dimension'),
  field('channel', 'Canal', 'Canal de comunicação.', 'dimension'),
  field('sent', 'Enviados', 'Envios registrados pelo SFMC.'),
  field('delivered', 'Entregues', 'Entregas registradas pelo SFMC.'),
  field('reads', 'Leituras de WhatsApp', 'Leituras registradas pelo WhatsApp.'),
  field('deliveryRate', 'Taxa de entrega', 'Entregues dividido por enviados.', 'metric', true),
  field('readRate', 'Taxa de leitura de WhatsApp', 'Leituras dividido por entregues no WhatsApp.', 'metric', true),
  field('opens', 'Aberturas de e-mail', 'Aberturas únicas por disparo de e-mail.'),
  field('clicks', 'Cliques de e-mail', 'Cliques únicos por disparo de e-mail.'),
  field('entries', 'Entradas no SFMC', 'Entradas registradas na jornada.'),
];
const FIELD_BY_KEY = new Map(FIELDS.map((item) => [item.key, item]));
const CONTROL = 'rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs';
const readColumns = () => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(COLUMN_KEY) ?? 'null');
    if (Array.isArray(saved)) {
      const selected = sanitizeSelection(saved.filter((key): key is string => typeof key === 'string'), FIELDS);
      if (selected.length) return selected;
    }
  } catch { /* Preferências indisponíveis. */ }
  return DEFAULT_COLUMNS;
};

function detailRows(rows: PlurixRow[], group: (row: PlurixRow) => string): Detail[] {
  const groups = new Map<string, PlurixRow[]>();
  for (const row of rows) {
    const key = group(row);
    const current = groups.get(key) ?? [];
    current.push(row);
    groups.set(key, current);
  }
  return Array.from(groups, ([key, items]) => ({ key, network: items[0].network, channel: items[0].channel, ...sumCounts(items) }))
    .sort((a, b) => a.key.localeCompare(b.key, 'pt-BR'));
}

function columnValue(row: Detail, key: string): string {
  if (key === 'network' || key === 'channel') return row[key];
  if (key === 'deliveryRate') return rate(row.delivered, row.sent);
  if (key === 'readRate') return rate(row.reads, row.channel === 'WhatsApp' ? row.delivered : null);
  return format(row[key as keyof Counts]);
}

export function PoolPlurixWorkspace({ poolSelector, period, onPeriodChange, filters, onFiltersChange }: {
  poolSelector: ReactNode; period: PoolPeriod; onPeriodChange: (next: PoolPeriod) => void;
  filters: Filters; onFiltersChange: (next: Filters) => void;
}) {
  const [view, setView] = useState<ReportView>('performance');
  const [columns, setColumns] = useState(readColumns);
  const [data, setData] = useState<PlurixRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    fetchPlurixPool().then((rows) => { if (active) setData(rows); }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);
  const scoped = useMemo(() => (data ?? []).filter((row) =>
    (!filters.network || filters.network === row.network) &&
    (!filters.campaign || filters.campaign === row.campaign) &&
    (!filters.channel || filters.channel === row.channel)), [data, filters]);
  const dates = (data ?? []).flatMap((row) => row.date && (!filters.campaign || filters.campaign === row.campaign) ? [row.date] : []).sort();
  const start = period.start ?? dates[0];
  const end = period.end ?? dates[dates.length - 1];
  const rows = scoped.filter((row) => !row.date || ((!start || row.date >= start) && (!end || row.date <= end)));
  const measured = rows.filter((row) => row.delivered !== null);
  const totals = sumCounts(rows);
  const missing = rows.filter((row) => row.sent === null && row.delivered === null);
  const byPeriod = view === 'daily' || view === 'monthly';
  const details = byPeriod
    ? detailRows(rows.filter((row) => row.date !== null && row.delivered !== null), (row) => row.date!.slice(0, view === 'daily' ? 10 : 7))
    : detailRows(rows.filter((row) => row.sent !== null || row.delivered !== null || (columns.includes('entries') && row.entries !== null)), (row) => row.network + ' · ' + row.channel);
  const shown = byPeriod ? ['sent', 'delivered', 'reads', 'opens', 'clicks', 'deliveryRate'] : columns;

  const changeColumns = (next: string[]) => {
    setColumns(next);
    try { localStorage.setItem(COLUMN_KEY, JSON.stringify(next)); } catch { /* Preferência da sessão. */ }
  };
  const exportDetail = () => {
    const escape = (value: string) => '"' + value.replace(/"/g, '""') + '"';
    const lines = [columns.map((key) => FIELD_BY_KEY.get(key)!.label), ...details.map((row) => columns.map((key) => columnValue(row, key)))];
    const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.map((line) => line.map(escape).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pool-plurix.csv';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return <section className="space-y-6" aria-label="Relatórios do Pool Plurix">
    <ReportWorkspaceHeader title="Relatórios | Pools de Oferta" titleAction={poolSelector}
      description={`Plurix · ${filters.campaign || 'Todas as campanhas'}${end ? ' · Até ' + end.split('-').reverse().join('/') : ''}`}
      view={view} views={VIEWS} onViewChange={setView}
      summaryStrip={data && <>
        <ReportKpiStrip items={[
          { label: 'Enviados', value: format(totals.sent) },
          { label: 'Entregues', value: format(totals.delivered) },
          { label: 'Taxa de entrega', value: rate(totals.delivered, totals.sent) },
          { label: 'Leituras · WhatsApp', value: format(totals.reads) },
        ]} />
        <div className="flex flex-wrap items-center gap-3 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600">
          <label>De <input className={CONTROL} aria-label="Data inicial" type="date" value={start ?? ''} max={end} onChange={(e) => onPeriodChange({ ...period, start: e.target.value || null })} /></label>
          <label>Até <input className={CONTROL} aria-label="Data final" type="date" value={end ?? ''} min={start} onChange={(e) => onPeriodChange({ ...period, end: e.target.value || null })} /></label>
          <label>Rede <select className={CONTROL} value={filters.network} onChange={(e) => onFiltersChange({ ...filters, network: e.target.value })}><option value="">Todas</option>{NETWORKS.map((name) => <option key={name}>{name}</option>)}</select></label>
          <label>Campanha <select className={CONTROL} value={filters.campaign} onChange={(e) => onFiltersChange({ ...filters, campaign: e.target.value })}><option value="">Todas</option>{CAMPAIGNS.map((name) => <option key={name}>{name}</option>)}</select></label>
          <div className="flex items-center gap-1.5" role="group" aria-label="Canal">
            {PLURIX_CHANNELS.map((channel) => <button key={channel} type="button" aria-pressed={filters.channel === channel}
              onClick={() => onFiltersChange({ ...filters, channel: filters.channel === channel ? '' : channel })}
              className={`rounded-full border px-2.5 py-1 ${filters.channel === channel ? 'border-cyan-600 bg-cyan-50 text-cyan-800' : 'border-slate-200 hover:border-slate-400'}`}>{channel}</button>)}
          </div>
        </div>
      </>} />
    {!data && <p role={failed ? 'alert' : 'status'} className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">{failed ? 'Não foi possível carregar os dados de Plurix.' : 'Carregando dados de Plurix…'}</p>}
    {data && <>
      {view === 'performance' && start && end && measured.length > 0 && <SfmcTimeline rows={measured.map((row) => ({ date: row.date!, channel: row.channel, delivered: row.delivered, sent: row.sent }))} start={start} end={end} />}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 p-5">
          <div><p className="text-[11px] font-bold uppercase tracking-widest text-slate-500">{byPeriod ? 'Medido SFMC' : 'Detalhe por rede'}</p>
            <h2 className="text-base font-bold text-slate-900">{byPeriod ? (view === 'daily' ? 'Resultados por dia' : 'Resultados por mês') : 'Desempenho da comunicação'}</h2></div>
          {!byPeriod && <div className="flex flex-wrap gap-2">
            <ReportColumnEditor fields={FIELDS} profiles={[]} value={columns} defaults={DEFAULT_COLUMNS} onChange={changeColumns} layerLabels={{ common: 'Comunicação' }} />
            {view === 'xlsx' && <button type="button" className={CONTROL} onClick={exportDetail} disabled={!details.length}>Exportar CSV</button>}
          </div>}
        </div>
        {details.length > 0 ? <div className="overflow-x-auto px-5 pb-4">
          <table className="w-full whitespace-nowrap text-left text-sm">
            <thead className="bg-slate-50 text-slate-600"><tr>{byPeriod && <th scope="col" className="px-3 py-2">Período</th>}{shown.map((key) => <th key={key} scope="col" className="px-3 py-2">{FIELD_BY_KEY.get(key)?.label}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{details.map((row) => <tr key={row.key}>{byPeriod && <th scope="row" className="px-3 py-2">{row.key}</th>}{shown.map((key) => <td key={key} className="px-3 py-2 tabular-nums">{columnValue(row, key)}</td>)}</tr>)}</tbody>
          </table>
        </div> : <p className="px-5 pb-4 text-sm text-slate-600">Sem entregas ou envios medidos no recorte.</p>}
        {!byPeriod && missing.length > 0 && <ul className="space-y-2 px-5 pb-4 text-xs text-slate-600">{missing.map((row) => <li key={row.activity} className="flex flex-wrap gap-x-6 gap-y-1 rounded-lg bg-slate-50 px-3 py-2">
          <strong>{row.network} · {row.channel}</strong>
          {row.entries !== null && <span>{format(row.entries)} entradas no SFMC</span>}
          <span>Sem dados de envio</span>
        </li>)}</ul>}
      </section>
    </>}
  </section>;
}
