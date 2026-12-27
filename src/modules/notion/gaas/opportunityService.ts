/** Oportunidades de Meu trabalho: leitura, decisões e textos. As regras de quem pode o quê moram no banco. */
import { supabase } from '../../../services/supabaseClient';
import { brDate } from '../../../components/growth-learning/daily/dailyModel';

export type OpportunityState = 'investigando' | 'para_decidir' | 'acompanhando' | 'decidida' | 'encerrada';
export type Decision = 'aprovar' | 'ciente' | 'rejeitar' | 'acompanhar' | 'investigar' | 'encerrar';
export interface Fact { key: string; label: string; value: string | number | boolean; source: string; ref: string; as_of: string }
export interface Detail { id: string; state: string; count: number }
export interface Evidence { fact_key?: string; value?: unknown; confirmation?: string; statement?: string; source?: string; as_of?: string; verified?: boolean }
export interface Analysis { verdict: string; summary: string; suggestion?: string; evidence?: Evidence[]; hypotheses?: string[]; limitations?: string[] }
export interface Opportunity {
  id: string; rule_key: string; entity_type: string; front_key: string; specialist: string | null;
  title: string; why: string; suggestion: string; route: string | null; recommendation_code: string;
  facts: Fact[]; details: Detail[]; severity: 1 | 2 | 3; evidence_quality: 'suficiente' | 'parcial' | 'bloqueada';
  state: OpportunityState; analysis: Analysis | null; analysis_material_hash: string | null; material_hash: string; decided_material_hash: string | null;
  decision: Decision | null; next_check_at: string | null; owner_id: string | null; assignment_revision: number; task_id: string | null;
  revision: number; business_cutoff: string; last_checked_at: string; first_detected_at: string;
}
export interface Preference { opportunity_id: string; following: boolean; hidden_revision: number | null; snoozed_until: string | null }
export interface OpportunityEvent { id: number; revision: number; kind: string; actor_id: string | null; body: { request?: Record<string, unknown> } & Record<string, unknown>; created_at: string }
export type Conference = 'regra_pausada' | 'em_simulacao' | 'nao_conferido_versao_atual' | 'fonte_indisponivel' | 'cobertura_parcial' | 'conferido';
export interface RuleStatus { rule_key: string; scope: string; rule_status: string; active_version: string; rule_revision: number; conference: Conference; last_at: string | null; last_reason: string | null; ok_at: string | null; ok_cutoff: string | null }
export interface Simulation { run_id: string; rule_key: string; scope: string; rule_version: string; status: string; complete: boolean; found: number; created_at: string }

export const STATE_LABEL: Record<OpportunityState, string> = { investigando: 'Em análise', para_decidir: 'Para decidir', acompanhando: 'Acompanhando', decidida: 'Decidida', encerrada: 'Encerrada' };
export const SPECIALIST_LABEL: Record<string, string> = { bases: 'Bases', mapa_crm: 'Mapa CRM', pool_visa: 'Pool Visa', pool_plurix: 'Pool Plurix', seguros: 'Seguros' };
export const RULE_LABEL: Record<string, string> = { 'base.renovacao': 'Validade das bases', 'mapa.jornada_sem_campanha': 'Jornadas sem campanha' };
export const SOURCE_LABEL: Record<string, string> = { nt_rows: 'Página Bases', nt_events: 'Histórico da página Bases', sfmc_journey_map: 'Mapa CRM', activities: 'Disparos', owner_confirmation: 'Confirmação do Owner', in_confirmation: 'Confirmação da IN' };
export const DETAIL_LABEL: Record<string, string> = { sem_classificacao: 'Sem vínculo', sem_card: 'Vínculo sem campanha', card_arquivado: 'Campanha arquivada', campanha: 'Com campanha' };
export const VERDICT_LABEL: Record<string, string> = { confirmada: 'Confirmada', direcional: 'Direcional', inconclusiva: 'Inconclusiva' };
const CONFERENCE: Record<Conference, string> = { regra_pausada: 'pausada', em_simulacao: 'em simulação', nao_conferido_versao_atual: 'ainda não conferida', fonte_indisponivel: 'fonte indisponível', cobertura_parcial: 'cobertura parcial', conferido: 'conferida' };
/** Critério de aceite sugerido na tarefa. A pessoa edita antes de aprovar. */
const CRITERIA: Record<string, string[]> = {
  informar_validade: ['Data de validade registrada na página Bases'],
  decidir_renovacao: ['Renovação ou retirada decidida e registrada na página Bases'],
  cobrar_previsao: ['Previsão da próxima versão registrada na página Bases'],
  confirmar_uso_e_sucessao: ['Uso da versão atual confirmado', 'Próxima versão confirmada como substituta, com previsão registrada'],
  revisar_previa_de_vinculo: ['Jornadas de maior volume com campanha no Mapa CRM', 'Jornadas restantes com motivo registrado'],
};
export const criteriaFor = (o: Pick<Opportunity, 'recommendation_code'>) => CRITERIA[o.recommendation_code] || ['Resultado registrado na tarefa'];

