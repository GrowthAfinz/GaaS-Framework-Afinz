import { useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, BookOpen, Check, ChevronRight, Clipboard, GitBranch, HeartPulse, Link2, Pencil, Plus, ShoppingBag, ShieldCheck, Sparkles, Target, X } from 'lucide-react';
import { TASK_STATUS } from '../../../components/growth-learning/development/developmentService';
import { safeWorkUrl, type WorkItem, type WorkLink } from '../../../components/growth-learning/development/workModel';
import { AI_FRONTS, getAiFronts, type AiFrontId } from './aiFronts';
import type { AiFrontDefinition } from '../types/notion';
import './aiFrontsPanel.css';

interface Props {
  tasks: WorkItem[];
  canEdit: boolean;
  fronts?: AiFrontDefinition[];
  onSaveFront: (front: AiFrontDefinition) => void;
  onOpenTask: (id: string) => void;
  onSaveTask: (task: WorkItem, patch: Partial<WorkItem>) => Promise<void>;
  onLinkTask: (id: string, front: AiFrontId, linked: boolean) => Promise<void>;
}

const icons = { aquisicao: Target, mapa: GitBranch, visa: ShoppingBag, plurix: ShoppingBag, seguros: HeartPulse };
const sections = ['Execução', 'Evidências', 'Decisão'] as const;
const active = (task: WorkItem) => task.status !== 'concluida' && task.status !== 'cancelada';

