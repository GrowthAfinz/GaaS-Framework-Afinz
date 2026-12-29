import { useState } from 'react';
import { ReportArtifactCatalog } from './ReportArtifactCatalog';
import { ReportDownloadsCatalog } from './ReportDownloadsCatalog';
import { ReportLiveCard } from './ReportLiveCard';

export function ReportLiveWorkspace({ periodStart, periodEnd }: { periodStart: Date; periodEnd: Date }) {
  const [view, setView] = useState<'custom' | 'publications'>('custom');
  return <div className="space-y-5">
    <nav aria-label="Visões Report Live" className="inline-flex gap-1 rounded-lg border border-slate-200 bg-white p-1">
      {([['custom', 'Relatórios personalizados'], ['publications', 'Publicações Report Live']] as const).map(([key, text]) => <button type="button" key={key} aria-pressed={view === key} onClick={() => setView(key)} className={`rounded-md px-3 py-2 text-xs font-semibold ${view === key ? 'bg-cyan-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{text}</button>)}
    </nav>
    {view === 'custom' ? <div className="space-y-6"><ReportArtifactCatalog periodStart={periodStart} periodEnd={periodEnd} /><section aria-label="Geradores de relatórios" className="space-y-3"><div><h2 className="text-base font-semibold text-slate-900">Relatórios sob demanda</h2><p className="text-xs text-slate-500">Gerar XLSX a partir do período selecionado.</p></div><ReportDownloadsCatalog periodStart={periodStart} periodEnd={periodEnd} /><div className="flex flex-wrap items-center gap-3 text-xs text-slate-600"><span>Relatórios especializados</span><a className="font-semibold text-cyan-700 underline" href="?view=relatorio-pool-visa">Pools de Ofertas</a><a className="font-semibold text-cyan-700 underline" href="?view=relatorio-seguros">Seguros</a></div></section></div> : <ReportLiveCard periodStart={periodStart} periodEnd={periodEnd} variant="operations" />}
  </div>;
}
