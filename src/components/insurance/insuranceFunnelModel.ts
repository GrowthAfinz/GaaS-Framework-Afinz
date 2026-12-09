import type { CrmDispatchRow } from "./insuranceCrmModel";

/**
 * Funil integrado de Seguros: CRM (disparos), GA4 (sessões nas LPs), export de IN
 * (formulários e contratações) e mídia. Cada fonte conta só o que ela mede; nenhum
 * número de uma fonte é somado ou dividido com outra no mesmo recorte sem rótulo.
 */
export type FunnelProduct = "mulher" | "residencial" | "celular";
export const FUNNEL_PRODUCTS: readonly FunnelProduct[] = ["mulher", "residencial", "celular"];
export type ProductFilter = FunnelProduct | "all";

export interface SourceLoad {
  source: "ga4_lp" | "in_forms" | "media_plan";
  cutDate: string;
  windowStart: string;
  windowEnd: string;
  rowsRead: number;
  rowsLoaded: number;
  loadedAt: string;
  fileSha: string | null;
  notes: string | null;
  totals: Record<string, unknown>;
}

export interface Ga4Row { date: string; product: FunnelProduct; role: "lp" | "typ"; path: string; medium: string; source: string; sessions: number; engaged: number }
export interface FormRow {
  date: string; kind: "preenchimento" | "contratacao"; product: FunnelProduct;
  canal: string; origem: string; parceiro: string; franquia: string; ramo: string;
  forms: number; sftpEnviado: number; sftpHistorico: number; sftpNaoEnviado: number; sftpPendente: number;
  contratacoes: number; contratacoesAntes: number;
}
export interface FormMonthRow { month: string; product: FunnelProduct; forms: number; pessoas: number; contrMes: number; contrCoorte: number; contrAntes: number }
export interface MotivoRow { product: FunnelProduct; motivo: string; forms: number }
export interface MediaRow { month: string; product: FunnelProduct; platform: string; spend: number }
export interface CoverageRow { source: string; product: FunnelProduct; month: string; status: "parcial" | "sem_coleta"; reason: string }

export interface FunnelData {
  loads: Partial<Record<SourceLoad["source"], SourceLoad>>;
  ga4: Ga4Row[];
  forms: FormRow[];
  formMonths: FormMonthRow[];
  motivos: MotivoRow[];
  media: MediaRow[];
  coverage: CoverageRow[];
}

export interface Period { from: string; to: string }

export const productName = (p: FunnelProduct) =>
  p === "mulher" ? "Seguro Mulher" : p === "residencial" ? "Seguro Residencial" : "Seguro Celular";

const inPeriod = (date: string | null, p: Period) => !!date && date >= p.from && date <= p.to;
const monthInPeriod = (month: string, p: Period) => month.slice(0, 7) >= p.from.slice(0, 7) && month.slice(0, 7) <= p.to.slice(0, 7);
const productOk = (prod: string, f: ProductFilter) => f === "all" || prod === f;

/** Origem comum às três fontes: canal do CRM, meio do GA4 e canal do formulário. */
export type Origin = "crm" | "midia" | "outros";
export const ORIGINS: readonly Origin[] = ["crm", "midia", "outros"];
export const originName = (o: Origin) => (o === "crm" ? "CRM" : o === "midia" ? "Mídia paga" : "Direto, outros e N/D");
export function originOfMedium(medium: string): Origin {
  const m = medium.toLowerCase();
  if (["email", "sms", "whatsapp", "salesforce", "push"].includes(m)) return "crm";
  if (["cpc", "paid", "paidsocial", "paid_social"].includes(m)) return "midia";
  return "outros";
}
export function originOfFormCanal(canal: string): Origin {
  const c = canal.toLowerCase();
  if (["sfmc", "carrinho", "wpp", "whatsapp", "email", "sms"].includes(c)) return "crm";
  if (c === "midia paga" || c === "mídia paga") return "midia";
  return "outros";
}

export interface FunnelRow {
  key: string;
  label: string;
  sent: number | null;
  delivered: number | null;
  sessions: number | null;
  sessionsPartial: boolean;
  forms: number | null;
  contracts: number | null;
  crmCost: number | null;
  media: number | null;
}

const add = (a: number | null, b: number | null) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));

function emptyRow(key: string, label: string): FunnelRow {
  return { key, label, sent: null, delivered: null, sessions: null, sessionsPartial: false, forms: null, contracts: null, crmCost: null, media: null };
}

export function sumRows(rows: FunnelRow[], label = "Total Geral"): FunnelRow {
  return rows.reduce<FunnelRow>((acc, r) => ({
    ...acc,
    sent: add(acc.sent, r.sent),
    delivered: add(acc.delivered, r.delivered),
    sessions: add(acc.sessions, r.sessions),
    sessionsPartial: acc.sessionsPartial || r.sessionsPartial,
    forms: add(acc.forms, r.forms),
    contracts: add(acc.contracts, r.contracts),
    crmCost: add(acc.crmCost, r.crmCost),
    media: add(acc.media, r.media),
  }), emptyRow("total", label));
}

interface Slicers {
  crm: (r: CrmDispatchRow) => string | null;
  ga4: (r: Ga4Row) => string | null;
  form: (r: FormRow) => string | null;
  media: (r: MediaRow) => string | null;
}

