import { describe, expect, it } from 'vitest';
import { addDays } from '../../../components/growth-learning/daily/dailyModel';
import { buildRadar, decompose, EMPTY_NOTE, maskOf, parseNote, reguaName, stepOf, stepsOf, type DispatchRow } from './reguaModel';

const END = '2030-12-31';
const row = (day: string, base: number, cards: number, over: Partial<DispatchRow> = {}): DispatchRow =>
  ({ day, name: 'x_email_disp1', journey: 'JOR_X_SEM1', channel: 'E-mail', bu: 'B2C', partner: 'Parceiro X', segment: 'CRM', order: '', base, cards, cost: 10, ...over });
const daily = (end: string, n: number, over: Partial<DispatchRow> = {}) => Array.from({ length: n }, (_, i) => row(addDays(end, -i), 100, 5, { segment: 'Abandonados', name: 'x_car_d1', channel: 'WhatsApp', ...over }));
const cells = (rows: DispatchRow[]) => rows.map(r => ({ ...r, key: 'k', step: stepOf(r.name, r.order) }));

describe('reconhecer a régua', () => {
  it('nome novo cai na mesma régua e parceiro diferente separa', () => {
    const r = buildRadar([row(END, 1, 0, { journey: 'JOR_X_COPA' }), row(END, 1, 0, { journey: 'JOR_X_VIBE' }), row(END, 1, 0, { partner: 'Y' }), row(END, 9, 0, { name: 'resposta_opt_out' })])!;
    expect(r.reguas.map(x => x.key).sort()).toEqual(['B2C|Parceiro X|Topo de funil', 'B2C|Y|Topo de funil']);
  });
  it('separa os carrinhos e lê o passo', () => {
    expect(['A_21D_B', 'A_SAB_B', 'A_IT_B', 'A'].map(j => reguaName('Abandonados', j))).toEqual(['Carrinho 21D', 'Carrinho sábado', 'Carrinho instabilidade', 'Carrinho diário']);
    expect([stepOf('a_disp3s2x', '1'), stepOf('a_d0ecred', ''), stepOf('a', '320260917'), stepOf('a', '2')]).toEqual(['3', '0', '?', '2']);
  });
  it('sem parceiro conta como não reconhecido', () => expect(buildRadar([row(END, 1, 0, { partner: '' })])!.unknown).toBe(1));
});
describe('partes da diferença', () => {
  it('só mistura não vira queda de conversão', () => expect(decompose(cells([row(END, 1000, 100), row(END, 1000, 10, { name: 'disp2' })]), cells([row(END, 200, 20), row(END, 1800, 18, { name: 'disp2' })]))).toEqual({ diff: -72, volume: 0, mix: -72, fresh: 0, conversion: 0 }));
  it('passo novo fica separado', () => expect(decompose(cells([row(END, 1000, 50)]), cells([row(END, 1000, 50), row(END, 1000, 0, { name: 'disp2' })]))).toEqual({ diff: 0, volume: 50, mix: 0, fresh: -50, conversion: 0 }));
  it('sempre soma a diferença', () => { const p = decompose(cells([row(END, 1000, 50), row(END, 1000, 10, { name: 'disp2' })]), cells([row(END, 500, 25), row(END, 2000, 21, { name: 'disp2' }), row(END, 300, 9, { name: 'disp3' })])); expect(p.volume + p.mix + p.fresh + p.conversion).toBe(p.diff); });
});
describe('perceber', () => {
  it('onda que troca de nome no meio é uma onda só', () => {
    const w = Array.from({ length: 7 }, (_, o) => addDays(END, -20 - 30 * o)).flatMap(d => [0, 1, 2].flatMap(i => [row(addDays(d, i), 10000, 4), row(addDays(d, 5 + i), 10000, 6, { journey: 'JOR_X_SEM2', name: 'x_disp3' })]));
    const x = buildRadar([...w, ...daily(END, 200)])!.reguas.find(r => r.name === 'Topo de funil')!;
    expect(x.rhythm).toBe('ondas'); expect(x.compare.onda!.now.base).toBe(60000); expect(x.question).toBeNull();
    expect(stepsOf(w, x.key, x.compare.onda!, EMPTY_NOTE).map(s => [s.step, s.now.base])).toEqual([['1', 30000], ['3', 30000]]);
  });
  it('régua que parou pergunta uma vez e fica quieta depois de explicada', () => {
    const L = [...daily(addDays(END, -60), 250, { partner: 'P' }), ...daily(END, 310, { partner: 'V' })];
    expect(buildRadar(L)!.reguas.find(r => r.partner === 'P')!.question).toBe('parou');
    const r = buildRadar(L, { ...EMPTY_NOTE, situacoes: [{ chave: 'B2C|P|*', situacao: 'pausada' }] })!;
    expect(r.reguas.every(x => !x.question)).toBe(true); expect(r.total.ativas[90].now.cards).toBe(r.total.ativas[90].past.cards); expect(r.total.todas[90].now.cards).toBeLessThan(r.total.todas[90].past.cards);
  });
  it('mostra a régua que esconde a queda do total', () => {
    const L = [...daily(addDays(END, -120), 200), ...Array.from({ length: 120 }, (_, i) => row(addDays(END, -i), 30, 1, { segment: 'Abandonados', name: 'x_car_d1', channel: 'WhatsApp' })), ...Array.from({ length: 80 }, (_, i) => row(addDays(END, -31 - i), 1000, 4, { partner: 'B' }))];
    expect(maskOf(buildRadar(L)!, '90')!.regua.partner).toBe('B');
  });
  it('sem dados não quebra', () => expect(buildRadar([])).toBeNull());
});
describe('nota da skill', () => {
  it('lê o bloco e ignora o que veio errado', () => {
    const n = parseNote('# x\r\n```json radar\r\n{"lido_em":"2030-01-02","situacoes":[{"chave":"a|b|*","situacao":"pausada"},{"chave":1},null],"leituras":{"geral":"ok","x":3}}\r\n```\r\nfim')!;
    expect(n.situacoes).toHaveLength(1); expect(n.leituras).toEqual({ geral: 'ok' }); expect(n.vinculos).toEqual([]);
  });
  it('nota ausente ou quebrada devolve nulo', () => expect([parseNote(null), parseNote('nada'), parseNote('```json radar\n{oi\n```'), parseNote('```json radar\nnull\n```')]).toEqual([null, null, null, null]));
});
