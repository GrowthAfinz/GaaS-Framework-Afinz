import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ReportWorkspaceHeader,
  ReportKpiStrip,
  ReportChartPanel,
  type ReportView,
} from "../relatorio/ReportWorkspace";
import { ReportTimeSeriesChart } from "../relatorio/ReportTimeSeriesChart";
import { ReportDataTable, type ReportTableColumn } from "../relatorio/ReportDataTable";
import {
  CRM_CHANNELS,
  CRM_GROUPS,
  CRM_PRODUCTS,
  coverageState,
  crmGroupName,
  crmProductName,
  crmStatusName,
  daysOfMonth,
  drillRows,
  filterCrmRows,
  formatCrmDate,
  formatCrmMoney,
  formatCrmNumber,
  formatCrmRate,
  groupCrm,
  isPartialMonth,
  monthSpan,
  sourceDuplicateSuspects,
  summarizeCrm,
  type CoveredSum,
  type CrmDispatchRow,
  type CrmDrillRow,
  type CrmFilters,
  type CrmSummary,
} from "./insuranceCrmModel";
import { fetchInsuranceCrm, type CrmLoad } from "./insuranceCrmService";

const VIEWS: readonly ReportView[] = ["performance", "daily", "monthly"];
const select =
  "ml-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm";
const note =
  "rounded-xl border border-cyan-100 bg-cyan-50/60 px-5 py-3 text-xs leading-relaxed text-slate-600";

type SeriesMetric = "dispatches" | "sent" | "delivered" | "opens" | "clicks" | "channelCost";
const SERIES_OPTIONS: [SeriesMetric, string][] = [
  ["dispatches", "Disparos"],
  ["sent", "Base enviada"],
  ["delivered", "Base entregue"],
  ["opens", "Aberturas"],
  ["clicks", "Cliques"],
  ["channelCost", "Custo de canal"],
];
const seriesValue = (s: CrmSummary, m: SeriesMetric): number | null =>
  m === "dispatches" ? s.dispatches : s[m].value;
const formatSeries = (m: SeriesMetric) => (v: number) =>
  m === "channelCost" ? formatCrmMoney(v) : formatCrmNumber(v);

/** Valor com a condição de cobertura ao lado, sem confundir ausência com zero. */
function Covered({ c, money }: { c: CoveredSum; money?: boolean }) {
  const state = coverageState(c);
  if (state === "nao_aplicavel") return <span className="text-slate-400">não se aplica</span>;
  if (state === "ausente") return <span className="text-slate-400">sem dado na fonte</span>;
  return (
    <span>
      {money ? formatCrmMoney(c.value) : formatCrmNumber(c.value)}
      {state === "parcial" && (
        <span className="ml-1 text-[10px] font-semibold text-amber-700" title="Linhas aplicáveis com valor na fonte">
          parcial {c.observed}/{c.applicable}
        </span>
      )}
    </span>
  );
}
function Rate({ r }: { r: { value: number | null; rows: number; eligible: number } }) {
  if (r.eligible === 0) return <span className="text-slate-400">não se aplica</span>;
  if (r.value === null) return <span className="text-slate-400">sem dado</span>;
  return (
    <span>
      {formatCrmRate(r.value)}
      {r.rows < r.eligible && (
        <span className="ml-1 text-[10px] font-semibold text-amber-700" title="Linhas com numerador e denominador observados">
          {r.rows}/{r.eligible}
        </span>
      )}
    </span>
  );
}

