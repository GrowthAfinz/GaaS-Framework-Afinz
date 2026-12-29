import { supabase } from '../../services/supabaseClient';

export const CUSTOM_REPORT_BUCKET = 'gaas-personalized-reports';
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_BYTES = 25 * 1024 * 1024;

export interface CustomReportVersion {
  id: string;
  report_id: string;
  version: number;
  period_start: string;
  period_end: string;
  data_cutoff: string;
  task_id: string | null;
  mission_id: string | null;
  file_name: string;
  size_bytes: number;
  sha256: string;
  storage_path: string;
  source_note: string;
  status: 'draft' | 'available';
  published_at: string | null;
  report?: { title: string; report_key: string; front: string };
}

export interface CustomReportDraft {
  key: string; title: string; front: string;
  periodStart: string; periodEnd: string; dataCutoff: string;
  taskId: string; missionId: string; source: string;
}

export async function listCustomReports() {
  const result = await supabase.from('gaas_custom_report_versions')
    .select('id,report_id,version,period_start,period_end,data_cutoff,task_id,mission_id,file_name,size_bytes,sha256,storage_path,source_note,status,published_at,report:gaas_custom_reports(title,report_key,front)')
    .eq('status', 'available').order('published_at', { ascending: false });
  if (result.error) throw result.error;
  return (result.data || []) as unknown as CustomReportVersion[];
}

export async function canManageCustomReports() {
  const result = await supabase.rpc('gaas_custom_report_can_manage');
  return !result.error && result.data === true;
}

async function digest(blob: Blob) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]
    .map(value => value.toString(16).padStart(2, '0')).join('');
}

function safeFileName(name: string) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^[^a-zA-Z0-9]+/, '');
}

export async function saveCustomReport(draft: CustomReportDraft, file: File) {
  const name = safeFileName(file.name);
  if (!/^[a-z0-9][a-z0-9._-]{0,159}\.xlsx$/i.test(name) || !file.size || file.size > MAX_BYTES) {
    throw new Error('Selecione um arquivo XLSX de até 25 MB, com nome válido.');
  }
  const sha = await digest(file);
  const reserved = await supabase.rpc('gaas_custom_report_begin', {
    p_report_key: draft.key, p_title: draft.title, p_front: draft.front,
    p_period_start: draft.periodStart, p_period_end: draft.periodEnd, p_data_cutoff: draft.dataCutoff,
    p_task_id: draft.taskId || null, p_mission_id: draft.missionId || null,
    p_source_note: draft.source, p_file_name: name, p_size_bytes: file.size, p_sha256: sha,
  });
  if (reserved.error) throw reserved.error;
  const version = reserved.data as CustomReportVersion;
  const storage = supabase.storage.from(CUSTOM_REPORT_BUCKET);
  if (version.status === 'draft') {
    // A repeated request can encounter the object uploaded by a prior attempt.
    // Always read it back and compare bytes before publishing the reservation.
    const uploaded = await storage.upload(version.storage_path, file, { contentType: MIME, upsert: false });
    const checked = await storage.download(version.storage_path);
    if (checked.error || !checked.data) throw uploaded.error || checked.error || new Error('Arquivo indisponível após upload.');
    if (checked.data.size !== file.size || await digest(checked.data) !== sha) throw new Error('O arquivo armazenado diverge da versão proposta.');
    const published = await supabase.rpc('gaas_custom_report_publish', { p_version_id: version.id });
    if (published.error) throw published.error;
    return published.data as CustomReportVersion;
  }
  const existing = await storage.download(version.storage_path);
  if (existing.error || !existing.data || existing.data.size !== file.size || await digest(existing.data) !== sha) {
    throw new Error('A versão existente não pôde ser verificada.');
  }
  return version;
}

export async function downloadCustomReport(version: CustomReportVersion) {
  const { data, error } = await supabase.storage.from(CUSTOM_REPORT_BUCKET).download(version.storage_path);
  if (error || !data) throw error || new Error('Arquivo indisponível.');
  if (data.size !== version.size_bytes || await digest(data) !== version.sha256) throw new Error('O arquivo não corresponde ao recibo da versão.');
  const url = URL.createObjectURL(data);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = version.file_name;
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
