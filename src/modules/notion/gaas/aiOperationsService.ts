import { supabase, supabaseUrl } from "../../../services/supabaseClient";

export const AGENTS = {
  adm: {
    name: "Agente ADM",
    role: "Coordenação da Operação IA",
    skills: ["gaas-grilling", "gaas-planning", "gaas-skill-quality"],
  },
  crm: {
    name: "Especialista CRM",
    role: "Aquisição e rentabilização",
    skills: [
      "gaas-root-cause",
      "gaas-grilling",
      "gaas-diagnostico",
      "crm-dispatch-intelligence",
    ],
  },
  data: {
    name: "Especialista Dados",
    role: "Mensuração e qualidade",
    skills: [
      "gaas-root-cause",
      "gaas-verification",
      "growth-data-quality-monitor",
    ],
  },
  product: {
    name: "Especialista Produto",
    role: "Desenvolvimento GaaS",
    skills: [
      "gaas-planning",
      "gaas-verification",
      "growth-saas-marketing-cloud",
    ],
  },
  media: {
    name: "Especialista Mídia",
    role: "Mídia paga e atribuição",
    skills: [
      "gaas-root-cause",
      "gaas-verification",
      "paid-media-campaign-analyst",
    ],
  },
  editor: {
    name: "Agente Editor",
    role: "Conhecimento e Wiki",
    skills: ["gaas-skill-quality", "gaas-verification"],
  },
} as const;
export const STAGES = {
  investigate: { label: "Investigar", skill: "gaas-root-cause" },
  decide: { label: "Decidir", skill: "gaas-grilling" },
  plan: { label: "Planejar", skill: "gaas-planning" },
  execute: { label: "Executar", skill: "Skills especialistas" },
  verify: { label: "Verificar", skill: "gaas-verification" },
  learn: { label: "Aprender", skill: "Loop de Aprendizado" },
} as const;
export const STATUS = {
  queued: "Aguardando executor",
  active: "Em andamento",
  decision: "Aguardando decisão",
  review: "Para validar",
  paused: "Pausada",
  completed: "Concluída",
} as const;
export const EXECUTORS = { codex: "Codex", claude: "Claude Code" } as const;
export type Agent = keyof typeof AGENTS;
export type Stage = keyof typeof STAGES;
export type Status = keyof typeof STATUS;
export type Executor = keyof typeof EXECUTORS;
export type OperationSection = "operacao" | "missoes" | "agentes";
export const isOperationSection = (
  section: string,
): section is OperationSection =>
  ["operacao", "missoes", "agentes"].includes(section);
export interface Mission {
  id: string;
  task_id: string;
  title: string;
  objective: string;
  agent: Agent;
  executor: Executor;
  operator_id: string;
  stage: Stage;
  status: Status;
  question: string | null;
  recommendation: string | null;
  options: string[];
  revision: number;
  created_at: string;
  updated_at: string;
}
export interface MissionEvent {
  id: string;
  mission_id: string;
  revision: number;
  kind: string;
  actor_id: string | null;
  executor: Executor | null;
  stage: Stage;
  body: Record<string, unknown>;
  created_at: string;
}
export type MissionDraft = Pick<
  Mission,
  "task_id" | "title" | "objective" | "agent" | "executor"
>;
export type OperatorAction =
  | "decision"
  | "redirect"
  | "pause"
  | "resume"
  | "handoff";
export const needsOperator = (m: Mission) =>
  m.status === "decision" || m.status === "review";
export const formatDate = (value: string) =>
  new Date(value).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
