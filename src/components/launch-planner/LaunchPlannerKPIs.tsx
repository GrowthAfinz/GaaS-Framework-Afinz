import React, { useEffect, useMemo, useState } from 'react';
import {
    Bar,
    CartesianGrid,
    ComposedChart,
    Legend,
    Line,
    LineChart,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import { format, subMonths } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { Eye, EyeOff, Info, Layers3 } from 'lucide-react';
import { Activity, FilterState, Goal } from '../../types/framework';
import { useB2CAnalysis } from '../../hooks/useB2CAnalysis';
import { useBU } from '../../contexts/BUContext';
import { useAppStore } from '../../store/useAppStore';
import { parseDate } from '../../utils/formatters';
import { deriveActivityMetrics } from '../../utils/activityMetrics';
import { DailyDetailsModal } from '../jornada/DailyDetailsModal';
import { ChartTooltip } from '../ui/ChartTooltip';
import { resolveGoalForMonth } from '../../utils/goalCarryForward';
import { InheritedGoalNotice } from './InheritedGoalNotice';
import { LoopAttention } from '../growth-learning/attention/LoopAttention';
import { VariationBadge } from '../ui/VariationBadge';
import { MonthComparisonWindow, computeVariation } from '../../utils/monthComparison';
import type { PlannerComparisonMode } from './DashboardLayout';
import {
    ACQUISITION_BUS,
    AcquisitionBU,
    BU_ANALYTICS_PROFILES,
    BreakdownDimension,
    canConsolidateBUs,
    getCardsGoal,
    getCacGoal,
} from './buAnalyticsProfiles';

interface LaunchPlannerKPIsProps {
    activities: Activity[];
    goals: Goal[];
    currentMonth: string;
    comparisonMode: PlannerComparisonMode;
    onComparisonModeChange: (mode: PlannerComparisonMode) => void;
    comparisonWindow: MonthComparisonWindow;
}

interface ChartHeadingProps {
    title: string;
    helpText: string;
    onClick?: () => void;
}

type ChartMode = 'monthly' | 'daily';
type MultiBUMode = 'comparison' | 'consolidated';

interface ActivityAggregate {
    propostas: number;
    cartoes: number;
    custo: number;
    base: number;
}

const EMPTY_AGGREGATE: ActivityAggregate = {
    propostas: 0,
    cartoes: 0,
    custo: 0,
    base: 0,
};

const DIMENSION_COLORS = ['#2563EB', '#7C3AED', '#10B981', '#F97316'];

const ChartHeading: React.FC<ChartHeadingProps> = ({ title, helpText, onClick }) => (
    <div className="flex min-w-0 items-center gap-2">
        <span aria-hidden="true" className="h-3.5 w-0.5 shrink-0 bg-cyan-500" />
        {onClick ? (
            <button
                type="button"
                onClick={onClick}
                className="truncate text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-600 transition-colors hover:text-cyan-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/30"
                title={`${title} — abrir Análise no modo Diário`}
            >
                {title}
            </button>
        ) : (
            <h3 className="truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-600">
                {title}
            </h3>
        )}
        <span title={helpText} className="shrink-0">
            <Info size={11} className="cursor-help text-slate-400" />
        </span>
    </div>
);

const metricValue = (activity: Activity): ActivityAggregate => {
    const metrics = deriveActivityMetrics(activity);
    return {
        propostas: Number(activity.kpis?.propostas) || 0,
        cartoes: metrics.cartoes,
        custo: metrics.custoTotal,
        base: Number(activity.kpis?.baseEntregue) || Number(activity.kpis?.baseEnviada) || 0,
    };
};

const addAggregate = (target: ActivityAggregate, value: ActivityAggregate) => {
    target.propostas += value.propostas;
    target.cartoes += value.cartoes;
    target.custo += value.custo;
    target.base += value.base;
};

const getPeriodKey = (date: Date, mode: ChartMode) =>
    format(date, mode === 'daily' ? 'yyyy-MM-dd' : 'yyyy-MM');

const getDimensionValue = (activity: Activity, dimension: 'segmento' | 'parceiro') => {
    const value = dimension === 'parceiro' ? activity.parceiro : activity.segmento;
    return value?.trim() || (dimension === 'parceiro' ? 'Sem parceiro' : 'Sem segmento');
};

const formatCompact = (value: number) =>
    value.toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });

const formatCurrency = (value: number) =>
    value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const matchesGlobalFilters = (
    activity: Activity,
    filters: FilterState,
    excludedField?: 'segmentos' | 'parceiros',
) => {
    if (filters.canais.length > 0 && !filters.canais.includes(activity.canal)) return false;
    if (filters.jornadas.length > 0 && !filters.jornadas.includes(activity.jornada)) return false;
    if (excludedField !== 'segmentos' && filters.segmentos.length > 0 && !filters.segmentos.includes(activity.segmento)) return false;
    if (excludedField !== 'parceiros' && filters.parceiros.length > 0 && !filters.parceiros.includes(activity.parceiro)) return false;
    if ((filters.subgrupos ?? []).length > 0 && !(filters.subgrupos ?? []).includes(activity.subgrupo ?? '')) return false;
    return true;
};

