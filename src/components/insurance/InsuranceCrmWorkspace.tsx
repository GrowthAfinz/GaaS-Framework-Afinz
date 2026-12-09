import { useEffect, useMemo, useState, type ReactNode } from "react";
import { FileSpreadsheet } from "lucide-react";
import {
  ReportWorkspaceHeader,
  ReportKpiStrip,
  ReportChartPanel,
  ReportDailyModeControl,
  type ReportView,
} from "../relatorio/ReportWorkspace";
import { ReportDataTable } from "../relatorio/ReportDataTable";
import { AggregateTable } from "../relatorio/AggregateTable";
import { computeRow, type AggregatedRow } from "../relatorio/aggregations";
import { ENGAGEMENT_AGGREGATE_COLUMNS } from "../relatorio/reportColumnsConfig";
import { fmtBRL, fmtN, fmtPct } from "../relatorio/reportFormatters";
import { formatMonthLabel } from "./insuranceFunnelFormat";
import { MonthlyStackedBarChart } from "../relatorio/MonthlyStackedBarChart";
import { DailyStackedBarChart } from "../relatorio/DailyStackedBarChart";
import { aggregateMonthlyByDimension } from "../../utils/monthlyAggregation";
import { accumulateDailyDimensionRows, aggregateDailyByDimension } from "../../utils/dailyAggregation";
import type { Activity, BU, CalendarData, FrameworkRow } from "../../types/framework";
import {
  CRM_CHANNELS,
  CRM_GROUPS,
  CRM_PRODUCTS,
  crmGroupName,
  crmProductName,
  crmStatusName,
  daysOfMonth,
  filterCrmRows,
  formatCrmDate,
  formatCrmNumber,
  groupCrm,
  isPartialMonth,
  monthSpan,
  sourceDuplicateSuspects,
  summarizeCrm,
  type CrmDispatchRow,
  type CrmFilters,
} from "./insuranceCrmModel";
import { fetchInsuranceCrm, type CrmLoad } from "./insuranceCrmService";
import { fetchInsuranceFunnel } from "./insuranceFunnelService";
import {
  FUNNEL_PRODUCTS,
  ORIGINS,
  buildFunnel,
  byOrigin,
  byPartner,
  byProduct,
  contractsValidated,
  monthlyFunnel,
  originName,
  partnerKeys,
  productName,
  sumRows,
  type FunnelData,
  type FunnelProduct,
  type FunnelRow,
  type Period,
  type ProductFilter,
} from "./insuranceFunnelModel";
import { InsuranceFunnelTable, WAITING_IN, funnelColumns, funnelCsv, type RowColor } from "./InsuranceFunnelTable";
import { PeriodSelector } from "../period-selector/PeriodSelector";
import { usePeriod } from "../../contexts/PeriodContext";
import { format } from "date-fns";

const VIEWS: readonly ReportView[] = ["performance", "daily", "monthly"];
const TEAL = "#00C6CC";
const select =
  "ml-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm";

/**
 * Seguros usa os mesmos componentes de Relatórios | Aquisição (frente Rentabilização):
 * cada disparo classificado vira uma Activity, com o produto no lugar do segmento e o
 * grupo no lugar do parceiro. Indicadores comerciais ficam nulos nesta fase.
 */
function toActivity(r: CrmDispatchRow): Activity {
  return {
    id: r.activityName || r.id,
    dataDisparo: new Date(`${r.date}T12:00:00`),
    canal: r.channel,
    bu: "Seguros" as BU,
    segmento: crmProductName(r.product),
    parceiro: crmGroupName(r.group),
    subgrupo: crmGroupName(r.group),
    jornada: r.journey,
    kpis: {
      baseEnviada: r.sent,
      baseEntregue: r.delivered,
      aberturas: r.opens,
      cliques: r.clicks,
      taxaEntrega: null,
      propostas: null,
      taxaPropostas: null,
      aprovados: null,
      taxaAprovacao: null,
      emissoes: null,
      emissoesIndependentes: null,
      emissoesAssistidas: null,
      taxaFinalizacao: null,
      taxaConversao: null,
      taxaAbertura: null,
      cartoes: null,
      cac: null,
      custoTotal: r.channelCost,
    },
    raw: { id: r.id } as unknown as FrameworkRow,
  };
}

function toCalendar(activities: Activity[]): CalendarData {
  const out: CalendarData = {};
  for (const a of activities) {
    const key = `${a.dataDisparo.getFullYear()}-${String(a.dataDisparo.getMonth() + 1).padStart(2, "0")}-${String(a.dataDisparo.getDate()).padStart(2, "0")}`;
    (out[key] ??= []).push(a);
  }
  return out;
}

function groupRows(activities: Activity[], key: (a: Activity) => string): AggregatedRow[] {
  const groups = new Map<string, Activity[]>();
  for (const a of activities) {
    const k = key(a);
    const list = groups.get(k);
    if (list) list.push(a);
    else groups.set(k, [a]);
  }
  return [...groups.entries()].map(([label, list]) => computeRow(list, label)).sort((a, b) => b.baseEnviada - a.baseEnviada);
}

