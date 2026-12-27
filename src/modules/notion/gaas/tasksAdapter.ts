/**
 * Ponte entre a base "Tarefas" do módulo e growth_development_tasks: as tarefas continuam sendo a fonte
 * (Fila, briefing dos agentes e skills leem essa tabela); o módulo só mostra e edita.
 */
import { FIELDS, WORK_TYPES, type Initiative, type WorkItem, type Workspace } from '../../../components/growth-learning/development/workModel';
import { letterIcon } from './pageIcons';
import { TASK_PRIORITY, TASK_STATUS } from '../../../components/growth-learning/development/developmentService';
import type { Block, DatabaseProperty, DatabaseRow, DatabaseViewConfig, NotionColor, NotionDatabase, NotionPage, NotionUser, SelectOption } from '../types/notion';

export const TASKS_DB = 'db_tarefas';
export const TASKS_PAGE = 'page_tarefas';
export const taskRowId = (taskId: string) => `task_${taskId}`;
export const taskIdOfRow = (rowId: string) => (rowId.startsWith('task_') ? rowId.slice(5) : null);

const STATUS_COLOR: Record<string, NotionColor> = { backlog: 'gray', planejando: 'purple', pronta: 'blue', em_execucao: 'yellow', bloqueada: 'red', concluida: 'green', cancelada: 'brown' };
const TYPE_COLOR: Record<string, NotionColor> = { task: 'blue', spec: 'purple', investigation: 'orange', experiment: 'pink' };
const TYPE_ICON: Record<string, string> = { task: '✅', spec: '📐', investigation: '🔎', experiment: '🧪' };
const PRIORITY_COLOR: Record<string, NotionColor> = { P0: 'red', P1: 'orange', P2: 'yellow', P3: 'gray' };
const opt = (id: string, name: string, color: NotionColor): SelectOption => ({ id, name, color });

/** Frentes de negócio vêm da Visão Daily (daily_frentes); o desenvolvimento do GaaS é uma opção à parte. */
export interface BusinessFront { key: string; name: string; color: string; archived?: boolean }
export interface DailyProjectRef { id: string; name: string; frente_key: string; initiative_id: string | null; archived?: boolean; structure_card_id?: string | null }
/** Campanha do board da Estrutura CRM (o projeto da Daily aponta para ela por id). */
export interface BoardCampaignRef { id: string; title: string }
/** BU/parceiro cadastrado na Visão Daily (daily_partners). */
export interface PartnerRef { key: string; name: string; color: string; archived?: boolean }
export const GAAS_FRONT = 'gaas';
export const GAAS_FRONT_NAME = 'GaaS (SDD)';
/** Equivalência com a coluna antiga das tarefas (workspace). A frente agora mora na própria Tarefa (front_key). */
export const FRONT_FROM_WORKSPACE: Record<string, string> = { acquisition: 'aq', monetization: 're', cross_sell: 'se', sdd: GAAS_FRONT };
const WORKSPACE_FROM_FRONT: Record<string, Workspace> = { aq: 'acquisition', re: 'monetization', se: 'cross_sell', [GAAS_FRONT]: 'sdd' };
/** Coluna antiga (workspace) para uma frente; frentes sem equivalente ficam em Aquisição. */
export const workspaceOfFront = (key: string | null): Workspace => (key && WORKSPACE_FROM_FRONT[key]) || 'acquisition';
/** Cor da frente (hex na Visão Daily) aproximada para a paleta do módulo. */
export function notionColor(hex: string): NotionColor {
  const h = hex.toLowerCase();
  const table: [NotionColor, number[]][] = [['blue', [2, 132, 199]], ['green', [13, 148, 136]], ['purple', [124, 58, 237]], ['orange', [234, 88, 12]], ['gray', [100, 116, 139]], ['red', [220, 38, 38]], ['yellow', [202, 138, 4]], ['pink', [219, 39, 119]], ['brown', [146, 64, 14]]];
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(h);
  if (!m) return 'gray';
  const rgb = [1, 2, 3].map(i => parseInt(m[i], 16));
  return table.reduce((best, cur) => (dist(cur[1], rgb) < dist(best[1], rgb) ? cur : best))[0];
}
const dist = (a: number[], b: number[]) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
/** Caminho de volta: cor do módulo para o hex guardado na Visão Daily (mesma tabela do notionColor). */
const NOTION_HEX: Record<string, string> = { blue: '#0284c7', green: '#0d9488', purple: '#7c3aed', orange: '#ea580c', gray: '#64748b', red: '#dc2626', yellow: '#ca8a04', pink: '#db2777', brown: '#92400e', default: '#64748b' };
export const hexOfNotion = (c: NotionColor): string => NOTION_HEX[c] || '#64748b';

