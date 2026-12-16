import { describe, expect, it, vi } from 'vitest';

// O hook só usa useMemo; aqui ele roda como função pura.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useMemo: (fn: () => unknown) => fn(), useCallback: (fn: unknown) => fn }));
import { useAdvancedFilters } from './useAdvancedFilters';
import type { Activity, CalendarData, FilterState } from '../types/framework';

const act = (id: string, tipoLinha: Activity['tipoLinha']) =>
  ({ id, bu: 'B2C', canal: 'WhatsApp', jornada: 'J', segmento: 'S', parceiro: 'P', subgrupo: '', tipoLinha, dataDisparo: new Date('2026-12-01') }) as unknown as Activity;

const data: CalendarData = { '2026-12-01': [act('a', 'toque'), act('b', 'resposta_optout')] };
const base: FilterState = { bu: [], canais: [], jornadas: [], segmentos: [], parceiros: [], subgrupos: [], ofertas: [], disparado: 'Todos' };

describe('filtro ocultar opt-out', () => {
  it('mantém tudo por padrão e esconde só as respostas de opt-out quando ligado', () => {
    const off = useAdvancedFilters(data, base);
    expect(off.filteredData['2026-12-01']).toHaveLength(2);
    const on = useAdvancedFilters(data, { ...base, ocultarOptOut: true });
    expect(on.filteredData['2026-12-01'].map(a => a.id)).toEqual(['a']);
  });
});
