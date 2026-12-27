import React, { useState } from 'react';
import { ChevronRight, ChevronDown, Plus, Search, Settings, Trash2, Copy, ChevronsLeft, ChevronsRight, UserCheck, LayoutTemplate } from 'lucide-react';
import { NotionPage, NotionUser, NotionWorkspace } from '../../types/notion';
import { getLocalViewport, toLocalRect } from '../../../../context/UIScaleContext';
import { EmojiPicker } from '../ui/EmojiPicker';
import { PageIcon } from '../ui/PageIcon';

interface SidebarProps {
  workspace: NotionWorkspace;
  activePageId: string;
  users?: NotionUser[];
  activeUserId?: string;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onSelectPage: (pageId: string) => void;
  onCreatePage: (parentId?: string | null) => void;
  onArchivePage: (pageId: string) => void;
  onDuplicatePage?: (pageId: string) => void;
  onToggleFavorite: (pageId: string) => void;
  onSetActiveUser?: (userId: string) => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenTemplates: () => void;
  onImportMarkdown: (markdownText: string) => void;
  onOpenTrash: () => void;
  /** Seções fixas do GaaS, iguais para o time (ex.: Frentes). "top" vem antes de Páginas, "bottom" depois. */
  sections?: { title: string; pageIds: string[]; placement: 'top' | 'bottom'; defaultExpanded?: boolean }[];
  /** Páginas do topo da barra, sem seção (Início e Quadro). */
  mainPageIds?: string[];
  /** Troca o ícone de qualquer página direto na barra. */
  onUpdateIcon?: (pageId: string, icon: string) => void;
  /** Número ao lado da página na barra (ex.: cards abertos de cada página de frente). */
  pageBadges?: Record<string, number>;
  /** Telas fixas entre as páginas do topo: cada uma entra depois da página de mesma posição (Início, Meu trabalho, Quadro, Roadmap). */
  screens?: { items: { id: string; icon: string; title: string; count?: number }[]; activeId: string | null; onSelect: (id: string) => void };
  /** Item com telas que não são páginas do espaço (Operação IA). O primeiro item é a tela inicial dela. */
  virtualSection?: { title: string; icon: string; items: { id: string; icon: string; title: string; count?: number }[]; activeId: string | null; onSelect: (id: string) => void };
}

