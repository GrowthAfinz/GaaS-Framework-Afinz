import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import {
  EXECUTORS,
  formatDate,
  listMissions,
  operationError,
  recentMissionDeliveries,
  visibleMissionDeliveries,
  type MissionEvent,
  type Mission,
} from "./aiOperationsService";
interface Props {
  legacyKeys: string[];
  onOpenMission: (id: string) => void;
  compact?: boolean;
}
/** Projection of existing checkpoint evidence. Legacy linked pages take precedence in the same library. */
export function MissionDeliveries({
  legacyKeys,
  onOpenMission,
  compact = false,
}: Props) {
  const [events, setEvents] = useState<MissionEvent[] | null>(null);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const [next, work] = await Promise.all([
        recentMissionDeliveries(),
        listMissions(),
      ]);
      setEvents(next);
      setMissions(work);
      setError("");
    } catch (e) {
      setError(operationError(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const items = visibleMissionDeliveries(
    events || [],
    legacyKeys,
    compact ? 3 : 100,
  );
  const title = (id: string) =>
    missions.find((m) => m.id === id)?.title || "Missão";
  return (
    <section
      className="space-y-2"
      aria-label="Entregas registradas nas missões"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Evidências das missões</h3>
        <button
          className="text-xs font-semibold text-cyan-700 hover:underline"
          onClick={() => void load()}
        >
          Atualizar
        </button>
      </div>
      {error ? (
        <div
          role="alert"
          className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
        >
          {error}
        </div>
      ) : events === null ? (
        <p className="text-xs text-[var(--notion-text-muted)]">
          Carregando evidências…
        </p>
      ) : items.length === 0 ? (
        <p className="text-xs text-[var(--notion-text-muted)]">
          Nenhuma evidência de missão nesta leitura.
        </p>
      ) : (
        <div className="grid gap-2 md:grid-cols-3">
          {items.map((e) => (
            <button
              key={e.id}
              className="rounded-lg border border-[var(--notion-border)] bg-[var(--notion-card)] p-3 text-left hover:border-cyan-400"
              onClick={() => onOpenMission(e.mission_id)}
            >
              <span className="block text-xs font-semibold text-cyan-700">
                {typeof e.body.skill === "string" ? e.body.skill : "Checkpoint"}
              </span>
              <b className="mt-2 block text-sm">{title(e.mission_id)}</b>
              <p className="mt-1 line-clamp-2 break-words text-xs">
                {typeof e.body.summary === "string"
                  ? e.body.summary
                  : "Evidência registrada"}
              </p>
              <span className="mt-2 flex items-center justify-between text-xs text-[var(--notion-text-muted)]">
                <span>
                  {e.executor ? EXECUTORS[e.executor] : "Executor registrado"} ·{" "}
                  {formatDate(e.created_at)}
                </span>
                <ArrowUpRight size={14} />
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
