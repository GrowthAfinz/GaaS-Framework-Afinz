import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  ChevronDown,
  Plus,
  Search,
  Settings,
  Trash2,
  Copy,
  Star,
  FileText,
  ChevronsLeft,
  ChevronsRight,
  UserCheck,
  Users,
  MessageSquare,
  Calendar,
  Clock,
  Lock,
  PanelLeft,
  House,
  LayoutTemplate,
} from 'lucide-react';
import { NotionPage, NotionUser, NotionWorkspace } from '../../types/notion';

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
  /** Seção com itens que não são páginas do espaço (ex.: Páginas IA, que vêm das tabelas dos agentes). Fica por último, recolhida. */
  /** Número ao lado da página na barra (ex.: cards abertos de cada página de frente). */
  pageBadges?: Record<string, number>;
  primaryPages?: { id: string; label: string; icon: React.ReactNode }[];
  virtualSection?: { title: string; items: { id: string; icon: string; title: string; count?: number; indent?: boolean }[]; activeId: string | null; onSelect: (id: string) => void };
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
  virtualSection,
  pageBadges,
  primaryPages = [],
}) => {
  const primaryIds = new Set(primaryPages.map(page => page.id));
  const fixedIds = new Set([...primaryIds, ...sections.flatMap((s) => s.pageIds)]);
  const [expandedPages, setExpandedPages] = useState<Record<string, boolean>>({});
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [showUserMenu, setShowUserMenu] = useState(false);
  const widthKey = 'gaas.notion.sidebar.rail-width.' + (activeUserId || 'anon');
  const clampWidth = (value: number) => Math.max(154, Math.min(350, value));
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try { const value = Number(localStorage.getItem(widthKey)); return value ? clampWidth(value) : 166; }
    catch { return 166; }
  });
  const dragStart = useRef<{ x: number; width: number; scale: number } | null>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  useEffect(() => { try { localStorage.setItem(widthKey, String(sidebarWidth)); } catch { /* preferência local */ } }, [sidebarWidth, widthKey]);

  const activeUser = users.find((u) => u.id === activeUserId) || users[0];

  const toggleExpand = (pageId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedPages((prev) => ({ ...prev, [pageId]: !prev[pageId] }));
  };

  const getChildPages = (parentId: string) => {
    return Object.values(workspace.pages).filter(
      (p) => p.parentId === parentId && !p.isArchived
    );
  };

  const renderPageItem = (page: NotionPage, depth: number = 0, primary?: { label: string; icon: React.ReactNode }) => {
    const children = getChildPages(page.id);
    const hasChildren = children.length > 0;
    const isExpanded = !!expandedPages[page.id];
    const isActive = page.id === activePageId;
    const label = primary?.label || (page.taskFronts?.length && page.title.startsWith('Tarefas | ') ? page.title.slice('Tarefas | '.length) : page.title) || 'Sem título';

    return (
      <div key={page.id} className="select-none">
        <div
          onClick={() => onSelectPage(page.id)}
          title={page.title || 'Sem título'}
          aria-current={isActive ? 'page' : undefined}
          style={{ paddingLeft: `${Math.max(6, depth * 14 + 6)}px` }}
          className={`nt-rail-page group flex items-center justify-between pr-2 py-[5px] rounded-md cursor-pointer transition-colors text-[13px] ${
            isActive
              ? 'bg-[var(--notion-hover)] text-[var(--notion-text)] font-bold'
              : 'text-[var(--notion-text)] hover:bg-[var(--notion-hover)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {hasChildren ? (
              <button
                onClick={(e) => toggleExpand(page.id, e)}
                className="p-0.5 rounded hover:bg-[var(--notion-active)] text-[var(--notion-text-muted)]"
              >
                <ChevronRight
                  size={12}
                  className={`transition-transform duration-100 ${
                    isExpanded ? 'rotate-90' : ''
                  }`}
                />
              </button>
            ) : null}

            <button type="button" className="nt-rail-link" aria-label={label}
              onClick={event => { event.stopPropagation(); onSelectPage(page.id); }}>
              {primary ? <span className="nt-rail-icon" aria-hidden="true">{primary.icon}</span> :
                page.icon ? <span className="nt-rail-icon" aria-hidden="true">{page.icon}</span> : null}
              <span className="nt-rail-label truncate">{label}</span>
            </button>
            {pageBadges?.[page.id] != null && <span className="ml-auto shrink-0 pl-1 text-[11px] tabular-nums text-[var(--notion-text-muted)] group-hover:hidden">{pageBadges[page.id]}</span>}
          </div>

          {/* Hover actions */}
          <div className="nt-rail-page-actions flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onCreatePage(page.id);
                setExpandedPages((prev) => ({ ...prev, [page.id]: true }));
              }}
              className="p-0.5 rounded hover:bg-[var(--notion-active)] text-[var(--notion-text-muted)]"
              title="Nova subpágina"
            >
              <Plus size={12} />
            </button>
            {onDuplicatePage && (
              <button
                onClick={(e) => { e.stopPropagation(); onDuplicatePage(page.id); }}
                className="p-0.5 rounded hover:bg-[var(--notion-active)] text-[var(--notion-text-muted)]"
                title="Duplicar"
              >
                <Copy size={12} />
              </button>
            )}
            {!fixedIds.has(page.id) && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onArchivePage(page.id);
                }}
                className="p-0.5 rounded hover:bg-red-500/10 text-red-400"
                title="Mover para a lixeira"
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div>{children.map((child) => renderPageItem(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  const favoritePages = workspace.favoritePageIds
    .map((id) => workspace.pages[id])
    .filter((p) => p && !p.isArchived && !primaryIds.has(p.id));

  const rootPages = workspace.rootPageIds
    .filter((id) => !fixedIds.has(id))
    .map((id) => workspace.pages[id])
    .filter((p) => p && !p.isArchived);

  const renderSection = (title: string, pages: NotionPage[], defaultExpanded: boolean, action?: React.ReactNode) => {
    const expanded = expandedSections[title] ?? defaultExpanded;
    return (
      <div key={title}>
        <div className="nt-rail-section-label mt-3 flex items-center gap-1 px-1 pb-0.5">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpandedSections(prev => ({ ...prev, [title]: !(prev[title] ?? defaultExpanded) }))}
            className="flex flex-1 items-center gap-1 rounded px-1 py-1 text-left text-[10.5px] font-bold uppercase tracking-[.4px] text-[var(--notion-text-muted)] hover:text-[var(--notion-text)]"
          >
            <ChevronRight size={11} className={`transition-transform ${expanded ? 'rotate-90' : ''}`} />
            {title}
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

  const renderVirtualSection = (vs: NonNullable<SidebarProps['virtualSection']>) => {
    const expanded = expandedSections[vs.title] ?? false;
    return (
      <div key={vs.title}>
        <div className="nt-rail-section-label mt-3 flex items-center gap-1 px-1 pb-0.5">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpandedSections(prev => ({ ...prev, [vs.title]: !(prev[vs.title] ?? false) }))}
            className="flex flex-1 items-center gap-1 rounded px-1 py-1 text-left text-[10.5px] font-bold uppercase tracking-[.4px] text-[var(--notion-text-muted)] hover:text-[var(--notion-text)]"
          >
            <ChevronRight size={11} className={`transition-transform ${expanded ? 'rotate-90' : ''}`} />
            {vs.title}
          </button>
        </div>
        {expanded && vs.items.map(item => (
          <button
            key={item.id}
            type="button"
            onClick={() => vs.onSelect(item.id)}
            aria-current={vs.activeId === item.id ? 'page' : undefined}
            style={{ paddingLeft: item.indent ? 24 : 6 }}
            className={`flex w-full items-center gap-2 pr-2 py-[5px] rounded-md text-left text-[13px] transition-colors ${
              vs.activeId === item.id
                ? 'bg-[var(--notion-hover)] text-[var(--notion-text)] font-bold'
                : 'text-[var(--notion-text)] hover:bg-[var(--notion-hover)]'
            }`}
          >
            <span className="w-[18px] shrink-0 text-center text-sm leading-none" aria-hidden="true">{item.icon}</span>
            <span className="truncate">{item.title}</span>
            {item.count != null && <span className="ml-auto pl-1 text-[11px] tabular-nums text-[var(--notion-text-muted)]">{item.count}</span>}
          </button>
        ))}
      </div>
    );
  };

  if (isCollapsed) {
    return (
      <div className="nt-rail-collapsed flex flex-col items-center shrink-0">
        <button
          onClick={onToggleCollapse}
          className="nt-rail-tool"
          title="Abrir barra lateral"
        >
          <PanelLeft size={16} />
        </button>
      </div>
    );
  }

  return (
    <aside ref={sidebarRef} style={{ width: sidebarWidth }} className="nt-sidebar-expanded relative flex flex-col h-full shrink-0 bg-[var(--notion-sidebar-bg)] border-r border-[var(--notion-border)] select-none">
      <div className="nt-sidebar-resize" role="separator" aria-label="Largura da barra lateral" aria-orientation="vertical" aria-valuemin={154} aria-valuemax={350} aria-valuenow={sidebarWidth} tabIndex={0}
        onPointerDown={event => {
          if (event.button !== 0) return;
          const scale = (sidebarRef.current?.getBoundingClientRect().width || sidebarWidth) / sidebarWidth;
          dragStart.current = { x: event.clientX, width: sidebarWidth, scale };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          if (!dragStart.current) return;
          const start = dragStart.current;
          setSidebarWidth(clampWidth(Math.round(start.width + (event.clientX - start.x) / start.scale)));
        }}
        onPointerUp={() => { dragStart.current = null; }} onPointerCancel={() => { dragStart.current = null; }}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          setSidebarWidth(width => clampWidth(width + (event.key === 'ArrowRight' ? 10 : -10)));
        }} />
      <div className="nt-rail-heading">
        <strong>Tarefas</strong>
        <button type="button" onClick={onToggleCollapse} title="Recolher barra lateral" aria-label="Recolher barra lateral" className="nt-rail-tool"><PanelLeft size={16} /></button>
      </div>
      <div className="nt-rail-search">
        <button
          onClick={onOpenSearch}
          className="nt-rail-search-button"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <Search size={13} className="shrink-0" />
            <span className="truncate">Buscar</span>
          </div>
          <span className="shrink-0 text-[10.5px] px-1 rounded border border-[var(--notion-border)]">
            Ctrl K
          </span>
        </button>

      </div>

      <nav aria-label="Navegação de Tarefas" className="nt-rail-primary">
        {primaryPages.map(item => workspace.pages[item.id] && !workspace.pages[item.id].isArchived
          ? renderPageItem(workspace.pages[item.id], 0, item) : null)}
      </nav>
      <div className="nt-rail-shortcuts px-2 space-y-0.5">
        <button
          onClick={() => onSelectPage(rootPages[0]?.id || '')}
          className={`flex items-center gap-2 w-full px-1.5 py-[5px] rounded-md text-[13px] text-[var(--notion-text)] hover:bg-[var(--notion-hover)] transition-colors ${activePageId === rootPages[0]?.id ? 'bg-[var(--notion-hover)] font-bold' : ''}`}
        >
          <span className="nt-rail-icon" aria-hidden="true"><House size={15} /></span>
          <span>Início</span>
        </button>
        <button
          onClick={onOpenTemplates}
          className="flex items-center gap-2 w-full px-1.5 py-[5px] rounded-md text-[13px] text-[var(--notion-text)] hover:bg-[var(--notion-hover)] transition-colors"
        >
          <span className="nt-rail-icon" aria-hidden="true"><LayoutTemplate size={15} /></span>
          <span>Modelos</span>
        </button>
      </div>


      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {favoritePages.length > 0 && renderSection('Favoritos', favoritePages, true)}
        {sections.filter(section => section.placement === 'top').map(renderFixedSection)}
        {renderSection('Páginas', rootPages, false, (
          <button
            type="button"
            onClick={() => {
              onCreatePage(null);
              setExpandedSections(prev => ({ ...prev, Páginas: true }));
            }}
            className="mr-1 rounded p-1 text-[var(--notion-text)] hover:bg-[var(--notion-hover)]"
            title="Nova página"
            aria-label="Nova página"
          >
            <Plus size={13} />
          </button>
        ))}
        {sections.filter(section => section.placement === 'bottom').map(renderFixedSection)}
        {/* Páginas IA fica por último e começa recolhida (pedido de 27/11/2026). */}
        {virtualSection && renderVirtualSection(virtualSection)}
      </div>

      {/* 4. Bottom Footer: Active User & Settings */}
      <div className="nt-rail-footer p-2 border-t border-[var(--notion-border)] relative">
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
              Alternar perfil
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