export function AiFrontsPanel({ tasks, canEdit, fronts = AI_FRONTS, onSaveFront, onOpenTask, onSaveTask, onLinkTask }: Props) {
  const [frontId, setFrontId] = useState<AiFrontId>('aquisicao');
  const [taskId, setTaskId] = useState('');
  const [candidateId, setCandidateId] = useState('');
  const [section, setSection] = useState<typeof sections[number]>('Execução');
  const [executor, setExecutor] = useState<'Codex' | 'Claude Code'>('Codex');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);
  const frontDialog = useRef<HTMLDialogElement>(null);
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const [reviewTask, setReviewTask] = useState<WorkItem | null>(null);
  const [reviewKind, setReviewKind] = useState<'references' | 'decision'>('references');
  const [reviewLinks, setReviewLinks] = useState<WorkLink[]>([]);
  const [decision, setDecision] = useState('pending');
  const [reason, setReason] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [frontDraft, setFrontDraft] = useState<AiFrontDefinition | null>(null);

  const front = fronts.find(item => item.id === frontId) || fronts[0];
  const mainTasks = tasks.filter(task => !task.parent_task_id && task.status !== 'cancelada');
  const linked = mainTasks.filter(task => getAiFronts(task, fronts).includes(front.id));
  const task = linked.find(item => item.id === taskId) || linked.find(active) || linked[0];
  const candidates = mainTasks.filter(item => active(item) && !getAiFronts(item, fronts).includes(front.id));
  const related = task ? fronts.filter(item => getAiFronts(task, fronts).includes(item.id)) : [front];
  const skills = [...new Set(related.map(item => item.skill).filter(Boolean))];
  const evidence = (task?.links || []).filter(link => link.kind === 'evidence' || link.kind === 'execution');
  const confirmed = evidence.filter(link => link.state === 'confirmed').length;
  const needsDecision = task?.details?.attention === 'decision';
  const decisionState = task?.details?.ai_decision_state;
  const decisionLabel = needsDecision ? 'Aguardando decisão' : decisionState === 'approved' ? 'Aprovada' : decisionState === 'rejected' ? 'Recusada' : 'Sem decisão pendente registrada';
  const completed = new Set(task?.completed_criteria || []);
  const isBlocked = task?.status === 'bloqueada';
  const next = (isBlocked && task.blocked_reason) || task?.next_action || front.focus;
  const brief = [
    'Executor: ' + executor,
    'Modo: leitura e proposta. Qualquer gravação exige aprovação escrita da versão.',
    'Frentes: ' + related.map(item => item.title).join(' + '),
    'Skills: ' + skills.join(', '),
    'Tarefa: ' + (task ? task.title + ' · ' + task.task_key + ' · revisão ' + task.revision : front.focus),
    'Contexto: ' + (task?.description || front.focus),
    'Próximo passo: ' + next,
    'Fontes: ' + (task?.source_note || front.source),
    ...(task?.acceptance_criteria || []).map((criterion, index) => (completed.has(index) ? '[Conferido] ' : '[Pendente] ') + criterion),
    ...evidence.map(link => link.label + ' · ' + link.url),
    'Retorne evidência, recorte, data da leitura, lacunas e próxima ação.',
  ].join('\n');

  async function link(id: string, linkedToFront: boolean) {
    if (!id || saving) return;
    setSaving(true);
    setNotice('');
    try {
      await onLinkTask(id, front.id, linkedToFront);
      setTaskId(linkedToFront ? id : '');
      setCandidateId('');
      setNotice(linkedToFront ? 'Tarefa vinculada.' : 'Vínculo removido.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Não foi possível atualizar o vínculo.');
    } finally {
      setSaving(false);
    }
  }

  async function copyBrief() {
    try {
      await navigator.clipboard.writeText(brief);
      setNotice('Briefing copiado.');
    } catch {
      textArea.current?.focus();
      textArea.current?.select();
      setNotice('Texto selecionado. Use Ctrl+C para copiar.');
    }
  }

  const chooseFront = (id: AiFrontId) => {
    setFrontId(id);
    setTaskId('');
    setCandidateId('');
    setNotice('');
    setSection('Execução');
  };

  function editFront(item?: AiFrontDefinition) {
    setFrontDraft(item ? { ...item } : { id: 'ai_' + crypto.randomUUID(), title: '', focus: '', skill: '', source: '' });
    frontDialog.current?.showModal();
  }

  function openReview(kind: 'references' | 'decision') {
    if (!task) return;
    setReviewTask(task);
    setReviewKind(kind);
    setReviewLinks(task.links.map(link => ({ ...link })));
    setDecision(task.details.ai_decision_state || 'pending');
    setReason(task.details.ai_decision_reason || '');
    setReviewError('');
    reviewDialog.current?.showModal();
  }

  async function saveReview() {
    if (!reviewTask || saving) return;
    setSaving(true);
    setReviewError('');
    try {
      if (reviewKind === 'references') {
        if (reviewLinks.some(link => !link.label.trim() || !safeWorkUrl(link.url.trim()))) {
          throw new Error('Preencha título e endereço válido de todas as referências.');
        }
        await onSaveTask(reviewTask, { links: reviewLinks.map(link => ({ ...link, label: link.label.trim(), url: link.url.trim() })) });
      } else {
        if (!reason.trim()) throw new Error('Registre a justificativa da decisão.');
        const attention = decision === 'pending' ? 'decision' : reviewTask.details.attention === 'decision' ? 'none' : reviewTask.details.attention || 'none';
        await onSaveTask(reviewTask, {
          details: { ...reviewTask.details, attention, ai_decision_state: decision, ai_decision_reason: reason.trim(),
            ai_decision_revision: String(reviewTask.revision), ai_decision_at: new Date().toISOString() },
        });
      }
      reviewDialog.current?.close();
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : 'Não foi possível gravar a revisão.');
    } finally {
      setSaving(false);
    }
  }

  return <section className="fia-panel" aria-label="Painel Frentes IA">
    <div className="fia-fronts">
      <header><h2>Frentes</h2><span>{fronts.length}</span>{canEdit && <button className="fia-icon-action" aria-label="Nova frente IA" type="button" onClick={() => editFront()}><Plus size={17} /></button>}</header>
      <div className="fia-front-list">
        {fronts.map(item => {
          const Icon = icons[item.id as keyof typeof icons] || Target;
          const work = mainTasks.filter(candidate => getAiFronts(candidate, fronts).includes(item.id));
          const open = work.filter(active).length;
          return <button key={item.id} type="button" aria-pressed={item.id === front.id} onClick={() => chooseFront(item.id)}>
            <Icon size={18} /><span><strong>{item.title}</strong><small>{item.focus}</small>
              <span className={'fia-status' + (work.some(item => item.status === 'bloqueada' || item.details?.attention === 'decision') ? ' attention' : '')}>{open === 1 ? TASK_STATUS[work.find(active)!.status] : open ? open + ' trabalhos abertos' : work.length ? 'Sem trabalho aberto' : 'Sem tarefa vinculada'}</span>
            </span><ChevronRight size={15} />
          </button>;
        })}
      </div>
    </div>
    <article className="fia-mission">
      <header className="fia-mission-heading">
        <span className="fia-scope">{related.map(item => item.title).join(' + ')} {canEdit && <button type="button" className="fia-icon-action" aria-label="Editar frente IA" onClick={() => editFront(front)}><Pencil size={13} /></button>}</span>
        <div className="fia-heading-row">
          <h2>{task?.title || front.focus}</h2>
          <button className="fia-primary" type="button" onClick={() => { setNotice(''); dialog.current?.showModal(); }}><Sparkles size={15} />Preparar missão com IA</button>
        </div>
        {task?.description && <p>{task.description}</p>}
        {linked.length > 1 && <label className="fia-select">Tarefa em foco<select value={task?.id || ''} onChange={event => setTaskId(event.target.value)}>
          {linked.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select></label>}
      </header>
      <dl className="fia-status-grid">
        <div><dt>Trabalho</dt><dd className={'fia-status' + (isBlocked || task?.status === 'em_execucao' ? ' attention' : task?.status === 'concluida' ? ' ready' : '')}>{task ? TASK_STATUS[task.status] : 'Sem tarefa vinculada'}</dd></div>
        <div><dt>Dado</dt><dd className={'fia-status' + (confirmed ? ' ready' : evidence.length ? ' attention' : '')}>{confirmed ? confirmed + (confirmed === 1 ? ' evidência confirmada' : ' evidências confirmadas') : evidence.length ? 'Evidência em revisão' : 'Sem evidência'}</dd></div>
        <div><dt>Decisão</dt><dd className={'fia-status' + (needsDecision ? ' attention' : '')}>{decisionLabel}</dd></div>
      </dl>
      <div className="fia-detail-grid">
        <div className="fia-detail">
          <nav className="fia-tabs" aria-label="Detalhes da missão">
            {sections.map(item => <button key={item} type="button" aria-pressed={section === item} onClick={() => setSection(item)}>{item}</button>)}
          </nav>
          {section === 'Execução' && <>
            <div className="fia-title-row"><h3>Critérios de aceite</h3>{task?.acceptance_criteria.length ? <small>{task.acceptance_criteria.filter((_, index) => completed.has(index)).length} de {task.acceptance_criteria.length} conferidos</small> : null}</div>
            {task?.acceptance_criteria.length ? <ul className="fia-steps">{task.acceptance_criteria.map((criterion, index) => <li key={index}>
              <span role="img" aria-label={completed.has(index) ? 'Conferido' : 'Pendente'} className={completed.has(index) ? 'done' : ''}>{completed.has(index) && <Check size={12} />}</span><strong>{criterion}</strong>
            </li>)}</ul> : <p className="fia-empty">{task ? 'Acrescente os critérios na tarefa para acompanhar o aceite.' : 'Vincule uma tarefa para acompanhar o trabalho, seus critérios e evidências.'}</p>}
          </>}
          {section === 'Evidências' && <><div className="fia-title-row"><h3>Evidências da tarefa</h3>{canEdit && task && <button type="button" className="fia-text-button" onClick={() => openReview('references')}>Editar referências</button>}</div>
            {evidence.length ? <ul className="fia-references">{evidence.map(link => {
              const href = safeWorkUrl(link.url);
              return <li key={link.label + link.url}>{href ? <a href={href} target={href.startsWith('https:') ? '_blank' : undefined} rel="noreferrer">{link.label}<ArrowUpRight size={13} /></a> : <span>{link.label}</span>}<small>{link.state === 'confirmed' ? 'Confirmada' : 'Em revisão'}</small></li>;
            })}</ul> : <p className="fia-empty">Nenhuma evidência vinculada.</p>}
          </>}
          {section === 'Decisão' && <><div className="fia-title-row"><h3>Decisão do operador</h3>{canEdit && task && <button type="button" className="fia-text-button" onClick={() => openReview('decision')}>Registrar decisão</button>}</div>
            <p className="fia-empty">{needsDecision ? 'Revise a proposta e a evidência na tarefa.' : decisionLabel}</p>
            {task?.details.ai_decision_reason && <p className="fia-empty">{task.details.ai_decision_reason} · Revisão analisada {task.details.ai_decision_revision}</p>}
            {(task?.links || []).filter(link => link.kind === 'proposal').map(link => {
              const href = safeWorkUrl(link.url);
              return href && <a className="fia-proposal" key={link.label + link.url} href={href}>{link.label}<ArrowUpRight size={13} /></a>;
            })}
            {task?.resolution && <p className="fia-empty">{task.resolution}</p>}
          </>}
          {task && <button className="fia-text-button" type="button" onClick={() => onOpenTask(task.id)}>Abrir tarefa e histórico <ArrowRight size={14} /></button>}
        </div>
        <aside className="fia-context">
          <div><h3><ArrowRight size={16} />{isBlocked ? 'Impedimento' : 'Próximo passo'}</h3><p>{next}</p>
            {task && <p className="fia-revision">{task.owner_label || 'Responsável a definir'} · Revisão {task.revision}</p>}
          </div>
          {evidence.length > 0 && <div>
            <h3><ShieldCheck size={16} />Referências</h3>
            <dl className="fia-counts">
              <div><dt>Confirmadas</dt><dd>{confirmed}</dd></div>
              <div><dt>Em revisão</dt><dd>{evidence.length - confirmed}</dd></div>
            </dl>
            <button className="fia-text-button" type="button" onClick={() => setSection('Evidências')}>Consultar evidências <ArrowRight size={13} /></button>
          </div>}
          <div><h3><BookOpen size={16} />Skills e fontes</h3><ul>{skills.map(skill => <li key={skill}><code>{skill}</code></li>)}</ul><p>{task?.source_note || front.source}</p></div>
        </aside>
      </div>
      {canEdit && <div className="fia-link-task">
        <Link2 size={16} /><label>Vincular tarefa existente
          <select value={candidateId} onChange={event => setCandidateId(event.target.value)} disabled={saving}>
            <option value="">Selecione uma tarefa</option>
            {candidates.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <button type="button" className="fia-secondary" disabled={!candidateId || saving} onClick={() => void link(candidateId, true)}>Vincular</button>
        {task && <button type="button" className="fia-text-button" disabled={saving} onClick={() => void link(task.id, false)}>Remover vínculo</button>}
        <span role="status">{notice}</span>
      </div>}
    </article>
    <dialog ref={dialog} className="fia-dialog" aria-label="Preparar missão com IA" onClose={() => setNotice('')}>
      <div className="fia-dialog-inner">
        <header><h2>Preparar missão com IA</h2><button className="fia-secondary" type="button" aria-label="Fechar briefing" onClick={() => dialog.current?.close()}><X size={18} /></button></header>
        <div className="fia-runner" aria-label="Executor">{(['Codex', 'Claude Code'] as const).map(item => <button key={item} type="button" aria-pressed={executor === item} onClick={() => { setExecutor(item); setNotice(''); }}>{item}</button>)}</div>
        <label>Briefing da missão<textarea ref={textArea} readOnly value={brief} /></label>
        <footer><span role="status">{notice}</span><button className="fia-primary" type="button" onClick={() => void copyBrief()}><Clipboard size={15} />Copiar briefing</button></footer>
      </div>
    </dialog>
    <dialog className="fia-dialog" ref={reviewDialog} aria-label={reviewKind === 'references' ? 'Editar referências' : 'Registrar decisão'}>
      {reviewTask && <form className="fia-dialog-inner" onSubmit={event => { event.preventDefault(); void saveReview(); }}>
        <header><h2>{reviewKind === 'references' ? 'Referências da tarefa' : 'Decisão do operador'}</h2><button type="button" className="fia-secondary" aria-label="Fechar revisão" disabled={saving} onClick={() => reviewDialog.current?.close()}><X size={17} /></button></header>
        <p className="fia-empty">{reviewTask.title} · Revisão {reviewTask.revision}</p>
        {reviewKind === 'references' ? <div className="fia-review-refs">
          {reviewLinks.map((link, index) => <div key={index} className="fia-review-ref">
            <label className="fia-field">Título da referência<input required value={link.label} onChange={event => setReviewLinks(prev => prev.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} /></label>
            <label className="fia-field">Endereço da referência<input required value={link.url} onChange={event => setReviewLinks(prev => prev.map((item, i) => i === index ? { ...item, url: event.target.value } : item))} /></label>
            <label className="fia-field">Tipo<select value={link.kind} onChange={event => setReviewLinks(prev => prev.map((item, i) => i === index ? { ...item, kind: event.target.value as WorkLink['kind'] } : item))}>
              <option value="evidence">Evidência</option><option value="execution">Execução</option><option value="proposal">Proposta</option><option value="note">Nota</option><option value="work">Trabalho relacionado</option>
            </select></label>
            <label className="fia-field">Estado<select value={link.state} onChange={event => setReviewLinks(prev => prev.map((item, i) => i === index ? { ...item, state: event.target.value as WorkLink['state'] } : item))}>
              <option value="suggested">Em revisão</option><option value="confirmed">Confirmada</option>
            </select></label>
            <button type="button" className="fia-text-button" onClick={() => setReviewLinks(prev => prev.filter((_, i) => i !== index))}>Remover referência</button>
          </div>)}
          <button type="button" className="fia-secondary" onClick={() => setReviewLinks(prev => [...prev, { label: '', url: '', kind: 'evidence', state: 'suggested' }])}>Adicionar referência</button>
        </div> : <>
          <label className="fia-field">Estado da decisão<select value={decision} onChange={event => setDecision(event.target.value)}>
            <option value="pending">Aguardando decisão</option><option value="approved">Aprovada</option><option value="rejected">Recusada</option>
          </select></label>
          <label className="fia-field">Justificativa<textarea required className="fia-review-reason" value={reason} onChange={event => setReason(event.target.value)} /></label>
          <p className="fia-empty">A decisão registra a revisão analisada. O histórico da tarefa identifica a gravação.</p>
        </>}
        {reviewError && <p role="alert" className="fia-empty">{reviewError}</p>}
        <footer><span className="fia-empty">Registro compartilhado com a equipe.</span><button type="submit" className="fia-primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar revisão'}</button></footer>
      </form>}
    </dialog>
    <dialog className="fia-dialog" ref={frontDialog} aria-label="Editar frente IA">
      {frontDraft && <form className="fia-dialog-inner" onSubmit={event => {
        event.preventDefault();
        const clean = Object.fromEntries(Object.entries(frontDraft).map(([key, value]) => [key, value.trim()])) as unknown as AiFrontDefinition;
        if (!clean.title || !clean.focus) return;
        onSaveFront(clean);
        chooseFront(clean.id);
        frontDialog.current?.close();
      }}>
        <header><h2>{fronts.some(item => item.id === frontDraft.id) ? 'Editar frente' : 'Nova frente'}</h2><button type="button" className="fia-secondary" aria-label="Fechar edição" onClick={() => frontDialog.current?.close()}><X size={17} /></button></header>
        {([['title', 'Nome'], ['focus', 'Objetivo'], ['skill', 'Skill'], ['source', 'Fontes']] as const).map(([key, label]) => <label key={key} className="fia-field">{label}<input required={key === 'title' || key === 'focus'} value={frontDraft[key]} onChange={event => setFrontDraft({ ...frontDraft, [key]: event.target.value })} /></label>)}
        <footer><span>Configuração compartilhada do workspace.</span><button type="submit" className="fia-primary">Salvar frente</button></footer>
      </form>}
    </dialog>
  </section>;
}
