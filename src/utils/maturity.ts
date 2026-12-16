/**
 * Maturação dos resultados de um disparo.
 *
 * Cartões e propostas continuam chegando depois do envio. Ler um período recente
 * como fechado faz o mês parecer pior do que é. Janela inicial definida pelo
 * owner em 15/12/2026: 15 dias para WhatsApp, SMS e push, 30 dias para e-mail.
 * Revisar pelo delta observado entre cargas.
 */
export const MATURITY_WINDOW_DAYS = { email: 30, default: 15 } as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export function maturityWindowDays(canal: unknown): number {
  const c = String(canal ?? '').toLowerCase();
  return c.includes('mail') ? MATURITY_WINDOW_DAYS.email : MATURITY_WINDOW_DAYS.default;
}

export type MaturityStatus = 'madura' | 'em_maturacao';

export function maturityStatus(dataDisparo: Date | undefined, canal: unknown, hoje: Date = new Date()): MaturityStatus {
  if (!(dataDisparo instanceof Date) || Number.isNaN(dataDisparo.getTime())) return 'madura';
  const idadeDias = Math.floor((hoje.getTime() - dataDisparo.getTime()) / DAY_MS);
  return idadeDias >= maturityWindowDays(canal) ? 'madura' : 'em_maturacao';
}

export interface MaturitySummary {
  total: number;
  emMaturacao: number;
  /** Data a partir da qual todos os disparos do recorte estarão maduros. */
  maduroEm: Date | null;
}

export function summarizeMaturity(
  activities: Array<{ dataDisparo?: Date; canal?: unknown }>,
  hoje: Date = new Date()
): MaturitySummary {
  let emMaturacao = 0;
  let maduroEm: Date | null = null;
  for (const a of activities) {
    if (maturityStatus(a.dataDisparo, a.canal, hoje) !== 'em_maturacao' || !a.dataDisparo) continue;
    emMaturacao++;
    const fim = new Date(a.dataDisparo.getTime() + maturityWindowDays(a.canal) * DAY_MS);
    if (!maduroEm || fim > maduroEm) maduroEm = fim;
  }
  return { total: activities.length, emMaturacao, maduroEm };
}