/** Propriedades da base Tarefas. As de sistema espelham colunas da tarefa; Frente e Projeto ficam no módulo. */
export function systemProperties(initiatives: Initiative[], fronts: BusinessFront[], projects: DailyProjectRef[], campaigns: BoardCampaignRef[] = [], partners: PartnerRef[] = []): DatabaseProperty[] {
  const frontColor = new Map(fronts.map(f => [f.key, notionColor(f.color)]));
  return [
    { id: 'prop_title', name: 'Nome', type: 'title' },
    { id: 'p_frente', name: 'Frente', type: 'select', options: [...fronts.filter(f => !f.archived).map(f => opt(f.key, f.name, frontColor.get(f.key) || 'gray')), opt(GAAS_FRONT, GAAS_FRONT_NAME, 'brown')] },
    { id: 'p_projeto', name: 'Projeto', type: 'multi_select', options: projects.filter(p => !p.archived).map(p => opt(p.id, p.name, frontColor.get(p.frente_key) || 'gray')) },
    { id: 'p_parceiro', name: 'BU/parceiro', type: 'multi_select', options: partners.filter(p => !p.archived).map(p => opt(p.key, p.name, notionColor(p.color))) },
    { id: 'p_campanha', name: 'Campanha', type: 'select', options: campaigns.map(c => opt(c.id, c.title, 'default')) },
    { id: 'p_status', name: 'Status', type: 'status', options: Object.entries(TASK_STATUS).map(([k, v]) => opt(k, v, STATUS_COLOR[k] || 'gray')) },
    { id: 'p_tipo', name: 'Tipo', type: 'select', options: Object.entries(WORK_TYPES).map(([k, v]) => opt(k, v, TYPE_COLOR[k] || 'gray')) },
    { id: 'p_responsavel', name: 'Responsável', type: 'person' },
    { id: 'p_prazo', name: 'Prazo', type: 'date' },
    { id: 'p_prioridade', name: 'Prioridade', type: 'select', options: Object.entries(TASK_PRIORITY).map(([k, v]) => opt(k, `${k} · ${v}`, PRIORITY_COLOR[k] || 'gray')) },
    { id: 'p_iniciativa', name: 'Iniciativa', type: 'select', options: initiatives.map(i => opt(i.id, i.title, 'default')) },
    { id: 'p_proxima', name: 'Próxima ação', type: 'text' },
    { id: 'p_subtarefas', name: 'Sub Tarefas', type: 'text' },
  ];
}
/** Propriedades que espelham colunas da tarefa (não são guardadas nas linhas do módulo). */
export const SYSTEM_PROP_IDS = new Set(['prop_title', 'p_tipo', 'p_status', 'p_iniciativa', 'p_prioridade', 'p_responsavel', 'p_prazo', 'p_proxima', 'p_campanha', 'p_frente', 'p_projeto', 'p_parceiro', 'p_subtarefas']);
/** Propriedades do módulo com regra própria (ficam nas linhas, mas são recalculadas e não podem ser removidas). */
export const MODULE_PROP_IDS = new Set<string>([]);
/** Propriedades cujas opções vêm de outra tela (criar opção grava lá). */
export const SYNCED_PROPS = new Set(['p_frente', 'p_projeto', 'p_iniciativa', 'p_parceiro']);

