import { useEffect, useState } from 'react';
import { ReportWorkspaceHeader } from '../relatorio/ReportWorkspace';
import { PoolVisaWorkspace } from './PoolVisaWorkspace';
import { PoolPlurixWorkspace } from './PoolPlurixWorkspace';

export type PoolPeriod = { start: string | null; end: string | null };
const TITLE = 'Relatórios | Pools de Oferta';
const readPool = () => {
  const params = new URLSearchParams(window.location.search);
  const pool = params.get('pool');
  if (pool === 'visa' || pool === 'plurix') return pool;
  return params.get('aba') === 'vitrine' ? 'visa' : null;
};

export function OfferPoolsWorkspace() {
  const [pool, setPool] = useState(readPool);
  const [period, setPeriod] = useState<PoolPeriod>({ start: null, end: null });
  const [plurixFilters, setPlurixFilters] = useState({ network: '', campaign: 'Black Friday', channel: '' });

  useEffect(() => {
    const sync = () => setPool(readPool());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const selectPool = (next: 'visa' | 'plurix') => {
    if (pool === next) return;
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'relatorio-pool-visa');
    url.searchParams.set('pool', next);
    if (next !== 'visa') url.searchParams.delete('aba');
    window.history.pushState(window.history.state, '', url);
    setPool(next);
  };

  const selector = (
    <div role="group" aria-label="Pool de oferta" className="flex max-w-full flex-wrap gap-1 rounded-xl border border-white/40 bg-white/15 p-1">
      {(['visa', 'plurix'] as const).map((key) => (
        <button key={key} type="button" aria-pressed={pool === key} onClick={() => selectPool(key)}
          className={`rounded-lg px-4 py-1.5 text-xs font-bold transition-colors ${pool === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-950 hover:bg-white/30'}`}>
          {key === 'visa' ? 'Visa' : 'Plurix'}
        </button>
      ))}
      <button type="button" disabled className="cursor-default rounded-lg px-4 py-1.5 text-xs font-bold text-white/55">Demais parceiros</button>
    </div>
  );

  if (pool === 'visa') return <PoolVisaWorkspace poolSelector={selector} period={period} onPeriodChange={setPeriod} />;
  if (pool === 'plurix') return <PoolPlurixWorkspace poolSelector={selector} period={period} onPeriodChange={setPeriod} filters={plurixFilters} onFiltersChange={setPlurixFilters} />;
  return <ReportWorkspaceHeader title={TITLE} titleAction={selector} view={null} views={[]} onViewChange={() => {}} description="Selecione um pool para ver os resultados." />;
}
