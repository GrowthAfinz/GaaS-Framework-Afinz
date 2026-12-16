import React from 'react';
import { Hourglass } from 'lucide-react';
import { MATURITY_WINDOW_DAYS, type MaturitySummary } from '../../utils/maturity';

const fmtDate = (d: Date) => d.toLocaleDateString('pt-BR');

/**
 * Selo de maturação: avisa quando parte dos disparos do recorte ainda não teve
 * tempo de gerar todos os cartões. Some sozinho quando tudo está maduro.
 */
export const MaturityNotice: React.FC<{ summary: MaturitySummary }> = ({ summary }) => {
  if (summary.total === 0 || summary.emMaturacao === 0) return null;
  const pct = Math.round((summary.emMaturacao / summary.total) * 100);
  return (
    <div role="status" data-testid="maturity-notice" className="mx-6 mt-3 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm text-sky-900">
      <Hourglass size={16} className="mt-0.5 shrink-0 text-sky-600" aria-hidden />
      <p>
        <span className="font-semibold">Resultados em maturação.</span>{' '}
        {summary.emMaturacao.toLocaleString('pt-BR')} de {summary.total.toLocaleString('pt-BR')} disparos do recorte ({pct}%) ainda podem ganhar cartões
        (janela de {MATURITY_WINDOW_DAYS.default} dias para WhatsApp, SMS e push, {MATURITY_WINDOW_DAYS.email} dias para e-mail).
        Cartões e CAC desse período ainda vão mudar{summary.maduroEm ? `; leitura fechada a partir de ${fmtDate(summary.maduroEm)}` : ''}.
      </p>
    </div>
  );
};