export function missionBrief(
  m: Mission,
  taskTitle: string,
  executor: Executor = m.executor,
) {
  const project = new URL(supabaseUrl).hostname.split(".")[0];
  return [
    "Vamos trabalhar juntos na missão da Operação IA do GaaS.",
    "Missão: " + m.id + " | revisão " + m.revision,
    "Título: " + m.title,
    "Tarefa: " + taskTitle + " (" + m.task_id + ")",
    "Objetivo: " + m.objective,
    "Agente: " + AGENTS[m.agent].name,
    "Executor selecionado: " + EXECUTORS[executor],
    "Etapa: " + STAGES[m.stage].label,
    "Skill de referência: " + STAGES[m.stage].skill,
    "",
    "Leia AGENTS.md e scripts/ai-operations/README.md no checkout do GaaS. Recupere a tarefa, a revisão vigente e o histórico antes de atuar:",
    "node scripts/ai-operations/mission.mjs read --project " + project + " --mission " + m.id,
    "Use somente credenciais já disponíveis no ambiente autorizado; se faltar integração, informe a limitação sem pedir segredos no chat.",
    "Consulte o Vault Obsidian e as skills especialistas pertinentes ao objetivo (por exemplo, gaas-pool-visa-operacao para Pool Visa).",
    "Conduza a conversa de forma interativa. Use gaas-grilling quando houver decisões relevantes, uma pergunta por vez, apresentando evidências, lacunas e recomendações. Use gaas-planning, gaas-root-cause, gaas-verification e gaas-skill-quality conforme a necessidade.",
    "Registre os avanços via checkpoint com executor efetivo, identidade da sessão, skill e versão, fontes, evidências e próximo passo, sempre usando a revisão vigente. As decisões do Operator Owner são registradas no GaaS.",
    "Respeite o escopo e aguarde autorização para alterações operacionais ou disparos. Comece resumindo o contexto recuperado e proponha o próximo passo.",
  ].join("\n");
}
export async function listMissions(): Promise<Mission[]> {
  const { data, error } = await supabase
    .from("growth_ai_missions")
    .select("*")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return (data || []) as Mission[];
}
export async function missionEvents(id: string): Promise<MissionEvent[]> {
  const { data, error } = await supabase
    .from("growth_ai_mission_events")
    .select("*")
    .eq("mission_id", id)
    .order("revision", { ascending: false });
  if (error) throw error;
  return (data || []) as MissionEvent[];
}
export async function createMission(d: MissionDraft): Promise<Mission> {
  const { data, error } = await supabase.rpc("growth_ai_create_mission", {
    p_task: d.task_id,
    p_title: d.title,
    p_objective: d.objective,
    p_agent: d.agent,
    p_executor: d.executor,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as Mission;
}
export async function operatorAction(
  m: Mission,
  action: OperatorAction,
  body: Record<string, unknown>,
): Promise<Mission> {
  const { data, error } = await supabase.rpc("growth_ai_operator_action", {
    p_mission: m.id,
    p_revision: m.revision,
    p_action: action,
    p_body: body,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as Mission;
}
export const operationError = (e: unknown) => {
  const message =
    typeof e === "object" && e && "message" in e
      ? String(e.message)
      : String(e);
  if (message.includes("ai_revision_conflict"))
    return "Esta missão foi atualizada. Atualize e confira a revisão antes de continuar.";
  if (message.includes("ai_access_denied"))
    return "Esta ação depende do Operator Owner ou administrador.";
  if (message.includes("ai_task_unavailable"))
    return "A tarefa foi concluída, cancelada ou está indisponível.";
  if (message.includes("ai_invalid_transition"))
    return "Esta ação não está disponível no estado atual da missão.";
  return "Não foi possível acessar a Operação IA. Confira a conexão e a disponibilidade da base.";
};

export async function recentMissionDeliveries(): Promise<MissionEvent[]> {
  const { data, error } = await supabase
    .from("growth_ai_mission_events")
    .select("*")
    .eq("kind", "checkpoint")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return ((data || []) as MissionEvent[]).filter((event) =>
    Boolean(event.body.evidence || event.body.delivery_ref),
  );
}

/** Do not repeat checkpoint evidence when its canonical Páginas IA record is already visible. */
export function visibleMissionDeliveries(
  events: MissionEvent[],
  legacyKeys: string[],
  limit = 100,
) {
  const known = new Set(legacyKeys);
  return events
    .filter(
      (e) =>
        typeof e.body.delivery_ref !== "string" ||
        !known.has(e.body.delivery_ref),
    )
    .slice(0, limit);
}