function downloadCsv(name: string, firstLabel: string, rows: AggregatedRow[]) {
  const headers = [firstLabel, "Base Enviada", "Base Entregue", "% Entrega", "Aberturas", "% Abertura", "Cliques", "% Clique", "Custo Total"];
  const lines = [headers, ...rows.map((r) => [r.label, fmtN(r.baseEnviada), fmtN(r.baseEntregue), fmtPct(r.taxaEntrega), fmtN(r.aberturas), fmtPct(r.taxaAbertura), fmtN(r.cliques), fmtPct(r.taxaClique), fmtBRL(r.custoTotal)])]
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF" + lines], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

const MetricValue = ({
  value,
  align = "right",
  strong = false,
  valueClassName = "",
}: {
  value: string;
  current: number;
  previous: number;
  previousValue?: string;
  invertPositive?: boolean;
  align?: "right" | "center";
  strong?: boolean;
  valueClassName?: string;
}) => (
  <div className={`flex flex-col gap-1 leading-tight ${align === "center" ? "items-center text-center" : "items-end text-right"}`}>
    <span className={`whitespace-nowrap tabular-nums ${strong ? "font-bold text-slate-900" : ""} ${valueClassName}`}>{value}</span>
  </div>
);

function PerformanceSection({
  title,
  unit,
  firstLabel,
  rows,
  total,
  csvName,
  onRowClick,
}: {
  title: string;
  unit: [string, string];
  firstLabel: string;
  rows: AggregatedRow[];
  total: AggregatedRow;
  csvName: string;
  onRowClick?: (label: string) => void;
}) {
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-6 w-1 rounded-full" style={{ background: TEAL }} />
          <h2 className="text-base font-bold text-slate-800">{title}</h2>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
            {rows.length} {rows.length === 1 ? unit[0] : unit[1]}
          </span>
        </div>
        <button
          type="button"
          onClick={() => downloadCsv(csvName, firstLabel, [...rows, total])}
          className="flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-cyan-600"
        >
          <FileSpreadsheet size={14} />
          Exportar CSV
        </button>
      </div>
      <AggregateTable
        groupColumnLabel={firstLabel}
        groupCellLabel={(label) => <>{label}</>}
        rows={rows}
        totalRow={total}
        previousRowsByLabel={new Map()}
        previousTotal={total}
        visibleColumns={ENGAGEMENT_AGGREGATE_COLUMNS}
        shouldShowComparison={false}
        totalEmissoesForParticipation={0}
        onRowClick={onRowClick}
        onGroupCellClick={onRowClick}
        rowTitle={onRowClick ? "Aplicar no filtro" : undefined}
        groupCellTitle={onRowClick ? "Aplicar no filtro" : undefined}
        MetricValue={MetricValue}
      />
    </section>
  );
}

interface ViewProps {
  activities: Activity[];
  filters: CrmFilters;
  setFilters: (patch: Partial<CrmFilters>) => void;
}

const productByName = (name: string) => CRM_PRODUCTS.find((p) => crmProductName(p) === name);
const groupByName = (name: string) => CRM_GROUPS.find((g) => crmGroupName(g) === name);

function useSeriesFilters({ filters, setFilters }: Omit<ViewProps, "activities">) {
  return {
    product: {
      active: filters.product === "all" ? [] : [crmProductName(filters.product)],
      onChange: (next: string[]) => setFilters({ product: productByName(next[0] ?? "") ?? "all" }),
    },
    channel: {
      active: filters.channel === "all" ? [] : [filters.channel],
      onChange: (next: string[]) => setFilters({ channel: (CRM_CHANNELS.find((c) => c === next[0]) ?? "all") as CrmFilters["channel"] }),
    },
  };
}

const PRODUCT_COLORS: Record<FunnelProduct, RowColor> = {
  mulher: { bg: "#FDF2F8", border: "#EC4899" },
  residencial: { bg: "#FFFBEB", border: "#F59E0B" },
  celular: { bg: "#F5F3FF", border: "#8B5CF6" },
};
type GroupBy = "product" | "group" | "partner";
const GROUP_BY_LABEL: Record<GroupBy, string> = { product: "Produto", group: "Grupo CRM", partner: "Parceiro" };

function SectionHeader({ title, count, unit, children }: { title: string; count: number; unit: [string, string]; children?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="h-6 w-1 rounded-full" style={{ background: TEAL }} />
        <h2 className="text-base font-bold text-slate-800">{title}</h2>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">{count} {count === 1 ? unit[0] : unit[1]}</span>
      </div>
      <div className="flex items-center gap-3">{children}</div>
    </div>
  );
}

function CsvButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-cyan-600">
      <FileSpreadsheet size={14} />
      Exportar CSV
    </button>
  );
}

interface OverviewProps {
  crm: CrmDispatchRow[];
  funnel: FunnelData;
  product: ProductFilter;
  period: Period;
  activities: Activity[];
  setProduct: (p: ProductFilter) => void;
}