/** Visões padrão de toda página de Tarefas: Quadro, Tabela e Calendário (decisão de 17/11/2026). As demais são opcionais. */
export const STANDARD_VIEW_IDS = ['v_quadro', 'v_tabela', 'v_calendario'];
export function defaultTaskViews(): DatabaseViewConfig[] {
  const all = ['p_frente', 'p_projeto', 'p_campanha', 'p_status', 'p_tipo', 'p_responsavel', 'p_prazo', 'p_prioridade', 'p_iniciativa', 'p_proxima'];
  return [
    { id: 'v_quadro', name: 'Quadro', type: 'board', groupByPropertyId: 'p_status', visiblePropertyIds: ['p_frente', 'p_projeto', 'p_subtarefas', 'p_responsavel', 'p_prazo'], sorts: [], filters: [] },
    { id: 'v_tabela', name: 'Tabela', type: 'table', visiblePropertyIds: all, sorts: [], filters: [] },
    { id: 'v_calendario', name: 'Calendário', type: 'calendar', datePropertyId: 'p_prazo', visiblePropertyIds: ['p_frente', 'p_status'], sorts: [], filters: [] },
  ];
}
/** Garante as três visões padrão na frente das personalizadas, sem apagar visão criada pelo time. */
export function withStandardViews(views: DatabaseViewConfig[]): DatabaseViewConfig[] {
  const defaults = defaultTaskViews();
  const standard = STANDARD_VIEW_IDS.map(id => views.find(v => v.id === id) || defaults.find(v => v.id === id)!).map(v => {
    // Uma vez só: o Quadro passa a mostrar "Sub Tarefas x/y" no card; se o time esconder depois, fica escondido.
    const seen = (v as DatabaseViewConfig & { subtasksShown?: boolean }).subtasksShown;
    return v.id === 'v_quadro' && !seen ? { ...v, visiblePropertyIds: v.visiblePropertyIds.includes('p_subtarefas') ? v.visiblePropertyIds : [...v.visiblePropertyIds, 'p_subtarefas'], subtasksShown: true } as DatabaseViewConfig : v;
  });
  return [...standard, ...views.filter(v => !STANDARD_VIEW_IDS.includes(v.id))];
}
/** A antiga visão "SDD (GaaS)" saiu da base: o SDD agora tem página própria. */
const RETIRED_VIEWS = new Set(['v_sdd']);

