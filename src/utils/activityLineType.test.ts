import { describe, expect, it } from 'vitest';
import { classifyActivityLine } from './activityLineType';
import { mapSqlToActivity } from './activitySqlMapper';

const row = (name: string) => ({
  'Activity name / Taxonomia': name,
  'Data de Disparo': '2026-11-10',
  BU: 'B2C', Canal: 'WhatsApp', Segmento: 'Abandonados', jornada: 'J',
  'Base Total': 100, 'Base Acionável': 90,
  'Cartões Gerados': 4, Aprovados: 6, Propostas: 9,
  'Custo Total Campanha': 37.8, CAC: 9.45, 'Taxa de Conversão': 0.04,
});

describe('classifyActivityLine', () => {
  it('reconhece respostas de opt-out pelo nome', () => {
    expect(classifyActivityLine('afz_x_wpp_resposta_optout_teste')).toBe('resposta_optout');
    expect(classifyActivityLine('afz_x_resposta_opt_out')).toBe('resposta_optout');
    expect(classifyActivityLine('afz_x_resposta_sem_interesse')).toBe('resposta_optout');
  });
  it('trata o resto como toque de régua', () => {
    expect(classifyActivityLine('afz_x_wpp_toque_teste')).toBe('toque');
    expect(classifyActivityLine(undefined)).toBe('toque');
  });
});

describe('mapSqlToActivity com opt-out', () => {
  it('zera custo, CAC e resultados nos KPIs, mas preserva o raw', () => {
    const a = mapSqlToActivity(row('afz_x_wpp_resposta_optout_teste'));
    expect(a.tipoLinha).toBe('resposta_optout');
    expect(a.kpis.custoTotal).toBe(0);
    expect(a.kpis.cac).toBe(0);
    expect(a.kpis.cartoes).toBe(0);
    expect(a.kpis.aprovados).toBe(0);
    expect(a.kpis.propostas).toBe(0);
    expect(a.raw['Cartões Gerados']).toBe(4);
    expect(a.raw['Custo Total Campanha']).toBe(37.8);
  });
  it('não mexe num toque de régua', () => {
    const a = mapSqlToActivity(row('afz_x_wpp_toque_teste'));
    expect(a.tipoLinha).toBe('toque');
    expect(a.kpis.custoTotal).toBe(37.8);
    expect(a.kpis.cartoes).toBe(4);
  });
});

import { deriveActivityMetrics } from './activityMetrics';

describe('deriveActivityMetrics com opt-out', () => {
  it('não recalcula custo a partir da base quando a linha é resposta de opt-out', () => {
    const r = row('afz_x_wpp_resposta_optout_teste');
    delete (r as Record<string, unknown>)['Custo Total Campanha'];
    const m = deriveActivityMetrics(mapSqlToActivity(r));
    expect(m.custoTotal).toBe(0);
    expect(m.cartoes).toBe(0);
  });
});
