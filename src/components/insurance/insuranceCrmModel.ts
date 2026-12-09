import { getCustoUnitarioCanal } from "../../constants/frameworkFields";

/**
 * Relatórios | Seguros, fase CRM.
 *
 * Cada linha vem da view public.insurance_crm_dispatches: um ID de
 * rentabilizacao_activities por linha, já classificado pelas regras versionadas
 * (insurance_crm_*). Só `status === "classificado"` entra nos indicadores.
 * Resultado comercial (LP, contratações, investimento) não existe nesta fase.
 */

export type CrmStatus =
  | "classificado"
  | "pendente_activity"
  | "conflito"
  | "candidata"
  | "teste";
export type CrmProduct = "mulher" | "residencial";
export type CrmGroup = "afinz_b2c" | "carrinho" | "plurix" | "pos_emissao_serasa";
export type CrmChannel = "E-mail" | "SMS" | "WhatsApp" | "Push" | "Outro";
export type CrmMetric = "sent" | "delivered" | "opens" | "clicks" | "channelCost";

export interface CrmDispatchRow {
  id: string;
  status: CrmStatus;
  criterio: string;
  ruleVersion: string;
  product: CrmProduct | null;
  group: CrmGroup | null;
  journey: string;
  activityName: string;
  channel: CrmChannel;
  channelRaw: string;
  bu: string;
  /** Data de Disparo no fuso de São Paulo (YYYY-MM-DD); null quando a fonte não tem data válida. */
  date: string | null;
  month: string | null;
  sent: number | null;
  delivered: number | null;
  opens: number | null;
  clicks: number | null;
  /** Custo de canal gravado na fonte; null quando ausente. */
  recordedCost: number | null;
  /** Custo de canal usado no painel: gravado, ou tarifa do canal x base entregue. */
  channelCost: number | null;
  estimatedCost: boolean;
}

export const CRM_PRODUCTS: CrmProduct[] = ["mulher", "residencial"];
export const CRM_GROUPS: CrmGroup[] = ["afinz_b2c", "carrinho", "plurix", "pos_emissao_serasa"];
export const CRM_CHANNELS: CrmChannel[] = ["E-mail", "WhatsApp", "SMS"];

export const crmProductName = (p: string | null) =>
  p === "mulher" ? "Seguro Mulher" : p === "residencial" ? "Seguro Residencial" : "Sem produto";
export const crmGroupName = (g: string | null) =>
  ({
    afinz_b2c: "Afinz / B2C",
    carrinho: "Carrinho",
    plurix: "Plurix",
    pos_emissao_serasa: "Pós-emissão Serasa",
  })[g ?? ""] ?? "Sem grupo";
export const crmStatusName = (s: CrmStatus) =>
  ({
    classificado: "Classificado",
    pendente_activity: "Pendente de classificação",
    conflito: "Conflito de regra",
    candidata: "Jornada candidata",
    teste: "Teste",
  })[s];

/**
 * Métrica que o canal não produz é "não aplicável", nunca zero nem ausente.
 * SMS não mede abertura; cliques só existem no e-mail (WhatsApp e SMS chegam sem
 * a coluna Cliques preenchida em todo o histórico restaurado).
 */
export const metricApplies = (metric: CrmMetric, channel: CrmChannel): boolean => {
  if (metric === "opens") return channel === "E-mail" || channel === "WhatsApp";
  if (metric === "clicks") return channel === "E-mail";
  return true;
};

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown) => (v == null ? "" : String(v));

export const normalizeCrmChannel = (raw: string): CrmChannel => {
  const c = raw.trim().toLowerCase();
  if (c.startsWith("e-mail") || c === "email") return "E-mail";
  if (c === "sms") return "SMS";
  if (c.startsWith("whats") || c === "wpp") return "WhatsApp";
  if (c === "push") return "Push";
  return "Outro";
};