/* ---------- páginas da base Tarefas por frente ---------- */
/** Página de tarefas presa a um grupo de frentes. A Geral (TASKS_PAGE) mostra todas as frentes de negócio, sem o SDD. */
export interface TaskPageDef { id: string; title: string; icon: string; fronts: string[]; section: 'frentes' | 'dev'; /** Emoji padrão de antes do quadrado com letra; só some se ninguém escolheu ícone. */ legacyIcon: string }
export const SDD_PAGE = 'page_tarefas_sdd';
/** Agrupamento das frentes da Visão Daily em páginas. Aquisição junta Meio de funil (tudo que mira emissão de cartão). */
const FRONT_GROUPS: Omit<TaskPageDef, 'section' | 'legacyIcon'>[] = [
  { id: 'page_tarefas_aquisicao', title: 'Aquisição', icon: '🚀', fronts: ['aq', 'me'] },
  { id: 'page_tarefas_rentabilizacao', title: 'Rentabilização', icon: '💰', fronts: ['re'] },
  { id: 'page_tarefas_seguros', title: 'Seguros', icon: '🛡️', fronts: ['se'] },
  { id: 'page_tarefas_operacao', title: 'Operação', icon: '⚙️', fronts: ['op'] },
];
/** Páginas de frente a partir das frentes ativas; frente nova sem grupo ganha página própria. O SDD fica por último. */
export function taskPageDefs(fronts: BusinessFront[]): TaskPageDef[] {
  const active = fronts.filter(f => !f.archived);
  const has = new Set(active.map(f => f.key));
  const grouped = new Set(FRONT_GROUPS.flatMap(g => g.fronts));
  const out: TaskPageDef[] = [];
  const square = (key: string, title: string) => letterIcon(active.find(f => f.key === key)?.color || '#64748b', title);
  for (const g of FRONT_GROUPS) {
    const keys = g.fronts.filter(k => has.has(k));
    if (keys.length) out.push({ ...g, icon: square(keys[0], g.title), legacyIcon: g.icon, fronts: keys, section: 'frentes' });
  }
  for (const f of active) if (!grouped.has(f.key) && f.key !== GAAS_FRONT) out.push({ id: `page_tarefas_f_${f.key}`, title: f.name, icon: square(f.key, f.name), legacyIcon: '📌', fronts: [f.key], section: 'frentes' });
  out.push({ id: SDD_PAGE, title: 'Produto GaaS', icon: letterIcon('#0f766e', 'Produto'), legacyIcon: '🛠️', fronts: [GAAS_FRONT], section: 'dev' });
  return out;
}
/** Título e ícone que ainda são o padrão antigo passam para o novo; escolha do time (iconSet) nunca é trocada. */
export function renewDefaults(page: NotionPage, next: { title: string; icon: string }, oldTitles: string[], oldIcon: string): NotionPage {
  return {
    ...page,
    title: oldTitles.includes(page.title) ? next.title : page.title,
    icon: !page.iconSet && page.icon === oldIcon ? next.icon : page.icon,
  };
}
/** Página gerada; o que o time mudar (título, ícone, capa) fica guardado por cima, mas a ligação com a base não muda. */
export function taskScopePage(def: TaskPageDef, stored?: NotionPage): NotionPage {
  const now = new Date().toISOString();
  return {
    createdAt: now, updatedAt: now, blockIds: [], title: def.title, icon: def.icon,
    ...(stored ? renewDefaults(stored, def, [`Tarefas | ${def.title}`, 'Tarefas | SDD (GaaS)'], def.legacyIcon) : {}),
    id: def.id, parentId: null, databaseId: TASKS_DB, taskFronts: def.fronts, isFullWidth: stored?.isFullWidth ?? true, isArchived: false,
  };
}

const label = (props: DatabaseProperty[], id: string, key: string | null | undefined) => props.find(p => p.id === id)?.options?.find(o => o.id === key)?.name ?? '';
const keyOf = (props: DatabaseProperty[], id: string, name: unknown) => props.find(p => p.id === id)?.options?.find(o => o.name === name)?.id ?? null;
const namesOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? [v] : []);
const personId = (users: NotionUser[], name: string | null) => (name ? users.find(u => u.name.trim().toLowerCase() === name.trim().toLowerCase())?.id ?? '' : '');

/**
 * Linha da Tarefa. Frente, projetos e BU/parceiro moram na própria Tarefa (front_key, project_ids, partner_keys).
 * Sem frente gravada, vale a do primeiro projeto, depois a da iniciativa e por fim a da coluna antiga.
 * Projeto nunca é adivinhado. Frente/projeto guardados no módulo por versões antigas (extra) ainda valem
 * enquanto a Tarefa não tiver os seus.
 */
