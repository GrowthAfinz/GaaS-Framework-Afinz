import { describe, expect, it } from "vitest";
import { buildFunnel, byOrigin, byProduct, monthlyFunnel, sumRows, type FunnelData } from "./insuranceFunnelModel";
import type { CrmDispatchRow } from "./insuranceCrmModel";

const crm = (over: Partial<CrmDispatchRow>): CrmDispatchRow => ({
  id: "1", status: "classificado", criterio: "", ruleVersion: "v", product: "mulher", group: "afinz_b2c", journey: "J", activityName: "A",
  channel: "E-mail", channelRaw: "E-mail", bu: "Seguros", date: "2026-11-10", month: "2026-11", sent: 100, delivered: 90, opens: 10, clicks: 1,
  recordedCost: null, channelCost: 0.09, estimatedCost: true, ...over,
});

const data: FunnelData = {
  loads: {},
  ga4: [
    { date: "2026-11-02", product: "residencial", role: "lp", path: "/assistenciaresidencial24h", medium: "email", source: "sfmc", sessions: 30, engaged: 10 },
    { date: "2026-11-02", product: "residencial", role: "lp", path: "/assistenciaresidencial24h", medium: "cpc", source: "meta", sessions: 50, engaged: 5 },
    { date: "2026-11-02", product: "residencial", role: "typ", path: "/typassistenciaresidencial24h", medium: "cpc", source: "meta", sessions: 9, engaged: 9 },
    { date: "2026-11-03", product: "mulher", role: "lp", path: "/seguro-mulher", medium: "(none)", source: "(direct)", sessions: 2, engaged: 0 },
  ],
  forms: [
    { date: "2026-11-04", kind: "preenchimento", product: "residencial", canal: "Midia Paga", origem: "B2C", parceiro: "X", franquia: "AFINZ", ramo: "R", forms: 3, sftpEnviado: 3, sftpHistorico: 0, sftpNaoEnviado: 0, sftpPendente: 0, contratacoes: 0, contratacoesAntes: 0 },
    { date: "2026-11-04", kind: "preenchimento", product: "residencial", canal: "SFMC", origem: "B2C", parceiro: "X", franquia: "AFINZ", ramo: "R", forms: 2, sftpEnviado: 1, sftpHistorico: 0, sftpNaoEnviado: 1, sftpPendente: 0, contratacoes: 0, contratacoesAntes: 0 },
    { date: "2026-12-01", kind: "contratacao", product: "residencial", canal: "SFMC", origem: "B2C", parceiro: "X", franquia: "AFINZ", ramo: "R", forms: 0, sftpEnviado: 0, sftpHistorico: 0, sftpNaoEnviado: 0, sftpPendente: 0, contratacoes: 1, contratacoesAntes: 0 },
  ],
  formMonths: [{ month: "2026-11-01", product: "residencial", forms: 5, pessoas: 4, contrMes: 0, contrCoorte: 1, contrAntes: 0 }],
  motivos: [],
  media: [{ month: "2026-11-01", product: "residencial", platform: "midia_paga", spend: 100 }],
  coverage: [{ source: "ga4_lp", product: "mulher", month: "2026-11-01", status: "parcial", reason: "tag" }],
};
const nov = { from: "2026-11-01", to: "2026-11-30" };

describe("funil de Seguros", () => {
  it("cada fonte alimenta só o que mede, e página de obrigado não conta como sessão de LP", () => {
    const rows = buildFunnel([crm({}), crm({ id: "2", product: "residencial", delivered: 10, sent: 10, channelCost: 0.01 })], data, "all", nov, byProduct,
      [{ key: "mulher", label: "M" }, { key: "residencial", label: "R" }]);
    const [m, r] = rows;
    expect(m).toMatchObject({ delivered: 90, sessions: 2, sessionsPartial: true, forms: null, media: null });
    expect(r).toMatchObject({ delivered: 10, sessions: 80, sessionsPartial: false, forms: 5, contracts: null, media: 100 });
    expect(sumRows(rows)).toMatchObject({ delivered: 100, sessions: 82, forms: 5, media: 100 });
  });
  it("contratação conta na data de confirmação, fora do mês do formulário", () => {
    const dec = buildFunnel([], data, "residencial", { from: "2026-12-01", to: "2026-12-31" }, byProduct, [{ key: "residencial", label: "R" }])[0];
    expect(dec).toMatchObject({ forms: null, contracts: 1 });
  });
  it("origem separa CRM, mídia e direto nas três fontes", () => {
    const [c, mid, out] = buildFunnel([crm({})], data, "all", nov, byOrigin, [{ key: "crm", label: "" }, { key: "midia", label: "" }, { key: "outros", label: "" }]);
    expect(c).toMatchObject({ delivered: 90, sessions: 30, forms: 2, media: null });
    expect(mid).toMatchObject({ delivered: null, sessions: 50, forms: 3, media: 100 });
    expect(out).toMatchObject({ sessions: 2, forms: null });
  });
  it("leitura mensal mantém zero e vazio distintos", () => {
    const m = monthlyFunnel([], data, "residencial", nov);
    expect(m).toEqual([{ month: "2026-11", delivered: null, crmCost: null, media: 100, sessions: 80, sessionsPartial: false, forms: 5, contrMes: 0, contrCoorte: 1 }]);
  });
});
