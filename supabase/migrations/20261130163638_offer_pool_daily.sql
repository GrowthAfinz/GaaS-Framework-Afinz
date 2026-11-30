create table public.offer_pool_daily (
  partner text not null,
  activity text not null,
  measured_on date not null,
  source text not null,
  sent integer check (sent >= 0),
  delivered integer check (delivered >= 0),
  reads integer check (reads >= 0),
  opens integer check (opens >= 0),
  clicks integer check (clicks >= 0),
  entries integer check (entries >= 0),
  recorded_at timestamptz not null default now(),
  primary key (partner, activity, measured_on),
  check (num_nonnulls(sent, delivered, reads, opens, clicks, entries) > 0)
);
alter table public.offer_pool_daily enable row level security;
revoke all on public.offer_pool_daily from public, anon, authenticated;
grant select on public.offer_pool_daily to authenticated;
grant all on public.offer_pool_daily to service_role;
create policy offer_pool_daily_read on public.offer_pool_daily
  for select to authenticated using ((select auth.uid()) is not null);