export function taskToRow(t: WorkItem, props: DatabaseProperty[], users: NotionUser[], extra: Record<string, unknown> = {}, projects: DailyProjectRef[] = [], initiatives: Initiative[] = [], subtasks?: { done: number; total: number; blocked: number }): DatabaseRow {
  const nameOf = (propId: string, v: unknown) => (typeof v === 'string' && v ? label(props, propId, v) || v : '');
  const legacyProject = typeof extra.p_projeto === 'string' && extra.p_projeto ? [keyOf(props, 'p_projeto', extra.p_projeto) || extra.p_projeto] : [];
  const projectIds = (t.project_ids || []).length ? t.project_ids || [] : legacyProject;
  const projectNames = projectIds.map(id => label(props, 'p_projeto', id) || nameOf('p_projeto', id)).filter(Boolean);
  const firstProject = projects.find(p => p.id === projectIds[0]);
  const initiativeSpace = initiatives.find(i => i.id === t.initiative_id)?.workspace;
  const legacyFront = typeof extra.p_frente === 'string' && extra.p_frente ? keyOf(props, 'p_frente', extra.p_frente) || extra.p_frente : '';
  const frontKey = t.front_key || legacyFront || firstProject?.frente_key || FRONT_FROM_WORKSPACE[initiativeSpace || t.workspace] || '';
  const { p_frente: _front, p_projeto: _project, ...rest } = extra;
  return {
    id: taskRowId(t.id), pageId: taskRowId(t.id),
    properties: {
      ...rest,
      prop_title: t.title,
      p_frente: label(props, 'p_frente', frontKey) || '', p_projeto: projectNames,
      p_parceiro: (t.partner_keys || []).map(k => label(props, 'p_parceiro', k)).filter(Boolean),
      p_campanha: firstProject?.structure_card_id ? label(props, 'p_campanha', firstProject.structure_card_id) : '',
      p_tipo: label(props, 'p_tipo', t.work_type), p_status: label(props, 'p_status', t.status),
      p_iniciativa: label(props, 'p_iniciativa', t.initiative_id), p_prioridade: label(props, 'p_prioridade', t.priority),
      p_responsavel: personId(users, t.owner_label), p_prazo: t.due_date || '', p_proxima: t.next_action || '',
      p_subtarefas: subtasks && subtasks.total ? `${subtasks.done}/${subtasks.total}${subtasks.blocked ? ` · ${subtasks.blocked} bloqueada${subtasks.blocked > 1 ? 's' : ''}` : ''}` : '',
    },
  };
}

/** Diferença entre duas versões da linha, já no formato da tarefa (inclui a frente quando há coluna equivalente). */
export function rowPatch(before: DatabaseRow, after: DatabaseRow, props: DatabaseProperty[], users: NotionUser[]): Partial<WorkItem> {
  const a = before.properties, b = after.properties, out: Partial<WorkItem> = {};
  const changed = (k: string) => JSON.stringify(a[k] ?? '') !== JSON.stringify(b[k] ?? '');
  if (changed('prop_title')) out.title = String(b.prop_title || '').trim();
  if (changed('p_tipo')) { const k = keyOf(props, 'p_tipo', b.p_tipo); if (k) out.work_type = k as WorkItem['work_type']; }
  if (changed('p_status')) { const k = keyOf(props, 'p_status', b.p_status); if (k) out.status = k as WorkItem['status']; }
  if (changed('p_frente')) { const k = keyOf(props, 'p_frente', b.p_frente); if (k) out.front_key = k; }
  // Projeto arquivado não tem opção e aparece pelo id: o id é mantido, para o vínculo não sumir ao mexer nos outros.
  if (changed('p_projeto')) out.project_ids = namesOf(b.p_projeto).map(n => keyOf(props, 'p_projeto', n) || (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(n) ? n : null)).filter((k): k is string => Boolean(k));
  if (changed('p_parceiro')) out.partner_keys = namesOf(b.p_parceiro).map(n => keyOf(props, 'p_parceiro', n)).filter((k): k is string => Boolean(k));
  if (changed('p_iniciativa')) out.initiative_id = keyOf(props, 'p_iniciativa', b.p_iniciativa);
  if (changed('p_prioridade')) { const k = keyOf(props, 'p_prioridade', b.p_prioridade); if (k) out.priority = k as WorkItem['priority']; }
  if (changed('p_responsavel')) out.owner_label = users.find(u => u.id === b.p_responsavel)?.name ?? null;
  if (changed('p_prazo')) out.due_date = (b.p_prazo as string) || null;
  if (changed('p_proxima')) out.next_action = String(b.p_proxima || '');
  return out;
}
/** Ao trocar o projeto, a frente acompanha a do projeto (feito no módulo, antes de salvar). */
export function frontOfProject(props: DatabaseProperty[], projects: DailyProjectRef[], projectName: unknown): string | null {
  const first = Array.isArray(projectName) ? projectName[0] : projectName;
  const p = projects.find(x => label(props, 'p_projeto', x.id) === first);
  return p ? label(props, 'p_frente', p.frente_key) || null : null;
}
/** Como as propriedades do módulo vão para o banco: frente e projeto pelo id, para renomear sem soltar. */
export function storedExtra(extra: Record<string, unknown>, props: DatabaseProperty[]): Record<string, unknown> {
  const out = { ...extra };
  for (const id of ['p_frente', 'p_projeto']) if (typeof out[id] === 'string' && out[id]) out[id] = keyOf(props, id, out[id]) ?? out[id];
  return out;
}
export const extraProps = (row: DatabaseRow) => Object.fromEntries(Object.entries(row.properties).filter(([k]) => !SYSTEM_PROP_IDS.has(k)));

