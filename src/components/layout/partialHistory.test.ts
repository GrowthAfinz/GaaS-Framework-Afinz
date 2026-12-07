import { describe, expect, it } from 'vitest';
import { partialHistoryText, type DataCoverage } from './partialHistory';

const row: DataCoverage = {
    scope: 'aquisicao', status: 'partial', snapshot_at: '2026-12-01T19:06:44+00:00',
    period_start: '2025-01-01', period_end: '2026-11-30', restored: 6794, pending: 4930, note: null,
};

describe('partialHistoryText', () => {
    it('shows copy date, period, restored and pending totals', () => {
        const text = partialHistoryText(row);
        expect(text?.title).toBe('Histórico parcial de Aquisição');
        expect(text?.body).toContain('cópia de 01/12/2026');
        expect(text?.body).toContain('01/01/2025 a 30/11/2026');
        expect(text?.body).toContain('6.794 disparos restaurados e 4.930 pendentes');
        expect(text?.body).toContain('não é zero de produção');
    });
    it('hides when complete or missing', () => {
        expect(partialHistoryText({ ...row, status: 'complete' })).toBeNull();
        expect(partialHistoryText(null)).toBeNull();
    });
});