function summaryColumns<T>(get: (row: T) => CrmSummary): ReportTableColumn<T>[] {
  return [
    { key: "dispatches", label: "Disparos", render: (r) => formatCrmNumber(get(r).dispatches), csv: (r) => get(r).dispatches },
    { key: "sent", label: "Base enviada", render: (r) => <Covered c={get(r).sent} />, csv: (r) => get(r).sent.value },
    { key: "delivered", label: "Base entregue", render: (r) => <Covered c={get(r).delivered} />, csv: (r) => get(r).delivered.value },
    { key: "deliveryRate", label: "Taxa de entrega", render: (r) => <Rate r={get(r).deliveryRate} />, csv: (r) => get(r).deliveryRate.value },
    { key: "opens", label: "Aberturas", render: (r) => <Covered c={get(r).opens} />, csv: (r) => get(r).opens.value },
    { key: "openRate", label: "Taxa de abertura", render: (r) => <Rate r={get(r).openRate} />, csv: (r) => get(r).openRate.value },
    { key: "clicks", label: "Cliques", render: (r) => <Covered c={get(r).clicks} />, csv: (r) => get(r).clicks.value },
    { key: "clickRate", label: "Taxa de clique", render: (r) => <Rate r={get(r).clickRate} />, csv: (r) => get(r).clickRate.value },
    { key: "cost", label: "Custo de canal", render: (r) => <Covered c={get(r).channelCost} money />, csv: (r) => get(r).channelCost.value },
  ];
}

function DrillTable({ rows, title }: { rows: CrmDispatchRow[]; title: string }) {
  const data = useMemo(() => drillRows(rows), [rows]);
  const columns: ReportTableColumn<CrmDrillRow>[] = [
    { key: "product", label: "Produto", render: (r) => crmProductName(r.product), csv: (r) => crmProductName(r.product) },
    { key: "group", label: "Grupo", render: (r) => crmGroupName(r.group), csv: (r) => crmGroupName(r.group) },
    { key: "activity", label: "Activity Name", render: (r) => <span className="font-mono text-[11px]">{r.activityName || "(vazio)"}</span>, csv: (r) => r.activityName },
    { key: "channel", label: "Canal", render: (r) => r.channel, csv: (r) => r.channel },
    { key: "period", label: "Datas", render: (r) => `${formatCrmDate(r.summary.firstDate)} a ${formatCrmDate(r.summary.lastDate)}`, csv: (r) => `${r.summary.firstDate} a ${r.summary.lastDate}` },
    ...summaryColumns<CrmDrillRow>((r) => r.summary),
  ];
  return (
    <ReportDataTable
      title={title}
      kicker="Origem do agregado"
      rows={data}
      columns={columns}
      rowKey={(r) => r.key}
      firstLabel="Jornada"
      firstValue={(r) => <span className="font-mono text-[11px]">{r.journey}</span>}
      csvName="seguros-crm-jornadas.csv"
      minWidth={1500}
    />
  );
}

