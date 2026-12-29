begin;

create table public.gaas_custom_reports (
  id uuid primary key default gen_random_uuid(),
  report_key text not null unique check (report_key ~ '^[a-z0-9][a-z0-9-]{2,119}$'),
  title text not null check (char_length(btrim(title)) between 3 and 180),
  front text not null check (front in ('acquisition','monetization','cross_sell','sdd','paid_media','other')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.gaas_custom_report_versions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.gaas_custom_reports(id) on delete restrict,
  version integer not null check (version > 0),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  data_cutoff date not null check (data_cutoff >= period_end),
  task_id uuid references public.growth_development_tasks(id) on delete restrict,
  mission_id uuid references public.growth_ai_missions(id) on delete restrict,
  file_name text not null check (file_name ~* '^[a-z0-9][a-z0-9._-]{0,159}\.xlsx$'),
  size_bytes bigint not null check (size_bytes between 1 and 26214400),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  storage_path text not null unique,
  source_note text not null check (char_length(btrim(source_note)) between 3 and 10000),
  status text not null default 'draft' check (status in ('draft','available')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (report_id,version),
  unique (report_id,sha256),
  check ((status='available') = (published_at is not null))
);

alter table public.gaas_custom_reports enable row level security;
alter table public.gaas_custom_report_versions enable row level security;
revoke all on public.gaas_custom_reports, public.gaas_custom_report_versions from public, anon, authenticated;
grant select on public.gaas_custom_reports, public.gaas_custom_report_versions to authenticated;
create policy custom_reports_read on public.gaas_custom_reports for select to authenticated using ((select gaas_security.is_approved_member()));
create policy custom_versions_read on public.gaas_custom_report_versions for select to authenticated using (
  (select gaas_security.is_approved_member()) and (status='available' or created_by=(select auth.uid()))
);

create function public.gaas_custom_report_can_manage() returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and gaas_security.is_approved_member() and public.gaas_vault_is_admin();
$$;
revoke all on function public.gaas_custom_report_can_manage() from public,anon;
grant execute on function public.gaas_custom_report_can_manage() to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('gaas-personalized-reports','gaas-personalized-reports',false,26214400,
  array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);

create policy custom_report_object_read on storage.objects for select to authenticated using (
  bucket_id='gaas-personalized-reports' and (select gaas_security.is_approved_member()) and exists (
    select 1 from public.gaas_custom_report_versions v where v.storage_path=objects.name
      and (v.status='available' or (v.created_by=(select auth.uid()) and v.status='draft'))
  )
);
create policy custom_report_object_upload on storage.objects for insert to authenticated with check (
  bucket_id='gaas-personalized-reports' and (select public.gaas_custom_report_can_manage()) and exists (
    select 1 from public.gaas_custom_report_versions v where v.storage_path=objects.name and v.created_by=(select auth.uid()) and v.status='draft'
  )
);
-- Existing permissive policies must never bypass the catalog's access rules.
create policy custom_report_object_read_gate on storage.objects as restrictive for select to authenticated using (
  bucket_id<>'gaas-personalized-reports' or ((select gaas_security.is_approved_member()) and exists (
    select 1 from public.gaas_custom_report_versions v where v.storage_path=objects.name
      and (v.status='available' or (v.created_by=(select auth.uid()) and v.status='draft'))
  ))
);
create policy custom_report_object_upload_gate on storage.objects as restrictive for insert to authenticated with check (
  bucket_id<>'gaas-personalized-reports' or ((select public.gaas_custom_report_can_manage()) and exists (
    select 1 from public.gaas_custom_report_versions v where v.storage_path=objects.name and v.created_by=(select auth.uid()) and v.status='draft'
  ))
);
create policy custom_report_object_immutable on storage.objects as restrictive for update to anon,authenticated
  using (bucket_id<>'gaas-personalized-reports') with check (bucket_id<>'gaas-personalized-reports');
create policy custom_report_object_no_delete on storage.objects as restrictive for delete to anon,authenticated
  using (bucket_id<>'gaas-personalized-reports');
create policy custom_report_object_anonymous_gate on storage.objects as restrictive for all to anon
  using (bucket_id<>'gaas-personalized-reports') with check (bucket_id<>'gaas-personalized-reports');

create function public.gaas_custom_report_begin(
  p_report_key text, p_title text, p_front text, p_period_start date, p_period_end date,
  p_data_cutoff date, p_file_name text, p_size_bytes bigint, p_sha256 text, p_source_note text,
  p_task_id uuid default null, p_mission_id uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.gaas_custom_reports; v public.gaas_custom_report_versions; next_version integer; linked_task uuid; new_id uuid;
begin
  if not public.gaas_custom_report_can_manage() then raise exception 'custom_report_access_denied' using errcode='42501'; end if;
  if p_mission_id is not null then
    select task_id into strict linked_task from public.growth_ai_missions where id=p_mission_id;
    if p_task_id is not null and p_task_id<>linked_task then raise exception 'custom_report_mission_task_mismatch'; end if;
    p_task_id:=linked_task;
  end if;
  insert into public.gaas_custom_reports(report_key,title,front,created_by)
    values(p_report_key,btrim(p_title),p_front,auth.uid()) on conflict(report_key) do nothing;
  select * into strict r from public.gaas_custom_reports where report_key=p_report_key for update;
  if r.title<>btrim(p_title) or r.front<>p_front then raise exception 'custom_report_identity_conflict'; end if;
  select * into v from public.gaas_custom_report_versions where report_id=r.id and sha256=p_sha256;
  if found then
    if v.period_start is distinct from p_period_start or v.period_end is distinct from p_period_end
      or v.data_cutoff is distinct from p_data_cutoff or v.task_id is distinct from p_task_id or v.mission_id is distinct from p_mission_id
      or v.file_name is distinct from p_file_name or v.size_bytes is distinct from p_size_bytes or v.source_note is distinct from btrim(p_source_note)
      then raise exception 'custom_report_replay_conflict'; end if;
    if v.status='draft' and v.created_by<>auth.uid() then raise exception 'custom_report_draft_owner_conflict'; end if;
    return to_jsonb(v);
  end if;
  select coalesce(max(version),0)+1 into next_version from public.gaas_custom_report_versions where report_id=r.id;
  new_id:=gen_random_uuid();
  insert into public.gaas_custom_report_versions(id,report_id,version,period_start,period_end,data_cutoff,task_id,mission_id,file_name,size_bytes,sha256,storage_path,source_note,created_by)
    values(new_id,r.id,next_version,p_period_start,p_period_end,p_data_cutoff,p_task_id,p_mission_id,p_file_name,p_size_bytes,p_sha256,
      r.id::text||'/'||new_id::text||'/'||p_file_name,btrim(p_source_note),auth.uid()) returning * into v;
  return to_jsonb(v);
end $$;

create function public.gaas_custom_report_publish(p_version_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v public.gaas_custom_report_versions; actual_size text;
begin
  if not public.gaas_custom_report_can_manage() then raise exception 'custom_report_access_denied' using errcode='42501'; end if;
  select * into strict v from public.gaas_custom_report_versions where id=p_version_id for update;
  if v.status='available' then return to_jsonb(v); end if;
  if v.created_by<>auth.uid() then raise exception 'custom_report_draft_owner_conflict'; end if;
  select metadata->>'size' into actual_size from storage.objects
    where bucket_id='gaas-personalized-reports' and name=v.storage_path;
  if actual_size is null or actual_size !~ '^[0-9]+$' or actual_size::bigint<>v.size_bytes then
    raise exception 'custom_report_file_unverified';
  end if;
  update public.gaas_custom_report_versions set status='available',published_at=now() where id=v.id returning * into v;
  return to_jsonb(v);
end $$;

revoke all on function public.gaas_custom_report_begin(text,text,text,date,date,date,text,bigint,text,text,uuid,uuid) from public,anon;
revoke all on function public.gaas_custom_report_publish(uuid) from public,anon;
grant execute on function public.gaas_custom_report_begin(text,text,text,date,date,date,text,bigint,text,text,uuid,uuid) to authenticated;
grant execute on function public.gaas_custom_report_publish(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
