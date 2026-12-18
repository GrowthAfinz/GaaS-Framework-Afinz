-- Enforce the corporate identity requirement at the membership boundary.
create or replace function gaas_security.is_approved_member() returns boolean
language sql stable security definer set search_path = '' as $$
 select exists (
   select 1 from gaas_security.approved_members m
   join auth.users u on u.id = m.user_id
   where m.user_id = (select auth.uid()) and m.enabled
     and lower(u.email) ~ '^[^[:space:]@]+@afinz[.]com[.]br$'
     and u.email_confirmed_at is not null
     and (u.banned_until is null or u.banned_until <= now())
 );
$$;

-- The Auth hook rejects non-corporate addresses even if signups are
-- accidentally enabled again in the project configuration.
create or replace function gaas_security.before_user_created(event jsonb)
returns jsonb language plpgsql set search_path = '' as $$
begin
  if coalesce(lower(event->'user'->>'email'), '') !~ '^[^[:space:]@]+@afinz[.]com[.]br$' then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403, 'message', 'Corporate email required'));
  end if;
  return '{}'::jsonb;
end;
$$;
grant usage on schema gaas_security to supabase_auth_admin;
revoke all on function gaas_security.before_user_created(jsonb) from public, anon, authenticated;
grant execute on function gaas_security.before_user_created(jsonb) to supabase_auth_admin;

-- Preserve the identity of banned accounts when removing their login address.
create table if not exists gaas_security.quarantined_auth_addresses (
  user_id uuid primary key,
  original_email text not null,
  quarantined_at timestamptz not null default now()
);
alter table gaas_security.quarantined_auth_addresses enable row level security;
revoke all on gaas_security.quarantined_auth_addresses from public, anon, authenticated;

-- Retain all existing permissive business policies and add the membership gate
-- to tables created or restored since the initial containment.
do $$
declare target record;
begin
  for target in
    select c.relname from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and c.relrowsecurity
      and not exists (
        select 1 from pg_policies p where p.schemaname = 'public'
          and p.tablename = c.relname and p.policyname = 'gaas_approved_member_gate'
      )
  loop
    execute format(
      'create policy gaas_approved_member_gate on public.%I as restrictive for all to anon, authenticated using ((select gaas_security.is_approved_member())) with check ((select gaas_security.is_approved_member()))',
      target.relname
    );
  end loop;
end $$;

notify pgrst, 'reload schema';
