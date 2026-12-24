import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bot,
  ChevronRight,
  Clipboard,
  Plus,
  RefreshCw,
  Search,
  Table2,
  LayoutGrid,
  X,
} from "lucide-react";
import {
  AGENTS,
  EXECUTORS,
  STAGES,
  STATUS,
  createMission,
  formatDate,
  listMissions,
  missionBrief,
  missionEvents,
  needsOperator,
  operatorAction,
  operationError,
  type Agent,
  type Executor,
  type Mission,
  type MissionDraft,
  type MissionEvent,
  type OperationSection,
  type OperatorAction,
} from "./aiOperationsService";
import type { WorkItem } from "../../../components/growth-learning/development/workModel";
import { CHIP_COLORS } from "../components/database/viewEngine";
import type { NotionColor } from "../types/notion";
import type { AiPage } from "./aiPagesData";
import { MissionDeliveries } from "./MissionDeliveries";

interface Props {
  section: OperationSection;
  tasks: WorkItem[];
  focusTaskId?: string | null;
  focusMissionId?: string | null;
  failedSources?: string[];
  onClearTask?: () => void;
  pages: AiPage[] | null;
  canEdit: boolean;
  viewerId: string | null;
  isAdmin: boolean;
  onSection: (section: OperationSection) => void;
  onOpenTask: (id: string) => void;
  onOpenDelivery: (key: string) => void;
  onDeliveries: () => void;
}
const button =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--notion-border)] bg-[var(--notion-card)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--notion-hover)] disabled:opacity-40";
const primary =
  "inline-flex items-center gap-1.5 rounded-md bg-cyan-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-800 disabled:opacity-40";
const panel =
  "rounded-lg border border-[var(--notion-border)] bg-[var(--notion-card)]";
const link = "text-left text-xs font-semibold text-cyan-700 hover:underline";
const input =
  "w-full rounded-md border border-[var(--notion-border)] bg-[var(--notion-bg)] p-2 text-sm";