export const LaunchPlannerKPIs: React.FC<LaunchPlannerKPIsProps> = ({
    activities,
    goals,
    currentMonth,
    comparisonMode,
    onComparisonModeChange: setComparisonMode,
    comparisonWindow,
}) => {
    const rentab = useAppStore((state) => state.viewSettings.frente === 'rentabilizacao');
    const b2cData = useAppStore((state) => state.b2cData);
    const allStoreActivities = useAppStore((state) => state.activities);
    const globalFilters = useAppStore((state) => state.viewSettings.filtrosGlobais);
    const setGlobalFilters = useAppStore((state) => state.setGlobalFilters);
    const setTab = useAppStore((state) => state.setTab);
    const setReportDeepLink = useAppStore((state) => state.setReportDeepLink);
    const { dailyAnalysis, yearMonthlyAnalysis } = useB2CAnalysis();
    const { selectedBUs } = useBU();

    const [chartMode, setChartMode] = useState<ChartMode>('daily');
    const [multiBUMode, setMultiBUMode] = useState<MultiBUMode>('comparison');
    const [showSerasa, setShowSerasa] = useState(false);
    const [showOtherB2C, setShowOtherB2C] = useState(false);
    const [selectedSeries, setSelectedSeries] = useState<string | null>(null);
    const [selectedDate, setSelectedDate] = useState<string | null>(null);
    const [selectedDrillBU, setSelectedDrillBU] = useState<AcquisitionBU | null>(null);

    const chartBUs = useMemo<AcquisitionBU[]>(() => {
        if (selectedBUs.length === 0) return ACQUISITION_BUS;
        return ACQUISITION_BUS.filter((bu) => selectedBUs.includes(bu));
    }, [selectedBUs]);

    const excludedBUs = useMemo(
        () => selectedBUs.filter((bu) => !ACQUISITION_BUS.includes(bu as AcquisitionBU)),
        [selectedBUs],
    );

    const singleBU = chartBUs.length === 1 ? chartBUs[0] : null;
    const profile = singleBU ? BU_ANALYTICS_PROFILES[singleBU] : null;
    const isMultiBU = chartBUs.length > 1;
    const canConsolidate = canConsolidateBUs(chartBUs);
    const isConsolidated = isMultiBU && multiBUMode === 'consolidated' && canConsolidate;
    const isMonthly = chartMode === 'monthly';
    const currentGoal = useMemo(() => resolveGoalForMonth(goals, currentMonth), [goals, currentMonth]);
    // Com um único parceiro no filtro, quebrar por parceiro vira uma barra só:
    // nesse caso o B2B2C abre por segmento, igual ao B2C e ao Plurix.
    const singleSelectedPartner = globalFilters.parceiros.length === 1 ? globalFilters.parceiros[0] : null;
    const breakdown: BreakdownDimension | null = profile
        ? (profile.breakdown === 'parceiro' && singleSelectedPartner ? 'segmento' : profile.breakdown)
        : null;
    const breakdownLabel = breakdown ?? 'segmento';
    const partnerTitleSuffix = profile?.breakdown === 'parceiro' && singleSelectedPartner
        ? ` · ${singleSelectedPartner.toLocaleUpperCase('pt-BR')}`
        : '';
    const profileFilterField = breakdown === 'parceiro' ? 'parceiros' : 'segmentos';
    const profileFilterValues = profile ? globalFilters[profileFilterField] : [];
    const hasGranularGlobalFilters =
        globalFilters.canais.length > 0 ||
        globalFilters.jornadas.length > 0 ||
        globalFilters.segmentos.length > 0 ||
        globalFilters.parceiros.length > 0 ||
        (globalFilters.subgrupos ?? []).length > 0;
    const canUseB2CExternalSeries = singleBU === 'B2C' && !hasGranularGlobalFilters;

    useEffect(() => {
        if (!canConsolidate && multiBUMode === 'consolidated') {
            setMultiBUMode('comparison');
        }
    }, [canConsolidate, multiBUMode]);

    useEffect(() => {
        setSelectedSeries(null);
    }, [chartMode, singleBU, multiBUMode, breakdown]);

    useEffect(() => {
        if (hasGranularGlobalFilters) {
            setShowSerasa(false);
            if (selectedSeries === 'Outros B2C' || selectedSeries === 'Serasa API' || selectedSeries === 'CRM B2C') {
                setSelectedSeries(null);
            }
        }
    }, [hasGranularGlobalFilters, selectedSeries]);

    const sourceActivities = useMemo(
        () => (isMonthly ? allStoreActivities : activities).filter(
            (activity) =>
                chartBUs.includes(activity.bu as AcquisitionBU) &&
                matchesGlobalFilters(activity, globalFilters),
        ),
        [activities, allStoreActivities, chartBUs, globalFilters, isMonthly],
    );

    const periodRows = useMemo(() => {
        const source = isMonthly ? yearMonthlyAnalysis : dailyAnalysis;
        return source.map((item) => {
            const dateKey = isMonthly ? item.data.slice(0, 7) : item.data;
            const date = isMonthly
                ? new Date(Number(dateKey.slice(0, 4)), Number(dateKey.slice(5, 7)) - 1, 1)
                : new Date(`${dateKey}T12:00:00`);

            return {
                data: isMonthly ? `${dateKey}-01` : dateKey,
                periodKey: dateKey,
                displayDate: format(date, isMonthly ? 'MMM/yy' : 'dd/MM', { locale: ptBR }),
                b2cTotalPropostas: Number(item.propostas_b2c_total) || 0,
                b2cTotalCartoes: Number(item.emissoes_b2c_total) || 0,
                serasaPropostas: Number(item.propostas_serasa) || 0,
                serasaCartoes: Number(item.emissoes_serasa) || 0,
            };
        });
    }, [dailyAnalysis, isMonthly, yearMonthlyAnalysis]);

    const dimensionUniverseActivities = useMemo(() => {
        if (!profile) return [];

        const periodKeys = new Set(periodRows.map((row) => row.periodKey));
        const excludedField = breakdown === 'parceiro' ? 'parceiros' : 'segmentos';

        return allStoreActivities.filter((activity) => {
            const date = activity.dataDisparo;
            if (!date || Number.isNaN(date.getTime())) return false;
            return (
                activity.bu === profile.bu &&
                periodKeys.has(getPeriodKey(date, chartMode)) &&
                matchesGlobalFilters(activity, globalFilters, excludedField)
            );
        });
    }, [allStoreActivities, breakdown, chartMode, globalFilters, periodRows, profile]);

    const aggregates = useMemo(() => {
        const byPeriod = new Map<string, Record<AcquisitionBU, ActivityAggregate>>();
        const byPeriodDimension = new Map<string, Record<string, ActivityAggregate>>();
        const dimensionTotals = new Map<string, number>();

        sourceActivities.forEach((activity) => {
            const date = activity.dataDisparo;
            if (!date || Number.isNaN(date.getTime())) return;

            const bu = activity.bu as AcquisitionBU;
            if (!chartBUs.includes(bu)) return;

            const periodKey = getPeriodKey(date, chartMode);
            const periodBU = byPeriod.get(periodKey) ?? {} as Record<AcquisitionBU, ActivityAggregate>;
            const value = metricValue(activity);
            periodBU[bu] = periodBU[bu] ?? { ...EMPTY_AGGREGATE };
            addAggregate(periodBU[bu], value);
            byPeriod.set(periodKey, periodBU);

            if (profile) {
                const dimension = getDimensionValue(activity, breakdown ?? profile.breakdown);
                const periodDimensions = byPeriodDimension.get(periodKey) ?? {};
                periodDimensions[dimension] = periodDimensions[dimension] ?? { ...EMPTY_AGGREGATE };
                addAggregate(periodDimensions[dimension], value);
                byPeriodDimension.set(periodKey, periodDimensions);
            }
        });

        dimensionUniverseActivities.forEach((activity) => {
            if (!profile) return;
            const dimension = getDimensionValue(activity, breakdown ?? profile.breakdown);
            const value = metricValue(activity);
            dimensionTotals.set(
                dimension,
                (dimensionTotals.get(dimension) ?? 0) + value.propostas + value.cartoes,
            );
        });

        return { byPeriod, byPeriodDimension, dimensionTotals };
    }, [breakdown, chartBUs, chartMode, dimensionUniverseActivities, profile, sourceActivities]);

    const dimensionSeries = useMemo(() => {
        if (!profile) return [] as Array<{ name: string; sourceNames: string[]; color: string }>;

        const sorted = Array.from(aggregates.dimensionTotals.entries())
            .sort((a, b) => b[1] - a[1])
            .map(([name]) => name);
        const maximumDimensionSeries = profile.bu === 'B2C' && showOtherB2C && canUseB2CExternalSeries ? 3 : 4;
        const needsRemainderGroup = sorted.length > maximumDimensionSeries;
        const namedSeriesLimit = needsRemainderGroup
            ? maximumDimensionSeries - 1
            : maximumDimensionSeries;
        const visible = sorted.slice(0, namedSeriesLimit);
        const remaining = sorted.slice(namedSeriesLimit);

        const series = visible.map((name, index) => ({
            name,
            sourceNames: [name],
            color: DIMENSION_COLORS[index % DIMENSION_COLORS.length],
        }));

        if (remaining.length > 0) {
            series.push({
                name: breakdown === 'parceiro' ? 'Demais parceiros' : 'Demais segmentos',
                sourceNames: remaining,
                color: '#64748B',
            });
        }

        return series;
    }, [aggregates.dimensionTotals, breakdown, canUseB2CExternalSeries, profile, showOtherB2C]);

    const timeChartData = useMemo(() => periodRows.map((row) => {
        const periodBU = aggregates.byPeriod.get(row.periodKey) ?? {} as Record<AcquisitionBU, ActivityAggregate>;
        const result: Record<string, string | number | null> = { ...row };

        chartBUs.forEach((bu) => {
            const value = periodBU[bu] ?? EMPTY_AGGREGATE;
            result[`propostas_${bu}`] = value.propostas;
            result[`cartoes_${bu}`] = value.cartoes;
            result[`cac_${bu}`] = value.cartoes > 0 && value.custo > 0 ? value.custo / value.cartoes : null;
            result[`conversao_${bu}`] = value.base > 0 ? (value.cartoes / value.base) * 100 : null;
        });

        if (profile) {
            const dimensions = aggregates.byPeriodDimension.get(row.periodKey) ?? {};
            dimensionSeries.forEach((series, index) => {
                const combined = series.sourceNames.reduce<ActivityAggregate>((total, name) => {
                    addAggregate(total, dimensions[name] ?? EMPTY_AGGREGATE);
                    return total;
                }, { ...EMPTY_AGGREGATE });
                result[`dim_propostas_${index}`] = combined.propostas;
                result[`dim_cartoes_${index}`] = combined.cartoes;
            });

            const profileValue = periodBU[profile.bu] ?? EMPTY_AGGREGATE;
            result.cac_single = profileValue.cartoes > 0 && profileValue.custo > 0
                ? profileValue.custo / profileValue.cartoes
                : null;

            if (profile.bu === 'B2C') {
                result.propostas_crm = profileValue.propostas;
                result.cartoes_crm = profileValue.cartoes;
                result.serasa_propostas = row.serasaPropostas;
                result.serasa_cartoes = row.serasaCartoes;
                result.outros_propostas = Math.max(
                    0,
                    row.b2cTotalPropostas - profileValue.propostas - row.serasaPropostas,
                );
                result.outros_cartoes = Math.max(
                    0,
                    row.b2cTotalCartoes - profileValue.cartoes - row.serasaCartoes,
                );
            }
        }

        if (isConsolidated) {
            const consolidated = chartBUs.reduce<ActivityAggregate>((total, bu) => {
                addAggregate(total, periodBU[bu] ?? EMPTY_AGGREGATE);
                return total;
            }, { ...EMPTY_AGGREGATE });
            result.cac_consolidado = consolidated.cartoes > 0 && consolidated.custo > 0
                ? consolidated.custo / consolidated.cartoes
                : null;
        }

        return result;
    }), [aggregates.byPeriod, aggregates.byPeriodDimension, chartBUs, dimensionSeries, isConsolidated, periodRows, profile]);

    const pacingData = useMemo(() => {
        const [year, month] = currentMonth.split('-').map(Number);
        const daysInMonth = new Date(year, month, 0).getDate();
        const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
        const dailyActivities = activities.filter(
            (activity) =>
                chartBUs.includes(activity.bu as AcquisitionBU) &&
                format(activity.dataDisparo, 'yyyy-MM').startsWith(monthPrefix),
        );
        const activityByDate = new Map<string, Record<AcquisitionBU, ActivityAggregate>>();

        dailyActivities.forEach((activity) => {
            const dateKey = format(activity.dataDisparo, 'yyyy-MM-dd');
            const period = activityByDate.get(dateKey) ?? {} as Record<AcquisitionBU, ActivityAggregate>;
            const bu = activity.bu as AcquisitionBU;
            period[bu] = period[bu] ?? { ...EMPTY_AGGREGATE };
            addAggregate(period[bu], metricValue(activity));
            activityByDate.set(dateKey, period);
        });

        const b2cByDate = new Map(
            dailyAnalysis
                .filter((day) => day.data.startsWith(monthPrefix))
                .map((day) => [day.data, Number(day.emissoes_b2c_total) || 0] as const),
        );
        const b2cHasExternal =
            !hasGranularGlobalFilters &&
            Array.from(b2cByDate.values()).some((value) => value > 0);
        const cumulativeByBU: Record<AcquisitionBU, number> = { B2C: 0, B2B2C: 0, Plurix: 0 };
        const goalsByBU = Object.fromEntries(
            chartBUs.map((bu) => [bu, getCardsGoal(currentGoal, bu)]),
        ) as Record<AcquisitionBU, number>;

        const data = Array.from({ length: daysInMonth }, (_, index) => {
            const day = index + 1;
            const dateKey = `${monthPrefix}-${String(day).padStart(2, '0')}`;
            const byBU = activityByDate.get(dateKey) ?? {} as Record<AcquisitionBU, ActivityAggregate>;
            const result: Record<string, string | number | null> = {
                data: dateKey,
                displayDate: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`,
            };

            chartBUs.forEach((bu) => {
                const dayCards = bu === 'B2C' && b2cHasExternal
                    ? b2cByDate.get(dateKey) ?? 0
                    : byBU[bu]?.cartoes ?? 0;
                cumulativeByBU[bu] += dayCards;
                const goal = goalsByBU[bu] ?? 0;
                result[`realizado_${bu}`] = cumulativeByBU[bu];
                result[`meta_${bu}`] = goal > 0 ? (goal * day) / daysInMonth : 0;
                result[`atingimento_${bu}`] = goal > 0 ? (cumulativeByBU[bu] / goal) * 100 : null;
            });

            if (singleBU || isConsolidated) {
                const included = singleBU ? [singleBU] : chartBUs;
                result.realizado_consolidado = included.reduce(
                    (sum, bu) => sum + cumulativeByBU[bu],
                    0,
                );
                const totalGoal = included.reduce((sum, bu) => sum + (goalsByBU[bu] ?? 0), 0);
                result.meta_consolidada = totalGoal > 0 ? (totalGoal * day) / daysInMonth : 0;
            }

            return result;
        });

        const lastActivityDate = dailyActivities.reduce<string | null>((latest, activity) => {
            const dateKey = format(activity.dataDisparo, 'yyyy-MM-dd');
            return !latest || dateKey > latest ? dateKey : latest;
        }, null);
        const lastExternalB2CDate = b2cHasExternal
            ? Array.from(b2cByDate.entries()).reduce<string | null>(
                (latest, [dateKey, value]) => value > 0 && (!latest || dateKey > latest) ? dateKey : latest,
                null,
            )
            : null;
        const observedDates = [lastActivityDate, lastExternalB2CDate]
            .filter((value): value is string => Boolean(value))
            .sort();
        const lastObservedDate = observedDates[observedDates.length - 1] ?? null;
        const lastObservedIndex = lastObservedDate ? Number(lastObservedDate.slice(-2)) - 1 : -1;

        data.forEach((row, index) => {
            if (index > lastObservedIndex) {
                chartBUs.forEach((bu) => {
                    row[`realizado_${bu}`] = null;
                    row[`atingimento_${bu}`] = null;
                });
                row.realizado_consolidado = null;
            }
        });

        const totalsByBU = Object.fromEntries(chartBUs.map((bu) => {
            const lastValue = lastObservedIndex >= 0 ? data[lastObservedIndex]?.[`realizado_${bu}`] : 0;
            return [bu, Number(lastValue) || 0];
        })) as Record<AcquisitionBU, number>;

        return { data, totalsByBU, goalsByBU, lastObservedIndex };
    }, [activities, chartBUs, currentGoal, currentMonth, dailyAnalysis, hasGranularGlobalFilters, isConsolidated, singleBU]);

    // Index historical CRM with the same non-date filters as the visible month.
    // Calendar subtraction deliberately leaves nonexistent days (e.g. 31/02) empty.
    const historical = useMemo(() => {
        const daily = new Map<string, ActivityAggregate>();
        const monthly = new Map<string, ActivityAggregate>();
        const dispatchCount = new Map<string, number>();
        allStoreActivities.forEach((activity) => {
            if (!activity.dataDisparo || Number.isNaN(activity.dataDisparo.getTime()) ||
                !chartBUs.includes(activity.bu as AcquisitionBU) ||
                !matchesGlobalFilters(activity, globalFilters)) return;
            const date = format(activity.dataDisparo, 'yyyy-MM-dd');
            dispatchCount.set(date, (dispatchCount.get(date) ?? 0) + 1);
            for (const [map, key] of [[daily, date], [monthly, date.slice(0, 7)]] as const) {
                const value = map.get(key) ?? { ...EMPTY_AGGREGATE };
                addAggregate(value, metricValue(activity));
                map.set(key, value);
            }
        });
        const external = new Map<string, number>();
        b2cData.forEach((row) => {
            if ((row.tipo || 'total').toLowerCase() !== 'total') return;
            const date = parseDate(row.data);
            if (!date) return;
            const key = format(date, 'yyyy-MM-dd');
            external.set(key, (external.get(key) ?? 0) + (Number(row.emissoes_b2c_total) || 0));
        });
        return { daily, monthly, external, dispatchCount };
    }, [allStoreActivities, b2cData, chartBUs, globalFilters]);

    const previousMonth = format(subMonths(new Date(`${currentMonth}-01T12:00:00`), 1), 'yyyy-MM');
    const previousLabel = format(new Date(`${previousMonth}-01T12:00:00`), 'MMM/yy', { locale: ptBR });
    const supportsPrevious = Boolean(singleBU || isConsolidated);
    const showPrevious = comparisonMode === 'previous' && supportsPrevious;
    const comparisonPacing = useMemo(() => {
        const days = new Date(Number(previousMonth.slice(0, 4)), Number(previousMonth.slice(5, 7)), 0).getDate();
        const externalCurrent = singleBU === 'B2C' && !hasGranularGlobalFilters &&
            dailyAnalysis.some((row) => row.data.startsWith(currentMonth) && row.emissoes_b2c_total > 0);
        const observed = externalCurrent ? historical.external : historical.daily;
        const lastDay = Math.max(0, ...Array.from(observed.keys())
            .filter((key) => key.startsWith(previousMonth))
            .map((key) => Number(key.slice(-2))));
        let cumulative = 0;
        return pacingData.data.map((row, index) => {
            const day = index + 1;
            const key = `${previousMonth}-${String(day).padStart(2, '0')}`;
            cumulative += externalCurrent ? historical.external.get(key) ?? 0 : historical.daily.get(key)?.cartoes ?? 0;
            return { ...row, previous_cards: day <= days && day <= lastDay ? cumulative : null };
        });
    }, [currentMonth, dailyAnalysis, hasGranularGlobalFilters, historical, pacingData.data, previousMonth, singleBU]);
    const comparisonCAC = useMemo(() => timeChartData.map((row) => {
        const date = new Date(`${String(row.data).slice(0, 10)}T12:00:00`);
        const previous = subMonths(date, 1);
        const sameDayExists = isMonthly || previous.getDate() === date.getDate();
        const key = format(previous, isMonthly ? 'yyyy-MM' : 'yyyy-MM-dd');
        const value = (isMonthly ? historical.monthly : historical.daily).get(key);
        return { ...row, previous_cac: sameDayExists && value && value.cartoes > 0 && value.custo > 0
            ? value.custo / value.cartoes : null };
    }), [historical, isMonthly, timeChartData]);
    // Mês anterior "fantasma" nas barras diárias: mesmo dia, mesmo recorte de filtros.
    const showGhost = showPrevious && !isMonthly;
    const ghostChartData = useMemo(() => {
        if (!showGhost) return timeChartData;
        return timeChartData.map((row) => {
            const date = new Date(`${String(row.data).slice(0, 10)}T12:00:00`);
            const previous = subMonths(date, 1);
            if (previous.getDate() !== date.getDate()) return { ...row, previous_propostas: null, previous_cartoes: null };
            const value = historical.daily.get(format(previous, 'yyyy-MM-dd'));
            return { ...row, previous_propostas: value?.propostas ?? 0, previous_cartoes: value?.cartoes ?? 0 };
        });
    }, [historical, showGhost, timeChartData]);
    const comparisonTotals = useMemo(() => {
        const externalCurrent = singleBU === 'B2C' && !hasGranularGlobalFilters &&
            dailyAnalysis.some((row) => row.data.startsWith(currentMonth) && row.emissoes_b2c_total > 0);
        const windowEndKey = format(comparisonWindow.previousEnd, 'yyyy-MM-dd');
        let untilCutoff = 0;
        let monthClose = 0;
        let dispatches = 0;
        let hasData = false;
        const days = new Date(Number(previousMonth.slice(0, 4)), Number(previousMonth.slice(5, 7)), 0).getDate();
        for (let day = 1; day <= days; day += 1) {
            const key = `${previousMonth}-${String(day).padStart(2, '0')}`;
            const cards = externalCurrent ? historical.external.get(key) ?? 0 : historical.daily.get(key)?.cartoes ?? 0;
            const sent = historical.dispatchCount.get(key) ?? 0;
            hasData = hasData || cards > 0 || sent > 0 || historical.external.has(key);
            monthClose += cards;
            if (key <= windowEndKey) {
                untilCutoff += cards;
                dispatches += sent;
            }
        }
        return {
            untilCutoff: hasData ? untilCutoff : null,
            monthClose: hasData ? monthClose : null,
            sample: externalCurrent ? Number.POSITIVE_INFINITY : dispatches,
        };
    }, [comparisonWindow.previousEnd, currentMonth, dailyAnalysis, hasGranularGlobalFilters, historical, previousMonth, singleBU]);
    const previousCards = comparisonTotals.untilCutoff;

    const singleSummary = useMemo(() => {
        const included = singleBU ? [singleBU] : chartBUs;
        const totalCards = included.reduce((sum, bu) => sum + (pacingData.totalsByBU[bu] ?? 0), 0);
        const goalCards = included.reduce((sum, bu) => sum + (pacingData.goalsByBU[bu] ?? 0), 0);
        return {
            totalCards,
            goalCards,
            progress: goalCards > 0 ? (totalCards / goalCards) * 100 : 0,
        };
    }, [chartBUs, pacingData.goalsByBU, pacingData.totalsByBU, singleBU]);

    const comparisonVariation = previousCards === null
        ? null
        : computeVariation(singleSummary.totalCards, previousCards, 'higher-better', comparisonTotals.sample);
    const closingNote = (() => {
        const close = comparisonTotals.monthClose;
        if (close === null || close <= 0 || comparisonWindow.isClosed) return null;
        const gap = close - singleSummary.totalCards;
        const closeText = `${previousLabel} fechou com ${close.toLocaleString('pt-BR')}`;
        return gap > 0
            ? `${closeText} · faltam ${gap.toLocaleString('pt-BR')} pra empatar`
            : `${closeText} · já passou o fechamento`;
    })();

    const selectedActivities = useMemo(() => {
        if (!selectedDate) return [];
        return activities.filter((activity) => {
            const activityDate = format(activity.dataDisparo, 'yyyy-MM-dd');
            return activityDate === selectedDate && (!selectedDrillBU || activity.bu === selectedDrillBU);
        });
    }, [activities, selectedDate, selectedDrillBU]);

    const openDailyResults = () => {
        setReportDeepLink({ mode: 'daily' });
        setTab('relatorio');
    };

    const handleChartClick = (event: any) => {
        if (isMonthly) return;
        const active = event?.activePayload?.[0];
        const payload = active?.payload;
        if (!payload?.data) return;

        const dataKey = String(active?.dataKey ?? '');
        const clickedBU = chartBUs.find((bu) => dataKey.endsWith(`_${bu}`)) ?? singleBU;
        setSelectedDrillBU(clickedBU ?? null);
        setSelectedDate(payload.data);
    };

    const handleDotClick = (props: any) => {
        if (isMonthly || !props?.payload?.data) return;
        setSelectedDrillBU(singleBU);
        setSelectedDate(props.payload.data);
    };

    const toggleSeries = (name: string) => {
        setSelectedSeries((current) => current === name ? null : name);
    };

    const profileSeriesForName = (name: string) =>
        dimensionSeries.find((series) => series.name === name);

    const isProfileSeriesActive = (name: string) => {
        const series = profileSeriesForName(name);
        if (!profile || !series || profileFilterValues.length === 0) return false;
        return profileFilterValues.some((value) => series.sourceNames.includes(value));
    };

    const isSeriesHidden = (name: string) => {
        const series = profileSeriesForName(name);
        if (profile && series && profileFilterValues.length > 0) {
            return !isProfileSeriesActive(name);
        }
        return Boolean(selectedSeries && selectedSeries !== name);
    };

    const handleLegendClick = (name: string) => {
        const profileSeries = profileSeriesForName(name);
        if (profile && profileSeries) {
            const currentValues = globalFilters[profileFilterField];
            const currentSelectionBelongsToSeries =
                currentValues.length > 0 &&
                currentValues.every((value) => profileSeries.sourceNames.includes(value));
            setGlobalFilters({
                [profileFilterField]: currentSelectionBelongsToSeries ? [] : profileSeries.sourceNames,
            });
            setSelectedSeries(null);
            return;
        }

        // Séries externas ou comparativas não correspondem a uma dimensão real de
        // `activities`; mantêm o comportamento visual local para não zerar o painel.
        toggleSeries(name);
    };

    const legendProps = {
        iconSize: 8,
        wrapperStyle: { fontSize: '10px', paddingTop: '5px' },
        onClick: (entry: any) => {
            const name = entry?.value ?? entry?.payload?.value;
            if (name) handleLegendClick(String(name));
        },
        formatter: (value: string) => (
            <span
                title={profileSeriesForName(value)
                    ? `${isProfileSeriesActive(value) ? 'Remover' : 'Aplicar'} filtro global`
                    : 'Destacar série no gráfico'}
                style={{
                    color: isSeriesHidden(value) ? '#cbd5e1' : '#475569',
                    cursor: 'pointer',
                    fontWeight: selectedSeries === value || isProfileSeriesActive(value) ? 700 : 400,
                }}
            >
                {value}
            </span>
        ),
    };

    const chartTooltip = (
        <ChartTooltip
            totalLabel={`Total no ${isMonthly ? 'mês' : 'dia'}`}
            formatValue={(value, entry) => {
                const name = String(entry?.name ?? '');
                if (name.includes('CAC')) return formatCurrency(value);
                if (name.includes('%') || name.includes('Conversão') || name.includes('Atingimento')) {
                    return `${value.toFixed(2).replace('.', ',')}%`;
                }
                return value.toLocaleString('pt-BR');
            }}
            formatTotal={(total) => total.toLocaleString('pt-BR')}
            isRate={(entry) => {
                const name = String(entry?.name ?? '');
                if (showGhost && name.endsWith(previousLabel)) return true;
                return name.includes('CAC') || name.includes('%') || name.includes('Conversão') || name.includes('Atingimento');
            }}
        />
    );

    useEffect(() => {
        if (!supportsPrevious) setComparisonMode('goal');
    }, [supportsPrevious]);

    const comparisonTooltip = <ChartTooltip showTotal={false}
        formatValue={(value, entry) => {
            const name = String(entry?.name ?? '');
            if (name.includes('CAC')) return formatCurrency(value);
            if (name.includes('Atingimento')) return `${value.toFixed(2).replace('.', ',')}%`;
            return value.toLocaleString('pt-BR');
        }}
        isRate={() => true} />;

    const renderModeControls = () => (
        <div className="flex flex-wrap items-center justify-end gap-2">
            <div role="group" aria-label="Referência dos gráficos" className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200/80 bg-slate-100/70 p-0.5">
                {([{ key: 'goal', label: 'Vs meta' }, { key: 'previous', label: 'Vs mês anterior' }] as const).map(({ key, label }) => (
                    <button key={key} type="button" aria-pressed={comparisonMode === key}
                        disabled={key === 'previous' && !supportsPrevious}
                        title={key === 'previous' && !supportsPrevious ? 'Selecione uma BU ou consolide B2B2C + Plurix para comparar o histórico.' : label}
                        onClick={() => setComparisonMode(key)}
                        className={`rounded-md px-3 py-1.5 text-[11px] font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 disabled:cursor-not-allowed disabled:opacity-40 ${comparisonMode === key ? 'bg-white text-slate-800 shadow-sm ring-1 ring-slate-200/60' : 'text-slate-500 hover:text-slate-800'}`}>
                        {label}
                    </button>
                ))}
            </div>
            {isMultiBU && (
                <div className="inline-flex items-center overflow-hidden rounded-md border border-slate-200 bg-white shadow-sm">
                    <button
                        type="button"
                        aria-pressed={!isConsolidated}
                        onClick={() => setMultiBUMode('comparison')}
                        className={`px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                            !isConsolidated ? 'bg-slate-800 text-white' : 'text-slate-500 hover:bg-slate-50'
                        }`}
                    >
                        Comparativo
                    </button>
                    <button
                        type="button"
                        aria-pressed={isConsolidated}
                        disabled={!canConsolidate}
                        onClick={() => canConsolidate && setMultiBUMode('consolidated')}
                        title={!canConsolidate
                            ? 'O total B2C pode compartilhar universo com B2B2C. Use o modo Comparativo.'
                            : 'Somar B2B2C e Plurix com taxas recalculadas'}
                        className={`border-l border-slate-200 px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                            isConsolidated
                                ? 'bg-cyan-600 text-white'
                                : canConsolidate
                                    ? 'text-slate-500 hover:bg-slate-50'
                                    : 'cursor-not-allowed bg-slate-50 text-slate-300'
                        }`}
                    >
                        Consolidado
                    </button>
                </div>
            )}

            {singleBU === 'B2C' && canUseB2CExternalSeries && (
                <div className="inline-flex items-center overflow-hidden rounded-md border border-slate-200 bg-white shadow-sm">
                    <button
                        type="button"
                        aria-pressed={showSerasa}
                        onClick={() => setShowSerasa((value) => !value)}
                        className={`px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                            showSerasa
                                ? 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                                : 'text-slate-500 hover:bg-slate-50'
                        }`}
                    >
                        Serasa API
                    </button>
                    <button
                        type="button"
                        aria-pressed={showOtherB2C}
                        onClick={() => {
                            setShowOtherB2C((value) => !value);
                            if (selectedSeries === 'Outros B2C') setSelectedSeries(null);
                        }}
                        className={`inline-flex items-center gap-1.5 border-l border-slate-200 px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                            showOtherB2C
                                ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                : 'text-slate-400 hover:bg-slate-50'
                        }`}
                    >
                        {showOtherB2C ? <Eye size={12} /> : <EyeOff size={12} />}
                        Outros B2C
                    </button>
                </div>
            )}
            {singleBU === 'B2C' && hasGranularGlobalFilters && (
                <span
                    className="rounded-md border border-cyan-100 bg-cyan-50 px-2.5 py-1.5 text-[10px] font-semibold text-cyan-700"
                    title="Serasa API e Outros B2C são contextos externos e não podem ser atribuídos ao filtro granular atual."
                >
                    Visão CRM filtrada
                </span>
            )}

            <div className="inline-flex items-center overflow-hidden rounded-md border border-slate-200 bg-white shadow-sm">
                {([
                    { key: 'monthly', label: 'Mensal' },
                    { key: 'daily', label: 'Diário' },
                ] as const).map(({ key, label }) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => setChartMode(key)}
                        aria-pressed={chartMode === key}
                        className={`border-l border-slate-200 px-3 py-1.5 text-[11px] font-semibold first:border-l-0 ${
                            chartMode === key
                                ? 'bg-emerald-600 text-white'
                                : 'text-slate-500 hover:bg-slate-50'
                        }`}
                    >
                        {label}
                    </button>
                ))}
            </div>
        </div>
    );

    if (rentab || chartBUs.length === 0) {
        const title = rentab ? 'Rentabilização fora desta leitura' : 'Seguros fora desta leitura';
        const description = rentab
            ? 'Os gráficos de metas, cartões e CAC são exclusivos da frente de Aquisição.'
            : 'Selecione B2C, B2B2C ou Plurix para visualizar metas e resultados de aquisição.';
        return (
            <div className="flex min-h-52 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center">
                <div className="max-w-md">
                    <Layers3 className="mx-auto mb-3 text-slate-400" size={24} />
                    <h3 className="text-sm font-semibold text-slate-700">{title}</h3>
                    <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p>
                </div>
            </div>
        );
    }

    const chartCardClass = 'flex h-52 flex-col rounded-lg border border-slate-200/90 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.06)]';
    const lineCommonProps = {
        type: 'linear' as const,
        connectNulls: false,
        strokeWidth: 2.25,
        strokeLinecap: 'square' as const,
        dot: { r: 2.5, strokeWidth: 1.5, stroke: '#fff' },
    };

    const excludedNotice = excludedBUs.length > 0
        ? `${excludedBUs.join(', ')} ${excludedBUs.length > 1 ? 'ficam' : 'fica'} fora destes gráficos`
        : null;

    return (
        <div className="mb-2">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                    {chartBUs.map((bu) => (
                        <span
                            key={bu}
                            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-600"
                        >
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: BU_ANALYTICS_PROFILES[bu].color }} />
                            {bu}
                        </span>
                    ))}
                    {excludedNotice && (
                        <span className="text-[10px] text-slate-400">{excludedNotice}</span>
                    )}
                </div>
                {renderModeControls()}
            </div>

            {showPrevious && (
                <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-slate-500" role="status">
                    <span className="inline-flex items-center gap-1.5"><span className="w-4 border-t-2" style={{ borderColor: profile?.color ?? '#0EA5E9' }} />Período selecionado</span>
                    <span className="inline-flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-emerald-500" />{`${previousLabel} · mesmos filtros · ${comparisonWindow.cutoffLabel}${isMonthly ? ' | CAC: mês anterior a cada ponto' : ''}`}</span>
                    {!comparisonPacing.some((row) => row.previous_cards !== null) && <span>Sem histórico de cartões no mês anterior para este recorte.</span>}
                    {!comparisonCAC.some((row) => row.previous_cac !== null) && <span>Sem CAC comparável no mês anterior.</span>}
                </div>
            )}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-4">
                    <div className={chartCardClass}>
                        <div className="mb-2 flex items-start justify-between gap-4">
                            <div className="min-w-0">
                                <ChartHeading
                                    title={
                                        showPrevious
                                            ? `ACUMULADO TOTAL CARTÕES ${singleBU ?? 'B2B2C + PLURIX'} VS MÊS ANTERIOR`
                                            : profile
                                            ? profile.accumulatedTitle
                                            : isConsolidated
                                                ? 'ACUMULADO TOTAL B2B2C + PLURIX VS META'
                                                : 'ATINGIMENTO ACUMULADO DA META POR BU'
                                    }
                                    helpText={
                                        showPrevious
                                            ? `Acumulados alinhados pelo dia do mês. Referência: ${previousLabel}; dias inexistentes ou posteriores à última observação ficam sem valor.`
                                            : profile || isConsolidated
                                            ? 'Realizado acumulado até o último dia observado versus a meta acumulada esperada.'
                                            : 'Cada BU é comparada contra sua própria meta; os percentuais não são somados.'
                                    }
                                    onClick={openDailyResults}
                                />
                                {(profile || isConsolidated) && (
                                    <div className="mt-0.5 flex items-baseline gap-2">
                                        <span className="text-xl font-bold text-slate-800">
                                            {singleSummary.totalCards.toLocaleString('pt-BR')}
                                        </span>
                                        <span className="text-xs text-slate-400">
                                            {showPrevious ? (previousCards === null ? 'Sem histórico comparável' : `/ ${previousCards.toLocaleString('pt-BR')} em ${previousLabel}`) : `/ ${singleSummary.goalCards.toLocaleString('pt-BR')}`}
                                        </span>
                                        {showPrevious && previousCards !== null && (
                                            <VariationBadge
                                                variation={comparisonVariation}
                                                suffix={comparisonWindow.cutoffLabel}
                                                title={`Mesmo recorte de filtros. ${previousLabel}: ${previousCards.toLocaleString('pt-BR')} cartões ${comparisonWindow.isClosed ? 'no mês inteiro' : comparisonWindow.cutoffLabel}`}
                                            />
                                        )}
                                    </div>
                                )}
                                {showPrevious && closingNote && (
                                    <p className="mt-0.5 text-[10px] text-slate-400">{closingNote}</p>
                                )}
                            </div>
                            {(profile || isConsolidated) && !showPrevious && (
                                <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                                    singleSummary.progress >= 100
                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                        : 'border-cyan-200 bg-cyan-50 text-cyan-700'
                                }`}>
                                    {singleSummary.progress.toFixed(1)}%
                                </span>
                            )}
                        </div>
                        <div className="min-h-0 flex-1">
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={showPrevious ? comparisonPacing : pacingData.data} onClick={handleChartClick} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
                                    <CartesianGrid stroke="#e8edf3" vertical={false} />
                                    <XAxis dataKey="displayDate" tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#94a3b8' }} minTickGap={18} />
                                    <YAxis
                                        tickLine={false}
                                        axisLine={false}
                                        tick={{ fontSize: 9, fill: '#94a3b8' }}
                                        width={44}
                                        tickFormatter={(value) => profile || isConsolidated ? formatCompact(value) : `${Number(value).toFixed(0)}%`}
                                    />
                                    <Tooltip content={comparisonTooltip} wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }} />
                                    {profile || isConsolidated ? (
                                        <>
                                            <Line
                                                {...lineCommonProps}
                                                dataKey={showPrevious ? "previous_cards" : "meta_consolidada"}
                                                name={showPrevious ? `Acumulado ${previousLabel}` : "Meta acumulada"}
                                                stroke="#10B981"
                                                strokeDasharray="5 4"
                                                dot={false}
                                            />
                                            <Line
                                                {...lineCommonProps}
                                                dataKey="realizado_consolidado"
                                                name="Realizado acumulado"
                                                stroke={profile?.color ?? '#2563EB'}
                                                dot={false}
                                            />
                                        </>
                                    ) : (
                                        <>
                                            <ReferenceLine
                                                y={100}
                                                stroke="#94A3B8"
                                                strokeDasharray="4 4"
                                                label={{ value: 'Meta', position: 'insideTopRight', fontSize: 9, fill: '#64748B' }}
                                            />
                                            {chartBUs.map((bu) => (
                                                <Line
                                                    key={bu}
                                                    {...lineCommonProps}
                                                    dataKey={`atingimento_${bu}`}
                                                    name={`Atingimento ${bu}`}
                                                    stroke={BU_ANALYTICS_PROFILES[bu].color}
                                                    hide={isSeriesHidden(`Atingimento ${bu}`)}
                                                />
                                            ))}
                                        </>
                                    )}
                                    {!profile && !isConsolidated && <Legend {...legendProps} />}
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    <div className={chartCardClass}>
                        <div className="mb-2">
                            <ChartHeading
                                title={
                                    profile
                                        ? profile.cacTitle
                                        : isConsolidated
                                            ? 'EVOLUÇÃO DE CAC CONSOLIDADO B2B2C + PLURIX'
                                            : 'EVOLUÇÃO DE CAC POR BU'
                                }
                                helpText="CAC recalculado como custo total dividido pelos cartões do período. Dias sem cartão ou custo permanecem como lacuna."
                                onClick={openDailyResults}
                            />
                        </div>
                        <div className="min-h-0 flex-1">
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={showPrevious ? comparisonCAC : timeChartData} onClick={handleChartClick} margin={{ top: 8, right: 8, left: -6, bottom: 0 }}>
                                    <CartesianGrid stroke="#e8edf3" vertical={false} />
                                    <XAxis dataKey="displayDate" tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#94a3b8' }} minTickGap={12} />
                                    <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#94a3b8' }} width={42} tickFormatter={(value) => `R$${Number(value).toFixed(0)}`} />
                                    <Tooltip content={comparisonTooltip} wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }} />
                                    {!showPrevious && profile && getCacGoal(currentGoal, profile.bu) > 0 && (
                                        <ReferenceLine
                                            y={getCacGoal(currentGoal, profile.bu)}
                                            stroke="#94A3B8"
                                            strokeDasharray="4 4"
                                            label={{ value: 'Limite', position: 'insideTopRight', fontSize: 9, fill: '#64748B' }}
                                        />
                                    )}
                                    {!showPrevious && !profile && !isConsolidated && chartBUs.map((bu) => {
                                        const cacGoal = getCacGoal(currentGoal, bu);
                                        return cacGoal > 0 ? (
                                            <ReferenceLine
                                                key={`cac-goal-${bu}`}
                                                y={cacGoal}
                                                stroke={BU_ANALYTICS_PROFILES[bu].color}
                                                strokeOpacity={0.45}
                                                strokeDasharray="3 4"
                                            />
                                        ) : null;
                                    })}
                                    {showPrevious && (
                                        <Line {...lineCommonProps} dataKey="previous_cac" name={isMonthly ? 'CAC do mês anterior' : `CAC ${previousLabel}`}
                                            stroke="#10B981" strokeDasharray="5 4" dot={false} />
                                    )}
                                    {profile ? (
                                        <Line
                                            {...lineCommonProps}
                                            dataKey="cac_single"
                                            name={isMonthly ? 'CAC do mês' : 'CAC do dia'}
                                            stroke={profile.color}
                                            dot={{ ...lineCommonProps.dot, fill: profile.color }}
                                            activeDot={{ r: 5, onClick: handleDotClick, fill: profile.color, stroke: '#fff', strokeWidth: 2 }}
                                        />
                                    ) : isConsolidated ? (
                                        <Line
                                            {...lineCommonProps}
                                            dataKey="cac_consolidado"
                                            name="CAC consolidado"
                                            stroke="#0EA5E9"
                                            dot={{ ...lineCommonProps.dot, fill: '#0EA5E9' }}
                                        />
                                    ) : (
                                        chartBUs.map((bu) => (
                                            <Line
                                                key={bu}
                                                {...lineCommonProps}
                                                dataKey={`cac_${bu}`}
                                                name={`CAC ${bu}`}
                                                stroke={BU_ANALYTICS_PROFILES[bu].color}
                                                dot={{ ...lineCommonProps.dot, fill: BU_ANALYTICS_PROFILES[bu].color }}
                                                hide={isSeriesHidden(`CAC ${bu}`)}
                                            />
                                        ))
                                    )}
                                    {!profile && !isConsolidated && <Legend {...legendProps} />}
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                    </div>
                </div>

                <div className="space-y-4">
                    <div className={chartCardClass}>
                        <div className="mb-2">
                            <ChartHeading
                                title={
                                    profile
                                        ? `${profile.proposalsTitle}${partnerTitleSuffix}`
                                        : isConsolidated
                                            ? 'EVOLUÇÃO DE PROPOSTAS B2B2C + PLURIX'
                                            : 'EVOLUÇÃO DE RESULTADOS POR BU'
                                }
                                helpText={
                                    profile
                                        ? `Propostas distribuídas por ${breakdownLabel}, limitadas às quatro séries mais relevantes.`
                                        : isConsolidated
                                            ? 'Propostas das BUs compatíveis, mantendo cada BU visível na composição.'
                                            : 'Cartões do período por BU em valores absolutos; use o atingimento para comparar ritmos.'
                                }
                                onClick={openDailyResults}
                            />
                        </div>
                        <div className="min-h-0 flex-1">
                            <ResponsiveContainer width="100%" height="100%">
                                {profile || isConsolidated ? (
                                    <ComposedChart data={ghostChartData} onClick={handleChartClick} barCategoryGap="30%" maxBarSize={18}>
                                        <CartesianGrid stroke="#e8edf3" vertical={false} />
                                        <XAxis dataKey="displayDate" tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#94a3b8' }} minTickGap={12} />
                                        <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#94a3b8' }} width={42} />
                                        <Tooltip content={chartTooltip} wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }} />
                                        <Legend {...legendProps} />
                                        {profile ? (
                                            <>
                                                {showSerasa && profile.bu === 'B2C' && canUseB2CExternalSeries ? (
                                                    <>
                                                        <Bar dataKey="propostas_crm" name="CRM B2C" stackId="a" fill={profile.color} hide={isSeriesHidden('CRM B2C')} />
                                                        <Bar dataKey="serasa_propostas" name="Serasa API" stackId="a" fill="#F59E0B" hide={isSeriesHidden('Serasa API')} />
                                                    </>
                                                ) : dimensionSeries.map((series, index) => (
                                                    <Bar
                                                        key={series.name}
                                                        dataKey={`dim_propostas_${index}`}
                                                        name={series.name}
                                                        stackId="a"
                                                        fill={series.color}
                                                        hide={isSeriesHidden(series.name)}
                                                    />
                                                ))}
                                                {profile.bu === 'B2C' && showOtherB2C && canUseB2CExternalSeries && (
                                                    <Bar dataKey="outros_propostas" name="Outros B2C" stackId="a" fill="#CBD5E1" hide={isSeriesHidden('Outros B2C')} />
                                                )}
                                            </>
                                        ) : chartBUs.map((bu) => (
                                            <Bar
                                                key={bu}
                                                dataKey={`propostas_${bu}`}
                                                name={bu}
                                                stackId="a"
                                                fill={BU_ANALYTICS_PROFILES[bu].color}
                                                hide={isSeriesHidden(bu)}
                                            />
                                        ))}
                                        {showGhost && (
                                            <Line type="linear" dataKey="previous_propostas" name={`Propostas ${previousLabel}`} stroke="#10B981" strokeWidth={1.5} strokeDasharray="4 3" dot={false} connectNulls={false} isAnimationActive={false} />
                                        )}
                                    </ComposedChart>
                                ) : (
                                    <LineChart data={timeChartData} onClick={handleChartClick}>
                                        <CartesianGrid stroke="#e8edf3" vertical={false} />
                                        <XAxis dataKey="displayDate" tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#94a3b8' }} minTickGap={12} />
                                        <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#94a3b8' }} width={42} />
                                        <Tooltip content={chartTooltip} wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }} />
                                        <Legend {...legendProps} />
                                        {chartBUs.map((bu) => (
                                            <Line
                                                key={bu}
                                                {...lineCommonProps}
                                                dataKey={`cartoes_${bu}`}
                                                name={bu}
                                                stroke={BU_ANALYTICS_PROFILES[bu].color}
                                                dot={{ ...lineCommonProps.dot, fill: BU_ANALYTICS_PROFILES[bu].color }}
                                                hide={isSeriesHidden(bu)}
                                            />
                                        ))}
                                    </LineChart>
                                )}
                            </ResponsiveContainer>
                        </div>
                    </div>

                    <div className={chartCardClass}>
                        <div className="mb-2">
                            <ChartHeading
                                title={
                                    profile
                                        ? `${profile.emissionsTitle}${partnerTitleSuffix}`
                                        : isConsolidated
                                            ? 'EVOLUÇÃO DE EMISSÕES B2B2C + PLURIX'
                                            : 'CONVERSÃO DO FUNIL POR BU'
                                }
                                helpText={
                                    profile
                                        ? `Cartões emitidos distribuídos por ${breakdownLabel}.`
                                        : isConsolidated
                                            ? 'Cartões emitidos por BU; o total é a soma apenas das BUs compatíveis.'
                                            : 'Conversão recalculada como cartões divididos pela base entregue, sem média de percentuais.'
                                }
                                onClick={openDailyResults}
                            />
                        </div>
                        <div className="min-h-0 flex-1">
                            <ResponsiveContainer width="100%" height="100%">
                                {profile || isConsolidated ? (
                                    <ComposedChart data={ghostChartData} onClick={handleChartClick} barCategoryGap="30%" maxBarSize={18}>
                                        <CartesianGrid stroke="#e8edf3" vertical={false} />
                                        <XAxis dataKey="displayDate" tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#94a3b8' }} minTickGap={12} />
                                        <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#94a3b8' }} width={42} />
                                        <Tooltip content={chartTooltip} wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }} />
                                        <Legend {...legendProps} />
                                        {profile ? (
                                            <>
                                                {showSerasa && profile.bu === 'B2C' && canUseB2CExternalSeries ? (
                                                    <>
                                                        <Bar dataKey="cartoes_crm" name="CRM B2C" stackId="a" fill={profile.color} hide={isSeriesHidden('CRM B2C')} />
                                                        <Bar dataKey="serasa_cartoes" name="Serasa API" stackId="a" fill="#F59E0B" hide={isSeriesHidden('Serasa API')} />
                                                    </>
                                                ) : dimensionSeries.map((series, index) => (
                                                    <Bar
                                                        key={series.name}
                                                        dataKey={`dim_cartoes_${index}`}
                                                        name={series.name}
                                                        stackId="a"
                                                        fill={series.color}
                                                        hide={isSeriesHidden(series.name)}
                                                    />
                                                ))}
                                                {profile.bu === 'B2C' && showOtherB2C && canUseB2CExternalSeries && (
                                                    <Bar dataKey="outros_cartoes" name="Outros B2C" stackId="a" fill="#CBD5E1" hide={isSeriesHidden('Outros B2C')} />
                                                )}
                                            </>
                                        ) : chartBUs.map((bu) => (
                                            <Bar
                                                key={bu}
                                                dataKey={`cartoes_${bu}`}
                                                name={bu}
                                                stackId="a"
                                                fill={BU_ANALYTICS_PROFILES[bu].color}
                                                hide={isSeriesHidden(bu)}
                                            />
                                        ))}
                                        {showGhost && (
                                            <Line type="linear" dataKey="previous_cartoes" name={`Emissões ${previousLabel}`} stroke="#10B981" strokeWidth={1.5} strokeDasharray="4 3" dot={false} connectNulls={false} isAnimationActive={false} />
                                        )}
                                    </ComposedChart>
                                ) : (
                                    <LineChart data={timeChartData} onClick={handleChartClick}>
                                        <CartesianGrid stroke="#e8edf3" vertical={false} />
                                        <XAxis dataKey="displayDate" tickLine={false} axisLine={false} tick={{ fontSize: 9, fill: '#94a3b8' }} minTickGap={12} />
                                        <YAxis
                                            tickLine={false}
                                            axisLine={false}
                                            tick={{ fontSize: 9, fill: '#94a3b8' }}
                                            width={42}
                                            tickFormatter={(value) => `${Number(value).toFixed(2)}%`}
                                        />
                                        <Tooltip content={chartTooltip} wrapperStyle={{ pointerEvents: 'none', zIndex: 20 }} />
                                        <Legend {...legendProps} />
                                        {chartBUs.map((bu) => (
                                            <Line
                                                key={bu}
                                                {...lineCommonProps}
                                                dataKey={`conversao_${bu}`}
                                                name={`Conversão ${bu}`}
                                                stroke={BU_ANALYTICS_PROFILES[bu].color}
                                                dot={{ ...lineCommonProps.dot, fill: BU_ANALYTICS_PROFILES[bu].color }}
                                                hide={isSeriesHidden(`Conversão ${bu}`)}
                                            />
                                        ))}
                                    </LineChart>
                                )}
                            </ResponsiveContainer>
                        </div>
                    </div>
                </div>
            </div>

            <div className="mt-5">
                <LoopAttention placement="planner" goalNotice={currentGoal?.herdada_de ? onVisibilityChange => <InheritedGoalNotice goal={currentGoal} onVisibilityChange={onVisibilityChange} /> : undefined} />
            </div>

            <DailyDetailsModal
                date={selectedDate ? new Date(`${selectedDate}T12:00:00`) : null}
                activities={selectedActivities}
                onClose={() => {
                    setSelectedDate(null);
                    setSelectedDrillBU(null);
                }}
            />
        </div>
    );
};
