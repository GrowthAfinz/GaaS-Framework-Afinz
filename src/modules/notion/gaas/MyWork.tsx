/**
 * Meu trabalho: sucessora da aba Fila. Responde "o que precisa de mim agora?" num feed: resultados das réguas,
 * oportunidades, missões que esperam a pessoa e o que o time andou fazendo. Ao lado, as tarefas e os prazos dela. Os sinais do período
 * (o resto da antiga Fila) ficam na segunda visão, "Sinais".
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type React from 'react';
import { Bot, Plus } from 'lucide-react';
import { subtaskProgress, type Initiative, type WorkItem } from '../../../components/growth-learning/development/workModel';
import { TASK_STATUS, type TaskStatus } from '../../../components/growth-learning/development/developmentService';
import { brDate, saoPauloToday, weekday } from '../../../components/growth-learning/daily/dailyModel';
import { openFeedback } from '../../../components/feedback/feedbackBus';
import { readGrowthLearningItem } from '../../../components/growth-learning/growthLearningNavigation';
import type { NotionUser } from '../types/notion';
import type { DailyProjectRef } from './tasksAdapter';
import { EXECUTORS, type Mission } from './aiOperationsService';
import { isClosed, isLate } from './roadmapModel';
import { groupActivity, loadActivity, whenLabel, type ActivityGroup, type ActivityItem } from './workData';
import { Opportunities, type FeedFilter } from './Opportunities';
import { ResultsPanel } from './ResultsPanel';
import type { Opportunity } from './opportunityService';
import { Box, DueChip, PersonAvatar, Post, Segmented, StatusGlyph, TaskMini } from './workParts';

const ORDER: TaskStatus[] = ['em_execucao', 'bloqueada', 'pronta', 'planejando', 'backlog'];
const DAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const same = (a?: string | null, b?: string | null) => Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());

interface Props {
  tasks: WorkItem[]; projects: DailyProjectRef[]; initiatives: Initiative[]; users: NotionUser[]; me: string | null; canEdit: boolean; isAdmin: boolean;
  missions: Mission[];
  /** Eventos e candidatas do período, com o filtro de datas (vem da tela que abriga o módulo). */
  signals?: React.ReactNode;
  /** Cria a tarefa já preenchida e abre a janela dela. Devolve se deu certo. */
  onCreateTask: (fields: Partial<WorkItem>) => Promise<boolean>;
  onAlertCount: (n: number) => void; onOpportunityCount: (n: number) => void;
  onTaskCreated: (id: string) => Promise<void>; onOpenSource: (o: Opportunity) => void;
  onOpenTask: (id: string) => void; onNewTask: () => void; onOpenMission: (id: string) => void;
}
const wantsSignals = () => Boolean(readGrowthLearningItem(window.location.search)) && new URLSearchParams(window.location.search).get('section') === 'feed';

const missionReason = (m: Mission) => m.status === 'decision' ? (m.options.length ? `Decisão: ${m.options.length} opções` : 'Decisão esperando você')
  : m.status === 'review' ? 'Entrega pronta para conferir' : `Falta levar o briefing para o ${EXECUTORS[m.executor]}`;
const missionAction = (m: Mission) => (m.status === 'decision' ? 'Responder' : m.status === 'review' ? 'Conferir' : 'Trabalhar com IA');

const FILTERS: { id: FeedFilter; label: string }[] = [{ id: 'tudo', label: 'Tudo' }, { id: 'need', label: 'Para decidir' }, { id: 'res', label: 'Resultados' }, { id: 'bases', label: 'Bases' }, { id: 'mapa_crm', label: 'Mapa CRM' }, { id: 'time', label: 'Time' }];

const FEW = 3;
function TeamPost({ group, name, today, onOpenTask }: { group: ActivityGroup; name: string | null; today: string; onOpenTask: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const { items } = group, list = all ? items : items.slice(0, FEW), what = group.daily ? `${items.length} ${items.length === 1 ? 'registro' : 'registros'} na Daily` : `${items.length} ${items.length === 1 ? 'mudança' : 'mudanças'} em tarefas`;
  return (
    <Post tone="transparent" icon={<PersonAvatar name={name || 'Sistema'} id={group.actorId} size={34} />} who={<>{name ? name.split(' ')[0] : 'Sistema'} <span className="muted" style={{ fontWeight: 400 }}>{what}</span></>} meta={whenLabel(items[0].at, today)}
      foot={items.length > FEW ? <button type="button" className="nw-b s gh" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? 'Ver menos' : `Ver mais ${items.length - FEW}`}</button> : undefined}>
      {list.map(a => (
        <div key={a.id} className="nw-ln"><div className="x">
          <span className="muted">{group.daily ? '' : `${a.verb.charAt(0).toUpperCase()}${a.verb.slice(1)} `}{a.taskId ? <button type="button" className="lk" onClick={() => onOpenTask(a.taskId!)}>{a.subject}</button> : a.subject}{a.tail ? ` ${a.tail}` : ''}</span>
          {a.quote && <span>{a.quote.length > 220 ? a.quote.slice(0, 220) + '…' : a.quote}</span>}</div></div>))}
    </Post>
  );
}

