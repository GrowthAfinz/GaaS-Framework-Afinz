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
import { MonthlyStackedBarChart } from "../relatorio/MonthlyStackedBarChart";
import { MonthlyResultsTable } from "../relatorio/MonthlyResultsTable";
import { DailyStackedBarChart } from "../relatorio/DailyStackedBarChart";
import { aggregateMonthlyByDimension, aggregateMonthlyTotals } from "../../utils/monthlyAggregation";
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

function Overview({ activities, filters, setFilters }: ViewProps) {
  const total = useMemo(() => computeRow(activities, "Total"), [activities]);
  const byProduct = useMemo(() => groupRows(activities, (a) => a.segmento), [activities]);
  const byGroup = useMemo(() => groupRows(activities, (a) => a.parceiro), [activities]);
  const byChannel = useMemo(() => groupRows(activities, (a) => a.canal), [activities]);
  const toggle = <K extends keyof CrmFilters>(key: K, value: CrmFilters[K] | undefined) =>
    setFilters({ [key]: value === undefined || filters[key] === value ? "all" : value } as Partial<CrmFilters>);
  return (
    <div className="space-y-8">
      <PerformanceSection title="Performance produtos" unit={["produto", "produtos"]} firstLabel="Produto" rows={byProduct} total={total} csvName="relatorio_seguros_produto.csv" onRowClick={(l) => toggle("product", productByName(l))} />
      <PerformanceSection title="Performance grupos" unit={["grupo", "grupos"]} firstLabel="Grupo" rows={byGroup} total={total} csvName="relatorio_seguros_grupo.csv" onRowClick={(l) => toggle("group", groupByName(l))} />
      <PerformanceSection title="Performance canais" unit={["canal", "canais"]} firstLabel="Canal" rows={byChannel} total={total} csvName="relatorio_seguros_canal.csv" onRowClick={(l) => toggle("channel", CRM_CHANNELS.find((c) => c === l))} />
    </div>
  );
}

function Monthly({ activities, filters, setFilters }: ViewProps) {
  const data = useMemo(() => toCalendar(activities), [activities]);
  const totals = useMemo(() => aggregateMonthlyTotals(data), [data]);
  const productRows = useMemo(() => aggregateMonthlyByDimension(data, "segmento"), [data]);
  const channelRows = useMemo(() => aggregateMonthlyByDimension(data, "canal"), [data]);
  const series = useSeriesFilters({ filters, setFilters });
  if (totals.length === 0) {
    return <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">Nenhum dado mensal disponível para os filtros atuais.</div>;
  }
  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <span className="text-xs text-slate-400">{totals.length} mês{totals.length !== 1 ? "es" : ""} no recorte</span>
      </div>
      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-2">
        <MonthlyStackedBarChart title="Evolução mensal por produto" rows={productRows} dimension="segmento" rentabilizacao seriesFilter={series.product} />
        <MonthlyStackedBarChart title="Evolução mensal por canal" rows={channelRows} dimension="canal" rentabilizacao seriesFilter={series.channel} />
      </div>
      <MonthlyResultsTable rows={totals} rentabilizacao />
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

function Sources({ load }: { load: CrmLoad }) {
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
      <Block title="Fora desta fase">
        <p>Cadastros na LP, contratações, investimento digital total e custo por contratação dependem da fonte de resultado comercial e entram na próxima fase. Até lá, este painel acompanha só a comunicação de CRM.</p>
      </Block>
    </div>
  );
}


