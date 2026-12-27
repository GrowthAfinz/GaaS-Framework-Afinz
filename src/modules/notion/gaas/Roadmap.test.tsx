import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

// Banco de teste sem a coluna structure_card_id: pedir coluna que não existe derruba a leitura, como no banco real.
const { from } = vi.hoisted(() => {
  const project = { id: 'p1', name: 'Projeto Exemplo', frente_key: 'aq', initiative_id: null, archived: false };
  const reply = (table: string, cols: string) => {
    if (table !== 'daily_projects') return { data: [], error: null };
    const missing = cols !== '*' && cols.split(',').some(c => !(c in project));
    return missing ? { data: null, error: { code: '42703' } } : { data: [project], error: null };
  };
  const from = (table: string) => ({ select: (cols: string) => { const r = Promise.resolve(reply(table, cols)); return Object.assign(r, { order: () => r, eq: () => ({ order: () => r }) }); } });
  return { from };
});
vi.mock('../../../services/supabaseClient', () => ({ supabase: { from, rpc: async () => ({ data: [], error: null }) } }));
vi.mock('../../../components/growth-learning/development/workService', async original => ({ ...(await original<object>()), loadWorkspace: async () => ({ tasks: [], initiatives: [], canEdit: false }) }));

import { loadNotion } from './notionData';
import { Roadmap } from './Roadmap';

it('carrega os projetos da Daily mesmo sem a coluna de campanha', async () => {
  const { ctx } = await loadNotion(null);
  expect(ctx.projects.map(p => p.name)).toEqual(['Projeto Exemplo']);
  expect(ctx.projectsFailed).toBe(false);
});
it('avisa quando os projetos não carregaram, em vez de parecer vazio', () => {
  const props = { tasks: [], projects: [], initiatives: [], fronts: [], users: [], missions: [], canEdit: false, onOpenTask: vi.fn(), onOpenMission: vi.fn(), onAddTask: vi.fn(), onCreateInitiative: vi.fn() };
  expect(renderToStaticMarkup(<Roadmap {...props} projectsFailed />)).toContain('não carregaram');
  expect(renderToStaticMarkup(<Roadmap {...props} />)).not.toContain('não carregaram');
});
