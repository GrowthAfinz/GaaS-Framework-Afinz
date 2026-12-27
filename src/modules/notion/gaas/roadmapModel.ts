/**
 * Roadmap: junta iniciativas, tarefas e registros da Visão Daily numa linha por iniciativa (ou por projeto da Daily
 * que ainda não tem iniciativa). O período não é campo do banco: sai do primeiro registro da Daily e do último prazo.
 */
import type { Initiative, WorkItem } from '../../../components/growth-learning/development/workModel';
import { addDays, weekday, workdaysBetween } from '../../../components/growth-learning/daily/dailyModel';
import { FRONT_FROM_WORKSPACE, type DailyProjectRef } from './tasksAdapter';

export interface RoadEntry { id: string; day: string; project_id: string; body: string; work_ids: string[]; responsible_id: string | null }
export interface RoadRow {
  id: string; kind: 'initiative' | 'project' | 'loose'; title: string; front: string;
  initiative: Initiative | null; projects: DailyProjectRef[];
  tasks: WorkItem[]; entries: RoadEntry[];
  start: string | null; end: string | null;
  done: number; doing: number; total: number; late: number; blocked: number;
  /** Último dia com registro até hoje; dias úteis desde então. */
  last: string | null; idle: number | null;
  /** Tem tarefa em execução e ficou 5 dias úteis ou mais sem registro (mesma regra da Visão Daily). */
  stale: boolean;
  owner: string | null;
}
export const IDLE_LIMIT = 5;
export const WEEKS = 10;

export const isClosed = (s: string) => s === 'concluida' || s === 'cancelada';
export const isLate = (t: Pick<WorkItem, 'due_date' | 'status'>, today: string) => Boolean(t.due_date && t.due_date < today && !isClosed(t.status));
/** Segunda-feira da semana do dia. */
export const mondayOf = (day: string) => addDays(day, -((weekday(day) + 6) % 7));
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);

