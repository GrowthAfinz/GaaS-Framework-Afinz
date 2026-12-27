/** Oportunidades em Meu trabalho: cards com fato e fonte, e a janela onde a pessoa decide. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { Database, ShieldCheck, Workflow, X } from 'lucide-react';
import type { WorkItem } from '../../../components/growth-learning/development/workModel';
import { addDays, brDate, saoPauloToday } from '../../../components/growth-learning/daily/dailyModel';
import type { NotionUser } from '../types/notion';
import { EXECUTORS, type Executor } from './aiOperationsService';
import { isClosed } from './roadmapModel';
import { whenLabel } from './workData';
import { Post } from './workParts';
import {
  allowedDecisions, assignOwner, conferenceText, confirmFact, criteriaFor, decide, DETAIL_LABEL, evidenceChanged, factValue, isConflict, isHidden, lastSimulations, loadOpportunities, needsMe, needsPartialConfirm,
  openMission, opportunityError, opportunityEvents, prefer, RULE_LABEL, setRule, SOURCE_LABEL, SPECIALIST_LABEL, STATE_LABEL, taskTitle, VERDICT_LABEL,
  type Decision, type Opportunity, type OpportunityEvent, type Preference, type RuleStatus, type Simulation,
} from './opportunityService';

const DECISION: Record<Decision, { label: string; hint: string }> = {
  aprovar: { label: 'Aprovar e criar tarefa', hint: 'Cria ou liga uma tarefa a este card.' },
  acompanhar: { label: 'Ver de novo depois', hint: 'O card volta na data escolhida, ou antes se piorar.' },
  ciente: { label: 'Estou ciente', hint: 'Sem tarefa. O card volta se algo importante mudar.' },
  investigar: { label: 'Pedir investigação', hint: 'Um agente analisa quando alguém rodar a fila.' },
  rejeitar: { label: 'Não procede', hint: 'Fica registrado o motivo.' },
  encerrar: { label: 'Encerrar', hint: 'Fecha o card. Só volta com fato novo.' },
};
const EVENT: Record<string, string> = { detected: 'Card criado', revised: 'Fatos atualizados', reopened: 'Voltou para decisão', check_due: 'Chegou a data de ver de novo', claimed: 'Análise iniciada', analyzed: 'Análise entregue', released: 'Análise devolvida', decided: 'Decisão', confirmed: 'Confirmação registrada', assigned: 'Responsável alterado', mission_created: 'Missão criada', cleared: 'Condição resolvida' };
const text = (v: unknown) => (typeof v === 'string' ? v : '');
/** Mesmo pedido repetido usa o mesmo id: clicar de novo depois de uma falha de rede não duplica tarefa. */
function useRequestId() {
  const last = useRef<{ key: string; id: string } | null>(null);
  return (payload: unknown) => { const key = JSON.stringify(payload); if (last.current?.key !== key) last.current = { key, id: crypto.randomUUID() }; return last.current.id; };
}

