import React, { useMemo, useEffect } from 'react';
import { CalendarData } from '../../types/framework';
import { CalendarSummary } from './CalendarSummary';
import { KPIOverview } from './KPIOverview';
import { LaunchPlannerKPIs } from './LaunchPlannerKPIs';
import { useAppStore } from '../../store/useAppStore';
import { usePeriod } from '../../contexts/PeriodContext';
import { useBU } from '../../contexts/BUContext';
import { format, startOfMonth, endOfMonth } from 'date-fns';
import { differenceInDays, subDays, isWithinInterval } from 'date-fns';
import { describeComparisonScope, resolveMonthComparisonWindow } from '../../utils/monthComparison';

export type PlannerComparisonMode = 'goal' | 'previous';

const parseB2CDate = (value: string | Date) =>
    typeof value === 'string' ? new Date(`${value}T12:00:00`) : new Date(value);

interface DashboardLayoutProps {
    data: CalendarData;
    onActivityUpdate?: (activityId: string, newDate: Date) => void;
    onDayClick?: (date: Date) => void;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({ data, onDayClick }) => {
    const [displayDate, setDisplayDate] = React.useState(new Date());
    const { goals, b2cData } = useAppStore();
    const globalFilters = useAppStore((state) => state.viewSettings.filtrosGlobais);
    const { startDate, endDate, compareEnabled, setPeriod } = usePeriod();
    const { selectedBUs } = useBU();
    const [comparisonMode, setComparisonMode] = React.useState<PlannerComparisonMode>('goal');
    const monthCompare = comparisonMode === 'previous';

    useEffect(() => {
        if (endDate && format(endDate, 'yyyy-MM') !== format(displayDate, 'yyyy-MM')) {
            setDisplayDate(endDate);
        }
    }, [endDate]);

    const handleMonthChange = (newDate: Date) => {
        setDisplayDate(newDate);
        setPeriod(startOfMonth(newDate), endOfMonth(newDate), 'custom');
    };

    const allActivities = useMemo(() => Object.values(data).flat(), [data]);

    const currentPeriodActivities = useMemo(() => {
        return allActivities.filter(a => {
            if (!a.dataDisparo || isNaN(a.dataDisparo.getTime())) return false;
            return isWithinInterval(a.dataDisparo, { start: startDate, end: endDate });
        });
    }, [allActivities, startDate, endDate]);

    const currentB2CData = useMemo(() => {
        return b2cData.filter(d => {
            const date = parseB2CDate(d.data);
            if (isNaN(date.getTime())) return false;
            return isWithinInterval(date, { start: startDate, end: endDate });
        });
    }, [b2cData, startDate, endDate]);

    // Janela única do "Vs mês anterior": a mesma regra vale para cards e gráfico.
    const comparisonWindow = useMemo(() => {
        const lastObservedDate = currentPeriodActivities.reduce<Date | null>(
            (latest, activity) => (!latest || activity.dataDisparo > latest ? activity.dataDisparo : latest),
            null,
        );
        return resolveMonthComparisonWindow({ startDate, endDate, lastObservedDate });
    }, [currentPeriodActivities, startDate, endDate]);

    const previousPeriodActivities = useMemo(() => {
        if (monthCompare) {
            const { previousStart, previousEnd } = comparisonWindow;
            return allActivities.filter(a => {
                if (!a.dataDisparo || isNaN(a.dataDisparo.getTime())) return false;
                return isWithinInterval(a.dataDisparo, { start: previousStart, end: previousEnd });
            });
        }
        if (!compareEnabled) return [];

        const duration = differenceInDays(endDate, startDate) + 1;
        const prevStart = subDays(startDate, duration);
        const prevEnd = subDays(endDate, duration);

        return allActivities.filter(a => {
            if (!a.dataDisparo || isNaN(a.dataDisparo.getTime())) return false;
            return isWithinInterval(a.dataDisparo, { start: prevStart, end: prevEnd });
        });
    }, [allActivities, startDate, endDate, compareEnabled, monthCompare, comparisonWindow]);

    const previousB2CData = useMemo(() => {
        if (!monthCompare) return [];
        const { previousStart, previousEnd } = comparisonWindow;
        return b2cData.filter(d => {
            const date = parseB2CDate(d.data);
            if (isNaN(date.getTime())) return false;
            return isWithinInterval(date, { start: previousStart, end: previousEnd });
        });
    }, [b2cData, monthCompare, comparisonWindow]);

    const comparisonScope = useMemo(
        () => describeComparisonScope(selectedBUs, globalFilters),
        [selectedBUs, globalFilters],
    );

    return (
        <div className="flex h-[calc(var(--screen-h)-80px)] gap-3 p-3 bg-slate-50 overflow-hidden">
            <div className="w-1/3 min-w-[320px] flex flex-col gap-2 self-start">
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <CalendarSummary
                        data={data}
                        onDayClick={onDayClick}
                        displayDate={displayDate}
                        onMonthChange={handleMonthChange}
                    />
                </div>
            </div>

            <div className="flex-1 flex flex-col overflow-y-auto pr-1 gap-3">
                <div className="flex items-center justify-between mb-1" />

                <div>
                    <h3 className="text-xs font-bold text-slate-500 uppercase mb-1.5 flex justify-between items-center">
                        <span>KPIs</span>
                        {monthCompare ? (
                            <span
                                className="flex min-w-0 items-center gap-2 normal-case"
                                title={`Mesmos filtros da tela aplicados aos dois meses. ${comparisonWindow.isClosed ? 'Mês fechado contra mês anterior inteiro.' : 'Os dois meses cortados no mesmo dia.'}`}
                            >
                                <span className="truncate rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold tracking-normal text-slate-600">
                                    {`${comparisonScope} · vs ${comparisonWindow.previousLabel} · ${comparisonWindow.cutoffLabel}`}
                                </span>
                                <span className="hidden shrink-0 text-[10px] font-medium tracking-normal text-slate-400 xl:inline">
                                    <span className="text-emerald-600">▲▼ melhorou</span>
                                    {' · '}
                                    <span className="text-rose-600">▲▼ piorou</span>
                                </span>
                            </span>
                        ) : compareEnabled && (
                            <span className="text-[10px] text-cyan-700 bg-cyan-100 px-2 py-0.5 rounded-full">
                                Comparando com periodo anterior
                            </span>
                        )}
                    </h3>
                    <KPIOverview
                        activities={currentPeriodActivities}
                        previousActivities={previousPeriodActivities}
                        b2cData={currentB2CData}
                        previousB2CData={previousB2CData}
                        comparisonLabel={monthCompare ? `vs ${comparisonWindow.previousLabel} · ${comparisonWindow.cutoffLabel}` : 'vs período anterior'}
                    />
                </div>

                <div className="flex-1">
                    <h3 className="text-xs font-bold text-slate-500 uppercase mb-1.5 flex items-center gap-2">
                        Metas & Resultados
                    </h3>
                    <LaunchPlannerKPIs
                        activities={currentPeriodActivities}
                        goals={goals}
                        currentMonth={format(startDate, 'yyyy-MM')}
                        comparisonMode={comparisonMode}
                        onComparisonModeChange={setComparisonMode}
                        comparisonWindow={comparisonWindow}
                    />
                </div >
            </div >
        </div >
    );
};