/** Monta as linhas do funil por uma chave; cada fonte só alimenta as chaves que ela tem. */
export function buildFunnel(
  crm: CrmDispatchRow[], data: FunnelData, product: ProductFilter, period: Period,
  slice: Slicers, keys: { key: string; label: string }[],
): FunnelRow[] {
  const rows = new Map(keys.map((k) => [k.key, emptyRow(k.key, k.label)]));
  const get = (k: string | null) => (k == null ? undefined : rows.get(k));
  for (const r of crm) {
    if (!r.date || !inPeriod(r.date, period) || !productOk(r.product ?? "", product)) continue;
    const row = get(slice.crm(r));
    if (!row) continue;
    row.sent = (row.sent ?? 0) + (r.sent ?? 0);
    row.delivered = (row.delivered ?? 0) + (r.delivered ?? 0);
    row.crmCost = (row.crmCost ?? 0) + (r.channelCost ?? 0);
  }
  const partialMonths = new Set(data.coverage.filter((c) => c.source === "ga4_lp").map((c) => `${c.product}|${c.month.slice(0, 7)}`));
  for (const r of data.ga4) {
    if (r.role !== "lp" || !inPeriod(r.date, period) || !productOk(r.product, product)) continue;
    const row = get(slice.ga4(r));
    if (!row) continue;
    row.sessions = (row.sessions ?? 0) + r.sessions;
    if (partialMonths.has(`${r.product}|${r.date.slice(0, 7)}`)) row.sessionsPartial = true;
  }
  // Um mês coberto pela regra de cobertura marca a linha como parcial mesmo sem sessão.
  for (const pm of partialMonths) {
    const [prod, month] = pm.split("|");
    if (!productOk(prod, product) || !monthInPeriod(`${month}-01`, period)) continue;
    const row = get(slice.ga4({ date: `${month}-01`, product: prod as FunnelProduct, role: "lp", path: "", medium: "", source: "", sessions: 0, engaged: 0 }));
    if (row) row.sessionsPartial = true;
  }
  for (const r of data.forms) {
    if (!inPeriod(r.date, period) || !productOk(r.product, product)) continue;
    const row = get(slice.form(r));
    if (!row) continue;
    if (r.kind === "preenchimento") row.forms = (row.forms ?? 0) + r.forms;
    else row.contracts = (row.contracts ?? 0) + r.contratacoes;
  }
  for (const r of data.media) {
    if (!monthInPeriod(r.month, period) || !productOk(r.product, product)) continue;
    const row = get(slice.media(r));
    if (!row) continue;
    row.media = (row.media ?? 0) + r.spend;
  }
  return [...rows.values()];
}

export const byProduct: Slicers = {
  crm: (r) => r.product,
  ga4: (r) => r.product,
  form: (r) => r.product,
  media: (r) => r.product,
};
export const byOrigin: Slicers = {
  crm: () => "crm",
  ga4: (r) => originOfMedium(r.medium),
  form: (r) => originOfFormCanal(r.canal),
  media: () => "midia",
};
export const byPartner: Slicers = {
  crm: () => null,
  ga4: () => null,
  form: (r) => r.parceiro,
  media: () => null,
};

export function partnerKeys(data: FunnelData, product: ProductFilter, period: Period) {
  const count = new Map<string, number>();
  for (const r of data.forms) {
    if (r.kind !== "preenchimento" || !inPeriod(r.date, period) || !productOk(r.product, product)) continue;
    count.set(r.parceiro, (count.get(r.parceiro) ?? 0) + r.forms);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => ({ key: k, label: k === "N/D" ? "N/D (sem parceiro)" : k }));
}

export interface FunnelMonth {
  month: string;
  delivered: number | null;
  crmCost: number | null;
  media: number | null;
  sessions: number | null;
  sessionsPartial: boolean;
  forms: number | null;
  contrMes: number | null;
  contrCoorte: number | null;
}

/** Leitura mensal de um produto. Mês sem fonte fica nulo (vazio), mês com zero fica zero. */
export function monthlyFunnel(crm: CrmDispatchRow[], data: FunnelData, product: FunnelProduct, period: Period): FunnelMonth[] {
  const months = new Map<string, FunnelMonth>();
  const get = (m: string) => {
    const k = m.slice(0, 7);
    if (!months.has(k)) months.set(k, { month: k, delivered: null, crmCost: null, media: null, sessions: null, sessionsPartial: false, forms: null, contrMes: null, contrCoorte: null });
    return months.get(k)!;
  };
  for (const r of crm) {
    if (!r.date || r.product !== product || !inPeriod(r.date, period)) continue;
    const m = get(r.date);
    m.delivered = (m.delivered ?? 0) + (r.delivered ?? 0);
    m.crmCost = (m.crmCost ?? 0) + (r.channelCost ?? 0);
  }
  for (const r of data.ga4) {
    if (r.role !== "lp" || r.product !== product || !inPeriod(r.date, period)) continue;
    const m = get(r.date);
    m.sessions = (m.sessions ?? 0) + r.sessions;
  }
  for (const c of data.coverage) {
    if (c.source === "ga4_lp" && c.product === product && monthInPeriod(c.month, period)) get(c.month).sessionsPartial = true;
  }
  for (const r of data.formMonths) {
    if (r.product !== product || !monthInPeriod(r.month, period)) continue;
    const m = get(r.month);
    m.forms = r.forms;
    m.contrMes = r.contrMes;
    m.contrCoorte = r.contrCoorte;
  }
  for (const r of data.media) {
    if (r.product !== product || !monthInPeriod(r.month, period)) continue;
    const m = get(r.month);
    m.media = (m.media ?? 0) + r.spend;
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** Data mais recente que cada fonte cobre, para marcar mês parcial. */
export function sourceCutDates(data: FunnelData) {
  return {
    ga4: data.loads.ga4_lp?.cutDate ?? null,
    forms: data.loads.in_forms?.cutDate ?? null,
    media: data.loads.media_plan?.cutDate ?? null,
  };
}

export const contractsValidated = (data: FunnelData) => data.loads.in_forms?.totals?.contratacoes_validadas === true;
