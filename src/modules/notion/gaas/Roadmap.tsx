/**
 * Roadmap: responde "o que está andando, e o que esfriou?" cruzando iniciativas, tarefas e registros da Visão Daily.
 * Três leituras do mesmo conjunto: linha do tempo, ritmo semanal e tabela. Clicar num dia ou numa semana abre os registros.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import type React from 'react';
import { Activity, Bot, CalendarRange, ChevronLeft, ChevronRight, FileText, List, ListChecks, MessageSquare, Plus, X } from 'lucide-react';
import { subtaskProgress, type Initiative, type WorkItem } from '../../../components/growth-learning/development/workModel';
import { TASK_STATUS } from '../../../components/growth-learning/development/developmentService';
import { WEEKDAYS, addDays, brDate, saoPauloToday, weekday } from '../../../components/growth-learning/daily/dailyModel';
import type { NotionUser } from '../types/notion';
import { FRONT_FROM_WORKSPACE, GAAS_FRONT, workspaceOfFront, type BusinessFront, type DailyProjectRef } from './tasksAdapter';
import { STATUS as MISSION_STATUS, type Mission } from './aiOperationsService';
import { WEEKS, barSpan, buildRoadmap, byStart, dayMarks, daysBetween, isClosed, isLate, isMoving, mondayOf, weekCells, type RoadEntry, type RoadRow } from './roadmapModel';
import { loadRoadEntries } from './workData';
import { DueChip, FrontSquare, PersonAvatar, PriorityMark, ProgressBar, Segmented, StatusGlyph } from './workParts';

interface Props {
  tasks: WorkItem[]; projects: DailyProjectRef[]; initiatives: Initiative[]; fronts: BusinessFront[]; users: NotionUser[]; missions: Mission[]; canEdit: boolean; projectsFailed?: boolean;
  onOpenTask: (id: string) => void; onOpenMission: (id: string) => void;
  onAddTask: (fields: Partial<WorkItem>) => void;
  onCreateInitiative: (title: string, front: string) => Promise<Initiative>;
}
type View = 'tempo' | 'ritmo' | 'tabela';
type Focus = 'week' | 'stale' | 'late' | null;
interface Pick { rowId: string; from: string; to: string }

const VIEW_KEY = 'gaas.roadmap.view';
const readView = (): View => { try { const v = localStorage.getItem(VIEW_KEY); return v === 'ritmo' || v === 'tabela' ? v : 'tempo'; } catch { return 'tempo'; } };
const HEAT = ['transparent', '#e3f1f4', '#c3e2e9', '#97cdd8', '#5fafbf', '#2b8ca1'];
const heat = (days: number): React.CSSProperties => ({ background: HEAT[Math.min(5, days)], color: days >= 4 ? '#fff' : '#0b4a5c' });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const lastLabel = (r: RoadRow, today: string) => (!r.last ? 'sem registro' : r.last === today ? 'hoje' : brDate(r.last));
const wikiHref = (path: string) => `?view=learning&section=vault&wiki_path=${encodeURIComponent(path)}`;

export function Roadmap(p: Props) {
  const today = saoPauloToday();
  const [entries, setEntries] = useState<RoadEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setViewState] = useState<View>(readView);
  const [front, setFront] = useState('');
  const [person, setPerson] = useState('');
  const [focus, setFocus] = useState<Focus>(null);
  const [showIdle, setShowIdle] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Pick | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // Semana atual na sexta posição: metade da tela é o que a Daily já registrou, metade é o que vem.
  const [shift, setShift] = useState(0);
  const setView = (v: View) => { setViewState(v); setPicked(null); setShift(0); try { localStorage.setItem(VIEW_KEY, v); } catch { /* preferência local */ } };

  const load = () => { setFailed(false); void loadRoadEntries(today).then(setEntries).catch(() => { setFailed(true); setEntries([]); }); };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  const people = useMemo(() => new Map(p.users.map(u => [u.id, u.name])), [p.users]);
  const rows = useMemo(() => buildRoadmap({ tasks: p.tasks, projects: p.projects, initiatives: p.initiatives, entries: entries || [], people, today }), [p.tasks, p.projects, p.initiatives, entries, people, today]);

  // O Ritmo só olha para trás, então a semana atual é a última; na linha do tempo ela fica no meio.
  const from = addDays(mondayOf(today), (shift - (view === 'ritmo' ? WEEKS - 1 : 5)) * 7), to = addDays(from, WEEKS * 7 - 1);
  const weekFrom = mondayOf(today), weekTo = addDays(weekFrom, 6);
  const inWeek = (r: RoadRow) => r.entries.some(e => e.day >= weekFrom && e.day <= weekTo);
  const scoped = rows.filter(r => (!front || r.front === front) && (!person || r.owner === person || r.tasks.some(t => t.owner_label === person) || r.entries.some(e => e.day >= from && e.day <= to && people.get(e.responsible_id || '') === person)));
  const counts = { week: scoped.filter(inWeek).length, stale: scoped.filter(r => r.stale).length, late: scoped.filter(r => r.late > 0).length };
  const focused = scoped.filter(r => (focus === 'week' ? inWeek(r) : focus === 'stale' ? r.stale : focus === 'late' ? r.late > 0 : true));
  const moving = focused.filter(r => isMoving(r, from, to) || r.kind === 'initiative');
  const list = showIdle ? focused : moving;
  const hiddenCount = focused.length - moving.length;

  const known = new Map(p.fronts.map(f => [f.key, f]));
  const frontName = (key: string) => (key === GAAS_FRONT ? 'Produto GaaS' : known.get(key)?.name || key);
  const frontColor = (key: string) => known.get(key)?.color || '#0f766e';
  const order = [...p.fronts.map(f => f.key), ...rows.map(r => r.front)].filter((k, n, a) => a.indexOf(k) === n && rows.some(r => r.front === k));
  const groups = order.map(key => ({ key, rows: list.filter(r => r.front === key).sort(byStart) })).filter(g => g.rows.length);
  const names = [...new Set([...p.users.map(u => u.name), ...p.tasks.map(t => t.owner_label || '')])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const ownerId = (name: string | null) => p.users.find(u => u.name === name)?.id || null;

  const current = detail ? rows.find(r => r.id === detail) : null;
  if (current) return <Detail row={current} {...p} today={today} people={people} frontName={frontName(current.front)} frontColor={frontColor(current.front)} ownerId={ownerId(current.owner)}
    onBack={() => setDetail(null)} onFront={() => { setFront(current.front); setDetail(null); }} />;

  const pickedRow = picked ? rows.find(r => r.id === picked.rowId) : null;
  const pickedEntries = picked && pickedRow ? pickedRow.entries.filter(e => e.day >= picked.from && e.day <= picked.to).reverse() : [];
  const toggle = (id: string) => setOpen(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const todayLeft = ((daysBetween(from, today) + 0.5) / (WEEKS * 7)) * 100;
  const todayLine = todayLeft >= 0 && todayLeft <= 100 && <div className="nw-tod" style={{ left: `${todayLeft}%` }} />;
  const at = (day: string) => `${(daysBetween(from, day) / (WEEKS * 7)) * 100}%`;
  const chip = (id: Exclude<Focus, null>, label: string, n: number, tone: string, title: string) => (
    <button type="button" aria-pressed={focus === id} disabled={!n && focus !== id} title={title} className={`nw-b ${n ? tone : ''} ${focus === id ? 'on' : ''}`} onClick={() => setFocus(f => (f === id ? null : id))}>{label} <b>{n}</b></button>
  );
  const name = (r: RoadRow) => <button type="button" className="ell" title={r.title} onClick={() => setDetail(r.id)}>{r.title}</button>;
  const weeks = <div className="nw-wk">{Array.from({ length: WEEKS }, (_, n) => addDays(from, n * 7)).map(w => <span key={w} className={today >= w && today <= addDays(w, 6) ? 'now' : ''}>{brDate(w)}</span>)}</div>;

  const timeline = (
    <div className="nw-tl">
      <div className="r head"><div className="a muted">Iniciativa ou projeto</div>{weeks}</div>
      {groups.map(g => (
        <Fragment key={g.key}>
          <div className="r fr"><div className="a"><FrontSquare name={frontName(g.key)} color={frontColor(g.key)} />{frontName(g.key)}<span className="muted" style={{ fontWeight: 400 }}>{g.rows.length}</span></div><div /></div>
          {g.rows.map(r => {
            const bar = r.start && r.end ? barSpan(r.start, r.end, from) : null, isOpen = open.has(r.id);
            const pct = r.total ? (r.done / r.total) * 100 : 0;
            return (
              <Fragment key={r.id}>
                <div className="r">
                  <div className="a">
                    <button type="button" className="chev" aria-expanded={isOpen} aria-label={`Mostrar tarefas de ${r.title}`} disabled={!r.total} style={r.total ? undefined : { visibility: 'hidden' }} onClick={() => toggle(r.id)}><ChevronRight size={15} /></button>
                    {name(r)}<span className="nw-sp" />
                    {r.stale && <span className="nw-ch soft" title={`Tarefa em execução e último registro em ${brDate(r.last!)}`}>parado {r.idle}d</span>}
                    <PersonAvatar name={r.owner} id={ownerId(r.owner)} />
                  </div>
                  <div className="nw-tk">
                    {bar ? <button type="button" onClick={() => setDetail(r.id)} title={`${brDate(r.start!)} a ${brDate(r.end!)}, pelo primeiro registro da Daily e pelo último prazo`}
                        className={`nw-br ${r.total ? '' : 'only'} ${bar.cutLeft ? 'cl' : ''} ${bar.cutRight ? 'cr' : ''}`} style={{ left: `${bar.left}%`, width: `${bar.width}%` }}>
                        <i style={{ width: `${pct}%` }} /><span>{r.total ? (bar.width > 5 ? `${r.done} de ${r.total}` : '') : bar.width > 14 ? plural(r.entries.length, 'registro', 'registros') : ''}</span></button>
                      : !r.start && <button type="button" className="nw-br nd" style={{ left: `calc(${Math.max(1, Math.min(82, todayLeft))}% + 8px)` }} title="Aparece aqui quando houver registro na Daily ou prazo numa tarefa" onClick={() => setDetail(r.id)}><span>Sem datas</span></button>}
                    {dayMarks(r.entries, from, to).map(m => (
                      <button key={m.day} type="button" className={`nw-dm ${picked?.rowId === r.id && picked.from <= m.day && picked.to >= m.day ? 'on' : ''}`} style={{ left: at(m.day) }}
                        title={`${WEEKDAYS[weekday(m.day)]} ${brDate(m.day)}: ${plural(m.n, 'registro', 'registros')} na Daily`} aria-label={`${r.title}, ${brDate(m.day)}: ${plural(m.n, 'registro', 'registros')}`}
                        onClick={() => setPicked({ rowId: r.id, from: m.day, to: m.day })}><i style={{ height: Math.min(10, 3 + m.n * 2.5) }} /></button>
                    ))}
                    {todayLine}
                  </div>
                </div>
                {isOpen && r.tasks.map(t => (
                  <div key={t.id} className="r tk">
                    <div className="a"><StatusGlyph status={t.status} /><button type="button" className="ell" title={t.title} onClick={() => p.onOpenTask(t.id)}>{t.title}</button></div>
                    <div className="nw-tk">
                      {t.due_date && t.due_date >= from && t.due_date <= to && <button type="button" className="nw-dia" aria-label={`${t.title}, prazo ${brDate(t.due_date)}`} title={`${t.title}, ${brDate(t.due_date)}`} onClick={() => p.onOpenTask(t.id)}
                        style={{ left: `calc(${at(t.due_date)} + 0.714%)`, background: isLate(t, today) ? '#c02626' : t.status === 'concluida' ? '#4faa68' : undefined }} />}
                      {todayLine}
                    </div>
                  </div>
                ))}
              </Fragment>
            );
          })}
        </Fragment>
      ))}
    </div>
  );

  const rhythm = (
    <div className="nw-tl nw-rt">
      <div className="r head"><div className="a muted">Dias com registro por semana</div>{weeks}<div className="n">Último</div><div className="n">Registros</div></div>
      {groups.map(g => {
        const list2 = g.rows.filter(r => r.entries.length || r.stale);
        const total = weekCells(g.rows.flatMap(r => r.entries), from);
        if (!list2.length) return null;
        return (
          <Fragment key={g.key}>
            <div className="r fr"><div className="a"><FrontSquare name={frontName(g.key)} color={frontColor(g.key)} />{frontName(g.key)}</div>
              <div className="nw-rw" style={{ alignItems: 'center' }}>{total.map(c => <span key={c.from} className="muted" style={{ minHeight: 0, fontWeight: 500 }} title={`${c.days} dias com registro na frente`}>{c.days || ''}</span>)}</div><div /><div /></div>
            {list2.map(r => (
              <div key={r.id} className="r">
                <div className="a">{name(r)}<span className="nw-sp" />{r.stale && <span className="nw-ch soft">parado {r.idle}d</span>}<PersonAvatar name={r.owner} id={ownerId(r.owner)} /></div>
                <div className="nw-rw">{weekCells(r.entries, from).map(c => c.days
                  ? <button key={c.from} type="button" className={picked?.rowId === r.id && picked.from === c.from ? 'on' : ''} style={heat(c.days)} title={`Semana de ${brDate(c.from)}: ${plural(c.days, 'dia', 'dias')} com registro, ${plural(c.entries, 'registro', 'registros')}`} onClick={() => setPicked({ rowId: r.id, from: c.from, to: c.to })}>{c.days}</button>
                  : <span key={c.from} style={{ background: 'var(--nw-soft)', opacity: .55 }} />)}</div>
                <div className="n">{lastLabel(r, today)}</div>
                <div className="n">{r.entries.filter(e => e.day >= from && e.day <= to).length}</div>
              </div>
            ))}
          </Fragment>
        );
      })}
    </div>
  );

  const table = (
    <table>
      <thead><tr><th>Iniciativa ou projeto</th><th>Frente</th><th>Responsável</th><th>Período</th><th style={{ width: 180 }}>Progresso</th><th className="num">Tarefas</th><th className="num">Último registro</th></tr></thead>
      <tbody>{groups.flatMap(g => g.rows).map(r => (
        <tr key={r.id}>
          <td><span className="row"><button type="button" className="nm" onClick={() => setDetail(r.id)}>{r.title}</button>{r.late > 0 && <span className="nw-ch late">{plural(r.late, 'atrasada', 'atrasadas')}</span>}</span></td>
          <td>{frontName(r.front)}</td>
          <td><span className="row"><PersonAvatar name={r.owner} id={ownerId(r.owner)} />{r.owner?.split(' ')[0] || <span className="muted">sem dono</span>}</span></td>
          <td style={{ whiteSpace: 'nowrap' }}>{r.start && r.end ? `${brDate(r.start)} a ${brDate(r.end)}` : <span className="muted">sem datas</span>}</td>
          <td>{r.total ? <span className="row"><span style={{ flex: 1 }}><ProgressBar {...r} /></span>{Math.round((r.done / r.total) * 100)}%</span> : <span className="muted">sem tarefa</span>}</td>
          <td className="num">{r.total ? `${r.done}/${r.total}` : ''}</td>
          <td className="num" style={{ whiteSpace: 'nowrap' }}>{r.stale ? <span className="nw-ch soft">{lastLabel(r, today)}</span> : <span className={r.last ? '' : 'muted'}>{lastLabel(r, today)}</span>}</td>
        </tr>))}</tbody>
    </table>
  );

  return (
    <div className="nw">
      <div className="nw-hd"><h1>Roadmap</h1><span className="nw-sp" />
        <button type="button" className="nw-b pri" disabled={!p.canEdit} title={p.canEdit ? undefined : 'Criar iniciativas requer acesso de edição'} onClick={() => setCreating(true)}><Plus size={15} />Nova iniciativa</button></div>
      <div className="nw-bar">
        <select className="nw-b" aria-label="Frente" value={front} onChange={e => setFront(e.target.value)}><option value="">Todas as frentes</option>{order.map(k => <option key={k} value={k}>{frontName(k)}</option>)}</select>
        <select className="nw-b" aria-label="Pessoa" value={person} onChange={e => setPerson(e.target.value)}><option value="">Todas as pessoas</option>{names.map(n => <option key={n}>{n}</option>)}</select>
        {chip('week', 'Andou na semana', counts.week, '', 'Teve registro na Visão Daily nesta semana')}
        {chip('stale', 'Parados', counts.stale, 'warn', 'Tarefa em execução e 5 dias úteis ou mais sem registro na Daily')}
        {chip('late', 'Com atraso', counts.late, 'late', 'Tem tarefa aberta com prazo vencido')}
        <span className="nw-sp" />
        {view !== 'tabela' && <span style={{ display: 'inline-flex', gap: 4 }}>
          <button type="button" className="nw-b ic" aria-label="Semanas anteriores" onClick={() => setShift(s => s - 4)}><ChevronLeft size={15} /></button>
          <button type="button" className="nw-b" disabled={!shift} onClick={() => setShift(0)}>Hoje</button>
          <button type="button" className="nw-b ic" aria-label="Próximas semanas" disabled={view === 'ritmo' && shift >= 0} onClick={() => setShift(s => s + 4)}><ChevronRight size={15} /></button></span>}
        <Segmented label="Visão do Roadmap" value={view} onChange={setView} options={[{ id: 'tempo', label: 'Linha do tempo', icon: <CalendarRange size={14} /> }, { id: 'ritmo', label: 'Ritmo', icon: <Activity size={14} /> }, { id: 'tabela', label: 'Tabela', icon: <List size={14} /> }]} />
      </div>
      <div className="nw-split">
        <div className="nw-body">
          {p.projectsFailed && <p className="nw-need w" role="alert">Os projetos da Visão Daily não carregaram, então faltam linhas aqui. <button type="button" className="nw-b s" onClick={() => window.location.reload()}>Recarregar</button></p>}
          {failed && <p className="nw-need w" role="alert">A Visão Daily não carregou, então períodos e ritmo estão incompletos. <button type="button" className="nw-b s" onClick={load}>Tentar de novo</button></p>}
          {!entries ? <p className="nw-empty" role="status">Carregando registros da Visão Daily…</p> : !groups.length ? <p className="nw-empty">Nada neste recorte.</p> : view === 'tempo' ? timeline : view === 'ritmo' ? rhythm : table}
          {entries && (hiddenCount > 0 || showIdle) && <button type="button" className="nw-b s" style={{ marginTop: 12 }} onClick={() => setShowIdle(v => !v)}>{showIdle ? 'Esconder sem movimento' : `Mostrar ${plural(hiddenCount, 'projeto', 'projetos')} sem movimento`}</button>}
        </div>
        {picked && pickedRow && (
          <aside className="nw-side" aria-label="Registros da Daily">
            <header><div style={{ minWidth: 0, flex: 1 }}><b style={{ fontWeight: 600 }}>{pickedRow.title}</b><div className="muted">{picked.from === picked.to ? `${WEEKDAYS[weekday(picked.from)]}, ${brDate(picked.from)}` : `${brDate(picked.from)} a ${brDate(picked.to)}`} · {plural(pickedEntries.length, 'registro', 'registros')}</div></div>
              <button type="button" aria-label="Fechar registros" onClick={() => setPicked(null)}><X size={16} /></button></header>
            <div><Entries list={pickedEntries} tasks={p.tasks} people={people} onOpenTask={p.onOpenTask} /></div>
          </aside>
        )}
      </div>
      {creating && <NewInitiative fronts={p.fronts} initial={front} onClose={() => setCreating(false)} onCreate={async (title, f) => { const i = await p.onCreateInitiative(title, f); setCreating(false); setDetail('i:' + i.id); }} />}
    </div>
  );
}

function Entries({ list, tasks, people, onOpenTask, project }: { list: RoadEntry[]; tasks: WorkItem[]; people: Map<string, string>; onOpenTask: (id: string) => void; project?: Map<string, string> }) {
  const byId = useMemo(() => new Map(tasks.map(t => [t.id, t])), [tasks]);
  return <>{list.map(e => (
    <div key={e.id} className="nw-rg">
      <div className="l"><PersonAvatar name={people.get(e.responsible_id || '')} id={e.responsible_id} /><a href={`?view=operacao&section=daily&day=${e.day}`} title="Abrir o dia na Visão Daily">{WEEKDAYS[weekday(e.day)]}, {brDate(e.day)}</a>{project && <span className="ell">{project.get(e.project_id)}</span>}</div>
      {e.body}
      {e.work_ids.map(id => byId.get(id)).filter((t): t is WorkItem => Boolean(t)).map(t => <button key={t.id} type="button" className="nw-lk" onClick={() => onOpenTask(t.id)}><StatusGlyph status={t.status} /><span className="ell">{t.title}</span></button>)}
    </div>))}</>;
}

function Detail({ row: r, tasks, projects, users, missions, canEdit, today, people, frontName, frontColor, ownerId, onBack, onFront, onOpenTask, onOpenMission, onAddTask }: Props & {
  row: RoadRow; today: string; people: Map<string, string>; frontName: string; frontColor: string; ownerId: string | null; onBack: () => void; onFront: () => void;
}) {
  const [tab, setTab] = useState<'tarefas' | 'daily' | 'paginas' | 'missoes'>(r.total || !r.entries.length ? 'tarefas' : 'daily');
  const ids = new Set(tasks.filter(t => r.tasks.some(x => x.id === t.id || x.id === t.parent_task_id)).map(t => t.id));
  const own = missions.filter(m => ids.has(m.task_id));
  const pages = [r.initiative?.source_note && { label: r.initiative.source_note.split('/').pop()!.replace(/\.md$/, '').replace(/-/g, ' '), href: wikiHref(r.initiative.source_note) },
    ...(r.initiative?.context_links || []).map(l => ({ label: l.label, href: /^\d{2}-/.test(l.url) ? wikiHref(l.url) : l.url }))].filter((x): x is { label: string; href: string } => Boolean(x && /^(https:|\?)/.test(x.href)));
  const list = r.tasks.slice().sort((a, b) => Number(isClosed(a.status)) - Number(isClosed(b.status)) || (a.due_date || '9999').localeCompare(b.due_date || '9999'));
  const projectNames = new Map(projects.map(x => [x.id, x.name]));
  const pct = (n: number) => (r.total ? Math.round((n / r.total) * 100) : 0);
  const cells = weekCells(r.entries, addDays(mondayOf(today), -(WEEKS - 1) * 7));
  const tabs = [
    { id: 'tarefas' as const, label: 'Tarefas', icon: <ListChecks size={15} />, n: r.total }, { id: 'daily' as const, label: 'Daily', icon: <MessageSquare size={15} />, n: r.entries.length },
    { id: 'paginas' as const, label: 'Páginas', icon: <FileText size={15} />, n: pages.length }, { id: 'missoes' as const, label: 'Missões IA', icon: <Bot size={15} />, n: own.length },
  ];
  const fields = { front_key: r.front, initiative_id: r.initiative?.id || null, project_ids: r.projects.length === 1 ? [r.projects[0].id] : [] };
  return (
    <div className="nw"><div className="nw-idt">
      <div className="x">
        <div style={{ padding: '16px 20px 12px' }}>
          <nav className="nw-bc" aria-label="Caminho"><button type="button" onClick={onBack}>Roadmap</button><ChevronRight size={14} aria-hidden="true" /><button type="button" onClick={onFront}>{frontName}</button></nav>
          <h1 style={{ margin: '12px 0 4px', fontSize: 21, fontWeight: 600 }}>{r.title}</h1>
          <div className="muted">{r.initiative?.description || (r.kind === 'project' ? 'Projeto da Visão Daily, ainda sem iniciativa.' : r.kind === 'loose' ? 'Tarefas abertas sem iniciativa e sem projeto.' : '')}</div>
        </div>
        <div className="nw-tb" role="tablist">{tabs.map(t => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.icon}{t.label} {t.n > 0 && <span className="muted">{t.n}</span>}</button>)}</div>
        {tab === 'tarefas' && <>
          {list.length > 0 && <table><thead><tr><th style={{ paddingLeft: 20 }}>Tarefa</th><th>Status</th><th>Prazo</th><th>Itens</th><th aria-label="Responsável" /></tr></thead><tbody>{list.map(t => { const s = subtaskProgress(t.id, tasks); return (
            <tr key={t.id}><td style={{ paddingLeft: 20 }}><span className="row"><PriorityMark priority={t.priority} /><button type="button" className="nm" onClick={() => onOpenTask(t.id)}>{t.title}</button></span></td>
              <td><span className="row" style={{ whiteSpace: 'nowrap' }}><StatusGlyph status={t.status} />{TASK_STATUS[t.status]}</span></td><td>{t.due_date ? <DueChip task={t} today={today} /> : <span className="muted">sem prazo</span>}</td>
              <td>{s.total ? `${s.done}/${s.total}` : ''}</td><td><PersonAvatar name={t.owner_label} id={users.find(u => u.name === t.owner_label)?.id} /></td></tr>); })}</tbody></table>}
          {!list.length && <p className="nw-empty" style={{ paddingInline: 20 }}>Nenhuma tarefa ainda.</p>}
          {r.kind !== 'loose' && canEdit && <button type="button" className="nw-b" style={{ margin: '12px 20px' }} onClick={() => onAddTask(fields)}><Plus size={15} />Adicionar tarefa</button>}
        </>}
        {tab === 'daily' && <div style={{ padding: '4px 20px 20px' }}>{r.entries.length ? <Entries list={r.entries.slice().reverse()} tasks={tasks} people={people} onOpenTask={onOpenTask} project={r.projects.length > 1 ? projectNames : undefined} /> : <p className="nw-empty">Nenhum registro na Visão Daily no último ano.</p>}</div>}
        {tab === 'paginas' && <div style={{ padding: '8px 20px' }}>{pages.map(x => <a key={x.href} href={x.href} className="nw-lk"><FileText size={15} />{x.label}</a>)}{!pages.length && <p className="nw-empty">Nenhuma página ligada.</p>}</div>}
        {tab === 'missoes' && <div style={{ padding: '8px 20px' }}>{own.map(m => <button key={m.id} type="button" className="nw-lk" onClick={() => onOpenMission(m.id)}><Bot size={15} /><span className="ell">{m.title}</span><span className="nw-sp" /><span className={`nw-ch ${m.status === 'decision' || m.status === 'review' ? 'soft' : ''}`}>{MISSION_STATUS[m.status]}</span></button>)}{!own.length && <p className="nw-empty">Nenhuma missão ligada às tarefas.</p>}</div>}
      </div>
      <aside className="nw-rail" aria-label="Resumo">
        {r.total > 0 && <><div style={{ marginBottom: 7, fontWeight: 600 }}>{pct(r.done)}% concluído, {pct(r.doing)}% em andamento</div><ProgressBar {...r} /></>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '12px 0 18px' }}>
          {r.late > 0 && <span className="nw-ch late">{plural(r.late, 'atrasada', 'atrasadas')}</span>}{r.blocked > 0 && <span className="nw-ch late">{plural(r.blocked, 'bloqueada', 'bloqueadas')}</span>}
          {r.stale && <span className="nw-ch soft">{r.idle} dias úteis sem registro</span>}</div>
        <dl className="nw-dl">
          <dt>Frente</dt><dd><FrontSquare name={frontName} color={frontColor} />{frontName}</dd>
          <dt>Responsável</dt><dd>{r.owner ? <><PersonAvatar name={r.owner} id={ownerId} />{r.owner}</> : <span className="muted">sem dono</span>}</dd>
          <dt title="Primeiro registro na Daily ou primeiro prazo">Início</dt><dd>{r.start ? brDate(r.start) : <span className="muted">sem data</span>}</dd>
          <dt title="Último prazo ou último registro">Fim</dt><dd>{r.end ? brDate(r.end) : <span className="muted">sem data</span>}</dd>
          <dt>Tarefas</dt><dd>{r.total ? `${r.done} de ${r.total}` : <span className="muted">nenhuma</span>}</dd>
          <dt>Último registro</dt><dd>{lastLabel(r, today)}</dd>
          {r.kind === 'initiative' && r.projects.length > 0 && <><dt>Projetos</dt><dd style={{ flexWrap: 'wrap' }}>{r.projects.map(x => <span key={x.id} className="nw-ch" style={{ maxWidth: '100%' }}><span className="ell">{x.name}</span></span>)}</dd></>}
        </dl>
        {r.entries.length > 0 && <><div style={{ margin: '20px 0 6px', fontWeight: 600 }}>Ritmo <span className="muted" style={{ fontWeight: 400 }}>dias com registro, 10 semanas</span></div>
          <div className="nw-rw" style={{ padding: 0 }}>{cells.map(c => <span key={c.from} title={`Semana de ${brDate(c.from)}: ${plural(c.days, 'dia', 'dias')}`} style={c.days ? heat(c.days) : { background: 'var(--nw-soft)' }}>{c.days || ''}</span>)}</div></>}
      </aside>
    </div></div>
  );
}

