import { describe, it, expect } from 'vitest';
import fixture from '../fixtures/input_gaas_emails_v2_topo_20261015.json';
import { partnerProductNames, prepareEmailInput, productFacts, type EmailInputContext } from './emailInput';
import { emptyBriefingRow } from './briefing';
import { PLURIX_SIGNATURES, withMeta } from './workspace';
import type { ProductContext, ProductGuardrail } from './management';

const classic: ProductContext = { id: 'c', product: 'Nosso Pay Visa Classic', partner: 'Super Nosso', status: 'active', version: 1, differentiators: ['frete grátis acima de R$199,99', 'saques no Banco24Horas'] };
const platinum: ProductContext = { id: 'p', product: 'Nosso Pay Visa Platinum', partner: 'Super Nosso', status: 'active', version: 1, differentiators: ['frete grátis acima de R$99,99', 'Visa Digital Concierge 24h'] };
const concierge: ProductGuardrail = { id: 'g', productContextId: 'p', guardrailType: 'benefit', title: 'Concierge 24h', ruleText: 'Só Platinum.', severity: 'advisory', allowedStatus: 'allowed', status: 'active', version: 1 };

describe('ficha por produto', () => {
  it('sem produto, mantém todas as fichas do parceiro (comportamento atual)', () => {
    expect(productFacts([classic, platinum], [concierge], 'Super Nosso').products).toHaveLength(2);
  });
  it('com produto, a régua do Classic não enxerga benefício do Platinum', () => {
    const facts = productFacts([classic, platinum], [concierge], 'Super Nosso', 'Nosso Pay Visa Classic');
    expect(facts.products.map((p) => p.id)).toEqual(['c']);
    expect(facts.guardrails).toHaveLength(0);
    expect(facts.corpus).not.toContain('concierge');
    expect(facts.corpus).toContain('banco24horas');
  });
  it('lista os produtos do parceiro', () => {
    expect(partnerProductNames([classic, platinum, { ...classic, id: 'x', status: 'draft' }], 'Super Nosso')).toEqual(['Nosso Pay Visa Classic', 'Nosso Pay Visa Platinum']);
  });
});

describe('ruler.product na importação', () => {
  const context = (products: ProductContext[]): EmailInputContext => ({
    briefings: PLURIX_SIGNATURES.map(({ key }) => withMeta({ ...emptyBriefingRow(), SEQUENCIA: 'E-mail 2', NM_PRODUTO_INTERNO: key, TP_CAMPANHA: 'Topo de Funil', LINK_CTA_1: 'https://example.org/S1D02', UTM_CAMPANHA: 'PLX_EMAIL2_TEST' }, { partner: 'Plurix', segment: fixture.ruler.segment, weekKey: 'Semana 1', templateSlotId: 'builtin-plurix-v13', status: 'draft' })),
    products, guardrails: [],
  });
  const plurix = (id: string, product: string): ProductContext => ({ id, product, partner: 'Plurix', status: 'active', version: 1, differentiators: ['5%', '70%', '40 dias', 'Visa'] });
  const productProblems = (input: unknown, products: ProductContext[]) => prepareEmailInput(input, context(products)).problems.filter((p) => p.where === 'ruler.product');

  it('parceiro com uma ficha segue sem ruler.product', () => {
    expect(productProblems(fixture, [plurix('a', '+amigo')])).toHaveLength(0);
  });
  it('parceiro com duas fichas exige ruler.product', () => {
    expect(productProblems(fixture, [plurix('a', '+amigo'), plurix('b', 'Outro')])[0]?.severity).toBe('error');
  });
  it('recusa produto sem ficha ativa e aceita o produto certo', () => {
    const products = [plurix('a', '+amigo'), plurix('b', 'Outro')];
    const withProduct = (product: string) => ({ ...fixture, ruler: { ...fixture.ruler, product } });
    expect(productProblems(withProduct('Inexistente'), products)).toHaveLength(1);
    expect(productProblems(withProduct('+amigo'), products)).toHaveLength(0);
  });
});