const statusColors: Record<Mission["status"], NotionColor> = {
  queued: "gray",
  active: "blue",
  decision: "yellow",
  review: "orange",
  paused: "gray",
  completed: "green",
};
function StatusChip({ m }: { m: Mission }) {
  return (
    <span
      className={
        "whitespace-nowrap rounded px-2 py-1 text-xs font-semibold " +
        CHIP_COLORS[statusColors[m.status]]
      }
    >
      {STATUS[m.status]}
    </span>
  );
}
function Label({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <label className="grid gap-1 text-xs font-medium text-[var(--notion-text-muted)]">
      {title}
      {children}
    </label>
  );
}
function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={
          "max-h-[90vh] w-full max-w-xl overflow-auto shadow-xl " + panel
        }
      >
        <div className="flex items-center justify-between border-b border-[var(--notion-border)] px-5 py-4">
          <h2 className="text-lg font-bold">{title}</h2>
          <button
            autoFocus
            className={button}
            aria-label="Fechar"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
        <div className="space-y-4 p-5">{children}</div>
      </div>
    </div>
  );
}
const text = (value: unknown) => (typeof value === "string" ? value : "");
const eventFields = [
  "skill",
  "skill_version",
  "session_id",
  "model",
  "decision",
  "comment",
  "sources",
  "evidence",
  "delivery_ref",
  "next_action",
];
function eventValue(value: unknown) {
  return typeof value === "string"
    ? value
    : Array.isArray(value)
      ? value
          .map((v) => (typeof v === "string" ? v : JSON.stringify(v)))
          .join("\n")
      : value == null
        ? ""
        : JSON.stringify(value);
}
type DialogKind = "new" | "decide" | "handoff" | "redirect";
export function AiOperations(props: Props) {
  const {
    section,
    tasks,
    canEdit,
    viewerId,
    isAdmin,
    onOpenTask,
    onOpenDelivery,
    onDeliveries,
  } = props;
  const [missions, setMissions] = useState<Mission[] | null>(null);
  const [events, setEvents] = useState<MissionEvent[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<Agent | null>(null);
  const [filter, setFilter] = useState<
    "all" | "pending" | "active" | "completed"
  >("all");
  const [front, setFront] = useState("");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"table" | "board">("table");
  const [activeStage, setActiveStage] = useState<Mission["stage"] | null>(null);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [dialogMission, setDialogMission] = useState<Mission | null>(null);
  const [draft, setDraft] = useState<MissionDraft>({
    task_id: "",
    title: "",
    objective: "",
    agent: "adm",
    executor: "codex",
  });
  const [response, setResponse] = useState("");
  const [comment, setComment] = useState("");
  const [executor, setExecutor] = useState<Executor>("codex");
  const [receipt, setReceipt] = useState("");
  const [brief, setBrief] = useState("");

  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const availableTasks = tasks.filter(
    (t) => !t.parent_task_id && !["concluida", "cancelada"].includes(t.status),
  );
  const load = useCallback(async () => {
    setError("");
    try {
      const next = await listMissions();
      setMissions((prev) =>
        prev &&
        prev.length === next.length &&
        prev.every(
          (m, i) => m.id === next[i].id && m.revision === next[i].revision,
        )
          ? prev
          : next,
      );
    } catch (e) {
      setError(operationError(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (dialog) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [dialog, load]);
  useEffect(() => {
    setSelected(null);
    setSelectedAgent(null);
    setActiveStage(null);
  }, [section]);
  useEffect(() => {
    if (!selected) {
      setEvents(null);
      return;
    }
    let live = true;
    setEvents(null);
    missionEvents(selected)
      .then((e) => {
        if (live) setEvents(e);
      })
      .catch((e) => {
        if (live) setError(operationError(e));
      });
    return () => {
      live = false;
    };
  }, [selected, missions]);
  useEffect(() => {
    if (props.focusMissionId) {
      setSelected(props.focusMissionId);
      setSelectedAgent(null);
      setActiveStage(null);
    }
  }, [props.focusMissionId]);
  const update = (m: Mission) =>
    setMissions((previous) => [
      m,
      ...(previous || []).filter((x) => x.id !== m.id),
    ]);
  const getTask = (m: Mission) => taskById.get(m.task_id);
  const frontOf = (m: Mission) => getTask(m)?.front_key || "";
  const frontName = (m: Mission) =>
    getTask(m)?.area || frontOf(m) || "Frente indisponível";
  const selectedMission = missions?.find((m) => m.id === selected);
  const dialogTarget = dialogMission;
  const canControl = (m: Mission) =>
    canEdit && (m.operator_id === viewerId || isAdmin);
  const waiting = (missions || []).filter(
    (m) => needsOperator(m) && canControl(m),
  );
  const list = (missions || []).filter(
    (m) =>
      (!props.focusTaskId || m.task_id === props.focusTaskId) &&
      (filter === "all" ||
        (filter === "pending" && needsOperator(m) && canControl(m)) ||
        (filter === "active" && !["completed", "paused"].includes(m.status)) ||
        (filter === "completed" && m.status === "completed")) &&
      (!front || frontOf(m) === front) &&
      [
        m.title,
        m.objective,
        getTask(m)?.title,
        AGENTS[m.agent].name,
        EXECUTORS[m.executor],
      ]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
  );
  const fronts = Array.from(
    new Map(
      (missions || [])
        .filter((m) => frontOf(m))
        .map((m) => [frontOf(m), frontName(m)]),
    ).entries(),
  );
  const open = (m: Mission) => {
    setSelected(m.id);
    setSelectedAgent(null);
    setActiveStage(null);
  };
  const openDialog = (mode: DialogKind, m?: Mission) => {
    setError("");
    setReceipt("");
    setBrief("");
    setComment("");
    setDialog(mode);
    setDialogMission(m || null);
    setResponse(m?.status === "review" ? "accept" : m?.options[0] || "");
    setExecutor(m?.executor || "codex");
    if (mode === "new")
      setDraft({
        task_id: props.focusTaskId || "",
        title: "",
        objective: "",
        agent: "adm",
        executor: "codex",
      });
  };
  const close = () => {
    if (!busy) {
      setDialog(null);
      setDialogMission(null);
      setBrief("");
    }
  };
  async function act(
    m: Mission,
    action: OperatorAction,
    body: Record<string, unknown>,
  ) {
    setBusy(true);
    setError("");
    try {
      const updated = await operatorAction(m, action, body);
      update(updated);
      setDialog(null);
      setReceipt("Registro atualizado.");
      return updated;
    } catch (e) {
      setError(operationError(e));
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function makeMission(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const m = await createMission(draft);
      update(m);
      setDialog(null);
      open(m);
      setReceipt("Missão criada e vinculada à tarefa.");
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
    }
  }
  const openDecision = (m: Mission) => openDialog("decide", m);
  const errorBox = error && (
    <div
      role="alert"
      className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
    >
      {error}{" "}
      <button className="font-semibold underline" onClick={() => void load()}>
        Atualizar
      </button>
    </div>
  );
  function List({ items }: { items: Mission[] }) {
    if (!items.length)
      return (
        <div
          className={
            panel + " p-8 text-center text-sm text-[var(--notion-text-muted)]"
          }
        >
          Nenhuma missão neste recorte.
        </div>
      );
    if (view === "board") {
      const groups = [
        { label: "Aguardam você", match: needsOperator },
        { label: "Em andamento", match: (m: Mission) => m.status === "active" },
        {
          label: "Aguardando executor",
          match: (m: Mission) => ["queued", "paused"].includes(m.status),
        },
        {
          label: "Concluídas",
          match: (m: Mission) => m.status === "completed",
        },
      ];
      return (
        <div className="grid min-w-[720px] grid-cols-4 gap-3 overflow-x-auto">
          {groups.map((g) => (
            <div
              className="min-h-48 rounded-lg bg-[var(--notion-hover)] p-2"
              key={g.label}
            >
              <h3 className="mb-3 px-1 text-xs font-semibold">
                {g.label} · {items.filter(g.match).length}
              </h3>
              {items.filter(g.match).map((m) => (
                <button
                  key={m.id}
                  onClick={() => open(m)}
                  className={
                    panel +
                    " mb-2 block w-full space-y-2 p-3 text-left hover:border-cyan-400"
                  }
                >
                  <b className="text-sm">{m.title}</b>
                  <div>
                    <StatusChip m={m} />
                  </div>
                  <div className="text-xs text-[var(--notion-text-muted)]">
                    {AGENTS[m.agent].name} · {EXECUTORS[m.executor]}
                  </div>
                </button>
              ))}
            </div>
          ))}
        </div>
      );
    }
    return (
      <div className={panel + " overflow-x-auto"}>
        <table className="w-full text-left text-xs">
          <thead className="bg-[var(--notion-hover)] text-[var(--notion-text-muted)]">
            <tr>
              {[
                "Missão",
                "Frente",
                "Agente / executor",
                "Etapa",
                "Estado",
                "Último marco",
              ].map((x) => (
                <th
                  key={x}
                  className="whitespace-nowrap px-3 py-3 font-semibold"
                >
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((m) => (
              <tr
                key={m.id}
                className="border-t border-[var(--notion-border)] hover:bg-[var(--notion-hover)]"
              >
                <td className="min-w-[180px] px-3 py-3">
                  <button
                    className="text-left font-semibold hover:underline"
                    onClick={() => open(m)}
                  >
                    {m.title}
                  </button>
                  <div className="mt-1 text-[var(--notion-text-muted)]">
                    {getTask(m)?.title || "Tarefa indisponível"}
                  </div>
                </td>
                <td className="px-3 py-3">{frontName(m)}</td>
                <td className="px-3 py-3">
                  {AGENTS[m.agent].name}
                  <div className="text-[var(--notion-text-muted)]">
                    {EXECUTORS[m.executor]}
                  </div>
                </td>
                <td className="px-3 py-3">{STAGES[m.stage].label}</td>
                <td className="px-3 py-3">
                  <StatusChip m={m} />
                </td>
                <td className="whitespace-nowrap px-3 py-3">
                  {formatDate(m.updated_at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  const header = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">
          {section === "agentes"
            ? "Agentes"
            : section === "missoes"
              ? "Missões"
              : "Operação IA"}
        </h1>
        <p className="mt-1 text-sm text-[var(--notion-text-muted)]">
          {section === "agentes"
            ? "Papéis de trabalho, competências e missões registradas."
            : "Acompanhe missões, decisões e contribuições dos agentes no espaço de trabalho."}
        </p>
      </div>
      <div className="flex gap-2">
        <button
          className={button}
          onClick={() => void load()}
          aria-label="Atualizar missões"
        >
          <RefreshCw size={14} />
        </button>
        {canEdit && section !== "agentes" && (
          <button className={primary} onClick={() => openDialog("new")}>
            <Plus size={14} />
            Nova missão
          </button>
        )}
      </div>
    </div>
  );
  const tools = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["all", "Todas"],
            ["pending", "Aguardam você"],
            ["active", "Em andamento"],
            ["completed", "Concluídas"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            className={filter === id ? primary : button}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Frente"
          className={button}
          value={front}
          onChange={(e) => setFront(e.target.value)}
        >
          <option value="">Todas as frentes</option>
          {fronts.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <label className={button}>
          <Search size={13} />
          <input
            className="w-32 bg-transparent outline-none"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar missões"
          />
        </label>
        <button
          className={button}
          onClick={() => setView((v) => (v === "table" ? "board" : "table"))}
        >
          {view === "table" ? (
            <>
              <LayoutGrid size={13} />
              Quadro
            </>
          ) : (
            <>
              <Table2 size={13} />
              Tabela
            </>
          )}
        </button>
      </div>
    </div>
  );
  const overview = (
    <>
      <div className="flex items-center justify-between gap-3 rounded-lg border border-cyan-100 bg-cyan-50 p-4 text-cyan-900">
        <div>
          <b>O que precisa da sua atenção?</b>
          <p className="mt-1 text-xs">
            {waiting.length} {waiting.length === 1 ? "pendência" : "pendências"}{" "}
            para revisão ou decisão.
          </p>
        </div>
        <button
          className={button}
          onClick={() => {
            props.onSection("missoes");
            setFilter("pending");
          }}
        >
          Ver pendências
        </button>
      </div>
      <section>
        <h2 className="mb-3 text-sm font-semibold">Aguardam você</h2>
        <div className={panel + " divide-y divide-[var(--notion-border)]"}>
          {waiting.length === 0 ? (
            <p className="p-4 text-sm text-[var(--notion-text-muted)]">
              Nenhuma decisão ou revisão pendente.
            </p>
          ) : (
            waiting.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 p-4"
              >
                <div>
                  <button
                    className="text-left text-sm font-semibold hover:underline"
                    onClick={() => open(m)}
                  >
                    {m.question ||
                      (m.status === "review"
                        ? "Revisar critérios de aceite"
                        : m.title)}
                  </button>
                  <p className="mt-1 text-xs text-[var(--notion-text-muted)]">
                    {m.title} · {EXECUTORS[m.executor]} ·{" "}
                    {formatDate(m.updated_at)}
                  </p>
                </div>
                <button
                  className={button}
                  onClick={() => openDecision(m)}
                  disabled={!canControl(m)}
                >
                  {m.status === "decision" ? "Responder" : "Revisar entrega"}
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </>
  );
  function Detail({ m }: { m: Mission }) {
    const stage = activeStage || m.stage;
    const current =
      events?.filter((e) => e.stage === stage && e.kind === "checkpoint") || [];
    const canAct = canControl(m);
    return (
      <>
        <button className={link} onClick={() => setSelected(null)}>
          ← Voltar às missões
        </button>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">{m.title}</h1>
            <p className="mt-2 text-xs text-[var(--notion-text-muted)]">
              {frontName(m)} · {EXECUTORS[m.executor]} ·{" "}
              {formatDate(m.updated_at)} &nbsp;
              <StatusChip m={m} />
            </p>
          </div>
          <button
            className={primary}
            disabled={!canAct || !["queued", "active"].includes(m.status)}
            onClick={() => openDialog("handoff", m)}
          >
            <Clipboard size={14} />
            Trabalhar com IA
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2 lg:grid-cols-6">
          {Object.entries(STAGES).map(([id, s]) => (
            <button
              key={id}
              onClick={() => setActiveStage(id as Mission["stage"])}
              className={
                panel +
                " p-2 text-left text-xs " +
                (id === stage ? "ring-2 ring-cyan-500" : "") +
                (id === m.stage ? " bg-amber-50" : "")
              }
            >
              <b className="block">
                {id === m.stage ? "● " : ""}
                {s.label}
              </b>
              <span className="text-[var(--notion-text-muted)]">{s.skill}</span>
            </button>
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_245px]">
          <div className="space-y-4">
            <section className={panel + " p-4"}>
              <h3 className="mb-2 font-semibold">Objetivo da missão</h3>
              <p className="whitespace-pre-wrap text-sm">{m.objective}</p>
              <button
                className={link + " mt-3"}
                onClick={() => onOpenTask(m.task_id)}
              >
                ↗ {getTask(m)?.title || "Tarefa vinculada"}
              </button>
            </section>
            <section className={panel + " space-y-3 p-4"}>
              <h3 className="font-semibold">{STAGES[stage].label}</h3>
              {stage === "decide" && m.question && (
                <>
                  <h4 className="text-sm font-semibold">{m.question}</h4>
                  <p className="rounded-md bg-cyan-50 p-3 text-sm text-cyan-900">
                    {m.recommendation}
                  </p>
                </>
              )}
              {current.length ? (
                current.map((e) => (
                  <div
                    key={e.id}
                    className="border-t border-[var(--notion-border)] pt-3"
                  >
                    <p className="whitespace-pre-wrap text-sm">
                      {text(e.body.summary)}
                    </p>
                    {e.body.evidence != null && (
                      <p className="mt-1 whitespace-pre-wrap text-xs">
                        {eventValue(e.body.evidence)}
                      </p>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-sm text-[var(--notion-text-muted)]">
                  Nenhum checkpoint desta etapa registrado.
                </p>
              )}
              {needsOperator(m) && stage === m.stage && (
                <button
                  className={primary}
                  onClick={() => openDecision(m)}
                  disabled={!canAct}
                >
                  {m.status === "decision"
                    ? "Responder decisão"
                    : "Revisar verificação"}
                </button>
              )}
            </section>
            <section className={panel + " p-4"}>
              <h3 className="mb-3 font-semibold">Entregas e evidências</h3>
              {events
                ?.filter(
                  (e) =>
                    e.kind === "checkpoint" &&
                    (e.body.evidence || e.body.delivery_ref),
                )
                .map((e) => (
                  <div
                    className="border-t border-[var(--notion-border)] py-3 text-sm"
                    key={e.id}
                  >
                    <p className="whitespace-pre-wrap">
                      {text(e.body.summary)}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-xs text-[var(--notion-text-muted)]">
                      {eventValue(e.body.evidence)}
                    </p>
                    {typeof e.body.delivery_ref === "string" &&
                      props.pages?.some(
                        (p) => p.key === e.body.delivery_ref,
                      ) && (
                        <button
                          className={link}
                          onClick={() =>
                            onOpenDelivery(text(e.body.delivery_ref))
                          }
                        >
                          Abrir entrega IA ↗
                        </button>
                      )}
                  </div>
                ))}
              {!events?.some(
                (e) =>
                  e.kind === "checkpoint" &&
                  (e.body.evidence || e.body.delivery_ref),
              ) && (
                <p className="text-sm text-[var(--notion-text-muted)]">
                  Nenhuma evidência registrada.
                </p>
              )}
              <button className={link + " mt-3"} onClick={onDeliveries}>
                Ver Entregas IA
              </button>
            </section>
            <section className={panel + " p-4"}>
              <h3 className="mb-2 font-semibold">Histórico da missão</h3>
              {events === null ? (
                <p className="text-sm">Carregando histórico…</p>
              ) : (
                events.map((e) => (
                  <article
                    key={e.id}
                    className="border-t border-[var(--notion-border)] py-3"
                  >
                    <div className="text-xs text-[var(--notion-text-muted)]">
                      {formatDate(e.created_at)} · revisão {e.revision} ·{" "}
                      {e.executor
                        ? EXECUTORS[e.executor]
                        : e.actor_id === m.operator_id
                          ? "Operator Owner"
                          : "Operador autorizado"}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm">
                      {text(e.body.summary)}
                    </p>
                    {eventFields
                      .filter((k) => e.body[k] != null && eventValue(e.body[k]))
                      .map((k) => (
                        <div
                          className="mt-1 whitespace-pre-wrap break-words text-xs"
                          key={k}
                        >
                          <b>
                            {
                              (
                                {
                                  skill: "Skill",
                                  skill_version: "Versão",
                                  session_id: "Sessão",
                                  model: "Modelo",
                                  decision: "Decisão",
                                  comment: "Observação",
                                  sources: "Fontes",
                                  evidence: "Evidência",
                                  delivery_ref: "Entrega IA",
                                  next_action: "Próximo passo",
                                } as Record<string, string>
                              )[k]
                            }
                            :
                          </b>{" "}
                          {eventValue(e.body[k])}
                        </div>
                      ))}
                  </article>
                ))
              )}
            </section>
          </div>
          <div className="space-y-4">
            <section className={panel + " p-4"}>
              <h3 className="mb-3 font-semibold">Propriedades</h3>
              <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-3 text-xs">
                {[
                  ["Agente", AGENTS[m.agent].name],
                  ["Executor", EXECUTORS[m.executor]],
                  [
                    "Operator Owner",
                    m.operator_id === viewerId ? "Você" : "Outro operador",
                  ],
                  ["Etapa", STAGES[m.stage].label],
                  ["Revisão", String(m.revision)],
                  ["Sincronização", formatDate(m.updated_at)],
                ].map(([l, v]) => (
                  <React.Fragment key={l}>
                    <dt className="text-[var(--notion-text-muted)]">{l}</dt>
                    <dd className="break-all">{v}</dd>
                  </React.Fragment>
                ))}
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                {canAct && m.status !== "completed" && (
                  <button
                    className={button}
                    disabled={busy}
                    onClick={() => openDialog("redirect", m)}
                  >
                    Redirecionar
                  </button>
                )}
                {canAct &&
                  ["queued", "active", "paused"].includes(m.status) && (
                    <button
                      className={button}
                      disabled={busy}
                      onClick={() =>
                        void act(
                          m,
                          m.status === "paused" ? "resume" : "pause",
                          {},
                        )
                      }
                    >
                      {m.status === "paused" ? "Retomar" : "Pausar"}
                    </button>
                  )}
              </div>
            </section>
            <section className={panel + " p-4"}>
              <h3 className="mb-3 font-semibold">Fontes e referências</h3>
              {events
                ?.flatMap((e) =>
                  Array.isArray(e.body.sources)
                    ? e.body.sources.filter(
                        (s): s is string => typeof s === "string",
                      )
                    : [],
                )
                .filter((s, i, a) => a.indexOf(s) === i)
                .map((s) => (
                  <p key={s} className="mb-2 break-words text-xs">
                    {s}
                  </p>
                ))}
              <button className={link} onClick={() => onOpenTask(m.task_id)}>
                Abrir tarefa vinculada ↗
              </button>
            </section>
          </div>
        </div>
      </>
    );
  }
  const agentList = (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {(Object.entries(AGENTS) as [Agent, (typeof AGENTS)[Agent]][]).map(
        ([id, a]) => (
          <button
            key={id}
            onClick={() => setSelectedAgent(id)}
            className={panel + " space-y-3 p-4 text-left hover:border-cyan-400"}
          >
            <Bot size={25} className="text-cyan-700" />
            <div>
              <h3 className="font-semibold">{a.name}</h3>
              <p className="text-xs text-[var(--notion-text-muted)]">
                {a.role}
              </p>
            </div>
            <div className="text-xs">
              {missions?.filter((m) => m.agent === id).length || 0} missões ·{" "}
              {a.skills.length} skills
            </div>
          </button>
        ),
      )}
    </div>
  );
  return (
    <div className="h-full overflow-auto px-6 py-7">
      <div className="mx-auto max-w-[1500px] space-y-5">
        {errorBox}
        {receipt && (
          <p role="status" className="text-xs text-emerald-700">
            {receipt}
          </p>
        )}
        {selectedMission ? (
          <Detail m={selectedMission} />
        ) : selectedAgent ? (
          <>
            <button className={link} onClick={() => setSelectedAgent(null)}>
              ← Voltar aos agentes
            </button>
            <h1 className="text-3xl font-bold">{AGENTS[selectedAgent].name}</h1>
            <p className="text-sm">{AGENTS[selectedAgent].role}</p>
            <div className={panel + " p-4"}>
              <h3 className="mb-3 font-semibold">Competências</h3>
              <div className="flex flex-wrap gap-2">
                {AGENTS[selectedAgent].skills.map((s) => (
                  <span
                    key={s}
                    className="rounded bg-cyan-50 px-2 py-1 text-xs text-cyan-800"
                  >
                    {s}
                  </span>
                ))}
              </div>
            </div>
            <h2 className="font-semibold">Missões</h2>
            <List
              items={(missions || []).filter((m) => m.agent === selectedAgent)}
            />
          </>
        ) : (
          <>
            {header}
            {props.focusTaskId && (
              <div
                className={
                  panel + " flex items-center justify-between p-3 text-xs"
                }
              >
                <span>
                  Tarefa:{" "}
                  {taskById.get(props.focusTaskId)?.title || props.focusTaskId}
                </span>
                <button className={button} onClick={props.onClearTask}>
                  Todas as tarefas
                </button>
              </div>
            )}
            {missions === null ? (
              <p className="text-sm text-[var(--notion-text-muted)]">
                {error
                  ? "Base de missões indisponível."
                  : "Carregando missões…"}
              </p>
            ) : section === "agentes" ? (
              agentList
            ) : (
              <>
                {section === "operacao" && overview}
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold">Missões</h2>
                  <span className="text-xs text-[var(--notion-text-muted)]">
                    {missions.length} missões
                  </span>
                </div>
                {tools}
                <List items={list} />
                {section === "operacao" && (
                  <section>
                    <div className="mb-3 flex justify-between">
                      <h2 className="font-semibold">Entregas recentes</h2>
                      <button className={link} onClick={onDeliveries}>
                        Ver Entregas IA{" "}
                        <ChevronRight size={12} className="inline" />
                      </button>
                    </div>
                    {props.failedSources?.length ? (
                      <div
                        role="alert"
                        className="mb-3 rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
                      >
                        Fontes de entregas existentes indisponíveis:{" "}
                        {props.failedSources.join(", ")}.
                      </div>
                    ) : null}
                    <MissionDeliveries
                      legacyKeys={(props.pages || []).map((p) => p.key)}
                      compact
                      onOpenMission={(id) => {
                        const found = missions?.find((m) => m.id === id);
                        if (found) open(found);
                        else void load();
                      }}
                    />
                    {props.pages === null ? (
                      <p className="text-sm">Carregando entregas…</p>
                    ) : props.pages.length === 0 ? (
                      <p className="text-sm text-[var(--notion-text-muted)]">
                        Nenhuma entrega disponível nesta leitura.
                      </p>
                    ) : (
                      <div className="grid gap-3 md:grid-cols-3">
                        {props.pages.slice(0, 3).map((p) => (
                          <button
                            key={p.key}
                            className={
                              panel +
                              " space-y-2 p-4 text-left hover:border-cyan-400"
                            }
                            onClick={() => onOpenDelivery(p.key)}
                          >
                            <b className="text-sm">{p.title}</b>
                            <p className="line-clamp-2 text-xs text-[var(--notion-text-muted)]">
                              {p.signal}
                            </p>
                            <p className="text-xs">
                              {p.agent} · {formatDate(p.createdAt)}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </>
        )}
        {dialog && (
          <Dialog
            title={
              dialog === "new"
                ? "Nova missão IA"
                : dialog === "decide"
                  ? "Registrar decisão"
                  : dialog === "handoff"
                    ? "Trabalhar com IA"
                    : "Redirecionar missão"
            }
            onClose={close}
          >
            {errorBox}
            {dialog === "new" ? (
              <form className="space-y-3" onSubmit={makeMission}>
                <Label title="Tarefa de origem">
                  <select
                    className={input}
                    required
                    value={draft.task_id}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, task_id: e.target.value }))
                    }
                  >
                    <option value="">Selecione uma tarefa aberta</option>
                    {availableTasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </Label>
                <Label title="Título">
                  <input
                    className={input}
                    required
                    minLength={5}
                    maxLength={180}
                    value={draft.title}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, title: e.target.value }))
                    }
                  />
                </Label>
                <Label title="Objetivo">
                  <textarea
                    className={input}
                    required
                    minLength={3}
                    maxLength={10000}
                    rows={3}
                    value={draft.objective}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, objective: e.target.value }))
                    }
                  />
                </Label>
                <Label title="Agente">
                  <select
                    className={input}
                    value={draft.agent}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        agent: e.target.value as Agent,
                      }))
                    }
                  >
                    {Object.entries(AGENTS).map(([id, a]) => (
                      <option key={id} value={id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </Label>
                <Label title="Executor">
                  <select
                    className={input}
                    value={draft.executor}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        executor: e.target.value as Executor,
                      }))
                    }
                  >
                    {Object.entries(EXECUTORS).map(([id, n]) => (
                      <option key={id} value={id}>
                        {n}
                      </option>
                    ))}
                  </select>
                </Label>
                <div className="flex justify-end">
                  <button className={primary} disabled={busy}>
                    Criar missão
                  </button>
                </div>
              </form>
            ) : (
              dialogTarget && (
                <>
                  <p className="text-xs text-[var(--notion-text-muted)]">
                    {dialogTarget.title} · revisão {dialogTarget.revision}
                  </p>
                  {dialog === "decide" ? (
                    <>
                      <h3 className="font-semibold">
                        {dialogTarget.question ||
                          "Qual é a decisão sobre a verificação?"}
                      </h3>
                      {dialogTarget.recommendation && (
                        <p className="rounded bg-cyan-50 p-3 text-sm text-cyan-900">
                          {dialogTarget.recommendation}
                        </p>
                      )}
                      {dialogTarget.status === "review" ? (
                        <Label title="Veredito">
                          <select
                            value={response}
                            className={input}
                            onChange={(e) => setResponse(e.target.value)}
                          >
                            <option value="accept">
                              Aceitar evidências da entrega
                            </option>
                            <option value="revise">Pedir correção</option>
                            <option value="pending">
                              Manter pendente e obter evidência
                            </option>
                          </select>
                        </Label>
                      ) : (
                        <>
                          {dialogTarget.options.map((opt) => (
                            <button
                              className={response === opt ? primary : button}
                              onClick={() => setResponse(opt)}
                              key={opt}
                            >
                              {opt}
                            </button>
                          ))}
                          <Label title="Decisão">
                            <textarea
                              className={input}
                              value={response}
                              onChange={(e) => setResponse(e.target.value)}
                            />
                          </Label>
                        </>
                      )}
                      <Label title="Observação">
                        <textarea
                          className={input}
                          value={comment}
                          onChange={(e) => setComment(e.target.value)}
                        />
                      </Label>
                      <button
                        className={primary}
                        disabled={busy || !response.trim()}
                        onClick={() =>
                          void act(dialogTarget, "decision", {
                            decision: response,
                            comment,
                          })
                        }
                      >
                        Registrar decisão
                      </button>
                    </>
                  ) : dialog === "redirect" ? (
                    <>
                      <Label title="Direcionamento">
                        <textarea
                          className={input}
                          value={comment}
                          onChange={(e) => setComment(e.target.value)}
                        />
                      </Label>
                      <button
                        className={primary}
                        disabled={busy || !comment.trim()}
                        onClick={() =>
                          void act(dialogTarget, "redirect", {
                            summary: comment,
                          })
                        }
                      >
                        Registrar
                      </button>
                    </>
                  ) : (
                    <>
                      <Label title="Executor">
                        <select
                          className={input}
                          value={executor}
                          disabled={!!brief}
                          onChange={(e) =>
                            setExecutor(e.target.value as Executor)
                          }
                        >
                          {Object.entries(EXECUTORS).map(([id, n]) => (
                            <option key={id} value={id}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </Label>
                      <p className="text-xs">
                        Escolha o executor, copie o briefing e cole em um novo chat
                        do Claude Code ou Codex. A sessão será vinculada pelo
                        primeiro checkpoint.
                      </p>
                      <textarea
                        className={input + " font-mono text-xs"}
                        rows={10}
                        readOnly
                        value={
                          brief ||
                          missionBrief(
                            dialogTarget,
                            getTask(dialogTarget)?.title ||
                              dialogTarget.task_id,
                            executor,
                          )
                        }
                      />
                      {brief && receipt && (
                        <p role="status" className="text-xs text-emerald-700">
                          {receipt}
                        </p>
                      )}
                      {brief ? (
                        <button
                          className={primary}
                          onClick={() => {
                            void navigator.clipboard
                              .writeText(brief)
                              .then(() => setReceipt("Briefing copiado."))
                              .catch(() =>
                                setReceipt(
                                  "Selecione e copie o briefing manualmente.",
                                ),
                              );
                          }}
                        >
                          Copiar briefing
                        </button>
                      ) : (
                        <button
                          className={primary}
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setError("");
                            try {
                              const m = await operatorAction(
                                dialogTarget,
                                "handoff",
                                { executor },
                              );
                              update(m);
                              const prompt = missionBrief(
                                m,
                                getTask(m)?.title || m.task_id,
                                executor,
                              );
                              setBrief(prompt);
                              try {
                                await navigator.clipboard.writeText(prompt);
                                setReceipt("Briefing copiado. Cole no chat do executor selecionado.");
                              } catch {
                                setReceipt("Briefing preparado. Use Copiar briefing ou selecione o texto.");
                              }
                            } catch (e) {
                              setError(operationError(e));
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          Copiar briefing e registrar retomada
                        </button>
                      )}
                    </>
                  )}
                </>
              )
            )}
          </Dialog>
        )}
      </div>
    </div>
  );
}
