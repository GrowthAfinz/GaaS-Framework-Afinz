/**
 * Tipo de linha de `activities`.
 *
 * Nem toda linha é um toque de régua. A resposta automática a opt-out do WhatsApp
 * inflava zeros, ordens vazias e duplicatas nas leituras de régua.
 *
 * Decisão do owner (15/12/2026): mensagens classificadas como opt-out pelo
 * activity_name NÃO entram no custo de envio (CAC) e NÃO recebem cartões
 * atribuídos. O dado original continua no banco e no `raw` da linha.
 */
export type ActivityLineType = 'toque' | 'resposta_optout';

// Mesma regra usada pela Visão Daily (dailyDispatchesService), centralizada aqui.
const OPT_OUT_PATTERN = /opt.?out|resposta.*sem.?interesse/i;

export function classifyActivityLine(activityName: unknown): ActivityLineType {
  const name = typeof activityName === 'string' ? activityName : '';
  return OPT_OUT_PATTERN.test(name) ? 'resposta_optout' : 'toque';
}

export function isOptOutResponse(activityName: unknown): boolean {
  return classifyActivityLine(activityName) === 'resposta_optout';
}

export const ACTIVITY_LINE_TYPE_LABEL: Record<ActivityLineType, string> = {
  toque: 'Toque de régua',
  resposta_optout: 'Resposta de opt-out',
};
