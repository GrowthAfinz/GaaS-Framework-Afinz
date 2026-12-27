import { describe, expect, it } from 'vitest';
import { newWork, type WorkItem } from '../../../components/growth-learning/development/workModel';
import { mergeActivity, whenLabel, type EventRow } from './workData';

const tasks = new Map<string, WorkItem>([['t1', { ...newWork('acquisition'), id: 't1', title: 'Tarefa um' }]]);
const ev = (id: string, at: string, x: Partial<EventRow>): EventRow => ({ id, task_id: 't1', actor_id: 'u', created_at: at, titulo_antes: 'Tarefa um', status_antes: 'pronta', status: 'pronta', prazo_antes: null, prazo: null, ...x });

describe('atividade de Meu trabalho', () => {
  it('traduz criação, status e prazo, e ignora edição de texto e tarefa sem acesso', () => {
    const items = mergeActivity({ tasks, projects: [], comments: [], daily: [], events: [
      ev('1', '2026-12-01T10:00:00Z', { titulo_antes: null }), ev('2', '2026-12-02T10:00:00Z', { status: 'em_execucao' }), ev('3', '2026-12-03T10:00:00Z', { status: 'concluida' }),
      ev('4', '2026-12-04T10:00:00Z', { prazo: '2026-12-20' }), ev('5', '2026-12-05T10:00:00Z', {}), ev('6', '2026-12-06T10:00:00Z', { task_id: 'x', status: 'concluida' })] });
    expect(items.map(i => [i.verb, i.tail])).toEqual([['mudou o prazo de', 'para 20/12'], ['concluiu', undefined], ['moveu', 'para Em execução'], ['criou', undefined]]);
  });
  it('registro da Daily aponta para a tarefa citada ou, sem ela, para o projeto', () => {
    const d = { id: '1', day: '2026-12-01', project_id: 'p', body: 'feito', responsible_id: null, created_at: '2026-12-01T10:00:00Z' };
    const items = mergeActivity({ tasks, events: [], comments: [], projects: [{ id: 'p', name: 'Projeto P', frente_key: 'aq', initiative_id: null }], daily: [{ ...d, work_ids: ['t1'] }, { ...d, id: '2', work_ids: null, created_at: '2026-12-01T09:00:00Z' }] });
    expect(items.map(i => [i.subject, i.taskId])).toEqual([['Tarefa um', 't1'], ['Projeto P', undefined]]);
  });
  it('mostra a hora de hoje em São Paulo', () => {
    expect([whenLabel('2026-12-15T13:42:00Z', '2026-12-15'), whenLabel('2026-12-15T01:00:00Z', '2026-12-15'), whenLabel('2026-12-01T13:00:00Z', '2026-12-15')]).toEqual(['10:42', 'ontem', '01/12']);
  });
});
