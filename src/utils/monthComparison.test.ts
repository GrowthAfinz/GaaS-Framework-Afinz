import { describe, expect, it } from 'vitest';
import { format } from 'date-fns';
import {
    computeVariation,
    describeComparisonScope,
    resolveMonthComparisonWindow,
} from './monthComparison';
import type { FilterState } from '../types/framework';

const d = (iso: string) => new Date(`${iso}T12:00:00`);
const ymd = (date: Date) => format(date, 'yyyy-MM-dd');

describe('resolveMonthComparisonWindow', () => {
    it('compara mês fechado inteiro contra o mês anterior inteiro', () => {
        const window = resolveMonthComparisonWindow({
            startDate: d('2026-11-01'),
            endDate: d('2026-11-30'),
            lastObservedDate: d('2026-11-27'),
            today: d('2026-12-02'),
        });
        expect(window.isClosed).toBe(true);
        expect(ymd(window.previousStart)).toBe('2026-10-01');
        expect(ymd(window.previousEnd)).toBe('2026-10-31');
        expect(window.cutoffLabel).toBe('mês fechado');
        expect(window.previousLabel).toBe('out/26');
    });

    it('corta mês aberto no menor entre hoje e o último disparo', () => {
        const window = resolveMonthComparisonWindow({
            startDate: d('2026-12-01'),
            endDate: d('2026-12-31'),
            lastObservedDate: d('2026-12-20'),
            today: d('2026-12-10'),
        });
        expect(window.isClosed).toBe(false);
        expect(ymd(window.currentEnd)).toBe('2026-12-10');
        expect(ymd(window.previousEnd)).toBe('2026-11-10');
        expect(window.cutoffLabel).toBe('até dia 10');
    });

    it('usa o último disparo quando ele vem antes de hoje', () => {
        const window = resolveMonthComparisonWindow({
            startDate: d('2026-12-01'),
            endDate: d('2026-12-31'),
            lastObservedDate: d('2026-12-04'),
            today: d('2026-12-10'),
        });
        expect(ymd(window.previousEnd)).toBe('2026-11-04');
    });

    it('fecha março contra fevereiro inteiro sem estourar o dia', () => {
        const window = resolveMonthComparisonWindow({
            startDate: d('2026-03-01'),
            endDate: d('2026-03-31'),
            lastObservedDate: null,
            today: d('2026-04-05'),
        });
        expect(ymd(window.previousEnd)).toBe('2026-02-28');
    });
});

describe('computeVariation', () => {
    it('sem base no mês anterior não gera variação', () => {
        expect(computeVariation(10, 0)).toBeNull();
    });

    it('CAC menor é melhora', () => {
        expect(computeVariation(80, 100, 'lower-better')).toMatchObject({ direction: 'down', tone: 'good' });
        expect(computeVariation(120, 100, 'lower-better')).toMatchObject({ direction: 'up', tone: 'bad' });
    });

    it('amostra pequena fica apagada', () => {
        expect(computeVariation(120, 100, 'higher-better', 2)?.tone).toBe('muted');
    });

    it('custo é neutro', () => {
        expect(computeVariation(120, 100, 'neutral')?.tone).toBe('neutral');
    });
});

describe('describeComparisonScope', () => {
    it('resume BU e filtros ativos', () => {
        const filters: FilterState = {
            bu: [], canais: [], jornadas: [], segmentos: ['Recencia_de_Compra'],
            parceiros: [], subgrupos: [], ofertas: [], disparado: 'Todos',
        };
        expect(describeComparisonScope(['Plurix'], filters)).toBe('Plurix · Recencia de Compra');
        expect(describeComparisonScope([], { ...filters, segmentos: [], canais: ['E-mail', 'SMS', 'WhatsApp'] }))
            .toBe('Todas as BUs · 3 canais');
    });
});
