/** Leituras de Meu trabalho e do Roadmap: registros da Visão Daily e atividade recente do time. */
import { supabase } from '../../../services/supabaseClient';
import { TASK_STATUS, type TaskStatus } from '../../../components/growth-learning/development/developmentService';
import type { WorkItem } from '../../../components/growth-learning/development/workModel';
import { addDays, brDate } from '../../../components/growth-learning/daily/dailyModel';
import type { DailyProjectRef } from './tasksAdapter';
import type { RoadEntry } from './roadmapModel';

const PAGE = 1000;
/** Um ano de registros até hoje, mais os planejados. Vem em páginas porque a API corta respostas longas em silêncio. */
export async function loadRoadEntries(today: string): Promise<RoadEntry[]> {
  const out: RoadEntry[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('daily_entries').select('id,day,project_id,body,work_ids,responsible_id').is('deleted_at', null)
      .gte('day', addDays(today, -365)).order('day').order('id').range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data || []) as RoadEntry[];
    out.push(...rows.map(r => ({ ...r, day: String(r.day), work_ids: r.work_ids || [] })));
    if (rows.length < PAGE) return out;
  }
}

export interface ActivityItem {
  id: string; at: string; actorId: string | null; verb: string; subject: string; tail?: string; quote?: string;
  taskId?: string; day?: string;
}
export interface EventRow { id: string; task_id: string; actor_id: string | null; created_at: string; titulo_antes: string | null; status_antes: string | null; status: string | null; prazo_antes: string | null; prazo: string | null }
export interface CommentRow { id: string; task_id: string; author_id: string; body: string; created_at: string }
export interface DailyRow { id: string; day: string; project_id: string; body: string; work_ids: string[] | null; responsible_id: string | null; created_at: string }

/** Junta mudanças de tarefa, comentários e registros da Daily, do mais novo para o mais antigo. Edição de texto não entra. */
export function mergeActivity(input: { events: EventRow[]; comments: CommentRow[]; daily: DailyRow[]; tasks: Map<string, WorkItem>; projects: DailyProjectRef[] }, limit = 40): ActivityItem[] {
  const { tasks } = input, projects = new Map(input.projects.map(p => [p.id, p.name]));
  const out: ActivityItem[] = [];
  for (const e of input.events) {
    const t = tasks.get(e.task_id); if (!t) continue;
    const base = { id: 'e' + e.id, at: e.created_at, actorId: e.actor_id, subject: t.title, taskId: t.id };
    if (e.titulo_antes == null) out.push({ ...base, verb: 'criou' });
    else if (e.status !== e.status_antes) out.push(e.status === 'concluida' ? { ...base, verb: 'concluiu' } : { ...base, verb: 'moveu', tail: `para ${TASK_STATUS[e.status as TaskStatus] || e.status}` });
    else if (e.prazo !== e.prazo_antes) out.push({ ...base, verb: 'mudou o prazo de', tail: e.prazo ? `para ${brDate(e.prazo)}` : 'para sem prazo' });
  }
  for (const c of input.comments) { const t = tasks.get(c.task_id); if (t) out.push({ id: 'c' + c.id, at: c.created_at, actorId: c.author_id, verb: 'comentou em', subject: t.title, taskId: t.id, quote: c.body }); }
  for (const d of input.daily) {
    const t = (d.work_ids || []).map(id => tasks.get(id)).find(Boolean);
    out.push({ id: 'd' + d.id, at: d.created_at, actorId: d.responsible_id, verb: 'registrou na Daily', subject: t?.title || projects.get(d.project_id) || 'Projeto', taskId: t?.id, day: d.day, quote: d.body });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/** Cada fonte falha sozinha: quem não tem acesso ao histórico ainda vê comentários e registros. */
export async function loadActivity(tasks: Map<string, WorkItem>, projects: DailyProjectRef[]): Promise<{ items: ActivityItem[]; failed: string[] }> {
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const [events, comments, daily] = await Promise.all([
    supabase.from('growth_development_task_events').select('id,task_id,actor_id,created_at,titulo_antes:before_data->>title,status_antes:before_data->>status,status:after_data->>status,prazo_antes:before_data->>due_date,prazo:after_data->>due_date')
      .gte('created_at', since).order('created_at', { ascending: false }).limit(150),
    supabase.from('growth_task_comments').select('id,task_id,author_id,body,created_at').is('deleted_at', null).gte('created_at', since).order('created_at', { ascending: false }).limit(40),
    supabase.from('daily_entries').select('id,day,project_id,body,work_ids,responsible_id,created_at').is('deleted_at', null).eq('source', 'app').gte('created_at', since).order('created_at', { ascending: false }).limit(40),
  ]);
  const failed = [events.error && 'histórico das tarefas', comments.error && 'comentários', daily.error && 'Visão Daily'].filter((x): x is string => Boolean(x));
  return {
    failed,
    items: mergeActivity({ events: (events.data || []) as unknown as EventRow[], comments: (comments.data || []) as CommentRow[], daily: (daily.data || []) as DailyRow[], tasks, projects }),
  };
}

export interface ActivityGroup { id: string; actorId: string | null; daily: boolean; items: ActivityItem[] }
/** Junta o que a mesma pessoa fez no mesmo dia, separando Daily de mudança em tarefa. Mantém a ordem do mais novo. */
export function groupActivity(items: ActivityItem[]): ActivityGroup[] {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }), out = new Map<string, ActivityGroup>();
  for (const a of items) {
    const daily = a.day != null, id = [a.actorId, day.format(new Date(a.at)), daily ? 'd' : 't'].join('|'), g = out.get(id);
    if (g) g.items.push(a); else out.set(id, { id, actorId: a.actorId, daily, items: [a] });
  }
  return [...out.values()];
}

/** "10:42" no dia, "ontem", ou a data. */
export function whenLabel(at: string, today: string): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(at));
  if (day === today) return new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  return day === addDays(today, -1) ? 'ontem' : brDate(day);
}