/** Corpo inicial da página da tarefa, montado a partir dos campos que já existem. Ids estáveis por tarefa. */
export function taskBlocks(t: WorkItem): Block[] {
  const base = 'tb_' + t.id.replace(/-/g, '').slice(0, 16) + '_';
  const out: Block[] = [];
  const add = (b: Omit<Block, 'id'>) => out.push({ id: base + out.length, ...b });
  for (const para of (t.description || '').split(/\n{2,}/).map(s => s.trim()).filter(Boolean)) add({ type: 'paragraph', content: para });
  if (t.next_action?.trim()) add({ type: 'callout', icon: '👉', backgroundColor: 'blue', content: 'Próxima ação: ' + t.next_action.trim() });
  if (t.blocked_reason?.trim()) add({ type: 'callout', icon: '⛔', backgroundColor: 'red', content: 'Impedimento: ' + t.blocked_reason.trim() });
  for (const [k, title] of FIELDS[t.work_type] || []) {
    const v = (t.details?.[k] || '').trim();
    if (v) { add({ type: 'heading_3', content: title }); add({ type: 'paragraph', content: v }); }
  }
  const criteria = (t.acceptance_criteria || []).filter(c => c.trim());
  if (criteria.length) {
    add({ type: 'heading_3', content: 'Critérios de entrega' });
    criteria.forEach((c, i) => add({ type: 'to_do', content: c, checked: (t.completed_criteria || []).includes(i) }));
  }
  if (t.resolution?.trim()) { add({ type: 'heading_3', content: 'Entrega, resultado e limitações' }); add({ type: 'paragraph', content: t.resolution.trim() }); }
  if (t.source_note?.trim()) add({ type: 'paragraph', content: 'Nota de origem: ' + t.source_note.trim() });
  if (!out.length) add({ type: 'paragraph', content: '' });
  return out;
}

export function taskPage(t: WorkItem, blocks: Block[], stored?: NotionPage): NotionPage {
  const now = t.updated_at || t.created_at || new Date().toISOString();
  return {
    id: taskRowId(t.id), icon: TYPE_ICON[t.work_type] || '📄', parentId: TASKS_PAGE, createdAt: t.created_at || now, updatedAt: now,
    blockIds: blocks.map(b => b.id), ...(stored || {}), title: t.title,
  };
}

export function tasksDatabase(props: DatabaseProperty[], rows: DatabaseRow[], stored?: Partial<NotionDatabase>): NotionDatabase {
  const userProps = (stored?.properties || []).filter(p => !SYSTEM_PROP_IDS.has(p.id) && !MODULE_PROP_IDS.has(p.id));
  const kept = (stored?.views || []).filter(v => !RETIRED_VIEWS.has(v.id));
  const views = withStandardViews(kept);
  return {
    id: TASKS_DB, title: stored?.title || 'Tarefas', description: stored?.description ?? 'O que o time leva na daily, por frente de negócio e projeto. Cada linha é uma página.',
    properties: [...props, ...userProps], views, currentViewId: views.some(v => v.id === stored?.currentViewId) ? (stored!.currentViewId as string) : views[0].id, rows,
  };
}