function NewInitiative({ fronts, initial, onClose, onCreate }: { fronts: BusinessFront[]; initial: string; onClose: () => void; onCreate: (title: string, front: string) => Promise<void> }) {
  // A iniciativa guarda a área antiga (workspace); só entram as frentes que voltam iguais ao serem lidas.
  const options = [...fronts.filter(f => !f.archived).map(f => f.key), GAAS_FRONT].filter((k, n, a) => a.indexOf(k) === n && FRONT_FROM_WORKSPACE[workspaceOfFront(k)] === k);
  const [title, setTitle] = useState('');
  const [front, setFront] = useState(options.includes(initial) ? initial : options[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="nw-ovl" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="nw-win" role="dialog" aria-modal="true" aria-label="Nova iniciativa" onSubmit={e => { e.preventDefault(); if (title.trim().length < 3 || busy) return; setBusy(true); setError(''); void onCreate(title.trim(), front).catch(err => { setError(err instanceof Error ? err.message : 'Não foi possível criar a iniciativa.'); setBusy(false); }); }}>
        <h2>Nova iniciativa</h2>
        <label>Nome<input autoFocus value={title} maxLength={160} onChange={e => setTitle(e.target.value)} /></label>
        <label>Frente<select value={front} onChange={e => setFront(e.target.value)}>{options.map(k => <option key={k} value={k}>{k === GAAS_FRONT ? 'Produto GaaS' : fronts.find(f => f.key === k)?.name}</option>)}</select></label>
        {error && <p role="alert" style={{ color: '#a11d1d' }}>{error}</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><button type="button" className="nw-b" onClick={onClose}>Cancelar</button><button type="submit" className="nw-b pri" disabled={busy || title.trim().length < 3}>{busy ? 'Criando…' : 'Criar iniciativa'}</button></div>
      </form>
    </div>
  );
}
