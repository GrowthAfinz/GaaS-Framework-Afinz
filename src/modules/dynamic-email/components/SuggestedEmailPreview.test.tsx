import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { roleAlignment, SuggestedEmailPanel } from './SuggestedEmailPreview';
import type { EmailStrategy } from '../domain/management';

const base = { id: 's1', campaignGroupId: 'g1', partner: 'Super Nosso', segment: 'CRM Platinum', sequence: 'E-mail 1', secondaryBenefits: [], technicalStatus: 'draft', editorialStatus: 'draft', visualStatus: 'draft', certificationStatus: 'draft', fieldProvenance: {}, version: 1 } as unknown as EmailStrategy;
const copy = { subjects: ['Assunto um', 'Assunto dois'], preheader: 'Pré', title1: 'Título', copy1: '<b>Olá, %%=v(@FirstName)=%%</b><br>Texto <script>x</script>', cta1: 'Quero', role: 'Abrir a régua.' };

describe('SuggestedEmailPanel', () => {
  it('compara o papel da sugestão com o do plano', () => {
    expect(roleAlignment({ ...base, roleInRuler: 'abrir a régua', suggestedCopy: copy })).toBe('aligned');
    expect(roleAlignment({ ...base, roleInRuler: 'Outra coisa', suggestedCopy: copy })).toBe('diverges');
    expect(roleAlignment({ ...base, suggestedCopy: copy })).toBe('none');
  });
  it('mostra assuntos e copy sem HTML cru', () => {
    const html = renderToStaticMarkup(<SuggestedEmailPanel strategy={{ ...base, roleInRuler: 'Abrir a régua', suggestedCopy: copy }}/>);
    expect(html).toContain('Assunto um');
    expect(html).toContain('Assunto dois');
    expect(html).toContain('<b>Olá, Maria</b>');
    expect(html).not.toContain('<script');
    expect(html).toContain('Papel igual ao do plano');
  });
});
