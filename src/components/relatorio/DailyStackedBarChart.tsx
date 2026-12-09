import { ReportChartPanel } from './ReportWorkspace';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  COLUMN_BY_KEY,
  MetricFamily,
  METRIC_COLUMNS,
  MetricKey,
  getMetricFamily,
} from './reportColumnsConfig';
import { ColumnsCustomizer } from './ColumnsCustomizer';
import { NON_STACKABLE_MONTHLY_METRICS } from '../../utils/monthlyAggregation';
import { DailyDimension, DailyDimensionRow, totalsFromDimensionRows } from '../../utils/dailyAggregation';
import { SERASA_SEGMENT_LABEL, SERASA_SERIES_COLOR } from '../../utils/serasaAggregation';
import { useAppStore } from '../../store/useAppStore';
import { ChartTooltip } from '../ui/ChartTooltip';

interface DailyStackedBarChartProps {
  title: string;
  rows: DailyDimensionRow[];
  dimension: DailyDimension;
  rentabilizacao?: boolean;
  /** Filtro local de série (em vez do filtro global da aquisição), para relatórios com fonte própria. */
  seriesFilter?: { active: string[]; onChange: (next: string[]) => void };
  accumulated?: boolean;
}

// Conjunto padrão de métricas "fixadas" como atalho rápido — o usuário pode
// trocar via ColumnsCustomizer (mesma caixa de seleção da Overview).
const DEFAULT_PINNED_METRICS: MetricKey[] = [
  'baseEnviada', 'baseEntregue', 'propostas', 'aprovados', 'emissoes', 'custoTotal', 'custoPorCartao', 'taxaConversaoBase',
];

const DEFAULT_ENGAGEMENT_PINNED_METRICS: MetricKey[] = [
  'baseEnviada', 'baseEntregue', 'aberturas', 'taxaAbertura', 'cliques', 'taxaClique', 'custoTotal',
];

const SERIES_COLORS = [
  '#2563EB',
  '#10B981',
  '#A855F7',
  '#F97316',
  '#EC4899',
  '#14B8A6',
  '#F59E0B',
  '#64748B',
  '#0EA5E9',
  '#84CC16',
];

function formatChartValue(value: number, metric: MetricKey): string {
  const format = COLUMN_BY_KEY[metric]?.format;
  if (format === 'currency') return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  if (format === 'percent4') return `${(value * 100).toFixed(4).replace('.', ',')}%`;
  if (format === 'percent') return `${(value * 100).toFixed(2).replace('.', ',')}%`;
  return value.toLocaleString('pt-BR');
}

function axisTickFormatter(family: MetricFamily | undefined) {
  return (value: number) => {
    if (family === 'percent') return `${(Number(value) * 100).toFixed(2)}%`;
    return Number(value).toLocaleString('pt-BR', { notation: 'compact' });
  };
}

function positiveBarMinPointSize(value: number | null | undefined): number {
  return Number(value) > 0 ? 3 : 0;
}

function lowVolumeZoomConfig(values: number[]): { available: boolean; ceiling: number } {
  const positive = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (positive.length < 3) return { available: false, ceiling: 0 };

  const middle = Math.floor(positive.length / 2);
  const median = positive.length % 2 === 0
    ? (positive[middle - 1] + positive[middle]) / 2
    : positive[middle];
  const max = positive[positive.length - 1];

  if (median <= 0 || max / median < 20) return { available: false, ceiling: 0 };
  return { available: true, ceiling: Math.max(1, Math.ceil(median * 1.5)) };
}