export function toCrmDispatchRow(raw: Record<string, unknown>): CrmDispatchRow {
  const channelRaw = str(raw.channel);
  const channel = normalizeCrmChannel(channelRaw);
  const date = /^\d{4}-\d{2}-\d{2}/.test(str(raw.dispatch_date)) ? str(raw.dispatch_date).slice(0, 10) : null;
  const delivered = num(raw.base_delivered);
  const recordedCost = num(raw.channel_cost);
  const rate = num(raw.channel_unit_cost) ?? (date ? getCustoUnitarioCanal(channelRaw, date + "T12:00:00") : 0);
  const canEstimate = recordedCost === null && delivered !== null && rate > 0;
  return {
    id: str(raw.id),
    status: str(raw.status) as CrmStatus,
    criterio: str(raw.criterio),
    ruleVersion: str(raw.rule_version),
    product: (str(raw.product) || null) as CrmProduct | null,
    group: (str(raw.product_group) || null) as CrmGroup | null,
    journey: str(raw.journey),
    activityName: str(raw.activity_name),
    channel,
    channelRaw,
    bu: str(raw.bu),
    date,
    month: date ? date.slice(0, 7) : null,
    sent: num(raw.base_sent),
    delivered,
    opens: num(raw.opens),
    clicks: num(raw.clicks),
    recordedCost,
    channelCost: recordedCost ?? (canEstimate ? delivered! * rate : null),
    estimatedCost: canEstimate,
  };
}

export interface CrmFilters {
  product: "all" | CrmProduct;
  group: "all" | CrmGroup;
  channel: "all" | CrmChannel;
  /** Inclusivo, YYYY-MM-DD. */
  from: string | null;
  to: string | null;
}

/** Só linhas classificadas, com data válida, dentro dos filtros. */
export function filterCrmRows(rows: CrmDispatchRow[], f: CrmFilters): CrmDispatchRow[] {
  return rows.filter(
    (r) =>
      r.status === "classificado" &&
      r.date !== null &&
      (f.product === "all" || r.product === f.product) &&
      (f.group === "all" || r.group === f.group) &&
      (f.channel === "all" || r.channel === f.channel) &&
      (!f.from || r.date >= f.from) &&
      (!f.to || r.date <= f.to),
  );
}

/** Soma com cobertura: quantas linhas aplicáveis têm valor, e quantas não se aplicam. */
export interface CoveredSum {
  value: number | null;
  observed: number;
  applicable: number;
  notApplicable: number;
}

export function coveredSum(rows: CrmDispatchRow[], metric: CrmMetric): CoveredSum {
  let value = 0,
    observed = 0,
    applicable = 0,
    notApplicable = 0;
  for (const r of rows) {
    if (!metricApplies(metric, r.channel)) {
      notApplicable++;
      continue;
    }
    applicable++;
    const v = r[metric];
    if (v !== null) {
      observed++;
      value += v;
    }
  }
  return { value: observed > 0 ? value : null, observed, applicable, notApplicable };
}

export const coverageState = (c: CoveredSum): "completa" | "parcial" | "ausente" | "nao_aplicavel" =>
  c.applicable === 0 ? "nao_aplicavel" : c.observed === 0 ? "ausente" : c.observed < c.applicable ? "parcial" : "completa";

/**
 * Taxa como razão de somas no mesmo recorte: só entram linhas onde numerador e
 * denominador foram observados. Nunca média de percentuais.
 */
export function ratioOfSums(
  rows: CrmDispatchRow[],
  numerator: CrmMetric,
  denominator: CrmMetric,
): { value: number | null; rows: number; eligible: number } {
  let n = 0,
    d = 0,
    used = 0,
    eligible = 0;
  for (const r of rows) {
    if (!metricApplies(numerator, r.channel)) continue;
    eligible++;
    const a = r[numerator],
      b = r[denominator];
    if (a === null || b === null) continue;
    used++;
    n += a;
    d += b;
  }
  return { value: d > 0 ? n / d : null, rows: used, eligible };
}

export interface CrmSummary {
  dispatches: number;
  sent: CoveredSum;
  delivered: CoveredSum;
  opens: CoveredSum;
  clicks: CoveredSum;
  channelCost: CoveredSum;
  estimatedCostRows: number;
  deliveryRate: ReturnType<typeof ratioOfSums>;
  openRate: ReturnType<typeof ratioOfSums>;
  clickRate: ReturnType<typeof ratioOfSums>;
  firstDate: string | null;
  lastDate: string | null;
}