function MetricSwitch({ value, onChange }: { value: SeriesMetric; onChange: (m: SeriesMetric) => void }) {
  return (
    <div className="flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
      {SERIES_OPTIONS.map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(k)}
          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${value === k ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-50"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const seriesKeyOf = (r: CrmDispatchRow, by: "product" | "channel" | "group") =>
  by === "product" ? crmProductName(r.product) : by === "channel" ? r.channel : crmGroupName(r.group);

function Overview({ rows, summary, lastSourceDate }: { rows: CrmDispatchRow[]; summary: CrmSummary; lastSourceDate: string | null }) {
  const byProduct = CRM_PRODUCTS.map((p): { key: string; label: string; s: CrmSummary } => ({ key: p, label: crmProductName(p), s: summarizeCrm(rows.filter((r) => r.product === p)) }));
  const byChannel = [...groupCrm(rows, (r) => r.channel).entries()].map(([k, l]) => ({ key: k, label: k, s: summarizeCrm(l) }));
  const byGroup = [...groupCrm(rows, (r) => r.group ?? "").entries()].map(([k, l]) => ({ key: k, label: crmGroupName(k), s: summarizeCrm(l) }));
  type Line = { key: string; label: string; s: CrmSummary };
  const cols = summaryColumns<Line>((r) => r.s);
  return (
    <div className="space-y-6">
      <ReportDataTable
        title="Mulher, Residencial e combinado"
        kicker="Comunicação CRM"
        rows={[...byProduct, { key: "all", label: "Combinado", s: summary }]}
        columns={cols}
        rowKey={(r) => r.key}
        firstLabel="Produto"
        firstValue={(r) => <strong>{r.label}</strong>}
        csvName="seguros-crm-produto.csv"
        minWidth={1100}
      />
      <div className="grid gap-6 xl:grid-cols-2">
        <ReportDataTable title="Por canal" kicker="Recorte filtrado" rows={byChannel} columns={cols} rowKey={(r) => r.key} firstLabel="Canal" firstValue={(r) => r.label} csvName="seguros-crm-canal.csv" minWidth={1100} />
        <ReportDataTable title="Por grupo" kicker="Recorte filtrado" rows={byGroup} columns={cols} rowKey={(r) => r.key} firstLabel="Grupo" firstValue={(r) => r.label} csvName="seguros-crm-grupo.csv" minWidth={1100} />
      </div>
      <p className={note}>
        Disparo é uma linha de comunicação da fonte de CRM, não uma pessoa. Base enviada é a Base Total e base entregue é a Base
        Acionável da Dinâmica BI. Taxas usam a razão das somas só nas linhas em que numerador e denominador existem. O custo de
        canal não vem gravado nessa fonte: o painel estima pela tarifa vigente do canal vezes a base entregue, a mesma regra do
        restante do GaaS. Última data de disparo na fonte: {formatCrmDate(lastSourceDate)}.
      </p>
      <DrillTable rows={rows} title="Jornadas e Activity Names do recorte" />
    </div>
  );
}

function Monthly({ rows, lastSourceDate }: { rows: CrmDispatchRow[]; lastSourceDate: string | null }) {
  const [metric, setMetric] = useState<SeriesMetric>("dispatches");
  const [by, setBy] = useState<"product" | "channel" | "group">("product");
  const [focus, setFocus] = useState<string>("");
  const months = monthSpan(rows);
  const groups = [...new Set(rows.map((r) => seriesKeyOf(r, by)))].sort();
  const byMonth = groupCrm(rows, (r) => r.month!);
  const data = months.map((m) => {
    const list = byMonth.get(m) ?? [];
    return {
      month: m + (isPartialMonth(m, lastSourceDate) ? " (parcial)" : ""),
      ...Object.fromEntries(groups.map((g) => [g, seriesValue(summarizeCrm(list.filter((r) => seriesKeyOf(r, by) === g)), metric)])),
    };
  });
  const tableRows = months.map((m) => ({ m, s: summarizeCrm(byMonth.get(m) ?? []) }));
  const focusRows = focus ? rows.filter((r) => r.month === focus) : [];
  return (
    <div className="space-y-6">
      <ReportTimeSeriesChart
        title="Evolução mensal"
        kicker="Comunicação CRM"
        data={data}
        xKey="month"
        series={groups}
        formatValue={formatSeries(metric)}
        controls={
          <>
            <MetricSwitch value={metric} onChange={setMetric} />
            <select aria-label="Quebrar série por" className={select} value={by} onChange={(e) => setBy(e.target.value as typeof by)}>
              <option value="product">Por produto</option>
              <option value="channel">Por canal</option>
              <option value="group">Por grupo</option>
            </select>
          </>
        }
        description="Valor ausente aparece como lacuna, não como zero. Mês em andamento fica marcado como parcial."
      />
      <ReportDataTable
        title="Mensal"
        kicker="Clique no mês para ver jornadas e Activity Names"
        rows={tableRows}
        columns={summaryColumns<{ m: string; s: CrmSummary }>((r) => r.s)}
        rowKey={(r) => r.m}
        firstLabel="Mês"
        firstValue={(r) => (
          <button type="button" className="font-semibold text-cyan-700 underline" onClick={() => setFocus(r.m === focus ? "" : r.m)}>
            {r.m}
            {isPartialMonth(r.m, lastSourceDate) ? " (parcial)" : ""}
          </button>
        )}
        csvName="seguros-crm-mensal.csv"
        minWidth={1100}
      />
      {focus && <DrillTable rows={focusRows} title={`Jornadas e Activity Names de ${focus}`} />}
    </div>
  );
}

function Daily({ rows, lastSourceDate }: { rows: CrmDispatchRow[]; lastSourceDate: string | null }) {
  const months = monthSpan(rows);
  const [month, setMonth] = useState(months[months.length - 1] ?? "");
  const [metric, setMetric] = useState<SeriesMetric>("dispatches");
  const [by, setBy] = useState<"product" | "channel" | "group">("product");
  const [day, setDay] = useState("");
  useEffect(() => {
    if (!months.includes(month)) setMonth(months[months.length - 1] ?? "");
  }, [months.join(","), month]);
  const monthRows = rows.filter((r) => r.month === month);
  const groups = [...new Set(rows.map((r) => seriesKeyOf(r, by)))].sort();
  const byDay = groupCrm(monthRows, (r) => r.date!);
  const days = month ? daysOfMonth(month).filter((d) => !lastSourceDate || d <= lastSourceDate) : [];
  const data = days.map((d) => {
    const list = byDay.get(d) ?? [];
    return { day: d.slice(8), ...Object.fromEntries(groups.map((g) => [g, seriesValue(summarizeCrm(list.filter((r) => seriesKeyOf(r, by) === g)), metric)])) };
  });
  const tableRows = days.filter((d) => byDay.has(d)).map((d) => ({ d, s: summarizeCrm(byDay.get(d)!) }));
  return (
    <div className="space-y-6">
      <ReportTimeSeriesChart
        title={`Diário de ${month || "—"}`}
        kicker="Comunicação CRM"
        data={data}
        xKey="day"
        labelPrefix="Dia"
        series={groups}
        formatValue={formatSeries(metric)}
        controls={
          <>
            <select aria-label="Mês do diário" className={select} value={month} onChange={(e) => { setMonth(e.target.value); setDay(""); }}>
              {months.map((m) => (
                <option key={m} value={m}>{m}{isPartialMonth(m, lastSourceDate) ? " (parcial)" : ""}</option>
              ))}
            </select>
            <MetricSwitch value={metric} onChange={setMetric} />
            <select aria-label="Quebrar série por" className={select} value={by} onChange={(e) => setBy(e.target.value as typeof by)}>
              <option value="product">Por produto</option>
              <option value="channel">Por canal</option>
              <option value="group">Por grupo</option>
            </select>
          </>
        }
        description="Dia pela Data de Disparo no fuso de São Paulo. Dias sem disparo aparecem zerados em Disparos; as demais medidas ficam vazias."
      />
      <ReportDataTable
        title="Dias com disparo"
        kicker="Clique no dia para ver jornadas e Activity Names"
        rows={tableRows}
        columns={summaryColumns<{ d: string; s: CrmSummary }>((r) => r.s)}
        rowKey={(r) => r.d}
        firstLabel="Dia"
        firstValue={(r) => (
          <button type="button" className="font-semibold text-cyan-700 underline" onClick={() => setDay(r.d === day ? "" : r.d)}>
            {formatCrmDate(r.d)}
          </button>
        )}
        csvName="seguros-crm-diario.csv"
        minWidth={1100}
      />
      {day && <DrillTable rows={monthRows.filter((r) => r.date === day)} title={`Jornadas e Activity Names de ${formatCrmDate(day)}`} />}
    </div>
  );
}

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
            Acompanhamento de comunicação CRM · {filters.product === "all" ? "Mulher e Residencial" : crmProductName(filters.product)} ·{" "}
            {summary.firstDate ? `${formatCrmDate(summary.firstDate)} a ${formatCrmDate(summary.lastDate)}` : "sem disparos no recorte"} · resultado
            comercial na próxima fase
          </>
        }
        summaryStrip={
          load && view !== "sources" ? (
            <ReportKpiStrip
              items={[
                { label: "Disparos", value: formatCrmNumber(summary.dispatches) },
                { label: "Base entregue", value: <Covered c={summary.delivered} /> },
                { label: "Aberturas", value: <Covered c={summary.opens} /> },
                { label: "Custo de canal (estimado)", value: <Covered c={summary.channelCost} money /> },
              ]}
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
          {view === "performance" && <Overview rows={rows} summary={summary} lastSourceDate={lastSourceDate} />}
          {view === "monthly" && <Monthly rows={rows} lastSourceDate={lastSourceDate} />}
          {view === "daily" && <Daily rows={rows} lastSourceDate={lastSourceDate} />}
          {view === "sources" && <Sources load={load} />}
        </>
      )}
    </section>
  );
}