export const DailyStackedBarChart: React.FC<DailyStackedBarChartProps> = ({ title, rows, dimension, rentabilizacao = false, accumulated = false, seriesFilter }) => {
  const [pinnedMetrics, setPinnedMetrics] = useState<MetricKey[]>(
    rentabilizacao ? DEFAULT_ENGAGEMENT_PINNED_METRICS : DEFAULT_PINNED_METRICS,
  );
  const [activeMetrics, setActiveMetrics] = useState<MetricKey[]>([rentabilizacao ? 'cliques' : 'emissoes']);
  const [focusedSeries, setFocusedSeries] = useState<string | null>(null);
  const [zoomLowVolumes, setZoomLowVolumes] = useState(false);

  const { viewSettings, setGlobalFilters } = useAppStore();
  const globalFilters = viewSettings.filtrosGlobais;

  const isMultiMetric = activeMetrics.length > 1;
  // No modo acumulado as taxas viram cumulativas; empilhar não faz sentido para
  // métricas não somáveis (continuam como barras independentes).
  const isStackable = !isMultiMetric && !NON_STACKABLE_MONTHLY_METRICS.has(activeMetrics[0]);

  const activeGlobalValues = useMemo(
    () => seriesFilter ? seriesFilter.active : ((dimension === 'segmento' ? globalFilters.segmentos : globalFilters.canais)),
    [seriesFilter, dimension, globalFilters.segmentos, globalFilters.canais],
  );

  useEffect(() => {
    if (activeGlobalValues.length === 1) {
      setFocusedSeries(activeGlobalValues[0]);
    } else if (activeGlobalValues.length === 0) {
      setFocusedSeries(null);
    }
  }, [activeGlobalValues]);

  const handleSeriesClick = (label: string) => {
    // Serasa API não existe na tabela `activities` — aplicar o filtro global
    // de segmento nesse label zeraria o resto do app (Overview, Detalhamento).
    if (label === SERASA_SEGMENT_LABEL) return;
    const isActive = activeGlobalValues.length === 1 && activeGlobalValues[0] === label;
    const next = isActive ? [] : [label];
    if (seriesFilter) { seriesFilter.onChange(next); setFocusedSeries(next.length > 0 ? label : null); return; }
    if (dimension === 'segmento') {
      setGlobalFilters({ segmentos: next });
    } else {
      setGlobalFilters({ canais: next });
    }
    setFocusedSeries(next.length > 0 ? label : null);
  };

  const handleClearFilter = () => {
    if (seriesFilter) { seriesFilter.onChange([]); setFocusedSeries(null); return; }
    if (dimension === 'segmento') {
      setGlobalFilters({ segmentos: [] });
    } else {
      setGlobalFilters({ canais: [] });
    }
    setFocusedSeries(null);
  };

  // Reset ao trocar de frente (aquisição ↔ rentabilização).
  useEffect(() => {
    setPinnedMetrics(rentabilizacao ? DEFAULT_ENGAGEMENT_PINNED_METRICS : DEFAULT_PINNED_METRICS);
    setActiveMetrics([rentabilizacao ? 'cliques' : 'emissoes']);
    setFocusedSeries(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rentabilizacao]);

  // Se o usuário desafixar (via Colunas) uma métrica que estava ativa, reconcilia a seleção.
  useEffect(() => {
    setActiveMetrics((prev) => {
      const stillPinned = prev.filter((m) => pinnedMetrics.includes(m));
      if (stillPinned.length > 0) return stillPinned;
      return pinnedMetrics.length > 0 ? [pinnedMetrics[0]] : prev;
    });
  }, [pinnedMetrics]);

  const toggleActiveMetric = (key: MetricKey) => {
    setActiveMetrics((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev; // mantém ao menos 1 métrica ativa
        return prev.filter((m) => m !== key);
      }
      return [...prev, key];
    });
  };

  const families = useMemo(() => {
    const seen: MetricFamily[] = [];
    activeMetrics.forEach((m) => {
      const family = getMetricFamily(m);
      if (!seen.includes(family)) seen.push(family);
    });
    return seen;
  }, [activeMetrics]);

  const leftFamily = families[0];
  const rightFamily = families[1];
  const hasOverflowFamilies = families.length > 2;

  const axisForFamily = (family: MetricFamily): 'left' | 'right' => (family === leftFamily ? 'left' : 'right');

  const { chartData, series, seriesTotals } = useMemo(() => {
    if (isMultiMetric) {
      const totals = totalsFromDimensionRows(rows);
      const data = totals.map((t) => {
        const item: Record<string, string | number> = { dayKey: t.dayKey, dayLabel: t.dayLabel };
        activeMetrics.forEach((m) => { item[m] = t[m]; });
        return item;
      });
      return { chartData: data, series: [] as string[], seriesTotals: new Map<string, number>() };
    }

    const metric = activeMetrics[0];
    const days = Array.from(new Map(rows.map(row => [row.dayKey, row.dayLabel])).entries())
      .sort(([a], [b]) => a.localeCompare(b));

    const totalsBySeries = new Map<string, number>();
    rows.forEach((row) => {
      // No acumulado, o "total" representativo da série é o último valor (já cumulativo);
      // no diário, é a soma simples. Em ambos basta usar o maior valor encontrado.
      const value = row[metric];
      const current = totalsBySeries.get(row.label) ?? 0;
      totalsBySeries.set(row.label, accumulated ? Math.max(current, value) : current + value);
    });

    const sortedSeries = Array.from(totalsBySeries.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label]) => label);

    const visibleSeries = focusedSeries ? [focusedSeries] : sortedSeries;

    const data = days.map(([dayKey, dayLabel]) => {
      const item: Record<string, string | number> = { dayKey, dayLabel };
      rows
        .filter(row => row.dayKey === dayKey && (!focusedSeries || row.label === focusedSeries))
        .forEach((row) => {
          item[row.label] = row[metric];
        });
      return item;
    });

    return { chartData: data, series: visibleSeries, seriesTotals: totalsBySeries };
  }, [isMultiMetric, activeMetrics, rows, focusedSeries, accumulated]);

  const lowVolumeZoom = useMemo(() => {
    if (isMultiMetric || getMetricFamily(activeMetrics[0]) === 'percent') {
      return { available: false, ceiling: 0 };
    }

    const metric = activeMetrics[0];
    const valuesByDay = new Map<string, number>();
    rows.forEach((row) => {
      if (focusedSeries && row.label !== focusedSeries) return;
      const value = Number(row[metric]);
      if (!Number.isFinite(value)) return;
      const current = valuesByDay.get(row.dayKey) ?? 0;
      valuesByDay.set(row.dayKey, isStackable ? current + value : Math.max(current, value));
    });
    return lowVolumeZoomConfig(Array.from(valuesByDay.values()));
  }, [activeMetrics, focusedSeries, isMultiMetric, isStackable, rows]);

  useEffect(() => {
    if (!lowVolumeZoom.available) setZoomLowVolumes(false);
  }, [lowVolumeZoom.available]);

  return (
    <ReportChartPanel>
      <div className="mb-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
          <ColumnsCustomizer
            value={pinnedMetrics}
            defaults={rentabilizacao ? DEFAULT_ENGAGEMENT_PINNED_METRICS : DEFAULT_PINNED_METRICS}
            available={METRIC_COLUMNS}
            onChange={(next) => setPinnedMetrics(next as MetricKey[])}
            label="Métricas"
            buttonLabel="Métricas"
          />
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
            {pinnedMetrics.map((key) => {
              const active = activeMetrics.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => toggleActiveMetric(key)}
                  className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-500 hover:bg-slate-50 hover:text-slate-700'
                  }`}
                  title={isMultiMetric ? 'Clique para remover da comparação' : 'Clique em outra métrica para comparar'}
                >
                  {COLUMN_BY_KEY[key]?.label ?? key}
                </button>
              );
            })}
          </div>
          {lowVolumeZoom.available && (
            <button
              type="button"
              onClick={() => setZoomLowVolumes((current) => !current)}
              className={`rounded-lg border px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                zoomLowVolumes
                  ? 'border-cyan-300 bg-cyan-50 text-cyan-700'
                  : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200 hover:text-cyan-700'
              }`}
              title="Amplia a faixa de baixos volumes. Picos acima do teto visual continuam no tooltip e ficam recortados no topo."
            >
              Zoom baixos volumes
            </button>
          )}
          {zoomLowVolumes && lowVolumeZoom.available && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
              Teto visual {formatChartValue(lowVolumeZoom.ceiling, activeMetrics[0])} · picos recortados
            </span>
          )}
          {isMultiMetric && (
            <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[10px] font-semibold text-cyan-700">
              Comparando {activeMetrics.length} métricas · total (sem quebra por {dimension === 'segmento' ? 'segmento' : 'canal'})
            </span>
          )}
          {accumulated && (
            <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[10px] font-semibold text-cyan-700">
              Acumulado
            </span>
          )}
          {!isMultiMetric && !isStackable && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
              Métrica não empilhável
            </span>
          )}
          {isMultiMetric && hasOverflowFamilies && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
              3+ tipos de escala selecionados — eixo direito compartilhado (comparação aproximada)
            </span>
          )}
          {!isMultiMetric && series.includes(SERASA_SEGMENT_LABEL) && (
            <span
              className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700"
              title="Serasa API vem de b2c_daily_metrics (fora do CRM) — só tem Propostas, Emissões e % de conversão própria; as demais métricas ficam em 0 para essa série"
            >
              Inclui Serasa API (funil limitado)
            </span>
          )}
        </div>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
            {dimension === 'segmento' ? 'Segmentos por dia' : 'Canais por dia'}
          </p>
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
        </div>
      </div>

      {!isMultiMetric && seriesTotals.size > 0 && (
        <div className="mb-4 flex flex-wrap gap-2 p-3 bg-slate-50 rounded-lg border border-slate-200">
          <span className="w-full text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 flex items-center gap-1">
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2a1 1 0 01-.293.707L13 13.414V19a1 1 0 01-.553.894l-4 2A1 1 0 017 21v-7.586L3.293 6.707A1 1 0 013 6V4z" />
            </svg>
            Filtro rápido — clique para aplicar filtro global
          </span>
          {Array.from(seriesTotals.entries())
            .sort((a, b) => b[1] - a[1])
            .map(([label, total], idx) => {
              const isSerasa = label === SERASA_SEGMENT_LABEL;
              if (isSerasa) {
                return (
                  <span
                    key={`filter-${label}`}
                    className="text-xs px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5 whitespace-nowrap bg-blue-50 text-blue-700 border border-dashed border-blue-300"
                    title="Serasa API é originação B2C integrada (fora do CRM) — não filtra a visão CRM, e só tem Propostas/Emissões/% conversão (sem funil detalhado)"
                  >
                    <span
                      className="w-2 h-2 rounded-full flex-shrink-0"
                      style={{ backgroundColor: SERASA_SERIES_COLOR }}
                    />
                    <span className="truncate">{label}</span>
                    <span className="text-[11px] opacity-75">({formatChartValue(total, activeMetrics[0])})</span>
                    <span className="text-[9px] font-bold uppercase tracking-wide opacity-70">API</span>
                  </span>
                );
              }
              const isGloballyActive = activeGlobalValues.includes(label);
              return (
                <button
                  key={`filter-${label}`}
                  type="button"
                  onClick={() => handleSeriesClick(label)}
                  className={`text-xs px-3 py-1.5 rounded-md font-medium transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                    isGloballyActive
                      ? 'bg-slate-900 text-white border border-slate-700 shadow-md ring-2 ring-offset-1 ring-slate-700'
                      : focusedSeries && focusedSeries !== label
                      ? 'bg-white text-slate-400 border border-slate-200 opacity-60'
                      : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-300 hover:border-slate-400 hover:shadow-sm'
                  }`}
                  title={isGloballyActive ? `Remover filtro: ${label}` : `Aplicar filtro global: ${label}`}
                >
                  <span
                    className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                  />
                  <span className="truncate">{label}</span>
                  <span className="text-[11px] opacity-75">({formatChartValue(total, activeMetrics[0])})</span>
                  {isGloballyActive && (
                    <svg className="w-3 h-3 ml-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2a1 1 0 01-.293.707L13 13.414V19a1 1 0 01-.553.894l-4 2A1 1 0 017 21v-7.586L3.293 6.707A1 1 0 013 6V4z" />
                    </svg>
                  )}
                </button>
              );
            })}
          {activeGlobalValues.length > 0 && (
            <button
              type="button"
              onClick={handleClearFilter}
              className="text-xs px-3 py-1.5 rounded-md font-medium text-red-500 hover:text-red-700 bg-white border border-red-200 hover:border-red-400 transition-all"
            >
              ✕ Limpar filtro
            </button>
          )}
        </div>
      )}

      <div className="h-[340px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 12, right: 16, left: 8, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
            <XAxis dataKey="dayLabel" tick={{ fill: '#64748B', fontSize: 11 }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={12} />
            <YAxis
              yAxisId="left"
              tick={{ fill: '#94A3B8', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={axisTickFormatter(leftFamily)}
              domain={zoomLowVolumes && lowVolumeZoom.available ? [0, lowVolumeZoom.ceiling] : undefined}
              allowDataOverflow={zoomLowVolumes && lowVolumeZoom.available}
            />
            {isMultiMetric && rightFamily && (
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={axisTickFormatter(rightFamily)}
              />
            )}
            <Tooltip
              cursor={{ fill: '#E2E8F0', opacity: 0.35 }}
              wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }}
              content={
                <ChartTooltip
                  labelPrefix="Dia"
                  totalLabel="Total no dia"
                  formatValue={(value, entry) =>
                    formatChartValue(value, isMultiMetric ? (entry?.dataKey as MetricKey) : activeMetrics[0])
                  }
                  // Em multi-métrica cada série tem unidade própria (base, R$, %) — somar não faz sentido.
                  isRate={(entry) => isMultiMetric && getMetricFamily(entry?.dataKey as MetricKey) === 'percent'}
                  showTotal={isStackable && !isMultiMetric}
                />
              }
            />
            <Legend wrapperStyle={{ fontSize: 11, paddingTop: 12, cursor: 'pointer' }} />
            {isMultiMetric
              ? activeMetrics.map((m, index) => {
                  const family = getMetricFamily(m);
                  const yAxisId = axisForFamily(family);
                  const color = SERIES_COLORS[index % SERIES_COLORS.length];
                  const label = COLUMN_BY_KEY[m]?.label ?? m;
                  return family === 'percent' ? (
                    <Line
                      key={m}
                      type="monotone"
                      dataKey={m}
                      name={label}
                      yAxisId={yAxisId}
                      stroke={color}
                      strokeWidth={2}
                      dot={false}
                    />
                  ) : (
                    <Bar
                      key={m}
                      dataKey={m}
                      name={label}
                      yAxisId={yAxisId}
                      fill={color}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                      minPointSize={positiveBarMinPointSize}
                    />
                  );
                })
              : series.map((label, index) => (
                  <Bar
                    key={label}
                    dataKey={label}
                    yAxisId="left"
                    stackId={isStackable ? 'daily' : undefined}
                    fill={label === SERASA_SEGMENT_LABEL ? SERASA_SERIES_COLOR : SERIES_COLORS[index % SERIES_COLORS.length]}
                    radius={isStackable ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                    maxBarSize={isStackable ? 48 : 28}
                    minPointSize={positiveBarMinPointSize}
                  />
                ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </ReportChartPanel>
  );
};