const most = (list: (string | null | undefined)[]): string | null => {
  const n = new Map<string, number>();
  for (const x of list) if (x) n.set(x, (n.get(x) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || null;
};

function finish(base: Pick<RoadRow, 'id' | 'kind' | 'title' | 'front' | 'initiative' | 'projects'>, tasks: WorkItem[], entries: RoadEntry[], today: string, people: Map<string, string>): RoadRow {
  const live = tasks.filter(t => t.status !== 'cancelada');
  const sorted = entries.slice().sort((a, b) => a.day.localeCompare(b.day));
  const dues = live.map(t => t.due_date).filter((d): d is string => Boolean(d)).sort();
  const last = sorted.filter(e => e.day <= today).pop()?.day || null;
  const edges = [sorted[0]?.day, sorted[sorted.length - 1]?.day, dues[0], dues[dues.length - 1]].filter((d): d is string => Boolean(d)).sort();
  const idle = last ? workdaysBetween(last, today) : null;
  return {
    ...base, tasks: live, entries: sorted,
    start: edges[0] || null, end: edges[edges.length - 1] || null,
    done: live.filter(t => t.status === 'concluida').length,
    doing: live.filter(t => t.status === 'em_execucao' || t.status === 'bloqueada').length,
    total: live.length,
    late: live.filter(t => isLate(t, today)).length,
    blocked: live.filter(t => t.status === 'bloqueada').length,
    last, idle,
    stale: idle != null && idle >= IDLE_LIMIT && live.some(t => t.status === 'em_execucao'),
    owner: most(live.filter(t => !isClosed(t.status)).map(t => t.owner_label)) || most(sorted.map(e => (e.responsible_id ? people.get(e.responsible_id) : null))) || most(live.map(t => t.owner_label)),
  };
}

export function buildRoadmap(input: { tasks: WorkItem[]; projects: DailyProjectRef[]; initiatives: Initiative[]; entries: RoadEntry[]; people: Map<string, string>; today: string }): RoadRow[] {
  const { projects, initiatives, entries, people, today } = input;
  const byId = new Map(input.tasks.map(t => [t.id, t]));
  const tops = input.tasks.filter(t => !t.parent_task_id);
  /** Tarefa do card citada no registro (a Sub Tarefa responde pelo card pai). */
  const cited = (e: RoadEntry) => new Set(e.work_ids.map(id => byId.get(id)?.parent_task_id || id));
  const rows: RoadRow[] = [];
  for (const i of initiatives) {
    const own = projects.filter(p => p.initiative_id === i.id), ids = new Set(own.map(p => p.id));
    const tasks = tops.filter(t => t.initiative_id === i.id), taskIds = new Set(tasks.map(t => t.id));
    const mine = entries.filter(e => ids.has(e.project_id) || [...cited(e)].some(id => taskIds.has(id)));
    const front = most(own.map(p => p.frente_key)) || most(tasks.map(t => t.front_key)) || FRONT_FROM_WORKSPACE[i.workspace] || 'aq';
    rows.push(finish({ id: 'i:' + i.id, kind: 'initiative', title: i.title, front, initiative: i, projects: own }, tasks, mine, today, people));
  }
  const known = new Set(initiatives.map(i => i.id));
  for (const p of projects) {
    if (p.archived || (p.initiative_id && known.has(p.initiative_id))) continue;
    rows.push(finish({ id: 'p:' + p.id, kind: 'project', title: p.name, front: p.frente_key, initiative: null, projects: [p] },
      tops.filter(t => (t.project_ids || []).includes(p.id)), entries.filter(e => e.project_id === p.id), today, people));
  }
  // Tarefa aberta que não aparece em nenhuma linha fica à vista, uma linha por frente.
  const shown = new Set(rows.flatMap(r => r.tasks.map(t => t.id)));
  const loose = new Map<string, WorkItem[]>();
  for (const t of tops) if (!shown.has(t.id) && !isClosed(t.status)) { const f = t.front_key || FRONT_FROM_WORKSPACE[t.workspace] || 'aq'; loose.set(f, [...(loose.get(f) || []), t]); }
  for (const [front, tasks] of loose) rows.push(finish({ id: 'n:' + front, kind: 'loose', title: 'Tarefas sem iniciativa', front, initiative: null, projects: [] }, tasks, [], today, people));
  return rows;
}

/** Linha com algo acontecendo na janela: registro da Daily, ou tarefa ainda aberta. */
export const isMoving = (r: RoadRow, from: string, to: string) =>
  r.entries.some(e => e.day >= from && e.day <= to) || r.tasks.some(t => !isClosed(t.status) || Boolean(t.due_date && t.due_date >= from && t.due_date <= to));

/** Ordem de leitura dentro da frente: quem começou antes vem antes; sem datas depois; avulsas no fim. */
export const byStart = (a: RoadRow, b: RoadRow) =>
  Number(a.kind === 'loose') - Number(b.kind === 'loose') || (a.start || '9999').localeCompare(b.start || '9999') || a.title.localeCompare(b.title, 'pt-BR');

export interface WeekCell { from: string; to: string; days: number; entries: number }
/** Ritmo: em quantos dias de cada semana houve registro. */
export function weekCells(entries: RoadEntry[], firstMonday: string, weeks = WEEKS): WeekCell[] {
  return Array.from({ length: weeks }, (_, n) => {
    const from = addDays(firstMonday, n * 7), to = addDays(from, 6);
    const inside = entries.filter(e => e.day >= from && e.day <= to);
    return { from, to, days: new Set(inside.map(e => e.day)).size, entries: inside.length };
  });
}
/** Dias com registro dentro da janela, com quantos. */
export function dayMarks(entries: RoadEntry[], from: string, to: string): { day: string; n: number }[] {
  const m = new Map<string, number>();
  for (const e of entries) if (e.day >= from && e.day <= to) m.set(e.day, (m.get(e.day) || 0) + 1);
  return [...m.entries()].map(([day, n]) => ({ day, n })).sort((a, b) => a.day.localeCompare(b.day));
}
/** Posição da barra em % da janela; null quando ela fica toda fora. */
export function barSpan(start: string, end: string, from: string, weeks = WEEKS): { left: number; width: number; cutLeft: boolean; cutRight: boolean } | null {
  const size = weeks * 7, a = daysBetween(from, start), b = daysBetween(from, end) + 1;
  if (b <= 0 || a >= size) return null;
  const left = Math.max(0, a), right = Math.min(size, b);
  return { left: (left / size) * 100, width: ((right - left) / size) * 100, cutLeft: a < 0, cutRight: b > size };
}