function Overview({ crm, funnel, product, period, activities, setProduct }: OverviewProps) {
  const [groupBy, setGroupBy] = useState<GroupBy>("product");
  const contractsOk = contractsValidated(funnel);
  const columns = useMemo(() => funnelColumns(contractsOk), [contractsOk]);
  const products = product === "all" ? FUNNEL_PRODUCTS : [product];
  const mainRows = useMemo<FunnelRow[]>(() => {
    if (groupBy === "product") {
      return buildFunnel(crm, funnel, product, period, byProduct, products.map((p) => ({ key: p, label: productName(p) })));
    }
    if (groupBy === "group") {
      return buildFunnel(crm, funnel, product, period, { crm: (r) => r.group, ga4: () => null, form: () => null, media: () => null },
        CRM_GROUPS.map((g) => ({ key: g, label: crmGroupName(g) }))).filter((r) => r.sent != null);
    }
    return buildFunnel(crm, funnel, product, period, byPartner, partnerKeys(funnel, product, period));
  }, [crm, funnel, product, period, groupBy, products]);
  // O total sempre vem do recorte por produto, para não perder o que uma dimensão não tem.
  const total = useMemo(
    () => sumRows(buildFunnel(crm, funnel, product, period, byProduct, products.map((p) => ({ key: p, label: productName(p) })))),
    [crm, funnel, product, period, products],
  );
  const origins = useMemo(
    () => buildFunnel(crm, funnel, product, period, byOrigin, ORIGINS.map((o) => ({ key: o, label: originName(o) }))),
    [crm, funnel, product, period],
  );
  const channelTotal = useMemo(() => computeRow(activities, "Total"), [activities]);
  const byChannel = useMemo(() => groupRows(activities, (a) => a.canal), [activities]);
  const mainLabel = GROUP_BY_LABEL[groupBy];
  return (
    <div className="space-y-8">
      <section>
        <SectionHeader title={`Performance ${groupBy === "product" ? "produtos" : groupBy === "group" ? "grupos" : "parceiros"}`} count={mainRows.length}
          unit={groupBy === "product" ? ["produto", "produtos"] : groupBy === "group" ? ["grupo", "grupos"] : ["parceiro", "parceiros"]}>
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-500">
            Agrupar por:
            <select aria-label="Agrupar por" className="bg-transparent font-semibold text-slate-800 outline-none" value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)}>
              {(Object.keys(GROUP_BY_LABEL) as GroupBy[]).map((g) => <option key={g} value={g}>{GROUP_BY_LABEL[g]}</option>)}
            </select>
          </label>
          <CsvButton onClick={() => funnelCsv(`relatorio_seguros_${groupBy}.csv`, mainLabel, mainRows, total, columns)} />
        </SectionHeader>
        <InsuranceFunnelTable
          firstLabel={mainLabel}
          rows={mainRows}
          total={total}
          columns={columns}
          rowColor={groupBy === "product" ? (r) => PRODUCT_COLORS[r.key as FunnelProduct] : undefined}
          onRowClick={groupBy === "product" ? (r) => setProduct(product === r.key ? "all" : (r.key as FunnelProduct)) : undefined}
        />
        <p className="mt-2 text-xs text-slate-500">
          {groupBy === "group" ? "Grupo existe só no CRM; sessões, formulários e mídia não têm essa quebra. " : groupBy === "partner" ? "Parceiro existe só no formulário; CRM, GA4 e mídia não têm essa quebra. " : ""}
          % Preench. = preenchimentos ÷ sessões LP. Contratações ficam como {WAITING_IN} até a validação da equipe de IN.
        </p>
      </section>
      <section>
        <SectionHeader title="Performance origens" count={origins.length} unit={["origem", "origens"]}>
          <CsvButton onClick={() => funnelCsv("relatorio_seguros_origem.csv", "Origem", origins, total, columns)} />
        </SectionHeader>
        <InsuranceFunnelTable firstLabel="Origem" rows={origins} total={sumRows(origins)} columns={columns} />
        <p className="mt-2 text-xs text-slate-500">
          CRM junta os disparos, as sessões com meio e-mail, SMS, WhatsApp e Salesforce, e os formulários com canal SFMC, Carrinho e wpp. Mídia paga junta o investimento, as sessões cpc e os formulários de Mídia Paga.
        </p>
      </section>
      <PerformanceSection title="Performance canais" unit={["canal", "canais"]} firstLabel="Canal" rows={byChannel} total={channelTotal} csvName="relatorio_seguros_canal.csv" />
    </div>
  );
}

