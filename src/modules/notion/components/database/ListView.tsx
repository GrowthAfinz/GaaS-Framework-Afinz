import { FileText, Plus, ChevronRight } from 'lucide-react';
import type { DatabaseRow, NotionDatabase, NotionUser } from '../../types/notion';
import { PropertyChip } from './viewEngine';
interface ListViewProps {
  database: NotionDatabase;
  filteredRows: DatabaseRow[];
  users?: NotionUser[];
  visiblePropertyIds?: string[];
  readOnly?: boolean;
  onAddRow: () => void;
  onOpenRowPage: (pageId: string) => void;
}
export function ListView({ database, filteredRows, users = [], visiblePropertyIds, readOnly, onAddRow, onOpenRowPage }: ListViewProps) {
  const title = database.properties.find(prop => prop.type === 'title');
  const properties = (visiblePropertyIds || database.properties.map(prop => prop.id))
    .map(id => database.properties.find(prop => prop.id === id))
    .filter((prop): prop is NonNullable<typeof prop> => !!prop && prop.id !== title?.id);
  return <div className="nt-list-view divide-y divide-[var(--notion-border)] border border-[var(--notion-border)] bg-[var(--notion-card)] rounded-lg overflow-hidden">
    {filteredRows.map(row => <button type="button" key={row.id} onClick={() => onOpenRowPage(row.pageId)}
      className="w-full flex items-center gap-3 px-3 py-3 text-left hover:bg-[var(--notion-hover)]">
      <FileText size={15} className="shrink-0 text-[var(--notion-text-muted)]" />
      <span className="min-w-0 flex-1 text-sm font-medium break-words">{String(row.properties[title?.id || 'prop_title'] || 'Sem título')}</span>
      <span className="flex max-w-[55%] flex-wrap justify-end gap-1.5 text-xs">
        {properties.map(prop => <PropertyChip key={prop.id} prop={prop} value={row.properties[prop.id]} users={users} />)}
      </span>
      <ChevronRight size={14} className="shrink-0 text-[var(--notion-text-muted)]" />
    </button>)}
    {!readOnly && <button type="button" onClick={onAddRow} className="flex items-center gap-2 w-full px-3 py-2.5 text-xs font-medium text-[var(--notion-text-muted)] hover:bg-[var(--notion-hover)]"><Plus size={14} /> Novo item</button>}
    {readOnly && !filteredRows.length && <p className="p-3 text-sm text-[var(--notion-text-muted)]">Nenhum item nesta visão.</p>}
  </div>;
}
