import { supabase } from "../../services/supabaseClient";
import type { CoverageRow, FormMonthRow, FormRow, FunnelData, Ga4Row, MediaRow, MotivoRow, SourceLoad } from "./insuranceFunnelModel";

const n = (v: unknown) => (v == null ? 0 : Number(v));

async function readAll<T>(table: string, columns: string, order: string[]): Promise<T[]> {
  const out: T[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    let query = supabase.from(table).select(columns);
    for (const col of order) query = query.order(col, { ascending: true });
    const { data, error } = await query.range(from, from + size - 1);
    if (error) throw new Error(`Não foi possível ler ${table}: ${error.message}`);
    const page = (data ?? []) as unknown as T[];
    out.push(...page);
    if (page.length < size) break;
  }
  return out;
}

/** Leitura somente: fontes do funil já agregadas no banco (sem dado de pessoa). */
export async function fetchInsuranceFunnel(): Promise<FunnelData> {
  type R = Record<string, unknown>;
  const [loads, ga4, forms, months, motivos, media, coverage] = await Promise.all([
    supabase.from("insurance_source_loads").select("source,cut_date,window_start,window_end,rows_read,rows_loaded,loaded_at,file_sha256,notes,totals").eq("active", true),
    readAll<R>("insurance_lp_ga4_daily", "session_date,product,page_role,page_path,session_medium,session_source,sessions,engaged_sessions", ["session_date", "page_path", "session_medium", "session_source"]),
    readAll<R>("insurance_lp_form_daily", "fact_date,date_kind,product,canal,origem,parceiro,franquia,ramo,forms,sftp_enviado,sftp_historico,sftp_nao_enviado,sftp_pendente,contratacoes,contratacoes_antes", ["fact_date", "date_kind", "product", "canal", "origem", "parceiro", "franquia", "ramo"]),
    readAll<R>("insurance_lp_form_monthly", "month,product,forms,pessoas,contratacoes_mes,contratacoes_coorte,contratacoes_antes", ["month", "product"]),
    readAll<R>("insurance_lp_form_motivos", "product,motivo,forms", ["product", "motivo"]),
    readAll<R>("insurance_media_monthly", "month,product,platform,spend", ["month", "product", "platform"]),
    readAll<R>("insurance_source_coverage", "source,product,month,status,reason", ["source", "product", "month"]),
  ]);
  if (loads.error) throw new Error(`Não foi possível ler as cargas de Seguros: ${loads.error.message}`);
  const loadMap: FunnelData["loads"] = {};
  for (const l of (loads.data ?? []) as R[]) {
    const load: SourceLoad = {
      source: l.source as SourceLoad["source"],
      cutDate: String(l.cut_date),
      windowStart: String(l.window_start),
      windowEnd: String(l.window_end),
      rowsRead: n(l.rows_read),
      rowsLoaded: n(l.rows_loaded),
      loadedAt: String(l.loaded_at),
      fileSha: (l.file_sha256 as string) ?? null,
      notes: (l.notes as string) ?? null,
      totals: (l.totals as Record<string, unknown>) ?? {},
    };
    loadMap[load.source] = load;
  }
  return {
    loads: loadMap,
    ga4: ga4.map((r): Ga4Row => ({ date: String(r.session_date), product: r.product as Ga4Row["product"], role: r.page_role as Ga4Row["role"], path: String(r.page_path), medium: String(r.session_medium), source: String(r.session_source), sessions: n(r.sessions), engaged: n(r.engaged_sessions) })),
    forms: forms.map((r): FormRow => ({
      date: String(r.fact_date), kind: r.date_kind as FormRow["kind"], product: r.product as FormRow["product"],
      canal: String(r.canal), origem: String(r.origem), parceiro: String(r.parceiro), franquia: String(r.franquia), ramo: String(r.ramo),
      forms: n(r.forms), sftpEnviado: n(r.sftp_enviado), sftpHistorico: n(r.sftp_historico), sftpNaoEnviado: n(r.sftp_nao_enviado), sftpPendente: n(r.sftp_pendente),
      contratacoes: n(r.contratacoes), contratacoesAntes: n(r.contratacoes_antes),
    })),
    formMonths: months.map((r): FormMonthRow => ({ month: String(r.month), product: r.product as FormMonthRow["product"], forms: n(r.forms), pessoas: n(r.pessoas), contrMes: n(r.contratacoes_mes), contrCoorte: n(r.contratacoes_coorte), contrAntes: n(r.contratacoes_antes) })),
    motivos: motivos.map((r): MotivoRow => ({ product: r.product as MotivoRow["product"], motivo: String(r.motivo), forms: n(r.forms) })),
    media: media.map((r): MediaRow => ({ month: String(r.month), product: r.product as MediaRow["product"], platform: String(r.platform), spend: n(r.spend) })),
    coverage: coverage.map((r): CoverageRow => ({ source: String(r.source), product: r.product as CoverageRow["product"], month: String(r.month), status: r.status as CoverageRow["status"], reason: String(r.reason) })),
  };
}
