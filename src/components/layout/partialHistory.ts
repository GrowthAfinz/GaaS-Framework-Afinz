/** Cobertura do histórico de uma frente, gravada pela restauração em public.gaas_data_coverage. */
export interface DataCoverage {
    scope: 'aquisicao' | 'rentabilizacao';
    status: 'partial' | 'complete';
    snapshot_at: string;
    period_start: string | null;
    period_end: string | null;
    restored: number;
    pending: number;
    note: string | null;
}

/** Abas em que a frente de Aquisição lê public.activities. */
export const ACQUISITION_TABS = new Set(['launch', 'relatorio', 'resultados', 'jornada', 'explorador', 'orientador', 'funil-aquisicao']);

const int = (n: number) => n.toLocaleString('pt-BR');
const day = (iso: string) => {
    const [y, m, d] = iso.slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
};

/** Texto do aviso; null quando o histórico está completo ou a linha não existe. */
export function partialHistoryText(row: DataCoverage | null | undefined): { title: string; body: string } | null {
    if (!row || row.status !== 'partial') return null;
    const period = row.period_start && row.period_end ? ` (disparos de ${day(row.period_start)} a ${day(row.period_end)})` : '';
    const note = row.note ? ` ${row.note}.` : '';
    return {
        title: 'Histórico parcial de Aquisição',
        body: `Base restaurada da cópia de ${day(row.snapshot_at)}${period}: ${int(row.restored)} disparos restaurados e ${int(row.pending)} pendentes de revisão. `
            + `Os pendentes ainda não entram nos totais, então ausência de dados aqui não é zero de produção.${note}`,
    };
}