/** "Base X: confirmar se..." em vez de repetir o problema. */
export function taskTitle(o: Pick<Opportunity, 'title' | 'suggestion' | 'entity_type'>): string {
  const act = o.suggestion.replace(/\.$/, '');
  return (o.entity_type === 'base_version' ? `${o.title.slice(0, Math.max(o.title.lastIndexOf(': '), 0)) || o.title}: ${act.charAt(0).toLowerCase()}${act.slice(1)}` : act).slice(0, 160);
}

export function conferenceText(s: RuleStatus): string {
  const cut = s.ok_cutoff ? `dados até ${brDate(s.ok_cutoff)}` : '';
  if (s.conference === 'conferido') return `${CONFERENCE.conferido}, ${cut}`;
  const last = s.ok_cutoff && s.conference !== 'em_simulacao' ? `, última completa com ${cut}` : '';
  return CONFERENCE[s.conference] + last;
}
export function factValue(f: Fact): string {
  if (typeof f.value === 'boolean') return f.value ? 'sim' : 'não';
  if (typeof f.value === 'number') return f.value.toLocaleString('pt-BR');
  if (/^\d{4}-\d\d-\d\d$/.test(f.value)) return brDate(f.value) + '/' + f.value.slice(0, 4);
  if (f.key === 'sucessora_id' && f.value !== 'nenhuma cadastrada') return 'cadastrada';
  return f.value;
}
/** Fechado por mim nesta revisão, ou adiado até um horário que ainda não passou. */
export const isHidden = (o: Pick<Opportunity, 'revision'>, p: Preference | undefined, now = Date.now()) =>
  Boolean(p && (p.hidden_revision === o.revision || (p.snoozed_until && Date.parse(p.snoozed_until) > now)));
/** O que pede decisão de quem está vendo. */
export const needsMe = (o: Opportunity, me: string | null, isAdmin: boolean) => o.state === 'para_decidir' && (isAdmin || (me != null && o.owner_id === me));
export const evidenceChanged = (o: Opportunity) => o.decided_material_hash != null && o.decided_material_hash !== o.material_hash;
/** Mesmas transições que o banco aceita, para a tela não oferecer botão que falha. */
export function allowedDecisions(o: Opportunity): Decision[] {
  if (o.state === 'encerrada') return [];
  if (o.state === 'decidida' && !evidenceChanged(o)) return ['acompanhar', 'investigar', 'encerrar'];
  return (['aprovar', 'acompanhar', 'ciente', 'investigar', 'rejeitar', 'encerrar'] as Decision[]).filter(d => d !== 'investigar' || o.state !== 'investigando');
}
export const needsPartialConfirm = (o: Opportunity, d: Decision) => (d === 'aprovar' || d === 'ciente') && (o.state === 'investigando' || o.evidence_quality !== 'suficiente');
const RANK: Record<OpportunityState, number> = { para_decidir: 0, investigando: 1, acompanhando: 2, decidida: 3, encerrada: 4 };
export const sortOpportunities = (list: Opportunity[]) => [...list].sort((a, b) => RANK[a.state] - RANK[b.state] || b.severity - a.severity || a.title.localeCompare(b.title, 'pt-BR'));

const missing = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205' || e?.code === 'PGRST202';
export async function loadOpportunities(): Promise<{ items: Opportunity[]; prefs: Map<string, Preference>; status: RuleStatus[] }> {
  const [list, prefs, status] = await Promise.all([
    supabase.from('growth_opportunities').select('*').neq('state', 'encerrada').order('updated_at', { ascending: false }).limit(500),
    supabase.from('growth_opportunity_prefs').select('opportunity_id,following,hidden_revision,snoozed_until'),
    supabase.rpc('growth_detector_status'),
  ]);
  const error = list.error || prefs.error || status.error;
  if (error) throw missing(error) ? new Error('As oportunidades ainda não foram ligadas neste ambiente.') : error;
  return { items: sortOpportunities((list.data || []) as Opportunity[]), prefs: new Map(((prefs.data || []) as Preference[]).map(p => [p.opportunity_id, p])), status: (status.data || []) as RuleStatus[] };
}
/** Só para o contador do menu: não mostra erro, a tela é que avisa. */
export async function countOpportunities(me: string | null, isAdmin: boolean): Promise<number> {
  const { items, prefs } = await loadOpportunities();
  return items.filter(o => needsMe(o, me, isAdmin) && !isHidden(o, prefs.get(o.id))).length;
}
export async function opportunityEvents(id: string): Promise<OpportunityEvent[]> {
  const { data, error } = await supabase.from('growth_opportunity_events').select('id,revision,kind,actor_id,body,created_at').eq('opportunity_id', id).order('id', { ascending: false }).limit(60);
  if (error) throw error;
  return (data || []) as OpportunityEvent[];
}
/** Última simulação de cada regra e escopo. Só administrador lê. */
export async function lastSimulations(): Promise<Simulation[]> {
  const { data, error } = await supabase.from('growth_detector_runs').select('run_id,rule_key,scope,rule_version,status,coverage,result,created_at').eq('mode', 'shadow').order('created_at', { ascending: false }).limit(40);
  if (error) throw error;
  const seen = new Set<string>();
  return ((data || []) as { run_id: string; rule_key: string; scope: string; rule_version: string; status: string; coverage: { complete?: boolean } | null; result: { items?: unknown[] } | null; created_at: string }[])
    .filter(r => { const k = [r.rule_key, r.scope, r.rule_version].join('|'); return seen.has(k) ? false : (seen.add(k), true); })
    .map(r => ({ run_id: r.run_id, rule_key: r.rule_key, scope: r.scope, rule_version: r.rule_version, status: r.status, complete: r.coverage?.complete === true, found: r.result?.items?.length ?? 0, created_at: r.created_at }));
}

