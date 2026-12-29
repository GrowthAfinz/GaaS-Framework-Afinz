import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';

const reports = [
  { key: 'high-frequency-dia', group: 'Parceiros Alta Frequência', title: 'Dia', description: 'Resultado consolidado exclusivo do parceiro Dia', generate: async (s: Date, e: Date) => (await import('../../utils/highFrequencyPartnersExcelExport')).exportHighFrequencyPartnerXlsx(s, e, 'Dia') },
  { key: 'high-frequency-bem-barato', group: 'Parceiros Alta Frequência', title: 'Bem Barato', description: 'Resultado consolidado exclusivo do parceiro Bem Barato', generate: async (s: Date, e: Date) => (await import('../../utils/highFrequencyPartnersExcelExport')).exportHighFrequencyPartnerXlsx(s, e, 'Bem Barato') },
  { key: 'mp', group: 'Mensais', title: 'Mídia Paga + CRM | Mensal', description: 'Frentes, criativos, Start Trial B2C, CRM e diarizado', generate: async (s: Date, e: Date) => (await import('../../utils/midiaPagaMonthlyReportExport')).exportMidiaPagaMonthlyXlsx(s, e) },
  { key: 'aqm', group: 'Mensais', title: 'Aquisição CRM | Mensal', description: 'MoM por BU, segmento, semana e canal', generate: async (s: Date, e: Date) => (await import('../../utils/aquisicaoCrmExcelExport')).exportAquisicaoCrmMonthlyXlsx(s, e) },
  { key: 'aqd', group: 'Diarizados', title: 'Aquisição CRM | Diarizado', description: 'Por seção e bloco, com auditoria de mapeamento', generate: async (s: Date, e: Date) => (await import('../../utils/aquisicaoCrmExcelExport')).exportAquisicaoCrmXlsx(s, e) },
  { key: 'rnt', group: 'Diarizados', title: 'Rentabilização CRM | Diarizado', description: 'Cross-sell, ativação e seguros, com auditoria', generate: async (s: Date, e: Date) => (await import('../../utils/rentabilizacaoCrmExcelExport')).exportRentabilizacaoCrmXlsx(s, e) },
  { key: 'fcopa', group: 'Fechamentos', title: 'Fechamento Copa | Aquisição e Rentabilização', description: 'Rentabilização e Aquisição Copa, com Big Numbers', generate: async (s: Date, e: Date) => (await import('../../utils/fechamentoCopaExcelExport')).exportFechamentoCopaXlsx(s, e) },
] as const;

export function ReportDownloadsCatalog({ periodStart, periodEnd }: { periodStart: Date; periodEnd: Date }) {
  const [generating, setGenerating] = useState<string | null>(null);
  const [error, setError] = useState('');
  async function download(report: typeof reports[number]) {
    if (generating) return;
    setGenerating(report.key);
    setError('');
    try {
      const start = new Date(periodStart.getFullYear(), periodStart.getMonth(), periodStart.getDate());
      const end = new Date(periodEnd.getFullYear(), periodEnd.getMonth(), periodEnd.getDate());
      await report.generate(start, end);
    } catch (cause) {
      console.error('Falha ao gerar relatório XLSX', cause);
      setError(`Não foi possível gerar ${report.title}. Confira a conexão e a cobertura dos dados.`);
    } finally { setGenerating(null); }
  }
  return <div className="overflow-hidden rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
    {error && <p role="alert" className="bg-amber-50 px-4 py-3 text-xs text-amber-800">{error}</p>}
    {reports.map((report, index) => <div key={report.key}>
      {(index === 0 || reports[index - 1].group !== report.group) && <div className="bg-slate-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{report.group}</div>}
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cyan-50 text-cyan-700"><FileSpreadsheet size={18} /></span>
        <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-slate-800">{report.title}</p><p className="text-xs text-slate-500">{report.description}</p></div>
        <button type="button" disabled={generating !== null} onClick={() => void download(report)} className="inline-flex shrink-0 items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-cyan-500 hover:text-cyan-700 disabled:opacity-50"><Download size={14} />{generating === report.key ? 'Gerando…' : 'Baixar XLSX'}</button>
      </div>
    </div>)}
  </div>;
}