export function InsuranceCrmWorkspace() {
  const [view, setView] = useState<ReportView | "sources">("performance");
  const [load, setLoad] = useState<CrmLoad | null>(null);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState<CrmFilters>({ product: "all", group: "all", channel: "all", from: null, to: null });
  useEffect(() => {
    let active = true;
    fetchInsuranceCrm()
      .then((l) => active && setLoad(l))
      .catch((e) => active && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      active = false;
    };
  }, []);
  const rows = useMemo(() => (load ? filterCrmRows(load.rows, filters) : []), [load, filters]);
  const summary = useMemo(() => summarizeCrm(rows), [rows]);
  const activities = useMemo(() => rows.map(toActivity), [rows]);
  const total = useMemo(() => computeRow(activities, "Total"), [activities]);
  const lastSourceDate = useMemo(
    () => (load ? summarizeCrm(filterCrmRows(load.rows, { product: "all", group: "all", channel: "all", from: null, to: null })).lastDate : null),
    [load],
  );
  const months = useMemo(
    () => (load ? monthSpan(filterCrmRows(load.rows, { product: "all", group: "all", channel: "all", from: null, to: null })) : []),
    [load],
  );
  const set = (patch: Partial<CrmFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const monthEnd = (m: string) => daysOfMonth(m).slice(-1)[0];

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
        description={
          <>
            {formatCrmNumber(summary.dispatches)} disparos analisados · {filters.product === "all" ? "Mulher e Residencial" : crmProductName(filters.product)} · comunicação CRM, resultado comercial na próxima fase
            <span className="ml-2 opacity-70">· {summary.firstDate ? `${formatCrmDate(summary.firstDate)} – ${formatCrmDate(summary.lastDate)}` : "sem disparos no recorte"}</span>
          </>
        }
        summaryStrip={
          load && view !== "sources" ? (
            <ReportKpiStrip
              items={[
                { label: "Base Enviada", value: fmtN(total.baseEnviada) },
                { label: "Base Entregue", value: fmtN(total.baseEntregue) },
                { label: "Aberturas", value: fmtN(total.aberturas) },
                { label: "Cliques", value: fmtN(total.cliques) },
                { label: "Custo Total", value: fmtBRL(total.custoTotal) },
              ].map((kpi) => ({ label: kpi.label, value: <MetricValue value={kpi.value} current={0} previous={0} align="center" strong valueClassName="text-xl text-slate-800" /> }))}
            />
          ) : null
        }
      />
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}
      {!load && !error && (
        <p role="status" className="text-sm text-slate-500">Carregando o CRM de Seguros…</p>
      )}
      {load && (
        <>
          <div className="flex flex-wrap items-end gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <label className="text-sm">
              Produto
              <select aria-label="Produto" className={select} value={filters.product} onChange={(e) => set({ product: e.target.value as CrmFilters["product"] })}>
                <option value="all">Mulher e Residencial</option>
                {CRM_PRODUCTS.map((p) => <option key={p} value={p}>{crmProductName(p)}</option>)}
              </select>
            </label>
            <label className="text-sm">
              Grupo
              <select aria-label="Grupo" className={select} value={filters.group} onChange={(e) => set({ group: e.target.value as CrmFilters["group"] })}>
                <option value="all">Todos</option>
                {CRM_GROUPS.map((g) => <option key={g} value={g}>{crmGroupName(g)}</option>)}
              </select>
            </label>
            <label className="text-sm">
              Canal
              <select aria-label="Canal" className={select} value={filters.channel} onChange={(e) => set({ channel: e.target.value as CrmFilters["channel"] })}>
                <option value="all">Todos</option>
                {CRM_CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="text-sm">
              De
              <select aria-label="Mês inicial" className={select} value={filters.from?.slice(0, 7) ?? ""} onChange={(e) => set({ from: e.target.value ? e.target.value + "-01" : null })}>
                <option value="">Início</option>
                {months.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            <label className="text-sm">
              Até
              <select aria-label="Mês final" className={select} value={filters.to?.slice(0, 7) ?? ""} onChange={(e) => set({ to: e.target.value ? monthEnd(e.target.value) : null })}>
                <option value="">Última data</option>
                {months.map((m) => <option key={m} value={m}>{m}{isPartialMonth(m, lastSourceDate) ? " (parcial)" : ""}</option>)}
              </select>
            </label>
            <span className="ml-auto text-xs text-slate-500">
              Última data de disparo na fonte: <strong>{formatCrmDate(lastSourceDate)}</strong>
            </span>
          </div>
          {view === "performance" && <Overview activities={activities} filters={filters} setFilters={set} />}
          {view === "monthly" && <Monthly activities={activities} filters={filters} setFilters={set} />}
          {view === "daily" && <Daily activities={activities} filters={filters} setFilters={set} months={monthSpan(rows)} lastSourceDate={lastSourceDate} />}
          {view === "sources" && <Sources load={load} />}
        </>
      )}
    </section>
  );
}