export function MyWork({ tasks, projects, initiatives, users, me, canEdit, isAdmin, missions, signals, onCreateTask, onAlertCount, onOpportunityCount, onTaskCreated, onOpenSource, onOpenTask, onNewTask, onOpenMission }: Props) {
  const today = saoPauloToday();
  const [view, setView] = useState<'hoje' | 'sinais'>(() => (signals && wantsSignals() ? 'sinais' : 'hoje'));
  const [scope, setScope] = useState<'meus' | 'time'>('meus');
  const [side, setSide] = useState<'tarefas' | 'prazos'>('tarefas');
  const [filter, setFilter] = useState<FeedFilter>('tudo');
  const [results, setResults] = useState(0);
  const countResults = useCallback((n: number) => { setResults(n); onAlertCount(n); }, [onAlertCount]);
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
  const need = waiting.length + results + chances;
  const groups = useMemo(() => groupActivity(activity?.items || []), [activity]);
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
            <section className="nw-feed" aria-label="Feed">
              <div className="nw-flt" role="group" aria-label="Filtrar o feed">{FILTERS.map(f => <button key={f.id} type="button" aria-pressed={filter === f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>{f.label}{f.id === 'need' && need > 0 && <small>{need}</small>}</button>)}</div>
              <div className="nw-fin">
                <ResultsPanel today={today} canEdit={canEdit} only={filter === 'need'} show={filter === 'tudo' || filter === 'need' || filter === 'res'} onCount={countResults} onCreateTask={onCreateTask} />
                <Opportunities filter={filter} tasks={tasks} users={users} me={me} canEdit={canEdit} isAdmin={isAdmin} onCount={countChances} onOpenTask={onOpenTask} onOpenMission={onOpenMission} onTaskCreated={onTaskCreated} onOpenSource={onOpenSource} />
                {(filter === 'tudo' || filter === 'need') && waiting.map(m => (
                  <Post key={m.id} tone="#334155" icon={<Bot size={17} />} who="Operação IA" meta={missionReason(m)} tag={<span className="nw-ch soft">Para decidir</span>} title={m.title}
                    foot={<><button type="button" className="nw-b s pri" onClick={() => onOpenMission(m.id)}>{missionAction(m)}</button>{byId.has(m.task_id) && <button type="button" className="nw-b s" onClick={() => onOpenTask(m.task_id)}>Ver tarefa</button>}</>} />
                ))}
                {(filter === 'tudo' || filter === 'time') && <>
                  {!activity && <p className="nw-empty" role="status">Carregando atividade…</p>}
                  {groups.map(g => <TeamPost key={g.id} group={g} name={nameOf(g.actorId)} today={today} onOpenTask={onOpenTask} />)}
                  {activity && activity.failed.length > 0 && <p className="nw-empty">Não deu para ler: {activity.failed.join(', ')}.</p>}
                </>}
                <p className="nw-empty only">Nada aqui agora.</p>
              </div>
            </section>
            <Box title="Minhas tarefas" count={cards.length} aside={<Segmented<'tarefas' | 'prazos'> label="Mostrar" value={side} onChange={setSide} options={[{ id: 'tarefas', label: 'Tarefas' }, { id: 'prazos', label: 'Prazos' }]} />}>
              {side === 'tarefas' ? <>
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
              </> : <>
                <div className="nw-gh" style={{ background: 'none', padding: 0 }}><Segmented<'meus' | 'time'> label="De quem são os prazos" value={scope} onChange={setScope} options={[{ id: 'meus', label: 'Meus' }, { id: 'time', label: 'Time' }]} />{lateCount > 0 && <span className="nw-ch late" style={{ marginLeft: 'auto' }}>{lateCount} {lateCount === 1 ? 'atrasado' : 'atrasados'}</span>}</div>
                {due.slice(0, 40).map(t => <button key={t.id} type="button" className="nw-li" onClick={() => onOpenTask(t.id)}><StatusGlyph status={t.status} /><span className="ell" title={t.title}>{t.title}</span><span className="d"><DueChip task={t} today={today} /></span></button>)}
                {!due.length && <p className="nw-empty">{scope === 'meus' ? 'Nenhum prazo aberto com você.' : 'Nenhuma tarefa aberta com prazo.'}</p>}
              </>}
            </Box>
          </div>
        )}
      </div>
    </div>
  );
}
