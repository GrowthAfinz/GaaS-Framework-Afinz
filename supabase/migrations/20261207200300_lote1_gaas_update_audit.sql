-- Contingência GaaS · Lote 1 (Dinâmica BI) · destino jkndlhodwjrtwzodushp
--
-- Recria a auditoria do atualizador inteligente e do executor do CSV:
--   gaas_update_runs, gaas_dinamica_bi_metrics e gaas_update_candidates.
-- DDL autoritativo: 007_create_intelligent_update_tables.sql e
-- 009_intelligent_update_multi_domain.sql. As colunas operation_type, idempotency_key,
-- before_payload, after_payload e validation_after_save não têm DDL versionado; os tipos
-- vêm do catálogo vivo da origem capturado pelo executor em 01/12/2026
-- (text, text, jsonb, jsonb, jsonb).
--
-- Permissões: mesma semântica da origem (leitura do time desde 20261125015151,
-- escrita/edição/exclusão só por quem criou), somada à trava restritiva
-- gaas_approved_member_gate usada no destino. anon não recebe acesso.
--
-- Incerteza registrada no recibo: não há evidência de índice único em
-- idempotency_key na origem; o executor gera ids determinísticos e usa on conflict(id).

create table if not exists public.gaas_update_runs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  source_type text not null default 'paste' check (source_type in ('paste', 'csv', 'xlsx', 'manual')),
  source_label text,
  status text not null default 'draft' check (status in ('draft', 'processed', 'reviewing', 'applied', 'failed', 'cancelled')),
  pasted_row_count integer not null default 0,
  detected_blocks jsonb not null default '[]'::jsonb,
  summary jsonb not null default '{}'::jsonb,
  warnings jsonb not null default '[]'::jsonb,
  error_message text,
  domain text not null default 'aquisicao'
);

create table if not exists public.gaas_dinamica_bi_metrics (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.gaas_update_runs(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  source_block text not null check (source_block in ('whatsapp', 'email', 'sms', 'push', 'performance')),
  channel text not null,
  journey text,
  activity_name text not null,
  metric_date date not null,
  sent numeric,
  delivered numeric,
  opens numeric,
  clicks numeric,
  proposals numeric,
  approved numeric,
  finalized numeric,
  assisted numeric,
  independent numeric,
  raw_payload jsonb not null default '{}'::jsonb,
  natural_key text,
  domain text not null default 'aquisicao'
);

create table if not exists public.gaas_update_candidates (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.gaas_update_runs(id) on delete cascade,
  metric_id uuid references public.gaas_dinamica_bi_metrics(id) on delete set null,
  activity_id uuid references public.activities(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  status text not null check (status in ('ready', 'review', 'new', 'duplicate', 'error', 'ignored', 'applied')),
  match_count integer not null default 0,
  field_to_review text,
  suggestion text,
  confidence numeric check (confidence is null or (confidence >= 0 and confidence <= 100)),
  previous_dispatches_count integer not null default 0,
  suggested_dispatch_order text,
  dispatch_order_basis text,
  excel_tsv_row text,
  proposed_activity_update jsonb not null default '{}'::jsonb,
  review_notes text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  applied_at timestamptz,
  domain text not null default 'aquisicao',
  target_table text,
  target_record_id text,
  operation_type text,
  idempotency_key text,
  before_payload jsonb,
  after_payload jsonb,
  validation_after_save jsonb
);

create index if not exists idx_gaas_update_runs_created_at on public.gaas_update_runs (created_at desc);
create index if not exists idx_gaas_update_runs_status on public.gaas_update_runs (status);
create index if not exists idx_gaas_update_runs_domain on public.gaas_update_runs (domain);
create index if not exists idx_gaas_dinamica_bi_metrics_run_id on public.gaas_dinamica_bi_metrics (run_id);
create index if not exists idx_gaas_dinamica_bi_metrics_natural_key on public.gaas_dinamica_bi_metrics (natural_key);
create index if not exists idx_gaas_dinamica_bi_metrics_date_channel on public.gaas_dinamica_bi_metrics (metric_date, channel);
create index if not exists idx_gaas_dinamica_bi_metrics_domain on public.gaas_dinamica_bi_metrics (domain);
create index if not exists idx_gaas_update_candidates_run_id on public.gaas_update_candidates (run_id);
create index if not exists idx_gaas_update_candidates_status on public.gaas_update_candidates (status);
create index if not exists idx_gaas_update_candidates_activity_id on public.gaas_update_candidates (activity_id);
create index if not exists idx_gaas_update_candidates_domain on public.gaas_update_candidates (domain);
create index if not exists idx_gaas_update_candidates_target on public.gaas_update_candidates (target_table, target_record_id);

alter table public.gaas_update_runs enable row level security;
alter table public.gaas_dinamica_bi_metrics enable row level security;
alter table public.gaas_update_candidates enable row level security;

revoke all on public.gaas_update_runs, public.gaas_dinamica_bi_metrics, public.gaas_update_candidates from public, anon, authenticated;
grant select, insert, update, delete on public.gaas_update_runs, public.gaas_dinamica_bi_metrics, public.gaas_update_candidates to authenticated;
grant all on public.gaas_update_runs, public.gaas_dinamica_bi_metrics, public.gaas_update_candidates to service_role;

-- gaas_update_runs
create policy "Team members can read update runs" on public.gaas_update_runs
  for select to authenticated using (true);
create policy "Authenticated users can create update runs" on public.gaas_update_runs
  for insert to authenticated with check (created_by = (select auth.uid()));
create policy "Authenticated users can update their update runs" on public.gaas_update_runs
  for update to authenticated using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
create policy "Authenticated users can delete their update runs" on public.gaas_update_runs
  for delete to authenticated using (created_by = (select auth.uid()));
create policy gaas_approved_member_gate on public.gaas_update_runs as restrictive
  for all to anon, authenticated
  using ((select gaas_security.is_approved_member()))
  with check ((select gaas_security.is_approved_member()));

-- gaas_dinamica_bi_metrics (origem não abriu leitura para o time)
create policy "Authenticated users can read pasted metrics" on public.gaas_dinamica_bi_metrics
  for select to authenticated using (created_by = (select auth.uid()));
create policy "Authenticated users can create pasted metrics" on public.gaas_dinamica_bi_metrics
  for insert to authenticated with check (created_by = (select auth.uid()));
create policy "Authenticated users can update pasted metrics" on public.gaas_dinamica_bi_metrics
  for update to authenticated using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
create policy "Authenticated users can delete pasted metrics" on public.gaas_dinamica_bi_metrics
  for delete to authenticated using (created_by = (select auth.uid()));
create policy gaas_approved_member_gate on public.gaas_dinamica_bi_metrics as restrictive
  for all to anon, authenticated
  using ((select gaas_security.is_approved_member()))
  with check ((select gaas_security.is_approved_member()));

-- gaas_update_candidates
create policy "Team members can read update candidates" on public.gaas_update_candidates
  for select to authenticated using (true);
create policy "Authenticated users can create update candidates" on public.gaas_update_candidates
  for insert to authenticated with check (created_by = (select auth.uid()));
create policy "Authenticated users can update their update candidates" on public.gaas_update_candidates
  for update to authenticated using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
create policy "Authenticated users can delete their update candidates" on public.gaas_update_candidates
  for delete to authenticated using (created_by = (select auth.uid()));
create policy gaas_approved_member_gate on public.gaas_update_candidates as restrictive
  for all to anon, authenticated
  using ((select gaas_security.is_approved_member()))
  with check ((select gaas_security.is_approved_member()));
