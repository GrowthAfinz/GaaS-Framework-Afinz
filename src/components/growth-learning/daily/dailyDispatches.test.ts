import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadDailyDispatches } from './dailyDispatchesService';
import { dispatchFacet, groupDispatchDays, sourceSum } from './dailyDispatchesModel';

type RecordRow = Record<string, unknown>;
const db = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  failed: new Set<string>(),
  limits: [] as string[],
}));

vi.mock('../../../services/supabaseClient', () => ({
  supabase: {
    from(table: string) {
      let cursor = '';
      let maximum = Infinity;
      let allowedBUs: string[] = [];
      const run = () => Promise.resolve(db.failed.has(table)
        ? { data: null, error: { message: 'indisponível' } }
        : { data: (db.rows[table] ?? []).filter(row => (!cursor || String(row.id) > cursor)
          && (!allowedBUs.length || allowedBUs.includes(String(row.BU)))).slice(0, maximum), error: null });
      const query = {
        select: () => query, order: () => query, gte: () => query, lt: () => query, abortSignal: () => query,
        limit: (n: number) => { maximum = n; return query; },
        gt: (_: string, id: string) => { cursor = id; return query; },
        in: (_: string, values: string[]) => { allowedBUs = values; return query; },
        returns: () => { db.limits.push(table + ':' + cursor); return run(); },
        then: (resolve: (value: Awaited<ReturnType<typeof run>>) => void) => run().then(resolve),
      };
      return query;
    },
  },
}));

const row = (id: number, extra: RecordRow = {}) => ({
  id: String(id).padStart(4, '0'), jornada: 'JOR_TESTE', BU: 'Plurix', Canal: 'WPP',
  'Data de Disparo': '2026-12-03T03:00:00Z', 'Activity name / Taxonomia': 'activity',
  'Base Acionável': 2, 'Cartões Gerados': 0, ...extra,
});
const load = (allowedBUs: string[] = []) => loadDailyDispatches('2026-12-01', '2026-12-31', new AbortController().signal, allowedBUs);

describe('Visão Daily Disparos', () => {
  beforeEach(() => {
    db.rows = {};
    db.failed.clear();
    db.limits.length = 0;
  });

  it('lê além da primeira página e preserva jornadas, segmentações e origens', async () => {
    db.rows.activities = Array.from({ length: 501 }, (_, i) => row(i + 1));
    db.rows.activities.push(row(502, { 'Data de Disparo': '2026-12-01T01:00:00Z' }));
    db.rows.rentabilizacao_activities = [row(1)];
    const result = await load();

    expect(db.limits).toContain('activities:0500');
    expect(result.rows).toHaveLength(502);
    const campaign = groupDispatchDays(result.rows).get('2026-12-03')?.campaigns.get('unmapped');
    expect(campaign?.journeys.size).toBe(2);
    expect([...campaign!.journeys.values()].map(journey => journey.rows.length)).toEqual([501, 1]);
    expect(result.rows.every(item => item.mapping === 'A classificar')).toBe(true);
  });

  it('mantém zeros e nulos distintos e limita a leitura ao escopo de BU bloqueado', async () => {
    db.rows.activities = [row(1), row(2, { 'Base Acionável': null }), row(3, { BU: 'B2C' })];
    const result = await load(['Plurix']);

    expect(result.rows).toHaveLength(2);
    expect(sourceSum(result.rows, 'base')).toEqual({ value: 2, partial: true });
    expect(sourceSum(result.rows, 'cards')).toEqual({ value: 0, partial: false });
  });

  it('separa respostas de opt-out no contador sem perder jornadas ou activities no board', async () => {
    db.rows.activities = [
      row(1),
      row(2, { 'Activity name / Taxonomia': 'afz_resposta_optout' }),
      row(3, { jornada: 'JOR_SO_OPTOUT', 'Activity name / Taxonomia': 'afz_resposta_sem_interesse' }),
    ];
    db.rows.crm_structure_cards = [{ id: '21d', title: 'Carrinho abandonado · 21D', archived: false }];
    db.rows.sfmc_journey_map = [{ journey: 'JOR_TESTE', card_id: '21d' }];
    const { rows } = await load();
    const day = groupDispatchDays(rows).get('2026-12-03');

    expect(day?.rows).toHaveLength(3);
    expect(day?.campaigns.get('card:21d')).toMatchObject({ activityCount: 1, optOutCount: 1 });
    expect(day?.campaigns.get('unmapped')).toMatchObject({ activityCount: 0, optOutCount: 1 });
    expect(day?.campaigns.get('unmapped')?.journeys.size).toBe(1);
  });

  it('prioriza vínculo manual e mantém a origem disponível quando a outra fonte falha', async () => {
    db.rows.activities = [row(1)];
    db.rows.crm_structure_cards = [{ id: 'manual', title: 'Vínculo aprovado', archived: false }];
    db.rows.sfmc_journey_map = [{ journey: 'JOR_TESTE', card_id: 'manual' }];
    db.rows.sfmc_consumo_rules = [{ pattern: 'TESTE', priority: 10, group_label: 'Testes' }];
    db.failed.add('rentabilizacao_activities');
    const result = await load();

    expect(result.failed).toEqual(['rentabilizacao']);
    expect(result.rows[0]).toMatchObject({ campaign: 'Vínculo aprovado', mapping: 'Campanha' });
  });
  it('exposes the extra fields and distinguishes template absence from a missing source column', async () => {
    db.rows.activities = [row(1, { Subgrupos: 'N/A', Promocional: 'Copa', Oferta: 'Vibe', 'Ordem de disparo': 0, template_id: 'tpl' }),
      row(2, { template_id: null })];
    db.rows.rentabilizacao_activities = [row(1)];
    const result = await load();
    expect(result.rows[0]).toMatchObject({ subgroup: 'N/A', promo: 'Copa', offer: 'Vibe', order: '0' });
    expect(result.rows.map(item => dispatchFacet(item, 'template').key)).toEqual(['filled', 'empty', 'unavailable']);
  });
});
