import { ArrowDown, ArrowDownToLine, ArrowUp, Database, Plus, Target, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DatabasePopup } from './DatabasePopup';
import { generateId } from '../../utils/id';

export const CREDIT_FUNNEL_KEY = '_creditFunnel';

interface Stage {
  id: string;
  name: string;
  count: string;
}

export interface CreditFunnelData {
  date: string;
  source: string;
  notes: string;
  entry: string;
  delivered: string;
  stages: Stage[];
}

const integer = new Intl.NumberFormat('pt-BR');
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const field = 'w-full rounded border border-[var(--notion-border)] bg-[var(--notion-card)] px-2 py-1.5';
const button = 'rounded border border-[var(--notion-border)] px-2.5 py-1.5 hover:bg-[var(--notion-hover)] disabled:opacity-40';
const primary = 'rounded bg-cyan-700 px-3 py-1.5 font-semibold text-white hover:bg-cyan-800';
const empty: CreditFunnelData = { date: '', source: '', notes: '', entry: '', delivered: '', stages: [] };
const validCount = (value: string) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value));

export function CreditFunnel({ name, saved, onClose, onSave }: {
  name: string;
  saved?: CreditFunnelData;
  onClose: () => void;
  onSave?: (data: CreditFunnelData) => void;
}) {
  const [draft, setDraft] = useState(saved ?? empty);
  const [editing, setEditing] = useState(!saved && Boolean(onSave));
  const [error, setError] = useState('');
  const set = (key: keyof Omit<CreditFunnelData, 'stages'>, value: string) => setDraft(prev => ({ ...prev, [key]: value }));
  const patchStage = (id: string, patch: Partial<Stage>) => setDraft(prev => ({
    ...prev, stages: prev.stages.map(stage => stage.id === id ? { ...stage, ...patch } : stage),
  }));
  const moveStage = (index: number, offset: number) => setDraft(prev => {
    const stages = [...prev.stages];
    const target = index + offset;
    [stages[index], stages[target]] = [stages[target], stages[index]];
    return { ...prev, stages };
  });

  const stages = [
    { id: 'entry', name: 'Base de entrada (IN)', count: draft.entry },
    ...draft.stages,
    { id: 'delivered', name: 'Disponibilizado para CRM', count: draft.delivered },
  ];
  const entry = Number(draft.entry);
  const countText = (value: string) => validCount(value) ? integer.format(Number(value)) : '—';
  const rateText = (value: string) => entry > 0 && validCount(value) ? percent.format(Number(value) / entry) : '—';
  const numberField = (label: string, value: string, update: (value: string) => void) => (
    <input className={field} aria-label={label} type="text" inputMode="numeric" pattern="[0-9]+" value={value} onChange={event => update(event.target.value)} required />
  );

  return <DatabasePopup title={`Funil da base · ${name}`} onClose={onClose} wide>
    <form className="space-y-4" onSubmit={event => {
      event.preventDefault();
      if (stages.some(stage => !validCount(stage.count) || !stage.name.trim())) {
        setError('Preencha o nome e a quantidade inteira de cada etapa.');
        return;
      }
      if (stages.some((stage, index) => index > 0 && Number(stage.count) > Number(stages[index - 1].count))) {
        setError('A quantidade restante deve ser igual ou menor que a da etapa anterior.');
        return;
      }
      onSave?.({ ...draft, source: draft.source.trim(), notes: draft.notes.trim(), stages: draft.stages.map(stage => ({ ...stage, name: stage.name.trim() })) });
      setError('');
      setEditing(false);
    }}>
      {(editing || draft.date || draft.source) && <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <label className="grid gap-1">Data de atualização (IN)
          {editing ? <input className={field} type="date" value={draft.date} onChange={event => set('date', event.target.value)} /> : <strong>{draft.date ? draft.date.split('-').reverse().join('/') : '—'}</strong>}
        </label>
        <label className="grid gap-1">Arquivo de origem
          {editing ? <input className={field} value={draft.source} onChange={event => set('source', event.target.value)} /> : <strong className="break-all">{draft.source || '—'}</strong>}
        </label>
      </div>}
      <div className="grid gap-2 sm:grid-cols-3">
        {[
          { label: 'Entrada (IN)', value: countText(draft.entry), icon: ArrowDownToLine },
          { label: 'Entregue ao CRM', value: countText(draft.delivered), icon: Database },
          { label: 'Aproveitamento', value: rateText(draft.delivered), icon: Target },
        ].map(({ label, value, icon: Icon }) => <div key={label} className="flex items-center gap-3 rounded-md bg-cyan-100/60 px-4 py-3 dark:bg-cyan-900/40">
          <Icon size={23} className="shrink-0 text-cyan-700 dark:text-cyan-300" aria-hidden />
          <div><div className="font-semibold">{label}</div><strong className="text-xl tabular-nums">{value}</strong></div>
        </div>)}
      </div>
      <div className="overflow-x-auto rounded-md border border-[var(--notion-border)]">
        <table className="w-full min-w-[520px] text-left tabular-nums">
          <thead className="bg-[var(--notion-hover)]"><tr>
            <th className="p-2">Etapa</th><th className="w-[42%] p-2">Restaram</th><th className="p-2 text-right">Perda</th>
            {editing && <th className="p-2 text-right">Ações</th>}
          </tr></thead>
          <tbody>{stages.map((stage, index) => {
            const isEntry = index === 0;
            const isDelivered = index === stages.length - 1;
            const intermediate = !isEntry && !isDelivered;
            const previous = stages[index - 1]?.count;
            const loss = previous !== undefined && validCount(previous) && validCount(stage.count) ? Number(previous) - Number(stage.count) : undefined;
            const width = entry > 0 && validCount(stage.count) ? Math.min(100, Number(stage.count) / entry * 100) : 0;
            return <tr key={stage.id} className={`border-t border-[var(--notion-border)] ${isDelivered ? 'bg-emerald-100/70 font-semibold dark:bg-emerald-900/40' : ''}`}>
              <td className="p-2">{editing && intermediate ? <input className={field} aria-label={`Nome da etapa ${index}`} value={stage.name} onChange={event => patchStage(stage.id, { name: event.target.value })} required /> : stage.name}</td>
              <td className="p-2"><div className="flex items-center gap-2">
                <div className="w-20 shrink-0">{editing ? numberField(`Quantidade da etapa ${index + 1}`, stage.count, value => {
                  if (intermediate) patchStage(stage.id, { count: value });
                  else set(isEntry ? 'entry' : 'delivered', value);
                }) : countText(stage.count)}</div>
                <div className="h-2.5 min-w-12 flex-1 rounded-sm bg-slate-200 dark:bg-slate-700" aria-hidden>
                  <div className="h-full rounded-sm bg-cyan-800 dark:bg-cyan-500" style={{ width: `${width}%` }} />
                </div>
                <span className="w-12 shrink-0 text-right">{rateText(stage.count)}</span>
              </div></td>
              <td className="whitespace-nowrap p-2 text-right">{loss === undefined ? '—' : integer.format(loss)}
                {loss !== undefined && Number(previous) > 0 && <span className="ml-2 text-[var(--notion-text-muted)]">{percent.format(loss / Number(previous))}</span>}
              </td>
              {editing && <td className="p-2 text-right">{intermediate && <div className="flex justify-end gap-1">
                <button type="button" className={button} aria-label={`Subir etapa ${index}`} disabled={index === 1} onClick={() => moveStage(index - 1, -1)}><ArrowUp size={13} /></button>
                <button type="button" className={button} aria-label={`Descer etapa ${index}`} disabled={index === draft.stages.length} onClick={() => moveStage(index - 1, 1)}><ArrowDown size={13} /></button>
                <button type="button" className={button} aria-label={`Remover etapa ${index}`} onClick={() => setDraft(prev => ({ ...prev, stages: prev.stages.filter(item => item.id !== stage.id) }))}><Trash2 size={13} /></button>
              </div>}</td>}
            </tr>;
          })}</tbody>
        </table>
      </div>
      {editing && <button type="button" className={`inline-flex items-center gap-1 ${button}`} onClick={() => setDraft(prev => ({
        ...prev, stages: [...prev.stages, { id: generateId('stage'), name: '', count: '' }],
      }))}><Plus size={14} /> Adicionar etapa</button>}
      {(editing || draft.notes) && <label className="grid gap-1">Validações e observações
        {editing ? <textarea className={field} rows={2} value={draft.notes} onChange={event => set('notes', event.target.value)} /> : <span className="whitespace-pre-wrap">{draft.notes}</span>}
      </label>}
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        {editing ? <>
          <button type="button" className={button} onClick={() => {
            if (!saved) onClose();
            else { setDraft(saved); setError(''); setEditing(false); }
          }}>Cancelar</button>
          <button type="submit" className={primary}>Salvar funil</button>
        </> : onSave && <button type="button" className={primary} onClick={() => setEditing(true)}>Editar funil</button>}
      </div>
    </form>
  </DatabasePopup>;
}
