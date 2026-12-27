/**
 * Meu trabalho: sucessora da aba Fila. Responde "o que precisa de mim agora?" juntando os avisos da operação, as
 * missões que esperam a pessoa, os prazos, as tarefas dela e o que o time andou fazendo. Os sinais do período
 * (o resto da antiga Fila) ficam na segunda visão, "Sinais".
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type React from 'react';
import { Plus } from 'lucide-react';
import { LoopAttention } from '../../../components/growth-learning/attention/LoopAttention';
import { subtaskProgress, type Initiative, type WorkItem } from '../../../components/growth-learning/development/workModel';
import { TASK_STATUS, type TaskStatus } from '../../../components/growth-learning/development/developmentService';
import { brDate, saoPauloToday, weekday } from '../../../components/growth-learning/daily/dailyModel';
import { openFeedback } from '../../../components/feedback/feedbackBus';
import { readGrowthLearningItem } from '../../../components/growth-learning/growthLearningNavigation';
import type { NotionUser } from '../types/notion';
import type { DailyProjectRef } from './tasksAdapter';
import { EXECUTORS, type Mission } from './aiOperationsService';
import { isClosed, isLate } from './roadmapModel';
import { loadActivity, whenLabel, type ActivityItem } from './workData';
import { Opportunities } from './Opportunities';
import type { Opportunity } from './opportunityService';
import { Box, DueChip, PersonAvatar, Segmented, StatusGlyph, TaskMini } from './workParts';

const ORDER: TaskStatus[] = ['em_execucao', 'bloqueada', 'pronta', 'planejando', 'backlog'];
const DAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const same = (a?: string | null, b?: string | null) => Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());

interface Props {
  tasks: WorkItem[]; projects: DailyProjectRef[]; initiatives: Initiative[]; users: NotionUser[]; me: string | null; canEdit: boolean; isAdmin: boolean;
  missions: Mission[];
  /** Eventos e candidatas do período, com o filtro de datas (vem da tela que abriga o módulo). */
  signals?: React.ReactNode;
  onAlertCount: (n: number) => void; onOpportunityCount: (n: number) => void;
  onTaskCreated: (id: string) => Promise<void>; onOpenSource: (o: Opportunity) => void;
  onOpenTask: (id: string) => void; onNewTask: () => void; onOpenMission: (id: string) => void;
}
const wantsSignals = () => Boolean(readGrowthLearningItem(window.location.search)) && new URLSearchParams(window.location.search).get('section') === 'feed';

const missionReason = (m: Mission) => m.status === 'decision' ? (m.options.length ? `Decisão: ${m.options.length} opções` : 'Decisão esperando você')
  : m.status === 'review' ? 'Entrega pronta para conferir' : `Falta levar o briefing para o ${EXECUTORS[m.executor]}`;
const missionAction = (m: Mission) => (m.status === 'decision' ? 'Responder' : m.status === 'review' ? 'Conferir' : 'Trabalhar com IA');

