import { describe, expect, it } from 'vitest';
import { addDays } from '../../../components/growth-learning/daily/dailyModel';
import { findResultAlerts, pct, resultTitle, type DispatchRow } from './resultAlerts';

const CUT = '2026-12-20', TO = '2026-12-05';
const row = (day: string, base: number, cards: number, over: Partial<DispatchRow> = {}): DispatchRow =>
  ({ day, name: 'exemplo', journey: 'JOR_EXEMPLO', channel: 'WhatsApp', bu: 'B2C', segment: 'A', subgroup: '', offer: '', order: '1', base, cards, cost: base * 0.42, ...over });
const past = [14, 28, 42, 56].map(n => row(addDays(TO, -n), 10000, 340));
const edge = row(CUT, 1, 0, { journey: 'OUTRA' });

describe('jornada que piorou', () => {
  it('compara a quinzena madura com o normal da própria jornada', () => {
    const [r] = findResultAlerts([...past, row(TO, 10000, 320), row(TO, 10000, 100, { segment: 'B' }), edge]);
    expect(r.normal).toMatchObject({ base: 10000, cards: 340 }); expect(r.now).toMatchObject({ base: 20000, cards: 420 });
    expect(pct(r.normal.conversion)).toBe('3,4%'); expect(pct(r.now.conversion)).toBe('2,1%'); expect(r.now.cac).toBeCloseTo(20);
    expect(resultTitle(r)).toBe('Conversão caiu, mas vieram mais cartões');
    expect(r.points).toHaveLength(5); expect(r.where).toEqual(['Segmento B é novo e converteu 1,0%']);
  });
  it('ignora disparo que ainda não amadureceu', () => { expect(findResultAlerts([...past, row(TO, 10000, 340), row(addDays(TO, 1), 50000, 0), edge])).toEqual([]); });
  it('e-mail espera 30 dias', () => {
    const mail = past.map(r => ({ ...r, day: addDays(r.day, -15), channel: 'E-mail' }));
    expect(findResultAlerts([...mail, row(addDays(CUT, -30), 10000, 100, { channel: 'E-mail' }), edge])).toHaveLength(1);
    expect(findResultAlerts([...mail, row(addDays(CUT, -29), 10000, 100, { channel: 'E-mail' }), edge])).toEqual([]);
  });
  it('base pequena e resposta de opt-out não geram aviso', () => {
    expect(findResultAlerts([...past, row(TO, 4000, 0), edge])).toEqual([]);
    expect(findResultAlerts([...past, row(TO, 10000, 340), row(TO, 90000, 0, { name: 'x_resposta_optout_pontual' }), edge])).toEqual([]);
  });
  it('sem cartão na quinzena continua valendo, com CAC vazio', () => { const [r] = findResultAlerts([...past, row(TO, 10000, 0), edge]); expect(r.now).toMatchObject({ cards: 0, conversion: 0, cac: null }); });
  it('sem dados não quebra', () => { expect(findResultAlerts([])).toEqual([]); });
});
