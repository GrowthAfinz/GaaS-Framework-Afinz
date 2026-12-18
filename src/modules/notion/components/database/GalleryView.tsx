import { Plus, FileText, ArrowUpRight } from 'lucide-react';
import type { DatabaseRow, NotionDatabase, NotionUser } from '../../types/notion';
import { PropertyChip } from './viewEngine';
interface GalleryViewProps {
  database: NotionDatabase;
  filteredRows: DatabaseRow[];
  users?: NotionUser[];
  visiblePropertyIds?: string[];
  cardSize?: 'small' | 'medium' | 'large';
  readOnly?: boolean;
  onAddRow: () => void;
  onOpenRowPage: (pageId: string) => void;
}
export function GalleryView({ database, filteredRows, users = [], visiblePropertyIds, cardSize = 'medium', readOnly, onAddRow, onOpenRowPage }: GalleryViewProps) {
  const title = database.properties.find(prop => prop.type === 'title');
  const properties = (visiblePropertyIds || database.properties.map(prop => prop.id))
    .map(id => database.properties.find(prop => prop.id === id))
    .filter((prop): prop is NonNullable<typeof prop> => !!prop && prop.id !== title?.id);
  const minWidth = { small: 180, medium: 230, large: 320 }[cardSize];
  return <div className="grid gap-3 pb-6 pt-1" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${minWidth}px), 1fr))` }}>
    {filteredRows.map(row => <button type="button" key={row.id} onClick={() => onOpenRowPage(row.pageId)}
      className="nt-gallery-card group flex min-h-32 flex-col gap-3 rounded-lg border border-[var(--notion-border)] bg-[var(--notion-card)] p-3.5 text-left transition-colors">
      <span className="flex items-start justify-between gap-2">
        <FileText size={16} className="shrink-0 text-[var(--notion-text-muted)]" />
        <span className="min-w-0 flex-1 text-sm font-semibold break-words">{String(row.properties[title?.id || 'prop_title'] || 'Sem título')}</span>
        <ArrowUpRight size={14} className="shrink-0 text-[var(--notion-text-muted)]" />
      </span>
      <span className="flex flex-wrap gap-1.5 text-xs">
        {properties.map(prop => <PropertyChip key={prop.id} prop={prop} value={row.properties[prop.id]} users={users} />)}
      </span>
    </button>)}
    {!readOnly && <button type="button" onClick={onAddRow}
      className="nt-gallery-add flex min-h-32 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--notion-border)] text-xs text-[var(--notion-text-muted)] hover:bg-[var(--notion-hover)]">
      <Plus size={18} /> Novo card
    </button>}
    {readOnly && !filteredRows.length && <p className="text-sm text-[var(--notion-text-muted)]">Nenhum item nesta visão.</p>}
  </div>;
}
