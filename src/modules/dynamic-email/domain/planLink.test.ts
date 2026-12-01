import { describe, expect, it } from 'vitest';
import { buildPlanLink, parsePlanLink, slugify, type PlanLink } from './planLink';

describe('links do Plano de Comunicação', () => {
  it('preserva a seleção completa na ida e volta, inclusive o ID do e-mail', () => {
    const state: PlanLink = {
      mode: 'strategy', front: 'acquisition', partner: 'super-nosso',
      product: 'nosso-pay-visa-platinum', ruler: 'crm-platinum', email: 'Email+123/02', section: 'reguas',
    };
    const search = buildPlanLink(state, '?view=comunicacoes-email-dinamico&fabrica=plano&origem=trello');
    expect(search).toContain('view=comunicacoes-plano');
    expect(search).toContain('origem=trello');
    expect(search).not.toContain('fabrica=');
    expect(parsePlanLink(search)).toEqual(state);
  });

  it('normaliza acentos, maiúsculas e espaços nos nomes', () => {
    expect(slugify('  Cartão / São  José  ')).toBe('cartao-sao-jose');
    expect(parsePlanLink(buildPlanLink({
      mode: 'strategy', front: 'monetization', product: 'Cartão São José', ruler: 'Régua 01',
    }))).toEqual({ mode: 'strategy', front: 'monetization', product: 'cartao-sao-jose', ruler: 'regua-01' });
  });

  it('aceita links incompletos e ignora parâmetros inválidos', () => {
    expect(parsePlanLink('?view=comunicacoes-email-dinamico')).toEqual({ mode: 'briefings' });
    expect(parsePlanLink('?fabrica=desconhecida&parceiro=super-nosso')).toEqual({ mode: 'briefings' });
    expect(parsePlanLink('?fabrica=plano&frente=desconhecida&regua=---&email=')).toEqual({ mode: 'strategy' });
  });

  it('preserva os demais parâmetros e limpa a seleção ao sair do plano', () => {
    const search = buildPlanLink({ mode: 'reviews' }, '?view=comunicacoes-email-dinamico&origem=trello&fabrica=plano&frente=ciclo&parceiro=parceiro&produto=produto&regua=regua&email=id');
    expect(search).toBe('?view=comunicacoes-email-dinamico&origem=trello&fabrica=revisoes');
    expect(parsePlanLink(search)).toEqual({ mode: 'reviews' });
  });
});