export function MyWork({ tasks, projects, initiatives, users, me, canEdit, isAdmin, missions, signals, onAlertCount, onOpportunityCount, onTaskCreated, onOpenSource, onOpenTask, onNewTask, onOpenMission }: Props) {
  const today = saoPauloToday();
  const [view, setView] = useState<'hoje' | 'sinais'>(() => (signals && wantsSignals() ? 'sinais' : 'hoje'));
  const [scope, setScope] = useState<'meus' | 'time'>('meus');
  const [alerts, setAlerts] = useState(0);
  const [chances, setChances] = useState(0);
  const countChances = useCallback((n: number) => { setChances(n); onOpportunityCount(n); }, [onOpportunityCount]);
  const [activity, setActivity] = useState<{ items: ActivityItem[]; failed: string[] } | null>(null);
  // Link antigo da Fila com um evento (?section=feed&item=) abre direto nos sinais.
  useEffect(() => { const f = () => { if (signals && wantsSignals()) setView('sinais'); }; window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f); }, [signals]);

  const byId = useMemo(() => new Map(tasks.map(t => [t.id, t])), [tasks]);
  useEffect(() => {
    let alive = true;
    void loadActivity(byId, projects).then(r => { if (alive) setActivity(r); }).catch(() => { if (alive) setActivity({ items: [], failed: ['atividade'] }); });
    return () => { alive = false; };
  }, [byId, projects]);

  const user = users.find(u => u.id === me), myName = user?.name || null;
  const idOf = (name?: string | null) => users.find(u => same(u.name, name))?.id || null;
  const nameOf = (id: string | null) => users.find(u => u.id === id)?.name || null;
  const initiative = useMemo(() => new Map(initiatives.map(i => [i.id, i.title])), [initiatives]);
  const project = useMemo(() => new Map(projects.map(p => [p.id, p.name])), [projects]);
  const above = (t: WorkItem) => (t.parent_task_id ? byId.get(t.parent_task_id)?.title : initiative.get(t.initiative_id || '') || project.get((t.project_ids || [])[0] || '')) || null;

  const mine = tasks.filter(t => !isClosed(t.status) && same(t.owner_label, myName));
  const cards = mine.filter(t => !t.parent_task_id).sort((a, b) => a.priority.localeCompare(b.priority) || (a.due_date || '9999').localeCompare(b.due_date || '9999'));
  const subs = mine.filter(t => t.parent_task_id).sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999'));
  const due = (scope === 'meus' ? mine : tasks.filter(t => !isClosed(t.status))).filter(t => t.due_date).sort((a, b) => (a.due_date || '').localeCompare(b.due_date || ''));
  const waiting = missions.filter(m => m.operator_id === me && ['decision', 'review', 'queued'].includes(m.status));
  const lateCount = due.filter(t => isLate(t, today)).length;

  const feedback = () => {
    const item = readGrowthLearningItem(window.location.search);
    openFeedback({ surface: 'feed', pageLabel: 'Meu trabalho', locationLabel: item ? 'Meu trabalho › item aberto' : 'Meu trabalho', targetType: item ? 'feed_item' : 'page', targetId: item || undefined });
  };

  return (
    <div className="nw">
      <div className="nw-hd">
        <h1>Meu trabalho</h1><span className="muted">{DAYS[weekday(today)]}, {brDate(today)}</span>
        {signals && <Segmented<'hoje' | 'sinais'> label="Visão de Meu trabalho" value={view} onChange={setView} options={[{ id: 'hoje', label: 'Hoje' }, { id: 'sinais', label: 'Sinais do período' }]} />}
        <span className="nw-sp" />
        <button type="button" className="nw-b" onClick={feedback}>Correção para IA</button>
        <button type="button" className="nw-b pri" disabled={!canEdit} title={canEdit ? undefined : 'Criar tarefas requer acesso de edição'} onClick={onNewTask}><Plus size={15} />Nova tarefa</button>
      </div>
      <div className="nw-body">
        {view === 'sinais' ? signals : (
          <div className="nw-home">
            <div className="nw-stack">
              <Box title="Precisa de você" count={waiting.length + alerts + chances} warn grow={3}>
                {waiting.map(m => (
                  <div key={m.id} className="nw-need w">
                    <div className="t">{m.title}</div><div className="m">{missionReason(m)}</div>
                    <div className="r"><button type="button" className="nw-b s pri" onClick={() => onOpenMission(m.id)}>{missionAction(m)}</button>{byId.has(m.task_id) && <button type="button" className="nw-b s" onClick={() => onOpenTask(m.task_id)}>Ver tarefa</button>}</div>
                  </div>
                ))}
                <Opportunities tasks={tasks} users={users} me={me} canEdit={canEdit} isAdmin={isAdmin} onCount={countChances} onOpenTask={onOpenTask} onOpenMission={onOpenMission} onTaskCreated={onTaskCreated} onOpenSource={onOpenSource} />
                <LoopAttention placement="work" onCountChange={n => { setAlerts(n); onAlertCount(n); }} onOpenTask={id => { if (!byId.has(id)) return false; onOpenTask(id); return true; }} />
              </Box>
              <Box title="Próximos prazos" grow={2} aside={<>{lateCount > 0 && <span className="nw-ch late">{lateCount} {lateCount === 1 ? 'atrasado' : 'atrasados'}</span>}
                <Segmented<'meus' | 'time'> label="De quem são os prazos" value={scope} onChange={setScope} options={[{ id: 'meus', label: 'Meus' }, { id: 'time', label: 'Time' }]} /></>}>
                {due.slice(0, 40).map(t => <button key={t.id} type="button" className="nw-li" onClick={() => onOpenTask(t.id)}><StatusGlyph status={t.status} /><span className="ell" title={t.title}>{t.title}</span><span className="d"><DueChip task={t} today={today} /></span></button>)}
                {!due.length && <p className="nw-empty">{scope === 'meus' ? 'Nenhum prazo aberto com você.' : 'Nenhuma tarefa aberta com prazo.'}</p>}
              </Box>
            </div>
            <Box title="Minhas tarefas" count={cards.length}>
              {ORDER.map(s => { const list = cards.filter(t => t.status === s); return list.length > 0 && (
                <div key={s}>
                  <div className="nw-gh"><StatusGlyph status={s} />{TASK_STATUS[s]}<span className="c">{list.length}</span></div>
                  <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}>{list.map(t => <TaskMini key={t.id} task={t} above={above(t)} progress={subtaskProgress(t.id, tasks)} ownerId={me} today={today} onOpen={onOpenTask} />)}</div>
                </div>); })}
              {subs.length > 0 && <>
                <div className="nw-gh">Sub Tarefas com você<span className="c">{subs.length}</span></div>
                {subs.map(t => <button key={t.id} type="button" className="nw-li" onClick={() => onOpenTask(t.id)}><StatusGlyph status={t.status} /><span style={{ minWidth: 0 }}><span className="ell">{t.title}</span><span className="ell muted" style={{ fontSize: 12 }}>{above(t)}</span></span><span className="d"><DueChip task={t} today={today} /></span></button>)}
              </>}
              {!cards.length && !subs.length && <p className="nw-empty">{myName ? 'Nenhuma tarefa aberta com você.' : 'Seu nome não está na lista de pessoas.'}</p>}
            </Box>
            <Box title="Atividade">
              {!activity && <p className="nw-empty" role="status">Carregando atividade…</p>}
              {activity?.items.map(a => { const who = nameOf(a.actorId); return (
                <div key={a.id} className="nw-fe">
                  <PersonAvatar name={who || 'Sistema'} id={a.actorId} />
                  <div style={{ minWidth: 0 }}>{who ? who.split(' ')[0] : 'Sistema'} <span className="muted">{a.verb}</span>{' '}
                    {a.taskId ? <button type="button" onClick={() => onOpenTask(a.taskId!)}>{a.subject}</button> : <b style={{ fontWeight: 600 }}>{a.subject}</b>}
                    {a.tail && <span className="muted"> {a.tail}</span>}
                    {a.quote && <div className="nw-q">{a.quote.length > 220 ? a.quote.slice(0, 220) + '…' : a.quote}</div>}</div>
                  <span className="h">{whenLabel(a.at, today)}</span>
                </div>); })}
              {activity && !activity.items.length && !activity.failed.length && <p className="nw-empty">Nada nos últimos 14 dias.</p>}
              {activity && activity.failed.length > 0 && <p className="nw-empty">Não deu para ler: {activity.failed.join(', ')}.</p>}
            </Box>
          </div>
        )}
      </div>
    </div>
  );
}
