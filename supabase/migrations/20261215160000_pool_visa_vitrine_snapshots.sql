create table public.pool_visa_vitrine_snapshots (
  id bigint generated always as identity primary key,
  positions_date date not null,
  briefing_date date not null,
  source_key text not null unique,
  positions jsonb not null check (jsonb_typeof(positions) = 'array' and jsonb_array_length(positions) > 0),
  briefing jsonb not null check (jsonb_typeof(briefing) = 'array' and jsonb_array_length(briefing) > 0),
  created_at timestamptz not null default now()
);

alter table public.pool_visa_vitrine_snapshots enable row level security;
revoke all on public.pool_visa_vitrine_snapshots from public, anon, authenticated;
grant select on public.pool_visa_vitrine_snapshots to authenticated;
grant select, insert on public.pool_visa_vitrine_snapshots to service_role;

create policy pool_visa_vitrine_snapshots_read on public.pool_visa_vitrine_snapshots
  for select to authenticated using ((select gaas_security.is_approved_member()));

create index pool_visa_vitrine_snapshots_order
  on public.pool_visa_vitrine_snapshots (positions_date desc, id desc);
