/** Peças pequenas de Meu trabalho e Roadmap, no desenho do protótipo aprovado (dezembro de 2026). */
import type React from 'react';
import { CalendarDays, Check } from 'lucide-react';
import { TASK_PRIORITY, TASK_STATUS, type TaskStatus } from '../../../components/growth-learning/development/developmentService';
import type { WorkItem } from '../../../components/growth-learning/development/workModel';
import { brDate, initials, personColor } from '../../../components/growth-learning/daily/dailyModel';
import { isLate } from './roadmapModel';
import './work.css';

const FILL: Record<string, number> = { backlog: 0, planejando: 0.2, pronta: 0.4, em_execucao: 0.65 };
/** Status desenhado como relógio: enche conforme a tarefa anda. O nome vai no título para leitor de tela e hover. */
export function StatusGlyph({ status, size = 15 }: { status: string; size?: number }) {
  const label = TASK_STATUS[status as TaskStatus] || status;
  const v = FILL[status] ?? 0, g = v * 2 * Math.PI;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" role="img" aria-label={label} style={{ flex: 'none' }}><title>{label}</title>
      {status === 'bloqueada' ? <><circle cx="8" cy="8" r="7" fill="#c02626" /><path d="M5 8h6" stroke="#fff" strokeWidth="2" /></>
        : status === 'concluida' ? <><circle cx="8" cy="8" r="7" fill="#4faa68" /><path d="M5 8.2l2.2 2.2L11 6" stroke="#fff" strokeWidth="1.8" fill="none" /></>
        : status === 'cancelada' ? <><circle cx="8" cy="8" r="6.6" fill="none" stroke="#94a3b8" strokeWidth="1.6" /><path d="M5.5 10.5l5-5" stroke="#94a3b8" strokeWidth="1.6" /></>
        : <><circle cx="8" cy="8" r="6.6" fill="none" stroke={v ? '#0e7490' : '#94a3b8'} strokeWidth="1.6" strokeDasharray={v ? undefined : '2 2'} />
          {v > 0 && <path d={`M8 8V3.6A4.4 4.4 0 ${v > 0.5 ? 1 : 0} 1 ${(8 + 4.4 * Math.sin(g)).toFixed(2)} ${(8 - 4.4 * Math.cos(g)).toFixed(2)}Z`} fill="#0e7490" />}</>}
    </svg>
  );
}
const PRIORITY_COLOR: Record<WorkItem['priority'], string> = { P0: '#dc2626', P1: '#ea7a17', P2: '#4b89b8', P3: '#94a3b8' };
export function PriorityMark({ priority }: { priority: WorkItem['priority'] }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" role="img" aria-label={TASK_PRIORITY[priority]} style={{ flex: 'none' }}><title>{TASK_PRIORITY[priority]}</title>
      <circle cx="8" cy="8" r="7" fill={PRIORITY_COLOR[priority]} /><path d={priority === 'P0' || priority === 'P1' ? 'M5 9.5l3-3 3 3' : 'M5 6.5l3 3 3-3'} stroke="#fff" strokeWidth="1.8" fill="none" />
    </svg>
  );
}
export function PersonAvatar({ name, id, size }: { name?: string | null; id?: string | null; size?: number }) {
  if (!name) return null;
  return <span className="nw-av" title={name} aria-label={name} role="img" style={{ background: personColor(id || name), ...(size ? { width: size, height: size, fontSize: Math.round(size * 0.36) } : {}) }}>{initials(name)}</span>;
}
export function DueChip({ task, today }: { task: Pick<WorkItem, 'due_date' | 'status'>; today: string }) {
  if (!task.due_date) return null;
  const late = isLate(task, today), now = task.due_date === today && task.status !== 'concluida';
  return <span className={`nw-ch ${late ? 'late' : now ? 'soft' : ''}`} title={late ? 'Prazo vencido' : 'Prazo'}><CalendarDays size={12} aria-hidden="true" />{task.due_date === today ? 'hoje' : brDate(task.due_date)}</span>;
}
export function FrontSquare({ name, color }: { name: string; color: string }) {
  return <span className="nw-sq" style={{ background: color }} aria-hidden="true">{(name.trim()[0] || '?').toUpperCase()}</span>;
}
export function ProgressBar({ done, doing, total }: { done: number; doing: number; total: number }) {
  const pct = (n: number) => (total ? (n / total) * 100 : 0);
  return <span className="nw-pg" role="img" aria-label={`${done} de ${total} concluídas, ${doing} em andamento`}><i style={{ width: `${pct(done + doing)}%` }} /><i style={{ width: `${pct(done)}%` }} /></span>;
}
export function TaskMini({ task, above, progress, ownerId, today, onOpen }: {
  task: WorkItem; above?: string | null; progress: { done: number; total: number }; ownerId?: string | null; today: string; onOpen: (id: string) => void;
}) {
  return (
    <button type="button" className="nw-tc" onClick={() => onOpen(task.id)}>
      {above && <span className="p">{above}</span>}
      <span className="t">{task.title}</span>
      <span className="f">
        <span className="nw-ch tight"><PriorityMark priority={task.priority} /></span>
        {progress.total > 0 && <span className="nw-ch" title="Sub Tarefas concluídas"><Check size={12} aria-hidden="true" />{progress.done}/{progress.total}</span>}
        <DueChip task={task} today={today} />
        <span className="nw-sp" /><PersonAvatar name={task.owner_label} id={ownerId} />
      </span>
    </button>
  );
}
export function Box({ title, count, warn, aside, grow, children }: { title: string; count?: number | null; warn?: boolean; aside?: React.ReactNode; grow?: number; children: React.ReactNode }) {
  return (
    <section className="nw-box" aria-label={title} style={grow ? { flex: `${grow} 1 0` } : undefined}>
      <header>{title}{count != null && count > 0 && <span className={`nw-ch ${warn ? 'soft' : ''}`}>{count}</span>}<span className="nw-sp" />{aside}</header>
      <div>{children}</div>
    </section>
  );
}
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string; icon?: React.ReactNode; count?: number }[]; onChange: (v: T) => void; label: string }) {
  return (
    <span className="nw-seg" role="group" aria-label={label}>
      {options.map(o => <button key={o.id} type="button" aria-pressed={value === o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>{o.icon}{o.label}{o.count ? <small>{o.count}</small> : null}</button>)}
    </span>
  );
}

/** Post do feed: quem publicou, de onde vem o dado, o assunto e as ações. */
export function Post({ tone, icon, who, meta, tag, title, children, foot }: { tone: string; icon: React.ReactNode; who: React.ReactNode; meta?: React.ReactNode; tag?: React.ReactNode; title?: string; children?: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <article className="nw-post">
      <div className="ph"><span className="ic" style={{ background: tone }} aria-hidden="true">{icon}</span><div style={{ minWidth: 0 }}><div className="who">{who}</div>{meta && <div className="meta">{meta}</div>}</div><span className="nw-sp" />{tag}</div>
      <div className="pb">{title && <h2>{title}</h2>}{children}</div>
      {foot && <div className="pf">{foot}</div>}
    </article>
  );
}
