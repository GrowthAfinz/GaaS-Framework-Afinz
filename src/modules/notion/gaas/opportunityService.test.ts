import { describe, expect, it } from 'vitest';
import { allowedDecisions, conferenceText, criteriaFor, factValue, isHidden, needsMe, needsPartialConfirm, opportunityError, sortOpportunities, taskTitle, type Fact, type Opportunity, type RuleStatus } from './opportunityService';

const o = (x: Partial<Opportunity> = {}): Opportunity => ({
  id: 'o1', rule_key: 'base.renovacao', entity_type: 'base_version', front_key: 'aq', specialist: 'bases', title: 'Base Exemplo', why: '', suggestion: '', route: null, recommendation_code: 'decidir_renovacao',
  facts: [], details: [], severity: 1, evidence_quality: 'suficiente', state: 'para_decidir', analysis: null, analysis_material_hash: null, material_hash: 'a', decided_material_hash: null, decision: null,
  next_check_at: null, owner_id: null, assignment_revision: 1, task_id: null, revision: 2, business_cutoff: '2026-03-19', last_checked_at: '', first_detected_at: '', ...x });
const s = (x: Partial<RuleStatus>): RuleStatus => ({ rule_key: 'base.renovacao', scope: 'x', rule_status: 'active', active_version: '0.3.0', rule_revision: 1, conference: 'conferido', last_at: null, last_reason: null, ok_at: null, ok_cutoff: null, ...x });
const f = (key: string, value: Fact['value']): Fact => ({ key, label: key, value, source: 'nt_rows', ref: 'x', as_of: '2026-03-01' });

describe('oportunidades', () => {
  it('oferece só as decisões que o banco aceita', () => {
    expect(allowedDecisions(o())).toEqual(['aprovar', 'acompanhar', 'ciente', 'investigar', 'rejeitar', 'encerrar']);
    expect(allowedDecisions(o({ state: 'investigando' }))).not.toContain('investigar');
    expect(allowedDecisions(o({ state: 'encerrada' }))).toEqual([]);
    expect(allowedDecisions(o({ state: 'decidida', decided_material_hash: 'a' }))).toEqual(['acompanhar', 'investigar', 'encerrar']);
    expect(allowedDecisions(o({ state: 'decidida', decided_material_hash: 'antes' }))).toContain('aprovar');
  });
  it('pede confirmação extra só para aprovar ou dar ciência com dado incompleto', () => {
    expect(needsPartialConfirm(o(), 'aprovar')).toBe(false);
    expect(needsPartialConfirm(o({ evidence_quality: 'bloqueada' }), 'aprovar')).toBe(true);
    expect(needsPartialConfirm(o({ state: 'investigando' }), 'ciente')).toBe(true);
    expect(needsPartialConfirm(o({ state: 'investigando' }), 'encerrar')).toBe(false);
  });
  it('conta como pendência só o que a pessoa pode decidir', () => {
    expect(needsMe(o(), 'eu', false)).toBe(false);
    expect(needsMe(o({ owner_id: 'eu' }), 'eu', false)).toBe(true);
    expect(needsMe(o(), 'eu', true)).toBe(true);
    expect(needsMe(o({ state: 'acompanhando' }), 'eu', true)).toBe(false);
  });
  it('card fechado volta quando a revisão muda, e o adiado volta no horário', () => {
    const p = { opportunity_id: 'o1', following: false, hidden_revision: 2, snoozed_until: null };
    expect(isHidden(o(), p)).toBe(true); expect(isHidden(o({ revision: 3 }), p)).toBe(false); expect(isHidden(o(), undefined)).toBe(false);
    const z = { ...p, hidden_revision: null, snoozed_until: '2026-03-20T12:00:00Z' };
    expect(isHidden(o(), z, Date.parse('2026-03-20T11:00:00Z'))).toBe(true); expect(isHidden(o(), z, Date.parse('2026-03-20T13:00:00Z'))).toBe(false);
  });
  it('não chama de conferido o que a versão atual ainda não leu', () => {
    expect(conferenceText(s({ ok_cutoff: '2026-03-19' }))).toContain('conferida, dados até');
    expect(conferenceText(s({ conference: 'nao_conferido_versao_atual' }))).toBe('ainda não conferida');
    expect(conferenceText(s({ conference: 'fonte_indisponivel', ok_cutoff: '2026-03-19' }))).toMatch(/^fonte indisponível, última completa/);
  });
  it('mostra o fato em português e guarda o identificador interno', () => {
    expect(factValue(f('sucessao_confirmada', false))).toBe('não'); expect(factValue(f('validade', '2026-03-10'))).toMatch(/2026$/);
    expect(factValue(f('sucessora_id', 'linha_interna'))).toBe('cadastrada'); expect(factValue(f('sucessora_id', 'nenhuma cadastrada'))).toBe('nenhuma cadastrada'); expect(factValue(f('registros_recentes', 1200))).toBe('1.200');
  });
  it('põe primeiro o que pede decisão e é mais grave', () => {
    expect(sortOpportunities([o({ id: 'a', state: 'acompanhando', severity: 3 }), o({ id: 'b' }), o({ id: 'c', severity: 3 })]).map(x => x.id)).toEqual(['c', 'b', 'a']);
  });
  it('o título da tarefa diz o que fazer', () => {
    expect(taskTitle(o({ title: 'Base A: base venceu em 10/03/2026', suggestion: 'Confirmar o uso.' }))).toBe('Base A: confirmar o uso');
    expect(taskTitle(o({ entity_type: 'journey_map_group', title: '3 jornadas', suggestion: 'Revisar a prévia.' }))).toBe('Revisar a prévia');
  });
  it('traduz o erro do banco e sugere critério de aceite válido', () => {
    expect(opportunityError({ message: 'opportunity_revision_conflict' })).toMatch(/mudou/); expect(opportunityError(new Error('x'))).toMatch(/Não foi possível/);
    expect(criteriaFor(o({ recommendation_code: 'novo' })).every(c => c.length >= 5)).toBe(true);
  });
});
