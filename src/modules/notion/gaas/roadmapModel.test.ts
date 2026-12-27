import { describe, expect, it } from 'vitest';
import { newWork, type Initiative, type WorkItem } from '../../../components/growth-learning/development/workModel';
import { barSpan, buildRoadmap, byStart, dayMarks, isMoving, mondayOf, weekCells, type RoadEntry } from './roadmapModel';

const today = '2026-12-15'; // terça
const task = (id: string, x: Partial<WorkItem> = {}): WorkItem => ({ ...newWork('acquisition'), id, title: id, front_key: 'aq', ...x });
const entry = (id: string, day: string, project_id: string, work_ids: string[] = [], responsible_id: string | null = null): RoadEntry => ({ id, day, project_id, body: id, work_ids, responsible_id });
const init = (id: string, x: Partial<Initiative> = {}): Initiative => ({ id, title: id, workspace: 'acquisition', description: '', source_note: null, revision: 1, ...x });
const project = (id: string, frente_key: string, initiative_id: string | null = null, archived = false) => ({ id, name: id, frente_key, initiative_id, archived });
const build = (x: Partial<Parameters<typeof buildRoadmap>[0]>) => buildRoadmap({ tasks: [], projects: [], initiatives: [], entries: [], people: new Map(), today, ...x });

describe('buildRoadmap', () => {
  it('tira o período do primeiro registro da Daily e do último prazo', () => {
    const [r] = build({ initiatives: [init('i1')], projects: [project('p1', 're', 'i1')], tasks: [task('t1', { initiative_id: 'i1', due_date: '2027-01-10' })], entries: [entry('a', '2026-12-02', 'p1'), entry('b', '2026-12-10', 'p1')] });
    expect([r.id, r.front, r.start, r.end, r.last, r.idle]).toEqual(['i:i1', 're', '2026-12-02', '2027-01-10', '2026-12-10', 3]);
  });
  it('fica sem datas quando não há registro nem prazo', () => {
    const [r] = build({ initiatives: [init('i1')], tasks: [task('t1', { initiative_id: 'i1' })] });
    expect([r.start, r.end, r.last, r.idle, r.stale]).toEqual([null, null, null, null, false]);
  });
  it('traz o registro que cita uma Sub Tarefa da iniciativa, mesmo em outro projeto', () => {
    const [r] = build({ initiatives: [init('i1')], projects: [project('p9', 'op')], tasks: [task('t1', { initiative_id: 'i1' }), task('s1', { parent_task_id: 't1' })], entries: [entry('a', '2026-12-14', 'p9', ['s1'])] });
    expect(r.entries.map(e => e.id)).toEqual(['a']);
    expect(r.total).toBe(1);
  });
  it('projeto sem iniciativa vira linha própria; arquivado não', () => {
    const rows = build({ projects: [project('p1', 'se'), project('p2', 'se', null, true), project('p3', 'aq', 'sumiu')], entries: [entry('a', '2026-12-14', 'p1')] });
    expect(rows.map(r => r.id)).toEqual(['p:p1', 'p:p3']);
  });
  it('tarefa aberta sem iniciativa nem projeto aparece na linha da frente', () => {
    const rows = build({ tasks: [task('t1'), task('t2', { status: 'concluida' }), task('t3', { front_key: 're' })] });
    expect(rows.map(r => [r.id, r.total])).toEqual([['n:aq', 1], ['n:re', 1]]);
  });
  it('conta progresso, atraso e bloqueio sem as canceladas', () => {
    const [r] = build({ initiatives: [init('i1')], tasks: [
      task('a', { initiative_id: 'i1', status: 'concluida', due_date: '2026-12-01' }), task('b', { initiative_id: 'i1', status: 'bloqueada', due_date: '2026-12-14' }),
      task('c', { initiative_id: 'i1', status: 'pronta', due_date: today }), task('d', { initiative_id: 'i1', status: 'cancelada', due_date: '2020-01-01' })] });
    expect([r.done, r.doing, r.total, r.late, r.blocked, r.start]).toEqual([1, 1, 3, 1, 1, '2026-12-01']);
  });
  it('só chama de parado quem tem tarefa em execução e 5 dias úteis sem registro', () => {
    const base = { initiatives: [init('i1')], projects: [project('p1', 'aq', 'i1')] };
    const run = (day: string, status: WorkItem['status']) => build({ ...base, tasks: [task('t', { initiative_id: 'i1', status })], entries: [entry('a', day, 'p1')] })[0].stale;
    expect([run('2026-12-08', 'em_execucao'), run('2026-12-09', 'em_execucao'), run('2026-12-01', 'pronta')]).toEqual([true, false, false]);
  });
  it('registro planejado para frente estica o período, mas não conta como andamento', () => {
    const [r] = build({ projects: [project('p1', 'aq')], entries: [entry('a', '2026-12-01', 'p1'), entry('b', '2026-12-20', 'p1')] });
    expect([r.end, r.last]).toEqual(['2026-12-20', '2026-12-01']);
  });
  it('responsável vem das tarefas abertas e, sem elas, de quem mais registra', () => {
    const people = new Map([['u1', 'Ana'], ['u2', 'Bia']]);
    const entries = [entry('a', '2026-12-01', 'p1', [], 'u1'), entry('b', '2026-12-02', 'p1', [], 'u2'), entry('c', '2026-12-03', 'p1', [], 'u2')];
    expect(build({ projects: [project('p1', 'aq')], entries, people })[0].owner).toBe('Bia');
    expect(build({ projects: [project('p1', 'aq')], entries, people, tasks: [task('t', { project_ids: ['p1'], owner_label: 'Ana' })] })[0].owner).toBe('Ana');
  });
});

describe('janela de semanas', () => {
  it('a semana começa na segunda', () => { expect([mondayOf('2026-12-14'), mondayOf('2026-12-20')]).toEqual(['2026-12-14', '2026-12-14']); });
  it('conta dias com registro, não quantidade', () => {
    const e = [entry('a', '2026-12-14', 'p'), entry('b', '2026-12-14', 'p'), entry('c', '2026-12-16', 'p'), entry('d', '2026-12-21', 'p')];
    expect(weekCells(e, '2026-12-14', 2).map(w => [w.days, w.entries])).toEqual([[2, 3], [1, 1]]);
    expect(dayMarks(e, '2026-12-14', '2026-12-20')).toEqual([{ day: '2026-12-14', n: 2 }, { day: '2026-12-16', n: 1 }]);
  });
  it('corta a barra na borda e some com a que ficou fora', () => {
    expect(barSpan('2026-12-14', '2026-12-20', '2026-12-14', 2)).toEqual({ left: 0, width: 50, cutLeft: false, cutRight: false });
    expect(barSpan('2026-11-01', '2027-02-01', '2026-12-14', 2)).toEqual({ left: 0, width: 100, cutLeft: true, cutRight: true });
    expect(barSpan('2026-11-01', '2026-12-13', '2026-12-14', 2)).toBeNull();
  });
  it('linha parada no tempo só aparece se tem tarefa aberta ou registro na janela', () => {
    const [a] = build({ projects: [project('p1', 'aq')], entries: [entry('a', '2026-08-01', 'p1')] });
    expect(isMoving(a, '2026-12-01', '2026-12-31')).toBe(false);
    expect([a, build({ tasks: [task('t')] })[0]].sort(byStart).map(r => r.kind)).toEqual(['project', 'loose']);
  });
});