export function summarizeCrm(rows: CrmDispatchRow[]): CrmSummary {
  const dates = rows.map((r) => r.date!).filter(Boolean).sort();
  return {
    dispatches: rows.length,
    sent: coveredSum(rows, "sent"),
    delivered: coveredSum(rows, "delivered"),
    opens: coveredSum(rows, "opens"),
    clicks: coveredSum(rows, "clicks"),
    channelCost: coveredSum(rows, "channelCost"),
    estimatedCostRows: rows.filter((r) => r.estimatedCost).length,
    deliveryRate: ratioOfSums(rows, "delivered", "sent"),
    openRate: ratioOfSums(rows, "opens", "delivered"),
    clickRate: ratioOfSums(rows, "clicks", "delivered"),
    firstDate: dates[0] ?? null,
    lastDate: dates[dates.length - 1] ?? null,
  };
}

export function groupCrm<K extends string>(
  rows: CrmDispatchRow[],
  key: (r: CrmDispatchRow) => K,
): Map<K, CrmDispatchRow[]> {
  const out = new Map<K, CrmDispatchRow[]>();
  for (const r of rows) {
    const k = key(r);
    const list = out.get(k);
    if (list) list.push(r);
    else out.set(k, [r]);
  }
  return out;
}

/** Meses contínuos entre o primeiro e o último mês com disparo (meses sem disparo aparecem como zero observado de disparos). */
export function monthSpan(rows: CrmDispatchRow[]): string[] {
  const months = rows.map((r) => r.month!).filter(Boolean).sort();
  if (!months.length) return [];
  const out: string[] = [];
  let [y, m] = months[0].split("-").map(Number);
  const [ly, lm] = months[months.length - 1].split("-").map(Number);
  while (y < ly || (y === ly && m <= lm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

export function daysOfMonth(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

/** Mês em andamento (pela última data da fonte) é parcial por definição. */
export const isPartialMonth = (month: string, lastSourceDate: string | null) =>
  !!lastSourceDate && lastSourceDate.slice(0, 7) === month && lastSourceDate !== daysOfMonth(month).slice(-1)[0];

export interface CrmDrillRow {
  key: string;
  product: CrmProduct | null;
  group: CrmGroup | null;
  journey: string;
  activityName: string;
  channel: CrmChannel;
  summary: CrmSummary;
}

/** Detalhe por jornada e Activity Name, para conferir de onde sai cada agregado. */
export function drillRows(rows: CrmDispatchRow[]): CrmDrillRow[] {
  const groups = groupCrm(rows, (r) => `${r.product}|${r.group}|${r.journey}|${r.activityName}|${r.channel}`);
  return [...groups.entries()]
    .map(([key, list]) => ({
      key,
      product: list[0].product,
      group: list[0].group,
      journey: list[0].journey,
      activityName: list[0].activityName,
      channel: list[0].channel,
      summary: summarizeCrm(list),
    }))
    .sort((a, b) => (b.summary.sent.value ?? 0) - (a.summary.sent.value ?? 0) || a.key.localeCompare(b.key));
}

/**
 * Possíveis duplicidades na própria fonte: IDs distintos com a mesma jornada,
 * Activity Name, canal e data. É só sugestão de correspondência para revisão;
 * nada é consolidado automaticamente.
 */
export function sourceDuplicateSuspects(rows: CrmDispatchRow[]) {
  const groups = groupCrm(
    rows.filter((r) => r.status === "classificado" && r.date),
    (r) => `${r.journey.trim().toUpperCase()}|${r.activityName.trim().toUpperCase()}|${r.channel}|${r.date}`,
  );
  return [...groups.values()].filter((l) => l.length > 1);
}

export const formatCrmNumber = (v: number | null) => (v === null ? "—" : Math.round(v).toLocaleString("pt-BR"));
export const formatCrmMoney = (v: number | null) =>
  v === null ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const formatCrmRate = (v: number | null) =>
  v === null ? "—" : (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%";
export const formatCrmDate = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");
