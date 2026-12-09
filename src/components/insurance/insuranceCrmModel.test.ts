import { describe, expect, it } from "vitest";
import {
  coverageState,
  coveredSum,
  drillRows,
  filterCrmRows,
  isPartialMonth,
  monthSpan,
  ratioOfSums,
  sourceDuplicateSuspects,
  summarizeCrm,
  toCrmDispatchRow,
} from "./insuranceCrmModel";

const raw = (over: Record<string, unknown>) =>
  toCrmDispatchRow({
    id: Math.random().toString(36).slice(2),
    status: "classificado",
    criterio: "jornada_exata",
    rule_version: "crm-seguros/1",
    product: "mulher",
    product_group: "afinz_b2c",
    journey: "JOR_SEG_AFINZ_MULHER_SEM1_NOV26",
    activity_name: "afz_seg_a",
    channel: "E-mail",
    bu: "Seguros",
    dispatch_date: "2026-11-10",
    base_sent: 100,
    base_delivered: 90,
    opens: 30,
    clicks: 3,
    channel_unit_cost: null,
    channel_cost: null,
    ...over,
  });

const all = { product: "all", group: "all", channel: "all", from: null, to: null } as const;

describe("CRM de Seguros", () => {
  it("só classificados com data entram nos indicadores", () => {
    const rows = [
      raw({}),
      raw({ status: "teste" }),
      raw({ status: "pendente_activity" }),
      raw({ status: "candidata" }),
      raw({ dispatch_date: null }),
    ];
    expect(filterCrmRows(rows, all)).toHaveLength(1);
  });

  it("separa zero observado, ausência e não aplicável", () => {
    const rows = [
      raw({ channel: "SMS", opens: null, clicks: null }),
      raw({ channel: "E-mail", opens: 0, clicks: null }),
      raw({ channel: "WhatsApp", opens: 5, clicks: null }),
    ];
    const opens = coveredSum(rows, "opens");
    expect(opens).toMatchObject({ value: 5, observed: 2, applicable: 2, notApplicable: 1 });
    expect(coverageState(opens)).toBe("completa");
    const clicks = coveredSum(rows, "clicks");
    expect(clicks).toMatchObject({ value: null, observed: 0, applicable: 1, notApplicable: 2 });
    expect(coverageState(clicks)).toBe("ausente");
    expect(coverageState(coveredSum([raw({ channel: "SMS" })], "opens"))).toBe("nao_aplicavel");
  });

  it("taxa é razão de somas no mesmo recorte, não média de percentuais", () => {
    const rows = [raw({ opens: 10, base_delivered: 100 }), raw({ opens: 90, base_delivered: 900 }), raw({ opens: null, base_delivered: 5000 })];
    const r = ratioOfSums(rows, "opens", "delivered");
    expect(r.value).toBeCloseTo(100 / 1000);
    expect(r).toMatchObject({ rows: 2, eligible: 3 });
  });

  it("custo de canal estimado pela tarifa quando a fonte não grava custo", () => {
    const r = raw({ channel: "SMS", base_delivered: 1000, channel_unit_cost: 0.05 });
    expect(r.channelCost).toBeCloseTo(50);
    expect(r.estimatedCost).toBe(true);
    const gravado = raw({ channel_cost: 12.5 });
    expect(gravado).toMatchObject({ channelCost: 12.5, estimatedCost: false });
    expect(raw({ base_delivered: null }).channelCost).toBeNull();
  });

  it("agrega por jornada e Activity Name sem perder linha", () => {
    const rows = [raw({ activity_name: "a" }), raw({ activity_name: "a" }), raw({ activity_name: "b", channel: "SMS" })];
    const d = drillRows(rows);
    expect(d).toHaveLength(2);
    expect(d.reduce((s, x) => s + x.summary.dispatches, 0)).toBe(3);
    expect(summarizeCrm(rows).sent.value).toBe(300);
  });

  it("aponta IDs distintos com a mesma jornada, activity, canal e data como suspeita, sem consolidar", () => {
    const rows = [raw({ id: "1" }), raw({ id: "2" }), raw({ id: "3", dispatch_date: "2026-11-11" })];
    expect(sourceDuplicateSuspects(rows)).toHaveLength(1);
    expect(summarizeCrm(filterCrmRows(rows, all)).dispatches).toBe(3);
  });

  it("meses contínuos e mês em andamento parcial", () => {
    const rows = [raw({ dispatch_date: "2026-09-01" }), raw({ dispatch_date: "2026-12-06" })];
    expect(monthSpan(rows)).toEqual(["2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(isPartialMonth("2026-12", "2026-12-06")).toBe(true);
    expect(isPartialMonth("2026-11", "2026-12-06")).toBe(false);
  });
});