export const Sidebar: React.FC<SidebarProps> = ({
  workspace,
  activePageId,
  users = [],
  activeUserId,
  isCollapsed,
  onToggleCollapse,
  onSelectPage,
  onCreatePage,
  onArchivePage,
  onDuplicatePage,
  onToggleFavorite,
  onSetActiveUser,
  onOpenSearch,
  onOpenSettings,
  onOpenTemplates,
  onImportMarkdown,
  onOpenTrash,
  sections = [],
  mainPageIds = [],
  onUpdateIcon,
  virtualSection,
  screens,
  pageBadges,
}) => {
  const fixedIds = new Set([...mainPageIds, ...sections.flatMap((s) => s.pageIds)]);
  const [expandedPages, setExpandedPages] = useState<Record<string, boolean>>({});
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [showUserMenu, setShowUserMenu] = useState(false);

  const activeUser = users.find((u) => u.id === activeUserId) || users[0];

  const toggleExpand = (pageId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedPages((prev) => ({ ...prev, [pageId]: !prev[pageId] }));
  };

  const getChildPages = (parentId: string) => {
    // Página com base: as linhas dela aparecem no quadro, não na barra.
    const db = workspace.databases[workspace.pages[parentId]?.databaseId || ''];
    const rowPages = new Set(db?.rows.map((r) => r.pageId));
    return Object.values(workspace.pages).filter(
      (p) => p.parentId === parentId && !p.isArchived && !rowPages.has(p.id)
    );
  };

  /** Seletor de ícone aberto pela barra: fixo na tela, para a rolagem da barra não cortar. */
  const [iconFor, setIconFor] = useState<{ pageId: string; left: number; top: number } | null>(null);
  const openIcon = (pageId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const r = toLocalRect(e.currentTarget.getBoundingClientRect());
    setIconFor({ pageId, left: r.left, top: Math.max(8, Math.min(r.bottom, getLocalViewport().height - 380)) });
  };

  const renderPageItem = (page: NotionPage, depth: number = 0) => {
    const children = getChildPages(page.id);
    const hasChildren = children.length > 0;
    const isExpanded = !!expandedPages[page.id];
    const isActive = page.id === activePageId;
    const title = page.title || 'Sem título';
    const act = 'rounded p-0.5 text-[var(--notion-text-muted)] hover:bg-[var(--notion-active)] hover:text-[var(--notion-text)]';

    return (
      <div key={page.id} className="select-none">
        <div className={`nt-nav group ${isActive ? 'on' : ''}`} style={{ paddingLeft: depth * 14 + 7 }}>
          <button type="button" title={onUpdateIcon ? 'Trocar ícone' : undefined} aria-label={`Trocar ícone de ${title}`} disabled={!onUpdateIcon} onClick={(e) => openIcon(page.id, e)} className="nt-nav-icon">
            <PageIcon icon={page.icon} fallback />
          </button>
          <button type="button" aria-current={isActive ? 'page' : undefined} onClick={() => onSelectPage(page.id)} className="nt-nav-label" title={title}>{title}</button>
          {pageBadges?.[page.id] != null && <span className="nt-nav-count group-hover:hidden group-focus-within:hidden">{pageBadges[page.id]}</span>}
          <span className="nt-nav-acts">
            <button type="button" onClick={() => { onCreatePage(page.id); setExpandedPages((prev) => ({ ...prev, [page.id]: true })); }} className={act} title="Nova subpágina" aria-label={`Nova subpágina em ${title}`}><Plus size={13} /></button>
            {onDuplicatePage && !fixedIds.has(page.id) && <button type="button" onClick={() => onDuplicatePage(page.id)} className={act} title="Duplicar" aria-label={`Duplicar ${title}`}><Copy size={13} /></button>}
            {!fixedIds.has(page.id) && <button type="button" onClick={() => onArchivePage(page.id)} className={`${act} hover:!text-red-700`} title="Mover para a lixeira" aria-label={`Mover ${title} para a lixeira`}><Trash2 size={13} /></button>}
          </span>
          {hasChildren && (
            <button type="button" onClick={(e) => toggleExpand(page.id, e)} aria-expanded={isExpanded} aria-label={`Subpáginas de ${title}`} className={act}>
              <ChevronRight size={13} className={`transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
            </button>
          )}
        </div>
        {hasChildren && isExpanded && <div>{children.map((child) => renderPageItem(child, depth + 1))}</div>}
      </div>
    );
  };

  const favoritePages = workspace.favoritePageIds
    .map((id) => workspace.pages[id])
    .filter((p) => p && !p.isArchived && !fixedIds.has(p.id));

  const rootPages = workspace.rootPageIds
    .filter((id) => !fixedIds.has(id) && !mainPageIds.includes(id))
    .map((id) => workspace.pages[id])
    .filter((p) => p && !p.isArchived);

  const renderSection = (title: string, pages: NotionPage[], defaultExpanded: boolean, action?: React.ReactNode) => {
    const expanded = expandedSections[title] ?? defaultExpanded;
    return (
      <div key={title} className="mt-3.5">
        <div className="group flex items-center gap-1 pb-0.5 pl-2 pr-1">
          <button type="button" aria-expanded={expanded} onClick={() => setExpandedSections(prev => ({ ...prev, [title]: !(prev[title] ?? defaultExpanded) }))} className="flex flex-1 items-center gap-1 py-0.5 text-left text-xs font-medium text-[var(--notion-text-muted)] hover:text-[var(--notion-text)]">
            {title}
            <ChevronRight size={12} aria-hidden="true" className={`transition ${expanded ? 'rotate-90 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100' : ''}`} />
          </button>
          {action}
        </div>
        {expanded && pages.map(page => renderPageItem(page, 0))}
      </div>
    );
  };

  const renderFixedSection = (section: NonNullable<SidebarProps['sections']>[number]) => {
    const pages = section.pageIds.map(id => workspace.pages[id]).filter(page => page && !page.isArchived);
    return pages.length ? renderSection(section.title, pages, section.defaultExpanded ?? false) : null;
  };

  /** Operação IA: um item só; as telas dela abrem logo abaixo quando ela está em uso. */
  const renderVirtualSection = (vs: NonNullable<SidebarProps['virtualSection']>) => (
    <div key={vs.title}>
      <div className={`nt-nav ${vs.activeId === vs.items[0]?.id ? 'on' : ''}`} style={{ paddingLeft: 7 }}>
        <span className="nt-nav-icon"><PageIcon icon={vs.icon} /></span>
        <button type="button" className="nt-nav-label" aria-expanded={!!vs.activeId} onClick={() => vs.onSelect(vs.items[0].id)}>{vs.title}</button>
      </div>
      {vs.activeId && (
        <div className="nt-nav-sub">
          {vs.items.slice(1).map(item => (
            <div key={item.id} className={`nt-nav ${vs.activeId === item.id ? 'on' : ''}`} style={{ paddingLeft: 5 }}>
              <span className="nt-nav-icon"><PageIcon icon={item.icon} size={14} /></span>
              <button type="button" className="nt-nav-label" aria-current={vs.activeId === item.id ? 'page' : undefined} onClick={() => vs.onSelect(item.id)}>{item.title}</button>
              {item.count != null && <span className="nt-nav-count">{item.count}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const mainPages = mainPageIds.map((id) => workspace.pages[id]).filter((p) => p && !p.isArchived);

  const renderScreen = (item: NonNullable<SidebarProps['screens']>['items'][number]) => (
    <div key={item.id} className={`nt-nav ${screens?.activeId === item.id ? 'on' : ''}`} style={{ paddingLeft: 7 }}>
      <span className="nt-nav-icon"><PageIcon icon={item.icon} /></span>
      <button type="button" className="nt-nav-label" aria-current={screens?.activeId === item.id ? 'page' : undefined} onClick={() => screens?.onSelect(item.id)}>{item.title}</button>
      {item.count ? <span className="nt-nav-count warn" title="Esperando você">{item.count}</span> : null}
    </div>
  );

  if (isCollapsed) {
    const rail = [...sections.flatMap(s => s.pageIds.map(id => workspace.pages[id])).filter(p => p && !p.isArchived)];
    return (
      <aside className="nt-rail" aria-label="Páginas">
        <button type="button" onClick={onToggleCollapse} title="Abrir barra lateral" aria-label="Abrir barra lateral"><ChevronsRight size={16} /></button>
        {mainPages.map((p, n) => { const s = screens?.items[n]; return (
          <React.Fragment key={p.id}>
            <button type="button" onClick={() => onSelectPage(p.id)} title={p.title} aria-label={p.title || 'Sem título'} className={p.id === activePageId ? 'on' : ''}><PageIcon icon={p.icon} fallback /></button>
            {s && <button type="button" onClick={() => screens?.onSelect(s.id)} title={s.title} aria-label={s.title} className={screens?.activeId === s.id ? 'on' : ''}><PageIcon icon={s.icon} /></button>}
          </React.Fragment>); })}
        {virtualSection && <button type="button" onClick={() => virtualSection.onSelect(virtualSection.items[0].id)} title={virtualSection.title} aria-label={virtualSection.title} className={virtualSection.activeId ? 'on' : ''}><PageIcon icon={virtualSection.icon} /></button>}
        {rail.map(p => <button key={p.id} type="button" onClick={() => onSelectPage(p.id)} title={p.title} aria-label={p.title || 'Sem título'} className={p.id === activePageId ? 'on' : ''}><PageIcon icon={p.icon} fallback /></button>)}
      </aside>
    );
  }

  return (
    <aside className="nt-sidebar-expanded relative flex flex-col h-full w-[228px] shrink-0 bg-[var(--notion-sidebar-bg)] select-none">
      <div className="flex items-center gap-1 px-2.5 pb-2 pt-3">
        <button type="button" onClick={onOpenSearch} className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg border border-[var(--notion-border)] bg-[var(--notion-card)] px-2.5 text-[13px] text-[var(--notion-text-muted)] hover:border-slate-300">
          <Search size={14} className="shrink-0" aria-hidden="true" />
          <span className="truncate">Buscar</span>
          <span className="ml-auto shrink-0 text-[11px]">Ctrl K</span>
        </button>
        <button type="button" onClick={onToggleCollapse} className="rounded-md p-1.5 text-[var(--notion-text-muted)] hover:bg-[var(--notion-hover)] hover:text-[var(--notion-text)]" title="Recolher barra lateral" aria-label="Recolher barra lateral">
          <ChevronsLeft size={15} />
        </button>
      </div>

      <nav aria-label="Tarefas e Roadmap" className="flex-1 overflow-y-auto px-2.5 pb-3">
        {mainPages.map((page, n) => <React.Fragment key={page.id}>{renderPageItem(page)}{screens?.items[n] && renderScreen(screens.items[n])}</React.Fragment>)}
        {screens?.items.slice(mainPages.length).map(renderScreen)}
        {virtualSection && renderVirtualSection(virtualSection)}
        {favoritePages.length > 0 && renderSection('Favoritos', favoritePages, true)}
        {sections.filter(section => section.placement === 'top').map(renderFixedSection)}
        {renderSection('Páginas', rootPages, true, (
          <span className="flex">
            <button type="button" onClick={onOpenTemplates} className="rounded p-1 text-[var(--notion-text-muted)] hover:bg-[var(--notion-hover)] hover:text-[var(--notion-text)]" title="Modelos" aria-label="Modelos de página"><LayoutTemplate size={13} /></button>
            <button type="button" onClick={() => { onCreatePage(null); setExpandedSections(prev => ({ ...prev, Páginas: true })); }} className="rounded p-1 text-[var(--notion-text-muted)] hover:bg-[var(--notion-hover)] hover:text-[var(--notion-text)]" title="Nova página" aria-label="Nova página"><Plus size={13} /></button>
          </span>
        ))}
        {sections.filter(section => section.placement === 'bottom').map(renderFixedSection)}
      </nav>
      {iconFor && onUpdateIcon && workspace.pages[iconFor.pageId] && (
        <div className="fixed z-[70]" style={{ left: iconFor.left, top: iconFor.top }}>
          <EmojiPicker currentIcon={workspace.pages[iconFor.pageId].icon} title={workspace.pages[iconFor.pageId].title} onSelect={(icon) => onUpdateIcon(iconFor.pageId, icon)} onClose={() => setIconFor(null)} />
        </div>
      )}

      {/* 4. Bottom Footer: Active User & Settings */}
      <div className="relative px-2.5 pb-3 pt-1">
        <div className="flex items-center justify-between">
          <button
            onClick={() => setShowUserMenu(!showUserMenu)}
            className="flex items-center gap-2 flex-1 min-w-0 p-1 rounded-md hover:bg-[var(--notion-hover)] text-left transition-colors"
          >
            <span className="flex items-center justify-center h-6 w-6 rounded-full bg-[var(--notion-card)] border border-[var(--notion-border)] text-xs shrink-0 shadow-xs">
              {activeUser?.avatar || '👤'}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[var(--notion-text)] truncate">
                {activeUser?.name || 'Perfil'}
              </div>
            </div>
            <ChevronDown size={12} className="text-[var(--notion-text-muted)] shrink-0" />
          </button>

          <button
            onClick={onOpenSettings}
            className="p-1.5 rounded hover:bg-[var(--notion-hover)] text-[var(--notion-text-muted)] hover:text-[var(--notion-text)]"
            title="Ajustes"
          >
            <Settings size={14} />
          </button>

          <button
            onClick={onOpenTrash}
            className="p-1.5 rounded hover:bg-[var(--notion-hover)] text-[var(--notion-text-muted)] hover:text-[var(--notion-text)] relative"
            title="Lixeira"
          >
            <Trash2 size={14} />
            {workspace.trashPageIds.length > 0 && (
              <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-red-500" />
            )}
          </button>
        </div>

        {/* User Switcher Dropdown */}
        {showUserMenu && (
          <div className="absolute left-2 bottom-12 z-50 w-56 rounded-lg border border-[var(--notion-border)] bg-[var(--notion-card)] p-1.5 shadow-2xl backdrop-blur-md">
            <div className="px-2 py-1 text-[10px] font-semibold text-[var(--notion-text-muted)] uppercase tracking-wider">
              Pessoa
            </div>
            {users.map((u) => (
              <button
                key={u.id}
                onClick={() => {
                  if (onSetActiveUser) onSetActiveUser(u.id);
                  setShowUserMenu(false);
                }}
                className={`flex items-center justify-between w-full px-2 py-1.5 rounded text-xs transition-colors ${
                  u.id === activeUserId
                    ? 'bg-blue-500/10 text-blue-500 font-semibold'
                    : 'text-[var(--notion-text)] hover:bg-[var(--notion-hover)]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm">{u.avatar || '👤'}</span>
                  <span className="truncate">{u.name}</span>
                </div>
                {u.id === activeUserId && <UserCheck size={14} className="shrink-0" />}
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
