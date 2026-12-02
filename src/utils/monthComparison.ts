import { endOfDay, endOfMonth, format, isSameDay, startOfDay, subMonths } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import type { FilterState } from '../types/framework';

/**
 * Janela da comparação "Vs mês anterior" do Launch Planner.
 *
 * Regra única, usada pelos cards de KPI e pelo gráfico acumulado:
 * - mês fechado (fim do período já passou): mês inteiro contra mês anterior inteiro;
 * - mês aberto: do início até o corte (hoje ou o último dia com disparo, o que vier antes),
 *   contra o mesmo trecho do mês anterior. Quando o corte cai no último dia do mês,
 *   o anterior vai até o próprio último dia (30/11 compara com 31/10, não 30/10).
 */
export interface MonthComparisonWindow {
    currentStart: Date;
    currentEnd: Date;
    previousStart: Date;
    previousEnd: Date;
    previousMonth: string;
    previousLabel: string;
    isClosed: boolean;
    cutoffLabel: string;
}

interface ResolveWindowInput {
    startDate: Date;
    endDate: Date;
    lastObservedDate: Date | null;
    today?: Date;
}

export const resolveMonthComparisonWindow = ({
    startDate,
    endDate,
    lastObservedDate,
    today = new Date(),
}: ResolveWindowInput): MonthComparisonWindow => {
    const isClosed = endOfDay(endDate) < startOfDay(today);
    let cutoff = endDate;
    if (!isClosed) {
        const candidates = [endDate, today, lastObservedDate ?? today];
        cutoff = candidates.reduce((min, date) => (date < min ? date : min));
        if (cutoff < startDate) cutoff = startDate;
    }

    const cutoffIsMonthEnd = isSameDay(cutoff, endOfMonth(cutoff));
    const previousStart = startOfDay(subMonths(startDate, 1));
    const previousEnd = endOfDay(cutoffIsMonthEnd ? endOfMonth(subMonths(cutoff, 1)) : subMonths(cutoff, 1));

    return {
        currentStart: startOfDay(startDate),
        currentEnd: endOfDay(cutoff),
        previousStart,
        previousEnd,
        previousMonth: format(previousStart, 'yyyy-MM'),
        previousLabel: format(previousStart, 'MMM/yy', { locale: ptBR }),
        isClosed,
        cutoffLabel: isClosed && cutoffIsMonthEnd
            ? 'mês fechado'
            : `até dia ${format(cutoff, 'd')}`,
    };
};

export type VariationPolarity = 'higher-better' | 'lower-better' | 'neutral';
export type VariationTone = 'good' | 'bad' | 'neutral' | 'muted';

export interface Variation {
    pct: number;
    direction: 'up' | 'down' | 'flat';
    tone: VariationTone;
}

/** Amostras menores que isto no mês anterior não sustentam um % confiável. */
export const MIN_COMPARABLE_DISPATCHES = 3;

export const computeVariation = (
    current: number,
    previous: number,
    polarity: VariationPolarity = 'higher-better',
    previousSampleSize = Number.POSITIVE_INFINITY,
): Variation | null => {
    if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
    const pct = ((current - previous) / previous) * 100;
    const direction = Math.abs(pct) < 0.05 ? 'flat' : pct > 0 ? 'up' : 'down';
    let tone: VariationTone = 'neutral';
    if (previousSampleSize < MIN_COMPARABLE_DISPATCHES) tone = 'muted';
    else if (direction !== 'flat' && polarity !== 'neutral') {
        const improved = polarity === 'higher-better' ? direction === 'up' : direction === 'down';
        tone = improved ? 'good' : 'bad';
    }
    return { pct, direction, tone };
};

export const formatVariationPct = (pct: number) =>
    `${Math.abs(pct).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const humanize = (value: string) => value.replace(/_/g, ' ').trim();

const describeValues = (values: string[], singular: string, plural: string) => {
    if (values.length === 0) return null;
    if (values.length <= 2) return values.map(humanize).join(' + ');
    return `${values.length} ${values.length === 1 ? singular : plural}`;
};

/** Texto curto do recorte ativo: "Plurix · Recencia de Compra · E-mail". */
export const describeComparisonScope = (bus: string[], filters: FilterState) => [
    bus.length > 0 ? bus.join(' + ') : 'Todas as BUs',
    describeValues(filters.segmentos, 'segmento', 'segmentos'),
    describeValues(filters.parceiros, 'parceiro', 'parceiros'),
    describeValues(filters.canais, 'canal', 'canais'),
    describeValues(filters.jornadas, 'jornada', 'jornadas'),
    describeValues(filters.subgrupos ?? [], 'subgrupo', 'subgrupos'),
].filter((part): part is string => Boolean(part)).join(' · ');