export type FeedFilter = 'tudo' | 'need' | 'res' | 'bases' | 'mapa_crm' | 'time';
export interface OpportunitiesProps {
  filter: FeedFilter;
  tasks: WorkItem[]; users: NotionUser[]; me: string | null; canEdit: boolean; isAdmin: boolean;
  onCount: (n: number) => void; onOpenTask: (id: string) => void; onOpenMission: (id: string) => void;
  /** Põe a tarefa recém-criada no quadro, sem recarregar a página. */
  onTaskCreated: (id: string) => Promise<void>;
  onOpenSource: (o: Opportunity) => void;
}
export function Opportunities(props: OpportunitiesProps) {
  const { me, isAdmin, onCount, filter } = props;
  const [sims, setSims] = useState<Simulation[] | null>(null);
  const [data, setData] = useState<{ items: Opportunity[]; prefs: Map<string, Preference>; status: RuleStatus[] } | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [hiddenToo, setHiddenToo] = useState(false);
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => { try { setData(await loadOpportunities()); setError(''); } catch (e) { setError(opportunityError(e)); } }, []);
  useEffect(() => {
    void load();
    const again = () => { if (document.visibilityState === 'visible') void load(); };
    window.addEventListener('focus', again); return () => window.removeEventListener('focus', again);
  }, [load]);

  const visible = useMemo(() => (data?.items || []).filter(o => o.state !== 'decidida' || evidenceChanged(o)), [data]);
  const shownAll = visible.filter(o => hiddenToo || !isHidden(o, data?.prefs.get(o.id)));
  const hidden = visible.filter(o => isHidden(o, data?.prefs.get(o.id))).length;
  const decided = (data?.items || []).filter(o => o.state === 'decidida' && !evidenceChanged(o));
  const mine = visible.filter(o => needsMe(o, me, isAdmin) && !isHidden(o, data?.prefs.get(o.id))).length;
  useEffect(() => { if (data) onCount(mine); }, [data, mine, onCount]);
  const inShadow = Boolean(data?.status.some(s => s.rule_status === 'shadow'));
  useEffect(() => { if (isAdmin && inShadow) void lastSimulations().then(setSims).catch(() => setSims([])); }, [isAdmin, inShadow]);
  const simOf = (s: RuleStatus) => sims?.find(x => x.rule_key === s.rule_key && x.scope === s.scope && x.rule_version === s.active_version && x.status === 'ok');
  const foundIn = (list: RuleStatus[]) => list.reduce((n, s) => n + (simOf(s)?.found || 0), 0);
  const open = data?.items.find(o => o.id === openId) || null;
  const close = useCallback(() => setOpenId(null), []);
  const pref = async (o: Opportunity, action: Parameters<typeof prefer>[1], until?: string) => { setBusy(o.id); try { await prefer(o, action, until); await load(); } catch (e) { await load(); setError(opportunityError(e)); } finally { setBusy(''); } };

  const kinds = ['bases', 'mapa_crm', ''].filter(k => filter === 'tudo' || filter === 'need' || filter === k);
  const kindOf = (o: Opportunity) => (o.specialist === 'bases' || o.specialist === 'mapa_crm' ? o.specialist : '');
  const pool = filter === 'need' ? shownAll.filter(o => needsMe(o, me, isAdmin)) : all ? [...shownAll, ...decided] : shownAll;
  const status = (data?.status || []).filter(s => filter === 'tudo' || filter === 'need' || (filter === 'bases') === (s.rule_key === 'base.renovacao'));
  const shadow = status.filter(s => s.rule_status === 'shadow');
  const showRules = filter !== 'time' && filter !== 'res' && (filter !== 'need' || (isAdmin && shadow.length > 0));
  if (filter === 'time' || filter === 'res') return null;
  return (
    <>
      {error && <p role="alert" className="nw-need w">{error} <button type="button" className="nw-b s" onClick={() => void load()}>Tentar de novo</button></p>}
      {!data && !error && <p role="status" className="nw-empty">Carregando oportunidades…</p>}
      {kinds.map(kind => {
        const list = pool.filter(o => kindOf(o) === kind);
        if (!list.length) return null;
        const waiting = list.filter(o => needsMe(o, me, isAdmin)).length, one = list.length === 1 ? list[0] : null, cut = list.reduce((m, o) => (o.business_cutoff > m ? o.business_cutoff : m), '');
        return (
          <Post key={kind} tone={kind === 'bases' ? '#b45309' : '#4f46e5'} icon={kind === 'bases' ? <Database size={16} /> : <Workflow size={16} />} who={SPECIALIST_LABEL[kind] || 'CRM'} meta={cut ? `dados até ${brDate(cut.slice(0, 10))}` : undefined}
            tag={waiting > 0 ? <span className="nw-ch soft">Para decidir</span> : <span className="nw-ch">{one ? STATE_LABEL[one.state] : 'Em dia com você'}</span>}
            title={one ? one.title : kind === 'bases' ? `${list.length} bases pedem atenção` : `${list.length} avisos`}>
            {list.map(o => {
              const p = data?.prefs.get(o.id), off = isHidden(o, p);
              return (
                <div key={o.id} className="nw-ln" style={off ? { opacity: .65 } : undefined}>
                  <div className="x">{!one && <b>{o.title}</b>}<span className="muted">{!one && o.state !== 'para_decidir' ? STATE_LABEL[o.state] + ' · ' : ''}{o.state === 'acompanhando' && o.next_check_at ? `até ${brDate(o.next_check_at.slice(0, 10))} · ` : ''}{p?.following ? 'seguindo · ' : ''}{o.why}</span></div>
                  {o.severity === 3 && o.state === 'para_decidir' && <span className="nw-ch late">urgente</span>}
                  <button type="button" className={`nw-b s ${o.severity === 3 && needsMe(o, me, isAdmin) ? 'pri' : ''}`} onClick={() => setOpenId(o.id)}>{needsMe(o, me, isAdmin) ? 'Ver e decidir' : 'Ver detalhes'}</button>
                  {!off && <button type="button" className="nw-b s" disabled={busy === o.id} title="Some só para você e volta amanhã" onClick={() => void pref(o, 'snooze', new Date(Date.now() + 86400000).toISOString())}>Amanhã</button>}
                  <button type="button" className="nw-b s ic gh" disabled={busy === o.id} aria-label={(off ? 'Mostrar de novo: ' : 'Fechar card: ') + o.title} title={off ? 'Mostrar de novo' : 'Some só para você, até o card mudar'} onClick={() => void pref(o, off ? 'restore' : 'dismiss')}><X size={14} /></button>
                </div>);
            })}
          </Post>);
      })}
      {showRules && shadow.length > 0 && (
        <Post tone="#475569" icon={<ShieldCheck size={16} />} who="Verificações" tag={<span className="nw-ch">Em simulação</span>}
          title={sims?.length ? `${foundIn(shadow)} ${foundIn(shadow) === 1 ? 'aviso espera' : 'avisos esperam'} a ativação` : 'Os avisos aparecem depois da ativação'}
          foot={<button type="button" className={`nw-b s ${isAdmin ? 'pri' : ''}`} onClick={() => setRulesOpen(true)}>{isAdmin ? 'Conferir e ativar' : 'Ver verificações'}</button>}>
          {isAdmin && shadow.map(s => { const f = simOf(s); return <div key={s.rule_key + s.scope} className="nw-ln"><div className="x"><b>{RULE_LABEL[s.rule_key] || s.rule_key}</b></div><span className="nw-ch">{f ? `${f.found} ${f.found === 1 ? 'aviso' : 'avisos'}` : 'sem simulação'}</span></div>; })}
        </Post>)}
      {showRules && data && data.status.length > 0 && filter !== 'need' && (
        <div className="nw-opf">
          {(decided.length > 0 || all) && <button type="button" className="nw-b s" onClick={() => setAll(v => !v)}>{all ? 'Esconder decididas' : `Decididas (${decided.length})`}</button>}
          {hidden > 0 && <button type="button" className="nw-b s" onClick={() => setHiddenToo(v => !v)}>{hiddenToo ? 'Esconder fechadas' : `Fechadas por mim (${hidden})`}</button>}
          <button type="button" className={`nw-opst ${status.some(s => s.conference !== 'conferido' && s.conference !== 'em_simulacao') ? 'warn' : ''}`} onClick={() => setRulesOpen(true)}>{status.map(s => `${RULE_LABEL[s.rule_key] || s.rule_key}: ${conferenceText(s)}`).join(' · ')}</button>
        </div>)}
      {open && <OpportunityWindow {...props} o={open} pref={data?.prefs.get(open.id)} onClose={close} reload={load} onPrefer={a => pref(open, a)} />}
      {rulesOpen && data && <RulesWindow status={data.status} isAdmin={isAdmin} onClose={() => setRulesOpen(false)} reload={load} />}
    </>
  );
}

