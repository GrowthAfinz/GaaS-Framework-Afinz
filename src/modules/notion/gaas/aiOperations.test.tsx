import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
vi.mock("../../../services/supabaseClient", () => ({ supabase: {}, supabaseUrl: "https://jkndlhodwjrtwzodushp.supabase.co" }));
import { AiOperations } from "./AiOperations";
import {
  isOperationSection,
  missionBrief,
  needsOperator,
  visibleMissionDeliveries,
  type Mission,
} from "./aiOperationsService";

const m: Mission = {
  id: "mission-test",
  task_id: "task-test",
  title: "Test mission",
  objective: "Verify",
  agent: "crm",
  executor: "codex",
  operator_id: "owner",
  stage: "decide",
  status: "decision",
  question: "Question?",
  recommendation: "A",
  options: ["A"],
  revision: 2,
  created_at: "2026-12-24T00:00:00Z",
  updated_at: "2026-12-24T00:00:00Z",
};
describe("Operação IA", () => {
  it("keeps existing delivery routes distinct and emits explicit mission revision and executor in the handoff", () => {
    expect(isOperationSection("missoes")).toBe(true);
    expect(isOperationSection("todas")).toBe(false);
    expect(needsOperator(m)).toBe(true);
    expect(needsOperator({ ...m, status: "active" })).toBe(false);
    const text = missionBrief(m, "Task", "claude");
    expect(text).toContain("mission-test | revisão 2");
    expect(text).toContain("Claude Code");
    expect(text).toContain("gaas-grilling");
    expect(text).toContain("read --project jkndlhodwjrtwzodushp --mission mission-test");
    expect(text).toContain("gaas-pool-visa-operacao");
    expect(text).toContain("uma pergunta por vez");
    expect(missionBrief(m, "Task", "codex")).toBe(
      text.replace("Executor selecionado: Claude Code", "Executor selecionado: Codex"),
    );
  });
  it("keeps checkpoint evidence when the source is unavailable and deduplicates visible legacy pages", () => {
    const event = {
      id: "e",
      mission_id: "mission-test",
      revision: 2,
      kind: "checkpoint",
      actor_id: null,
      executor: "codex" as const,
      stage: "decide" as const,
      body: { delivery_ref: "crm:1", evidence: "source" },
      created_at: m.updated_at,
    };
    expect(visibleMissionDeliveries([event], [])).toHaveLength(1);
    expect(visibleMissionDeliveries([event], ["crm:1"])).toHaveLength(0);
  });
  it("renders a loading shell without inventing mission data", () => {
    const html = renderToStaticMarkup(
      <AiOperations
        section="operacao"
        tasks={[]}
        pages={null}
        canEdit
        viewerId="owner"
        isAdmin={false}
        onSection={() => {}}
        onOpenTask={() => {}}
        onOpenDelivery={() => {}}
        onDeliveries={() => {}}
      />,
    );
    expect(html).toContain("Operação IA");
    expect(html).toContain("Carregando missões");
    expect(html).not.toContain("Oportunidades de aquisição Plurix");
  });
});