function MonthlyFunnelTable({ crm, funnel, product, period }: { crm: CrmDispatchRow[]; funnel: FunnelData; product: FunnelProduct; period: Period }) {
  const rows = useMemo(() => monthlyFunnel(crm, funnel, product, period), [crm, funnel, product, period]);
  const contractsOk = contractsValidated(funnel);
  const cut = funnel.loads.ga4_lp?.cutDate ?? null;
  const sum = (k: "delivered" | "crmCost" | "media" | "sessions" | "forms" | "contrMes" | "contrCoorte") =>
    rows.some((r) => r[k] != null) ? rows.reduce((a, r) => a + (r[k] ?? 0), 0) : null;
  const n = (v: number | null) => (v == null ? "—" : fmtN(v));
  const b = (v: number | null) => (v == null ? "—" : fmtBRL(v));
  const hl = "px-3 py-2.5 font-semibold text-slate-800";
  const hlStyle = { background: "#F4FBFC", borderLeft: "1px solid #7CD7DD" };
  const contr = (v: number | null) => (contractsOk ? n(v) : <span className="font-medium italic text-slate-400">{WAITING_IN}</span>);
  if (rows.length === 0) return null;
  return (
    <section>
      <SectionHeader title={`Leitura mensal · ${productName(product)}`} count={rows.length} unit={["mês", "meses"]} />
      <div className="overflow-hidden rounded-b-xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr style={{ background: "#1E293B" }} className="text-white">
                <th className="px-4 py-3 text-left font-semibold">Mês</th>
                <th className="px-3 py-3 text-right font-semibold">Base entregue</th>
                <th className="px-3 py-3 text-right font-semibold">Custo CRM</th>
                <th className="px-3 py-3 text-right font-semibold">Mídia</th>
                {["Sessões LP", "Preenchimentos", "Contr. no mês", "Contr. da coorte"].map((h) => (
                  <th key={h} className="px-3 py-3 text-right font-bold text-slate-900" style={{ background: "#DFF7F8", borderLeft: "1px solid #7CD7DD" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.month} className="border-t border-slate-100" style={{ background: i % 2 ? "#F8FAFC" : "#FFFFFF" }}>
                  <td className="px-4 py-2.5 font-semibold text-slate-700">{formatMonthLabel(r.month)}{cut && isPartialMonth(r.month, cut) ? " (parcial)" : ""}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{n(r.delivered)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{b(r.crmCost)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{b(r.media)}</td>
                  <td className={`text-right tabular-nums ${hl}`} style={hlStyle}>{n(r.sessions)}{r.sessionsPartial && <span className="ml-1 text-[10px] font-medium text-slate-400">parcial</span>}</td>
                  <td className={`text-right tabular-nums ${hl}`} style={hlStyle}>{n(r.forms)}</td>
                  <td className={`text-right tabular-nums ${hl}`} style={hlStyle}>{contr(r.contrMes)}</td>
                  <td className={`text-right tabular-nums ${hl}`} style={hlStyle}>{contr(r.contrCoorte)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-amber-300 font-bold text-slate-900" style={{ background: "#FFFBCC" }}>
                <td className="border-l-4 border-amber-400 px-4 py-2.5">Total Geral</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{n(sum("delivered"))}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{b(sum("crmCost"))}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{b(sum("media"))}</td>
                {(["sessions", "forms"] as const).map((k) => (
                  <td key={k} className="px-3 py-2.5 text-right tabular-nums" style={{ background: "#C8F1F4", borderLeft: "1px solid #7CD7DD" }}>{n(sum(k))}</td>
                ))}
                {(["contrMes", "contrCoorte"] as const).map((k) => (
                  <td key={k} className="px-3 py-2.5 text-right tabular-nums" style={{ background: "#C8F1F4", borderLeft: "1px solid #7CD7DD" }}>{contractsOk ? n(sum(k)) : WAITING_IN}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Contr. no mês conta pela data de confirmação; Contr. da coorte conta quem preencheu no mês e contratou depois. Mídia vem da planilha do comitê enquanto a Meta não está no Supabase novo; "—" é mês sem fonte.
      </p>
    </section>
  );
}

function Monthly({ activities, filters, setFilters, crm, funnel, product, period }: ViewProps & { crm: CrmDispatchRow[]; funnel: FunnelData; product: ProductFilter; period: Period }) {
  const data = useMemo(() => toCalendar(activities), [activities]);
  const productRows = useMemo(() => aggregateMonthlyByDimension(data, "segmento"), [data]);
  const channelRows = useMemo(() => aggregateMonthlyByDimension(data, "canal"), [data]);
  const series = useSeriesFilters({ filters, setFilters });
  const products = product === "all" ? FUNNEL_PRODUCTS : [product];
  return (
    <div className="space-y-8">
      {products.map((p) => <MonthlyFunnelTable key={p} crm={crm} funnel={funnel} product={p} period={period} />)}
      {productRows.length > 0 && (
        <div className="grid grid-cols-1 gap-6 2xl:grid-cols-2">
          <MonthlyStackedBarChart title="Evolução mensal por produto · CRM" rows={productRows} dimension="segmento" rentabilizacao seriesFilter={series.product} />
          <MonthlyStackedBarChart title="Evolução mensal por canal · CRM" rows={channelRows} dimension="canal" rentabilizacao seriesFilter={series.channel} />
        </div>
      )}
    </div>
  );
}

function Daily({ activities, filters, setFilters, months, lastSourceDate }: ViewProps & { months: string[]; lastSourceDate: string | null }) {
  const [month, setMonth] = useState(months[months.length - 1] ?? "");
  const [accumulated, setAccumulated] = useState(false);
  useEffect(() => {
    if (!months.includes(month)) setMonth(months[months.length - 1] ?? "");
  }, [months, month]);
  const data = useMemo(() => toCalendar(activities.filter((a) => toCalendarKey(a).startsWith(month))), [activities, month]);
  const productRaw = useMemo(() => aggregateDailyByDimension(data, "segmento"), [data]);
  const channelRaw = useMemo(() => aggregateDailyByDimension(data, "canal"), [data]);
  const productRows = useMemo(() => (accumulated ? accumulateDailyDimensionRows(productRaw) : productRaw), [accumulated, productRaw]);
  const channelRows = useMemo(() => (accumulated ? accumulateDailyDimensionRows(channelRaw) : channelRaw), [accumulated, channelRaw]);
  const series = useSeriesFilters({ filters, setFilters });
  const days = new Set(Object.keys(data)).size;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="text-xs text-slate-400">{days} dia{days !== 1 ? "s" : ""} com disparo</span>
        <ReportDailyModeControl accumulated={accumulated} onChange={setAccumulated} />
        <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Mês</span>
        <select aria-label="Mês do diário" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 shadow-sm" value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.map((m) => (
            <option key={m} value={m}>{m}{isPartialMonth(m, lastSourceDate) ? " (parcial)" : ""}</option>
          ))}
        </select>
      </div>
      {days === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">Nenhum dado diário disponível para os filtros atuais.</div>
      ) : (
        <div className="grid grid-cols-1 gap-6 2xl:grid-cols-2">
          <DailyStackedBarChart title={accumulated ? "Evolução diária acumulada por produto" : "Evolução diária por produto"} rows={productRows} dimension="segmento" rentabilizacao accumulated={accumulated} seriesFilter={series.product} />
          <DailyStackedBarChart title={accumulated ? "Evolução diária acumulada por canal" : "Evolução diária por canal"} rows={channelRows} dimension="canal" rentabilizacao accumulated={accumulated} seriesFilter={series.channel} />
        </div>
      )}
    </div>
  );
}

const toCalendarKey = (a: Activity) =>
  `${a.dataDisparo.getFullYear()}-${String(a.dataDisparo.getMonth() + 1).padStart(2, "0")}-${String(a.dataDisparo.getDate()).padStart(2, "0")}`;

type BlockComp = ({ title, children }: { title: string; children: ReactNode }) => JSX.Element;
const SOURCE_NAME: Record<string, string> = { ga4_lp: "GA4 · LPs (cloud.relacionamento, 439540906)", in_forms: "Export de formulários · equipe de IN", media_plan: "Mídia · planilha do comitê" };

function MiniTable({ head, rows, total }: { head: string[]; rows: (string | number)[][]; total?: (string | number)[] }) {
  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr style={{ background: "#1E293B" }} className="text-white">
          {head.map((h, i) => <th key={h} className={`px-3 py-2 font-semibold ${i ? "text-right" : "text-left"}`}>{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={String(r[0])} className="border-t border-slate-100" style={{ background: i % 2 ? "#F8FAFC" : "#FFFFFF" }}>
            {r.map((c, j) => <td key={j} className={`px-3 py-2 tabular-nums ${j ? "text-right text-slate-600" : "font-semibold text-slate-700"}`}>{typeof c === "number" ? fmtN(c) : c}</td>)}
          </tr>
        ))}
        {total && (
          <tr className="border-t-2 border-amber-300 font-bold text-slate-900" style={{ background: "#FFFBCC" }}>
            {total.map((c, j) => <td key={j} className={`px-3 py-2 tabular-nums ${j ? "text-right" : "border-l-4 border-amber-400"}`}>{typeof c === "number" ? fmtN(c) : c}</td>)}
          </tr>
        )}
      </tbody>
    </table>
  );
}

function FunnelSources({ funnel, Block }: { funnel: FunnelData; Block: BlockComp }) {
  const forms = funnel.loads.in_forms;
  const t = (forms?.totals ?? {}) as {
    forms?: number; pessoas?: number; pessoas_produto?: number; contratacoes?: number; linhas_contrato?: number; linhas_contrato_pos?: number; contratacoes_antes?: number;
    rows_dropped?: number; por_produto?: Record<string, number>; por_canal?: Record<string, number>;
    bi_card?: { forms: number; mulher: number; residencial: number; por_canal: Record<string, number> }; pendencias_in?: string[];
  };
  const prods = FUNNEL_PRODUCTS.filter((p) => funnel.forms.some((r) => r.product === p));
  const sftp = (p: FunnelProduct | null, k: "sftpEnviado" | "sftpHistorico" | "sftpNaoEnviado" | "sftpPendente") =>
    funnel.forms.filter((r) => r.kind === "preenchimento" && (p == null || r.product === p)).reduce((a, r) => a + r[k], 0);
  const monthsBy = (p: FunnelProduct, k: "contrMes" | "contrAntes") => funnel.formMonths.filter((r) => r.product === p).reduce((a, r) => a + r[k], 0);
  const canais = Object.keys({ ...(t.por_canal ?? {}), ...(t.bi_card?.por_canal ?? {}) });
  const motivos = [...funnel.motivos].sort((a, b) => b.forms - a.forms);
  return (
    <>
      <Block title="Fontes e corte do funil">
        <MiniTable
          head={["Fonte", "Corte", "Janela", "Linhas", "Carga"]}
          rows={(["ga4_lp", "in_forms", "media_plan"] as const).map((k) => {
            const l = funnel.loads[k];
            return l
              ? [SOURCE_NAME[k], formatCrmDate(l.cutDate), `${formatCrmDate(l.windowStart)} a ${formatCrmDate(l.windowEnd)}`, l.rowsLoaded, new Date(l.loadedAt).toLocaleString("pt-BR")]
              : [SOURCE_NAME[k], "—", "—", "—", "sem carga"];
          }).concat([["Meta Ads", "—", "—", "—", "tabela ausente no Supabase novo"]])}
        />
        <p className="text-xs text-slate-500">
          Sessões de Seguro Mulher de jun a nov/26 são parciais: a tag do GA4 quebrou em /seguro-mulher. A medida das CloudPages do SFMC entra como fonte própria quando o export chegar. Mês corrente é parcial em todas as fontes.
        </p>
      </Block>
      {forms && t.bi_card && (
        <Block title="Conciliação dos formulários · em conciliação com IN">
          <MiniTable
            head={["Recorte", "Export IN", "Card do BI", "Diferença"]}
            rows={[
              ...prods.map((p) => [productName(p), t.por_produto?.[p] ?? 0, (t.bi_card as unknown as Record<string, number>)[p] ?? "—", (t.por_produto?.[p] ?? 0) - ((t.bi_card as unknown as Record<string, number>)[p] ?? 0)]),
              ...canais.map((c) => [`Canal ${c}`, t.por_canal?.[c] ?? 0, t.bi_card!.por_canal[c] ?? "—", (t.por_canal?.[c] ?? 0) - (t.bi_card!.por_canal[c] ?? 0)]),
            ]}
            total={["Total", t.forms ?? 0, t.bi_card.forms, (t.forms ?? 0) - t.bi_card.forms]}
          />
          <p className="text-xs text-slate-500">
            {fmtN(t.forms ?? 0)} formulários de {fmtN(t.pessoas ?? 0)} pessoas distintas. {t.rows_dropped ? `${t.rows_dropped} linhas de total do rodapé descartadas. ` : ""}
            Nenhum CPF é gravado: a pessoa só é usada na carga, em memória, para não contar duas vezes. Recarregar o mesmo arquivo mantém as contagens.
          </p>
        </Block>
      )}
      {forms && (
        <Block title="Envio SFTP (operacional)">
          <MiniTable
            head={["Situação", ...prods.map(productName), "Total"]}
            rows={([
              ["Enviado com data", "sftpEnviado"],
              ["Enviado no histórico, sem data registrada", "sftpHistorico"],
              ["Não enviado (recusado na validação)", "sftpNaoEnviado"],
              ["Aguardando envio", "sftpPendente"],
            ] as const).map(([label, k]) => [label, ...prods.map((p) => sftp(p, k)), sftp(null, k)])}
            total={["Total", ...prods.map((p) => (["sftpEnviado", "sftpHistorico", "sftpNaoEnviado", "sftpPendente"] as const).reduce((a, k) => a + sftp(p, k), 0)), t.forms ?? 0]}
          />
          {motivos.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-slate-600">
              {motivos.slice(0, 8).map((m) => <li key={m.product + m.motivo}>{productName(m.product)}: {m.motivo.toLowerCase()} ({fmtN(m.forms)})</li>)}
            </ul>
          )}
        </Block>
      )}
      {forms && (
        <Block title={`Diagnóstico de contratações · ${contractsValidated(funnel) ? "validado por IN" : WAITING_IN}`}>
          <MiniTable
            head={["Leitura", ...prods.map(productName), "Total"]}
            rows={[
              ["Linhas com data de contratação", ...prods.map(() => "—"), t.linhas_contrato ?? 0],
              ["Linhas com contratação na data do formulário ou depois", ...prods.map(() => "—"), t.linhas_contrato_pos ?? 0],
              ["Contratações distintas (pessoa + produto)", ...prods.map((p) => monthsBy(p, "contrMes")), t.contratacoes ?? 0],
              ["Contratação anterior ao formulário (já tinha seguro)", ...prods.map((p) => monthsBy(p, "contrAntes")), t.contratacoes_antes ?? 0],
            ]}
          />
          <p className="text-xs text-slate-500">
            O export não traz ID de formulário nem de contrato. Até IN validar a regra de status e o recorte, os números ficam aqui e a página mostra {WAITING_IN}. Quando IN entregar IDs técnicos ou agregados homologados, a mesma carga preenche as colunas.
          </p>
        </Block>
      )}
      {t.pendencias_in && t.pendencias_in.length > 0 && (
        <Block title="Pendências com a equipe de IN">
          <ul className="list-disc pl-5">{t.pendencias_in.map((p) => <li key={p}>{p}</li>)}</ul>
        </Block>
      )}
    </>
  );
}

function Sources({ load, funnel }: { load: CrmLoad; funnel: FunnelData }) {
  const all = load.rows;
  const byStatus = groupCrm(all, (r) => r.status);
  const classified = byStatus.get("classificado") ?? [];
  const noDate = classified.filter((r) => !r.date);
  const review = all.filter((r) => r.status !== "classificado" && r.status !== "teste");
  const tests = byStatus.get("teste") ?? [];
  const suspects = sourceDuplicateSuspects(all);
  const last = summarizeCrm(classified.filter((r) => r.date)).lastDate;
  const serasa = classified.filter((r) => r.group === "pos_emissao_serasa");
  const rules = load.rules;
  const Block = ({ title, children }: { title: string; children: ReactNode }) => (
    <ReportChartPanel>
      <h3 className="mb-3 text-base font-bold text-slate-900">{title}</h3>
      <div className="space-y-2 text-sm text-slate-700">{children}</div>
    </ReportChartPanel>
  );
  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-2">
        <Block title="Origem dos dados">
          <p>Fonte única das linhas: <code>public.rentabilizacao_activities</code> (CRM restaurado), lida pela view <code>insurance_crm_dispatches</code>, um registro por ID.</p>
          <p>Última data de disparo classificada: <strong>{formatCrmDate(last)}</strong>. Leitura feita em {new Date(load.fetchedAt).toLocaleString("pt-BR")}.</p>
          <ul className="list-disc pl-5">
            {(["classificado", "pendente_activity", "conflito", "candidata", "teste"] as const).map((s) => (
              <li key={s}>{crmStatusName(s)}: <strong>{formatCrmNumber(byStatus.get(s)?.length ?? 0)}</strong></li>
            ))}
            <li>Classificados sem data válida (fora das séries): <strong>{noDate.length}</strong></li>
            <li>Pós-emissão Serasa: {serasa.filter((r) => r.product === "mulher").length} Mulher e {serasa.filter((r) => r.product === "residencial").length} Residencial, pelo par jornada + Activity Name.</li>
          </ul>
        </Block>
        <Block title={`Regras ${rules?.ruleVersion ?? "(nenhuma ativa)"}`}>
          {rules ? (
            <>
              <p>{rules.journeys.length} jornadas exatas (testes inclusos), {rules.activities.length} Activity Names da jornada compartilhada de Pós-emissão Serasa e {rules.prefixes.length} prefixos de descoberta. Nome comparado sem diferença de caixa e de espaço nas pontas; a grafia original fica para exibição.</p>
              <ul className="list-disc pl-5 text-xs text-slate-600">
                {rules.sources.map((s) => (
                  <li key={s.file}><code>{s.file}</code> (sha256 {s.sha256_prefix}…): {s.use}</li>
                ))}
              </ul>
              <p className="text-xs text-slate-500">Prefixo só descobre jornada nova, que entra como candidata e fica fora dos números até o mapa ser revisado.</p>
            </>
          ) : (
            <p>Nenhum conjunto de regras ativo.</p>
          )}
        </Block>
      </div>
      <ReportDataTable
        title="Pendências de classificação"
        kicker={review.length ? `${review.length} linhas fora dos indicadores` : "Nenhuma pendência no momento"}
        rows={review}
        columns={[
          { key: "status", label: "Situação", render: (r) => crmStatusName(r.status), csv: (r) => r.status },
          { key: "activity", label: "Activity Name", render: (r) => r.activityName || "(vazio)", csv: (r) => r.activityName },
          { key: "channel", label: "Canal", render: (r) => r.channelRaw, csv: (r) => r.channelRaw },
          { key: "date", label: "Data", render: (r) => formatCrmDate(r.date), csv: (r) => r.date },
          { key: "id", label: "ID na fonte", render: (r) => <span className="font-mono text-[10px]">{r.id}</span>, csv: (r) => r.id },
        ]}
        rowKey={(r) => r.id}
        firstLabel="Jornada"
        firstValue={(r) => <span className="font-mono text-[11px]">{r.journey}</span>}
        csvName="seguros-crm-pendencias.csv"
      />
      <ReportDataTable
        title="Testes fora dos indicadores"
        kicker={`${tests.length} linhas`}
        rows={tests}
        columns={[
          { key: "activity", label: "Activity Name", render: (r) => r.activityName, csv: (r) => r.activityName },
          { key: "channel", label: "Canal", render: (r) => r.channelRaw, csv: (r) => r.channelRaw },
          { key: "date", label: "Data", render: (r) => formatCrmDate(r.date), csv: (r) => r.date },
        ]}
        rowKey={(r) => r.id}
        firstLabel="Jornada"
        firstValue={(r) => <span className="font-mono text-[11px]">{r.journey}</span>}
      />
      <Block title="Possível duplicidade na própria fonte">
        <p>
          {suspects.length === 0
            ? "Nenhum par de IDs distintos com a mesma jornada, Activity Name, canal e data."
            : `${suspects.length} grupos de IDs distintos com a mesma jornada, Activity Name, canal e data. São sugestões para revisão; nada foi consolidado.`}
        </p>
        {suspects.slice(0, 50).map((g) => (
          <p key={g[0].id} className="font-mono text-[11px] text-slate-500">
            {g[0].journey} · {g[0].activityName} · {g[0].channel} · {g[0].date}: {g.map((r) => r.id.slice(0, 8)).join(", ")}
          </p>
        ))}
      </Block>
      <FunnelSources funnel={funnel} Block={Block} />
    </div>
  );
}


const PRODUCT_TABS: { key: ProductFilter; label: string }[] = [
  { key: "all", label: "Todos" },
  { key: "mulher", label: "Mulher" },
  { key: "residencial", label: "Residencial" },
  { key: "celular", label: "Celular" },
];

export function InsuranceCrmWorkspace() {
  const [view, setView] = useState<ReportView | "sources">("performance");
  const [load, setLoad] = useState<CrmLoad | null>(null);
  const [funnel, setFunnel] = useState<FunnelData | null>(null);
  const [error, setError] = useState("");
  const [product, setProduct] = useState<ProductFilter>("all");
  const [seriesFilters, setSeriesFilters] = useState<CrmFilters>({ product: "all", group: "all", channel: "all", from: null, to: null });
  const { startDate, endDate } = usePeriod();
  const period = useMemo<Period>(() => ({ from: format(startDate, "yyyy-MM-dd"), to: format(endDate, "yyyy-MM-dd") }), [startDate, endDate]);
  useEffect(() => {
    let active = true;
    Promise.all([fetchInsuranceCrm(), fetchInsuranceFunnel()])
      .then(([l, f]) => {
        if (!active) return;
        setLoad(l);
        setFunnel(f);
      })
      .catch((e) => active && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      active = false;
    };
  }, []);
  const classified = useMemo(() => (load ? filterCrmRows(load.rows, { product: "all", group: "all", channel: "all", from: null, to: null }) : []), [load]);
  // Produto vem do filtro global da página; canal dos gráficos é só um destaque de série.
  const crmFilters = useMemo<CrmFilters>(
    () => ({ ...seriesFilters, product: product === "all" || product === "celular" ? "all" : product, from: period.from, to: period.to }),
    [seriesFilters, product, period],
  );
  const rows = useMemo(() => (product === "celular" ? [] : filterCrmRows(classified, crmFilters)), [classified, crmFilters, product]);
  const summary = useMemo(() => summarizeCrm(rows), [rows]);
  const activities = useMemo(() => rows.map(toActivity), [rows]);
  const lastSourceDate = useMemo(() => summarizeCrm(classified).lastDate, [classified]);
  const setSeries = (patch: Partial<CrmFilters>) => {
    if (patch.product !== undefined) setProduct(patch.product);
    setSeriesFilters((f) => ({ ...f, ...patch, product: "all" }));
  };
  const total = useMemo(() => {
    if (!funnel) return null;
    const products = product === "all" ? FUNNEL_PRODUCTS : [product];
    return sumRows(buildFunnel(classified, funnel, product, period, byProduct, products.map((p) => ({ key: p, label: productName(p) }))));
  }, [classified, funnel, product, period]);
  const contractsOk = funnel ? contractsValidated(funnel) : false;
  const productLabel = product === "all" ? "Mulher, Residencial e Celular" : productName(product);

  return (
    <section className="space-y-6" aria-label="Relatórios de Seguros">
      <ReportWorkspaceHeader
        title="Relatórios | Seguros"
        view={view === "sources" ? null : view}
        views={VIEWS}
        onViewChange={setView}
        extraView={
          <button
            type="button"
            aria-current={view === "sources" ? "page" : undefined}
            onClick={() => setView("sources")}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${view === "sources" ? "bg-white text-slate-900 shadow-sm" : "text-white/80 hover:bg-white/15 hover:text-white"}`}
          >
            Fontes e revisão
          </button>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <nav aria-label="Produto" className="flex rounded-xl border border-white/30 bg-white/15 p-1">
              {PRODUCT_TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={product === t.key}
                  onClick={() => setProduct(t.key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${product === t.key ? "bg-white text-slate-900 shadow-sm" : "text-white/80 hover:bg-white/15 hover:text-white"}`}
                >
                  {t.label}
                </button>
              ))}
            </nav>
            <PeriodSelector />
          </div>
        }
        description={
          <>
            {formatCrmNumber(summary.dispatches)} disparos analisados · {productLabel} · CRM, LPs, mídia, preenchimentos e contratações
            <span className="ml-2 opacity-70">
              · corte: CRM {formatCrmDate(lastSourceDate)}
              {funnel?.loads.ga4_lp ? ` · GA4 ${formatCrmDate(funnel.loads.ga4_lp.cutDate)}` : ""}
              {funnel?.loads.in_forms ? ` · formulários ${formatCrmDate(funnel.loads.in_forms.cutDate)}` : ""}
              {funnel?.loads.media_plan ? ` · mídia ${formatCrmDate(funnel.loads.media_plan.cutDate)}` : ""}
            </span>
          </>
        }
        summaryStrip={
          total && view !== "sources" ? (
            <ReportKpiStrip
              columns={5}
              items={[
                { label: "Base Entregue", value: total.delivered == null ? "—" : fmtN(total.delivered), sub: `CRM · ${formatCrmNumber(summary.dispatches)} disparos` },
                { label: "Sessões LP", value: total.sessions == null ? "—" : fmtN(total.sessions), sub: total.sessionsPartial ? "GA4 · parcial no período" : "GA4" },
                { label: "Preenchimentos", value: total.forms == null ? "—" : fmtN(total.forms), sub: "export IN · em conciliação" },
                { label: "Contratações", value: contractsOk ? fmtN(total.contracts ?? 0) : WAITING_IN, sub: "no mês e da coorte", muted: !contractsOk },
                {
                  label: "Investimento",
                  value: fmtBRL((total.crmCost ?? 0) + (total.media ?? 0)),
                  sub: `CRM ${fmtBRL(total.crmCost ?? 0)} · mídia ${total.media == null ? "sem fonte" : fmtBRL(total.media)}`,
                },
              ].map((kpi) => ({
                label: kpi.label,
                value: (
                  <div className="flex flex-col items-center leading-tight">
                    <span className={`whitespace-nowrap tabular-nums font-bold ${kpi.muted ? "text-base italic text-slate-400" : "text-xl text-slate-800"}`}>{kpi.value}</span>
                    <span className="mt-0.5 text-[11px] font-normal text-slate-500">{kpi.sub}</span>
                  </div>
                ),
              }))}
            />
          ) : null
        }
      />
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}
      {(!load || !funnel) && !error && <p role="status" className="text-sm text-slate-500">Carregando Seguros…</p>}
      {load && funnel && (
        <>
          {view === "performance" && <Overview crm={classified} funnel={funnel} product={product} period={period} activities={activities} setProduct={setProduct} />}
          {view === "monthly" && <Monthly activities={activities} filters={crmFilters} setFilters={setSeries} crm={classified} funnel={funnel} product={product} period={period} />}
          {view === "daily" && <Daily activities={activities} filters={crmFilters} setFilters={setSeries} months={monthSpan(rows)} lastSourceDate={lastSourceDate} />}
          {view === "sources" && <Sources load={load} funnel={funnel} />}
        </>
      )}
    </section>
  );
}
