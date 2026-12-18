import { describe, expect, it } from 'vitest';
import { newWork } from '../../../components/growth-learning/development/workModel';
import type { Block, NotionPage } from '../types/notion';
import { AI_FRONTS_PAGE, aiFrontPage, defaultAiTaskViews, getAiFronts } from './aiFronts';

describe('Frentes IA no editor de páginas', () => {
  it('usa os blocos nativos da página e respeita título, ordem e remoções', () => {
    const pages: Record<string, NotionPage> = {};
    const blocks: Record<string, Block> = {};
    aiFrontPage(pages, blocks);
    const page = pages[AI_FRONTS_PAGE];
    expect(page.blockIds.map(id => blocks[id].type)).toEqual(['ai_fronts', 'ai_front_tasks']);
    const [, tableId] = page.blockIds;
    const custom: Block = { id: 'nota', type: 'paragraph', content: 'Contexto do time' };
    const storedPage = { ...page, title: 'Minhas frentes', blockIds: [custom.id, tableId] };
    const reloadedPages = { [AI_FRONTS_PAGE]: storedPage };
    const reloadedBlocks: Record<string, Block> = { [custom.id]: custom };
    aiFrontPage(reloadedPages, reloadedBlocks);
    expect(reloadedPages[AI_FRONTS_PAGE]).toBe(storedPage);
    expect(Object.keys(reloadedBlocks).sort()).toEqual([custom.id, tableId].sort());
  });

  it('reconhece uma tarefa compartilhada sem duplicar frentes ou inferir pelo nome', () => {
    const task = newWork('acquisition');
    expect(getAiFronts({ ...task, title: 'Pool Visa' })).toEqual([]);
    expect(getAiFronts({ ...task, details: { ai_fronts: 'mapa,aquisicao,mapa,desconhecida' } })).toEqual(['aquisicao', 'mapa']);
  });

  it('cria visões independentes por bloco e usa o prazo no calendário', () => {
    const views = defaultAiTaskViews([]);
    expect(views.map(view => view.type)).toEqual(['board', 'table', 'calendar', 'list', 'gallery']);
    expect(views[2].datePropertyId).toBe('p_prazo');
    views[0].filters.push({ propertyId: 'p_status', operator: 'equals', value: 'A planejar' });
    expect(defaultAiTaskViews([])[0].filters).toEqual([]);
  });
});