async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
}
export interface Receipt { id: string; revision: number; state?: OpportunityState; task_id?: string | null; mission_id?: string; replayed: boolean }
export const decide = (o: Opportunity, request: string, decision: Decision, body: Record<string, unknown>) => call<Receipt>('growth_opportunity_decide', { p_id: o.id, p_revision: o.revision, p_request: request, p_decision: decision, p_body: body });
export const confirmFact = (o: Opportunity, request: string, fact: string, date: string, source: string, note: string) => call<Receipt>('growth_opportunity_confirm', { p_id: o.id, p_revision: o.revision, p_request: request, p_fact: fact, p_date: date, p_source: source, p_note: note });
export const assignOwner = (o: Opportunity, request: string, owner: string | null) => call<Receipt>('growth_opportunity_assign', { p_id: o.id, p_revision: o.revision, p_assignment: o.assignment_revision, p_request: request, p_owner: owner });
export const openMission = (o: Opportunity, request: string, title: string, objective: string, executor: string) => call<Receipt>('growth_opportunity_create_mission', { p_id: o.id, p_revision: o.revision, p_request: request, p_title: title, p_objective: objective, p_agent: 'crm', p_executor: executor });
export const prefer = (o: Opportunity, action: 'follow' | 'unfollow' | 'dismiss' | 'restore' | 'snooze', until: string | null = null) => call<null>('growth_opportunity_prefer', { p_id: o.id, p_revision: o.revision, p_action: action, p_until: until });
export const setRule = (s: RuleStatus, status: 'active' | 'paused' | 'shadow', runs: string[], reason: string) => call<number>('growth_detector_rule_set', { p_rule: s.rule_key, p_revision: s.rule_revision, p_version: s.active_version, p_status: status, p_shadow_runs: runs, p_reason: reason });

const ERRORS: [string, string][] = [
  ['revision_conflict', 'Este card mudou enquanto você olhava. Já atualizei: confira e decida de novo.'],
  ['assignment_conflict', 'Outra pessoa trocou o responsável agora. Já atualizei o card.'],
  ['access_denied', 'Só o responsável pelo card ou um administrador pode fazer isso.'],
  ['approval_outdated', 'Os fatos mudaram depois da aprovação. Decida de novo antes de abrir a missão.'],
  ['approval_required', 'Aprove o card antes de abrir a missão.'],
  ['task_criteria_required', 'Escreva pelo menos um critério de aceite, com 5 letras ou mais.'],
  ['task_front_mismatch', 'A tarefa escolhida é de outra frente.'],
  ['task_unavailable', 'A tarefa escolhida foi concluída, cancelada ou não tem critério de aceite.'],
  ['task_exists', 'Este card já tem uma tarefa aberta. Para trocar, diga o motivo.'],
  ['reason_required', 'Escreva o motivo, com 5 letras ou mais.'],
  ['evidence_required', 'Diga o que comprova o encerramento.'],
  ['partial_confirmation_required', 'Confirme que quer decidir mesmo com a análise incompleta.'],
  ['next_check_required', 'Escolha uma data futura para ver de novo.'],
  ['invalid_owner', 'Essa pessoa ainda não tem acesso aprovado ao GaaS.'],
  ['invalid_confirmation', 'Escreva quem confirmou e como, com 5 letras ou mais.'],
  ['personal_data', 'O texto parece ter CPF, e-mail ou telefone. Tire o dado pessoal e tente de novo.'],
  ['invalid_date', 'Confira a data: ela não pode estar no futuro.'],
  ['shadow_required', 'Falta uma simulação completa e recente desta regra antes de ativar.'],
  ['invalid_transition', 'Esta decisão não vale no estado atual do card.'],
  ['request_reused', 'Este pedido já foi usado. Feche a janela e tente de novo.'],
];
export function opportunityError(e: unknown): string {
  const text = typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  return ERRORS.find(([k]) => text.includes(k))?.[1] || (text.startsWith('As oportunidades') ? text : 'Não foi possível concluir. Confira a conexão e tente de novo.');
}
export const isConflict = (e: unknown) => /revision_conflict|assignment_conflict/.test(String((e as { message?: unknown })?.message ?? e));