function Window({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null; box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !box.current) return;
      const nodes = [...box.current.querySelectorAll<HTMLElement>('button:not([disabled]),input,select,textarea,a[href],summary')].filter(n => n.getClientRects().length), first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', key); return () => { document.removeEventListener('keydown', key); before?.focus(); };
  }, [onClose]);
  return <div className="nw-ovl" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}><div ref={box} tabIndex={-1} className={wide ? 'nw-opw' : 'nw-win'} role="dialog" aria-modal="true" aria-label={title}>{children}</div></div>;
}

function OpportunityWindow({ o, pref, tasks, users, me, canEdit, isAdmin, onClose, reload, onPrefer, onOpenTask, onOpenMission, onTaskCreated, onOpenSource }: OpportunitiesProps & { o: Opportunity; pref?: Preference; onClose: () => void; reload: () => Promise<void>; onPrefer: (a: 'follow' | 'unfollow') => Promise<void> }) {
  const [form, setForm] = useState<Decision | 'confirmar' | 'missao' | null>(null);
  const [events, setEvents] = useState<OpportunityEvent[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const requestId = useRequestId();
  useEffect(() => { let alive = true; void opportunityEvents(o.id).then(e => { if (alive) setEvents(e); }).catch(() => { if (alive) setEvents([]); }); return () => { alive = false; }; }, [o.id, o.revision, o.assignment_revision, notice]);
  const today = saoPauloToday();
  const canDecide = canEdit && (isAdmin || (me != null && o.owner_id === me));
  const name = (id: string | null) => users.find(u => u.id === id)?.name || null;
  const task = tasks.find(t => t.id === o.task_id);
  const taskOpen = Boolean(o.task_id && (!task || !isClosed(task.status)));
  const run = async (fn: () => Promise<string>) => {
    setBusy(true); setError(''); setNotice('');
    try { const said = await fn(); await reload(); setForm(null); setNotice(said); }
    catch (e) { setError(opportunityError(e)); if (isConflict(e)) await reload(); }
    finally { setBusy(false); }
  };
  const submit = (d: Decision, body: Record<string, unknown>) => run(async () => {
    const full = needsPartialConfirm(o, d) ? { ...body, confirm_partial: true } : body;
    const r = await decide(o, requestId([o.id, o.revision, d, full]), d, full);
    if (d === 'aprovar' && r.task_id) { await onTaskCreated(r.task_id).catch(() => undefined); return 'Aprovado. A tarefa está no quadro da frente.'; }
    return d === 'encerrar' ? 'Card encerrado.' : 'Decisão registrada.';
  });
  const actions = allowedDecisions(o);
  const stale = o.analysis && o.analysis_material_hash !== o.material_hash;
  return (
    <Window title={o.title} wide onClose={onClose}>
      <header>
        <div style={{ minWidth: 0 }}><div className="nw-bc">{SPECIALIST_LABEL[o.specialist || ''] || 'CRM'} · {STATE_LABEL[o.state]} · dados até {brDate(o.business_cutoff)}</div><h2>{o.title}</h2></div>
        <span className="nw-sp" /><button type="button" className="nw-b s" disabled={busy} onClick={() => void onPrefer(pref?.following ? 'unfollow' : 'follow')}>{pref?.following ? 'Deixar de seguir' : 'Seguir'}</button>
        <button type="button" className="nw-b s ic" aria-label="Fechar" onClick={onClose}><X size={15} /></button>
      </header>
      <div className="nw-opb">
        <div className="x">
          <p style={{ fontSize: 14 }}>{o.why}</p><p style={{ marginTop: 4 }}><b>Sugestão:</b> {o.suggestion}</p>
          {o.evidence_quality !== 'suficiente' && <p className="nw-opn">Falta dado para uma leitura completa. Confira antes de decidir.</p>}
          {evidenceChanged(o) && <p className="nw-opn">Os fatos mudaram depois da última decisão.</p>}
          <h3>Fatos</h3>
          <table><thead><tr><th>Fato</th><th>Valor</th><th>Fonte</th><th>Referência</th></tr></thead><tbody>
            {o.facts.map(f => <tr key={f.key}><td>{f.label}</td><td><b title={String(f.value)}>{factValue(f)}</b></td><td className="muted">{SOURCE_LABEL[f.source] || f.source}</td><td className="muted" title={f.ref}>{/^\d{4}-\d\d-\d\d/.test(f.as_of) ? brDate(f.as_of.slice(0, 10)) : f.as_of}</td></tr>)}
          </tbody></table>
          <button type="button" className="nw-b s" style={{ marginTop: 10 }} onClick={() => { onClose(); onOpenSource(o); }}>{o.rule_key === 'base.renovacao' ? 'Abrir página Bases' : 'Abrir Estrutura CRM'}</button>
          {o.details.length > 0 && <DetailList o={o} />}
          {o.analysis && <>
            <h3>Análise do agente <span className="nw-ch">{VERDICT_LABEL[o.analysis.verdict] || o.analysis.verdict}</span></h3>
            {stale && <p className="nw-opn">Feita antes da última mudança nos fatos.</p>}
            <p>{o.analysis.summary}</p>
            <ul className="nw-opl">{(o.analysis.evidence || []).map((e, n) => <li key={n}>{e.statement || (e.confirmation ? 'Confirmação registrada neste card' : `${o.facts.find(f => f.key === e.fact_key)?.label || e.fact_key}: ${String(e.value)}`)} <span className={`nw-ch ${e.verified ? '' : 'soft'}`}>{e.verified ? 'conferido' : 'não conferido'}</span></li>)}</ul>
            {(o.analysis.hypotheses || []).length > 0 && <><b>Hipóteses</b><ul className="nw-opl">{o.analysis.hypotheses!.map((h, n) => <li key={n}>{h}</li>)}</ul></>}
            {(o.analysis.limitations || []).length > 0 && <><b>O que ainda não sabemos</b><ul className="nw-opl">{o.analysis.limitations!.map((h, n) => <li key={n}>{h}</li>)}</ul></>}
          </>}
          <h3>Histórico</h3>
          {!events && <p className="muted" role="status">Carregando histórico…</p>}
          {events?.map(e => { const q = e.body.request || {}, d = text(q.decision) as Decision, why = text((q.body as Record<string, unknown> | undefined)?.reason) || text(q.note); return (
            <div key={e.id} className="nw-fe" style={{ padding: '5px 0' }}><div style={{ minWidth: 0 }}>{EVENT[e.kind] || e.kind}{e.kind === 'decided' && DECISION[d] ? `: ${DECISION[d].label.toLowerCase()}` : ''}{e.actor_id && <span className="muted"> por {name(e.actor_id)?.split(' ')[0] || 'alguém do time'}</span>}{why && <div className="nw-q">{why}</div>}</div><span className="h">{whenLabel(e.created_at, today)}</span></div>); })}
        </div>
        <aside className="nw-rail">
          <dl className="nw-dl">
            <dt>Responsável</dt><dd>{isAdmin && canEdit ? <select className="nw-b s" aria-label="Responsável" disabled={busy} value={o.owner_id || ''} onChange={e => { const v = e.target.value || null; void run(async () => { await assignOwner(o, requestId([o.id, 'dono', o.assignment_revision, v]), v); return 'Responsável atualizado.'; }); }}><option value="">Sem responsável</option>{users.filter(u => !u.guest).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select> : name(o.owner_id) || 'Sem responsável'}</dd>
            <dt>Tarefa</dt><dd>{o.task_id ? <button type="button" className="nw-b s" onClick={() => { onClose(); onOpenTask(o.task_id!); }}><span className="ell" style={{ maxWidth: 140 }}>{task?.title || 'Abrir tarefa'}</span></button> : 'Nenhuma'}</dd>
          </dl>
          {notice && <p role="status" className="nw-opn ok">{notice}</p>}
          {error && <p role="alert" className="nw-opn late">{error}</p>}
          {!canDecide && o.state !== 'encerrada' && <p className="muted" style={{ marginTop: 14 }}>Quem decide é o responsável pelo card ou um administrador.</p>}
          {canDecide && !form && <div className="nw-opa">
            {actions.map((d, n) => <button key={d} type="button" className={`nw-b ${n === 0 && d === 'aprovar' ? 'pri' : ''}`} title={DECISION[d].hint} disabled={busy} onClick={() => (d === 'investigar' ? void submit(d, {}) : setForm(d))}>{d === 'aprovar' && taskOpen ? 'Aprovar de novo' : DECISION[d].label}</button>)}
            {o.rule_key === 'base.renovacao' && o.state !== 'encerrada' && <button type="button" className="nw-b" disabled={busy} title="Registra que a base saiu de uso ou foi trocada. O card fecha na próxima leitura." onClick={() => setForm('confirmar')}>Registrar retirada ou troca</button>}
            {o.state === 'decidida' && o.decision === 'aprovar' && o.task_id && !evidenceChanged(o) && <button type="button" className="nw-b" disabled={busy} title="Prepara o briefing para Claude ou Codex" onClick={() => setForm('missao')}>Abrir missão com IA</button>}
          </div>}
          {canDecide && form && <DecisionForm key={form + o.revision} kind={form} o={o} tasks={tasks} users={users} me={me} linked={taskOpen ? o.task_id : null} busy={busy} onCancel={() => { setForm(null); setError(''); }}
            onDecide={(d, b) => void submit(d, b)}
            onConfirm={(fact, date, source, note) => void run(async () => { await confirmFact(o, requestId([o.id, o.revision, fact, date, source, note]), fact, date, source, note); return 'Confirmação registrada. O card fecha na próxima leitura.'; })}
            onMission={(title, objective, executor) => void run(async () => { const r = await openMission(o, requestId([o.id, o.revision, title, objective, executor]), title, objective, executor); if (r.mission_id) { onClose(); onOpenMission(r.mission_id); } return 'Missão criada.'; })} />}
        </aside>
      </div>
    </Window>
  );
}

function DetailList({ o }: { o: Opportunity }) {
  const [find, setFind] = useState('');
  const rows = o.details.map(d => { const cut = d.id.indexOf('|'); return { ...d, bu: d.id.slice(0, cut), name: d.id.slice(cut + 1) }; }).filter(d => d.id.toLowerCase().includes(find.trim().toLowerCase())).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return <>
    <h3>Jornadas do grupo <span className="nw-ch">{o.details.length}</span><span className="nw-sp" />{o.details.length > 8 && <input aria-label="Buscar jornada" placeholder="Buscar" value={find} onChange={e => setFind(e.target.value)} />}</h3>
    <div className="nw-opt"><table><thead><tr><th>Jornada</th><th>BU</th><th>Situação</th><th className="num" title="Registros de disparo nos últimos 30 dias">Disparos</th></tr></thead><tbody>
      {rows.map(d => <tr key={d.id}><td style={{ overflowWrap: 'anywhere' }}>{d.name}</td><td>{d.bu}</td><td className="muted">{DETAIL_LABEL[d.state] || d.state}</td><td className="num">{d.count.toLocaleString('pt-BR')}</td></tr>)}
      {!rows.length && <tr><td colSpan={4} className="muted">Nenhuma jornada com esse nome.</td></tr>}
    </tbody></table></div>
  </>;
}

function DecisionForm({ kind, o, tasks, users, me, linked, busy, onCancel, onDecide, onConfirm, onMission }: {
  kind: Decision | 'confirmar' | 'missao'; o: Opportunity; tasks: WorkItem[]; users: NotionUser[]; me: string | null; linked: string | null; busy: boolean; onCancel: () => void;
  onDecide: (d: Decision, body: Record<string, unknown>) => void; onConfirm: (fact: string, date: string, source: string, note: string) => void; onMission: (title: string, objective: string, executor: Executor) => void;
}) {
  const today = saoPauloToday();
  const [title, setTitle] = useState(taskTitle(o));
  const [criteria, setCriteria] = useState(criteriaFor(o).join('\n'));
  const [owner, setOwner] = useState(users.find(u => u.id === (o.owner_id || me))?.name || '');
  const [due, setDue] = useState('');
  const [existing, setExisting] = useState(linked || '');
  const [reason, setReason] = useState('');
  const [proof, setProof] = useState('');
  const [date, setDate] = useState(kind === 'acompanhar' ? addDays(today, 7) : today);
  const [fact, setFact] = useState('retirada_em');
  const [source, setSource] = useState('owner_confirmation');
  const [objective, setObjective] = useState(o.suggestion);
  const [executor, setExecutor] = useState<Executor>('claude');
  const [sure, setSure] = useState(false);
  const partial = kind !== 'confirmar' && kind !== 'missao' && needsPartialConfirm(o, kind);
  // O banco só liga tarefa aberta, da mesma frente e com critério de aceite.
  const options = tasks.filter(t => t.front_key === o.front_key && !isClosed(t.status) && (t.acceptance_criteria || []).length > 0).sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  const swap = Boolean(linked && existing !== linked);
  const lines = criteria.split('\n').map(l => l.trim()).filter(Boolean);
  const long = (s: string) => s.trim().length >= 5;
  const ready = !(partial && !sure) && (kind === 'aprovar' ? (existing ? true : title.trim().length >= 3 && lines.length > 0 && lines.every(long)) && (!swap || long(reason))
    : kind === 'acompanhar' ? date > today : kind === 'encerrar' ? long(reason) && long(proof) : kind === 'confirmar' ? Boolean(date) && date <= today && long(reason) : kind === 'missao' ? long(title) && long(objective) : long(reason));
  const send = () => {
    if (!ready || busy) return;
    if (kind === 'aprovar') onDecide(kind, { ...(existing ? { task_id: existing } : { task: { title: title.trim(), description: `${o.why} ${o.suggestion}`, acceptance_criteria: lines, ...(owner ? { owner_label: owner } : {}), ...(due ? { due_date: due } : {}) } }), ...(swap ? { replace_task_reason: reason.trim() } : {}) });
    else if (kind === 'acompanhar') onDecide(kind, { next_check_at: `${date}T09:00:00-03:00` });
    else if (kind === 'encerrar') onDecide(kind, { reason: reason.trim(), evidence: proof.trim() });
    else if (kind === 'confirmar') onConfirm(fact, date, source, reason.trim());
    else if (kind === 'missao') onMission(title.trim(), objective.trim(), executor);
    else onDecide(kind, { reason: reason.trim() });
  };
  return (
    <form className="nw-opd" onSubmit={e => { e.preventDefault(); send(); }}>
      <b>{kind === 'confirmar' ? 'Registrar retirada ou troca' : kind === 'missao' ? 'Abrir missão com IA' : DECISION[kind].label}</b>
      {kind === 'aprovar' && <>
        <label>Tarefa<select value={existing} onChange={e => setExisting(e.target.value)}><option value="">Criar uma nova</option>{linked && !options.some(t => t.id === linked) && <option value={linked}>Tarefa já ligada</option>}{options.map(t => <option key={t.id} value={t.id}>{t.id === linked ? 'Já ligada: ' : ''}{t.title}</option>)}</select></label>
        {!existing && <><label>Título<input value={title} maxLength={160} onChange={e => setTitle(e.target.value)} /></label>
          <label>Critérios de aceite, um por linha<textarea rows={3} value={criteria} onChange={e => setCriteria(e.target.value)} /></label>
          <label>Quem faz<select value={owner} onChange={e => setOwner(e.target.value)}><option value="">Sem responsável</option>{users.map(u => <option key={u.id} value={u.name}>{u.name}</option>)}</select></label>
          <label>Prazo<input type="date" value={due} min={today} onChange={e => setDue(e.target.value)} /></label></>}
        {swap && <label>Por que trocar a tarefa<textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} /></label>}
      </>}
      {kind === 'acompanhar' && <label>Ver de novo em<input type="date" value={date} min={addDays(today, 1)} onChange={e => setDate(e.target.value)} /></label>}
      {kind === 'confirmar' && <>
        <label>O que aconteceu<select value={fact} onChange={e => setFact(e.target.value)}><option value="retirada_em">A base saiu de uso</option><option value="substituicao_confirmada_em">A próxima versão entrou no lugar</option></select></label>
        <label>Quando<input type="date" value={date} max={today} onChange={e => setDate(e.target.value)} /></label>
        <label>Quem confirmou<select value={source} onChange={e => setSource(e.target.value)}><option value="owner_confirmation">Eu ou o time CRM</option><option value="in_confirmation">A IN</option></select></label></>}
      {kind === 'missao' && <>
        <label>Título<input value={title} maxLength={160} onChange={e => setTitle(e.target.value)} /></label>
        <label>Objetivo<textarea rows={3} value={objective} onChange={e => setObjective(e.target.value)} /></label>
        <label>Com quem<select value={executor} onChange={e => setExecutor(e.target.value as Executor)}>{Object.entries(EXECUTORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></>}
      {['ciente', 'rejeitar', 'encerrar', 'confirmar'].includes(kind) && <label>{kind === 'confirmar' ? 'Como foi confirmado' : 'Motivo'}<textarea rows={3} maxLength={kind === 'confirmar' ? 500 : 2000} value={reason} onChange={e => setReason(e.target.value)} /></label>}
      {kind === 'encerrar' && <label>O que comprova<textarea rows={2} maxLength={2000} value={proof} onChange={e => setProof(e.target.value)} /></label>}
      {partial && <label className="ck"><input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} />Decidir mesmo com a análise incompleta</label>}
      <div className="b"><button type="button" className="nw-b s" disabled={busy} onClick={onCancel}>Voltar</button><button type="submit" className="nw-b s pri" disabled={busy || !ready}>{busy ? 'Salvando…' : kind === 'confirmar' ? 'Registrar' : kind === 'missao' ? 'Criar missão' : kind === 'aprovar' ? 'Aprovar' : 'Confirmar'}</button></div>
    </form>
  );
}

function RulesWindow({ status, isAdmin, onClose, reload }: { status: RuleStatus[]; isAdmin: boolean; onClose: () => void; reload: () => Promise<void> }) {
  const [sims, setSims] = useState<Simulation[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (isAdmin) void lastSimulations().then(setSims).catch(() => setSims([])); }, [isAdmin]);
  const today = saoPauloToday();
  const set = async (s: RuleStatus, to: 'active' | 'paused' | 'shadow', runs: string[], reason: string) => { setBusy(true); setError(''); try { await setRule(s, to, runs, reason); } catch (e) { setError(opportunityError(e)); } finally { await reload(); setBusy(false); } };
  return (
    <Window title="Verificações" onClose={onClose}>
      <div style={{ display: 'flex', alignItems: 'center' }}><h2>Verificações</h2><span className="nw-sp" /><button type="button" className="nw-b s ic" aria-label="Fechar" onClick={onClose}><X size={15} /></button></div>
      {status.map(s => {
        const own = status.filter(x => x.rule_key === s.rule_key), sim = sims?.filter(x => x.rule_key === s.rule_key && x.rule_version === s.active_version) || [];
        const ready = own.every(x => sim.some(r => r.scope === x.scope && r.status === 'ok' && r.complete));
        return (
          <div key={s.rule_key + s.scope} className="nw-need" style={{ margin: 0 }}>
            <div className="t">{RULE_LABEL[s.rule_key] || s.rule_key}</div>
            <div className="m" style={{ display: 'block' }}>{conferenceText(s)}{s.last_at ? ` · última leitura ${whenLabel(s.last_at, today)}` : ''}</div>
            {isAdmin && s.rule_status === 'shadow' && <div className="m" style={{ display: 'block' }}>{!sims ? 'Lendo a simulação…' : ready ? `Simulação ${whenLabel(sim[0].created_at, today)}: ${sim[0].found} ${sim[0].found === 1 ? 'caso' : 'casos'}. Depois de ativar, os cards aparecem na próxima leitura.` : 'Ainda não há simulação completa.'}</div>}
            {isAdmin && <div className="r">
              {s.rule_status === 'shadow' && <button type="button" className="nw-b s pri" disabled={busy || !ready} onClick={() => void set(s, 'active', sim.map(r => r.run_id), 'Ativada em Meu trabalho após conferir a simulação')}>Ativar</button>}
              {s.rule_status === 'active' && <button type="button" className="nw-b s" disabled={busy} title="Para de criar e atualizar cards" onClick={() => void set(s, 'paused', [], 'Pausada em Meu trabalho')}>Pausar</button>}
              {s.rule_status === 'paused' && <button type="button" className="nw-b s" disabled={busy} title="Precisa de uma nova simulação antes de ativar" onClick={() => void set(s, 'shadow', [], 'Voltou para simulação em Meu trabalho')}>Voltar para simulação</button>}
            </div>}
          </div>);
      })}
      {error && <p role="alert" className="nw-opn late">{error}</p>}
    </Window>
  );
}
