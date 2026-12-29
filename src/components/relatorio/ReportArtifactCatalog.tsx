import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Plus, Search } from 'lucide-react';
import { format } from 'date-fns';
import { canManageCustomReports, downloadCustomReport, listCustomReports, saveCustomReport, type CustomReportDraft, type CustomReportVersion } from './customReportService';

const fronts = { acquisition: 'Aquisição', monetization: 'Rentabilização', cross_sell: 'Cross-sell', sdd: 'Sistema GaaS', paid_media: 'Mídia Paga', other: 'Outros' } as const;
const label = (key: string) => fronts[key as keyof typeof fronts] || key;
const dateLabel = (value: string) => value.split('-').reverse().join('/');
const inputClass = 'w-full rounded-md border border-slate-200 px-3 py-2 text-sm';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-md bg-cyan-700 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-800 disabled:opacity-50';
const initialDraft = (periodStart: Date, periodEnd: Date): CustomReportDraft => ({ key: '', title: '', front: 'monetization', periodStart: format(periodStart, 'yyyy-MM-dd'), periodEnd: format(periodEnd, 'yyyy-MM-dd'), dataCutoff: format(new Date(), 'yyyy-MM-dd'), taskId: '', missionId: '', source: '' });

export function ReportArtifactCatalog({ periodStart, periodEnd }: { periodStart: Date; periodEnd: Date }) {
  const [reports, setReports] = useState<CustomReportVersion[]>([]);
  const [manage, setManage] = useState(false);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [query, setQuery] = useState('');
  const [front, setFront] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => initialDraft(periodStart, periodEnd));
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoadState('loading');
    try {
      const [items, canManage] = await Promise.all([listCustomReports(), canManageCustomReports()]);
      setReports(items); setManage(canManage); setLoadState('ready');
    } catch { setReports([]); setManage(false); setLoadState('unavailable'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(() => {
    const byReport = new Map<string, CustomReportVersion[]>();
    for (const item of reports) {
      if (front && item.report?.front !== front) continue;
      if (query && !`${item.report?.title || ''} ${item.report?.report_key || ''} ${item.source_note}`.toLowerCase().includes(query.toLowerCase())) continue;
      byReport.set(item.report_id, [...(byReport.get(item.report_id) || []), item]);
    }
    return [...byReport.values()].map(items => items.sort((a, b) => b.version - a.version));
  }, [reports, front, query]);

  function patch<K extends keyof CustomReportDraft>(key: K, value: CustomReportDraft[K]) { setDraft(prev => ({ ...prev, [key]: value })); }
  async function register(event: React.FormEvent) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await saveCustomReport(draft, file);
      setMessage(`Versão ${result.version} disponibilizada e verificada.`);
      setEditing(false); setFile(null); await load();
    } catch (cause) {
      console.error('Falha ao registrar relatório personalizado', cause);
      setError(cause instanceof Error ? cause.message : 'Não foi possível cadastrar a versão. Confira as informações e tente novamente.');
    } finally { setBusy(false); }
  }
  async function download(version: CustomReportVersion) {
    setError('');
    try { await downloadCustomReport(version); }
    catch { setError('Não foi possível conferir e baixar esta versão. Tente novamente.'); }
  }

  return <section className="space-y-3" aria-label="Relatórios personalizados arquivados">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-base font-semibold text-slate-900">Biblioteca de relatórios</h2><p className="text-xs text-slate-500">Entregas do time e dos agentes, com versões e fontes.</p></div>
      {manage && <button type="button" className={buttonClass} onClick={() => { setDraft(initialDraft(periodStart, periodEnd)); setFile(null); setEditing(!editing); }}><Plus size={15} /> Novo relatório</button>}
    </div>
    {message && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{message}</p>}
    {error && <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">{error}</p>}
    {editing && manage && <form onSubmit={register} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <label className="text-xs font-semibold text-slate-600">Título<input required maxLength={180} className={inputClass} value={draft.title} onChange={e => patch('title', e.target.value)} onBlur={() => { if (!draft.key) patch('key', draft.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120)); }} /></label>
        <label className="text-xs font-semibold text-slate-600">Chave do relatório (usar a mesma para novas versões)<input required pattern="[a-z0-9][a-z0-9\-]{2,119}" className={inputClass} value={draft.key} onChange={e => patch('key', e.target.value)} /></label>
        <label className="text-xs font-semibold text-slate-600">Frente<select className={inputClass} value={draft.front} onChange={e => patch('front', e.target.value)}>{Object.entries(fronts).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select></label>
        <label className="text-xs font-semibold text-slate-600">Arquivo XLSX<input required className={inputClass} type="file" accept=".xlsx" onChange={e => setFile(e.target.files?.[0] || null)} /></label>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <label className="text-xs font-semibold text-slate-600">Período inicial<input required type="date" className={inputClass} value={draft.periodStart} onChange={e => patch('periodStart', e.target.value)} /></label>
        <label className="text-xs font-semibold text-slate-600">Período final<input required type="date" min={draft.periodStart} className={inputClass} value={draft.periodEnd} onChange={e => patch('periodEnd', e.target.value)} /></label>
        <label className="text-xs font-semibold text-slate-600">Data de corte<input required type="date" min={draft.periodEnd} className={inputClass} value={draft.dataCutoff} onChange={e => patch('dataCutoff', e.target.value)} /></label>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <label className="text-xs font-semibold text-slate-600">ID da tarefa (opcional)<input className={inputClass} value={draft.taskId} onChange={e => patch('taskId', e.target.value)} /></label>
        <label className="text-xs font-semibold text-slate-600">ID da missão (opcional)<input className={inputClass} value={draft.missionId} onChange={e => patch('missionId', e.target.value)} /></label>
      </div>
      <label className="block text-xs font-semibold text-slate-600">Fontes e observações<textarea required className={inputClass} rows={3} value={draft.source} onChange={e => patch('source', e.target.value)} /></label>
      <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => setEditing(false)} className="text-xs text-slate-600">Cancelar</button><button type="submit" disabled={busy || !file} className={buttonClass}>{busy ? 'Verificando e registrando…' : 'Disponibilizar versão'}</button></div>
    </form>}
    {loadState === 'loading' ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Carregando biblioteca…</p> : loadState === 'unavailable' ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Biblioteca indisponível neste ambiente. Os relatórios sob demanda continuam acessíveis abaixo. <button type="button" onClick={() => void load()} className="underline">Tentar novamente</button></div> : <>
      <div className="flex flex-wrap items-center gap-2"><div className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3"><Search size={14} className="text-slate-400" /><input className="py-2 text-sm outline-none" placeholder="Buscar relatório" value={query} onChange={e => setQuery(e.target.value)} /></div><select aria-label="Filtrar por frente" className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm" value={front} onChange={e => setFront(e.target.value)}><option value="">Todas as frentes</option>{Object.entries(fronts).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select></div>
      {groups.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Nenhum relatório personalizado neste recorte.</p> : <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">{groups.map(versions => {
        const latest = versions[0];
        return <article key={latest.report_id} className="p-4"><div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-50 text-cyan-700"><FileSpreadsheet size={20} /></span><div className="min-w-0 flex-1"><h3 className="text-sm font-semibold text-slate-900">{latest.report?.title || latest.file_name}</h3><p className="text-xs text-slate-500">{label(latest.report?.front || '')} · {dateLabel(latest.period_start)} a {dateLabel(latest.period_end)} · versão {latest.version}</p></div><button type="button" onClick={() => void download(latest)} className={buttonClass}><Download size={14} /> Baixar XLSX</button></div><details className="mt-3 text-xs text-slate-600"><summary className="cursor-pointer">Fontes e histórico ({versions.length})</summary>{versions.map(v => <div key={v.id} className="mt-2 rounded-md bg-slate-50 p-3"><strong>Versão {v.version} · Corte {dateLabel(v.data_cutoff)}</strong><p className="mt-1 break-words">{v.source_note}</p>{v.task_id && <a className="mr-3 text-cyan-700 underline" href={`?view=operacao&section=investigations&task=${encodeURIComponent(v.task_id)}`}>Abrir tarefa</a>}<button type="button" onClick={() => void download(v)} className="text-cyan-700 underline">Baixar versão {v.version}</button></div>)}</details></article>;
      })}</div>}
    </>}
  </section>;
}
