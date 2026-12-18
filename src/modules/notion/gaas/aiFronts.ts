import type { WorkItem } from '../../../components/growth-learning/development/workModel';
import type { AiFrontDefinition, Block, DatabaseProperty, DatabaseViewConfig, NotionPage } from '../types/notion';

export const AI_FRONTS_PAGE = 'page_frentes_ia';
export const AI_FRONT_TAG = 'ai_fronts';
export const AI_FRONTS: AiFrontDefinition[] = [
  { id: 'visa', title: 'Pool Visa', focus: 'Reconciliar uma rodada oficial', skill: 'gaas-pool-visa-operacao', source: 'SFMC, briefing, CRM e GA4' },
  { id: 'plurix', title: 'Pool Plurix', focus: 'Reconstituir uma rodada semanal', skill: 'gaas-frente-pool-plurix', source: 'Planilha do parceiro, audiência 05B e SFMC' },
  { id: 'seguros', title: 'Seguros', focus: 'Ligar produto às fontes de resultado', skill: 'gaas-frente-seguros', source: 'LP, formulários, adesões, CRM e mídia' },
  { id: 'aquisicao', title: 'Aquisição', focus: 'Conferir o recorte no Relatório CRM', skill: 'gaas-frente-aquisicao', source: 'Supabase, Visão Daily e Relatório CRM' },
  { id: 'mapa', title: 'Mapa CRM', focus: 'Conferir versão e vínculo SFMC', skill: 'gaas-mapa-crm', source: 'SFMC, Mapeamento SFMC e Visão Daily' },
];
export type AiFrontId = string;

export function getAiFronts(task: WorkItem, fronts = AI_FRONTS): AiFrontId[] {
  const keys = (task.details?.[AI_FRONT_TAG] || '').split(',');
  return fronts.filter(front => keys.includes(front.id)).map(front => front.id);
}

export function aiFrontPage(pages: Record<string, NotionPage>, blocks: Record<string, Block>) {
  const defaults: Block[] = [
    { id: 'blk_frentes_ia', type: 'ai_fronts', content: '' },
    { id: 'blk_frentes_ia_trabalhos', type: 'ai_front_tasks', content: '' },
  ];
  const page = pages[AI_FRONTS_PAGE] ?? {
    id: AI_FRONTS_PAGE, title: 'Frentes IA', parentId: null,
    createdAt: '2026-12-17T00:00:00Z', updatedAt: '2026-12-17T00:00:00Z',
    isFullWidth: true, description: 'Trabalho, evidência e decisões por frente.', blockIds: defaults.map(block => block.id),
  };
  pages[page.id] = page.description === undefined ? { ...page, description: 'Trabalho, evidência e decisões por frente.' } : page;
  // Um bloco removido não volta. Os padrões só completam os IDs que a página ainda referencia.
  for (const block of defaults) if (page.blockIds.includes(block.id) && !blocks[block.id]) blocks[block.id] = block;
}

export function defaultAiTaskViews(properties: DatabaseProperty[]): DatabaseViewConfig[] {
  return [
    { id: 'ai_board', name: 'Quadro', type: 'board', groupByPropertyId: 'p_status', visiblePropertyIds: ['p_frente', 'p_responsavel', 'p_prazo'], sorts: [], filters: [] },
    { id: 'ai_table', name: 'Tabela', type: 'table', visiblePropertyIds: properties.map(property => property.id), sorts: [], filters: [] },
    { id: 'ai_calendar', name: 'Calendário', type: 'calendar', datePropertyId: 'p_prazo', visiblePropertyIds: ['p_status'], sorts: [], filters: [] },
    { id: 'ai_list', name: 'Lista', type: 'list', visiblePropertyIds: ['p_status', 'p_responsavel', 'p_prazo'], sorts: [], filters: [] },
    { id: 'ai_gallery', name: 'Galeria', type: 'gallery', cardSize: 'medium', visiblePropertyIds: ['p_frente', 'p_status', 'p_responsavel', 'p_prazo'], sorts: [], filters: [] },
  ];
}
