begin;

-- Missões complementam a tarefa existente; o histórico permanece append-only.
create table public.growth_ai_missions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.growth_development_tasks(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 5 and 180),
  objective text not null check (char_length(btrim(objective)) between 3 and 10000),
  agent text not null check (agent in ('adm','crm','data','product','media','editor')),
  executor text not null check (executor in ('codex','claude')),
  operator_id uuid not null references auth.users(id) on delete restrict,
  stage text not null default 'investigate' check (stage in ('investigate','decide','plan','execute','verify','learn')),
  status text not null default 'queued' check (status in ('queued','active','decision','review','paused','completed')),
  question text, recommendation text, options text[] not null default '{}',
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index growth_ai_missions_task_idx on public.growth_ai_missions(task_id);
create index growth_ai_missions_status_idx on public.growth_ai_missions(status,updated_at desc);

create table public.growth_ai_mission_events (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.growth_ai_missions(id) on delete restrict,
  revision integer not null,
  kind text not null check (kind in ('created','checkpoint','decision','redirect','pause','resume','handoff')),
  actor_id uuid references auth.users(id) on delete restrict,
  executor text check (executor in ('codex','claude')),
  stage text not null,
  body jsonb not null check (jsonb_typeof(body)='object'),
  created_at timestamptz not null default now(),
  unique (mission_id, revision)
);

alter table public.growth_ai_missions enable row level security;
alter table public.growth_ai_mission_events enable row level security;
revoke all on public.growth_ai_missions, public.growth_ai_mission_events from public, anon, authenticated, service_role;
grant select on public.growth_ai_missions, public.growth_ai_mission_events to authenticated, service_role;
create policy ai_missions_read on public.growth_ai_missions for select to authenticated using ((select gaas_security.is_approved_member()));
create policy ai_missions_events_read on public.growth_ai_mission_events for select to authenticated using ((select gaas_security.is_approved_member()));
create policy gaas_approved_member_gate on public.growth_ai_missions as restrictive for all to anon, authenticated using ((select gaas_security.is_approved_member())) with check ((select gaas_security.is_approved_member()));
create policy gaas_approved_member_gate on public.growth_ai_mission_events as restrictive for all to anon, authenticated using ((select gaas_security.is_approved_member())) with check ((select gaas_security.is_approved_member()));

create function public.growth_ai_create_mission(p_task uuid,p_title text,p_objective text,p_agent text,p_executor text)
returns public.growth_ai_missions language plpgsql security definer set search_path='' as $$
declare m public.growth_ai_missions;
begin
  if auth.uid() is null or not public.gaas_can_edit_work() then raise exception 'ai_access_denied' using errcode='42501'; end if;
  if not exists(select 1 from public.growth_development_tasks t where t.id=p_task and t.status not in ('concluida','cancelada')) then raise exception 'ai_task_unavailable'; end if;
  insert into public.growth_ai_missions(task_id,title,objective,agent,executor,operator_id)
  values(p_task,btrim(p_title),btrim(p_objective),p_agent,p_executor,auth.uid()) returning * into m;
  insert into public.growth_ai_mission_events(mission_id,revision,kind,actor_id,stage,body)
  values(m.id,m.revision,'created',auth.uid(),m.stage,jsonb_build_object('summary','Missão criada e vinculada à tarefa.'));
  return m;
end $$;

-- Operator-controlled actions. A handoff prepares context, it does not claim execution.
create function public.growth_ai_operator_action(p_mission uuid,p_revision integer,p_action text,p_body jsonb)
returns public.growth_ai_missions language plpgsql security definer set search_path='' as $$
declare m public.growth_ai_missions; next_status text; next_stage text; next_executor text; summary text;
begin
  select * into strict m from public.growth_ai_missions where id=p_mission for update;
  if auth.uid() is null or not public.gaas_can_edit_work() or (auth.uid()<>m.operator_id and not public.gaas_vault_is_admin()) then raise exception 'ai_access_denied' using errcode='42501'; end if;
  if m.revision<>p_revision then raise exception 'ai_revision_conflict'; end if;
  if jsonb_typeof(p_body) is distinct from 'object' or length(p_body::text)>24000 then raise exception 'ai_invalid_body'; end if;
  next_status:=m.status; next_stage:=m.stage; next_executor:=m.executor;
  case p_action
    when 'decision' then
      if m.status not in ('decision','review') or coalesce(btrim(p_body->>'decision'),'')='' then raise exception 'ai_invalid_transition'; end if;
      if m.status='review' then
        if p_body->>'decision' not in ('accept','revise','pending') then raise exception 'ai_invalid_decision'; end if;
        if p_body->>'decision'='accept' then next_status:='completed'; next_stage:='learn';
        elsif p_body->>'decision'='revise' then next_status:='queued'; next_stage:='investigate';
        else next_status:='queued'; end if;
      else next_status:='queued'; next_stage:='plan'; end if;
      summary:='Decisão registrada pelo Operator Owner.';
    when 'redirect' then
      if m.status='completed' or coalesce(btrim(p_body->>'summary'),'')='' then raise exception 'ai_invalid_transition'; end if;
      if m.status<>'paused' then next_status:='queued'; end if;
      summary:=p_body->>'summary';
    when 'pause' then
      if m.status in ('paused','completed','decision','review') then raise exception 'ai_invalid_transition'; end if;
      next_status:='paused'; summary:='Missão pausada.';
    when 'resume' then
      if m.status<>'paused' then raise exception 'ai_invalid_transition'; end if;
      next_status:='queued'; summary:='Missão liberada para retomada.';
    when 'handoff' then
      if m.status not in ('queued','active') or coalesce(p_body->>'executor','') not in ('codex','claude') then raise exception 'ai_invalid_transition'; end if;
      next_executor:=p_body->>'executor'; next_status:='queued'; summary:='Briefing preparado; execução ainda não comprovada.';
    else raise exception 'ai_invalid_action';
  end case;
  update public.growth_ai_missions set status=next_status,stage=next_stage,executor=next_executor,
    revision=revision+1,updated_at=now(),
    question=case when p_action='decision' then null else question end,
    recommendation=case when p_action='decision' then null else recommendation end,
    options=case when p_action='decision' then '{}'::text[] else options end
    where id=m.id returning * into m;
  insert into public.growth_ai_mission_events(mission_id,revision,kind,actor_id,stage,body)
  values(m.id,m.revision,p_action,auth.uid(),m.stage,p_body||jsonb_build_object('summary',summary));
  return m;
end $$;

-- Only an authorized integration records agent checkpoints. Human decisions have a distinct RPC.
create function public.growth_ai_checkpoint(p_mission uuid,p_revision integer,p_executor text,p_stage text,p_status text,p_body jsonb)
returns public.growth_ai_missions language plpgsql security definer set search_path='' as $$
declare m public.growth_ai_missions; opts text[];
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'ai_access_denied' using errcode='42501'; end if;
  select * into strict m from public.growth_ai_missions where id=p_mission for update;
  if m.revision<>p_revision then raise exception 'ai_revision_conflict'; end if;
  if m.status not in ('queued','active') or p_executor is distinct from m.executor then raise exception 'ai_invalid_transition'; end if;
  if p_stage is null or p_stage not in ('investigate','decide','plan','execute','verify','learn') or p_status is null or p_status not in ('queued','active','decision','review') then raise exception 'ai_invalid_transition'; end if;
  if jsonb_typeof(p_body) is distinct from 'object' or length(p_body::text)>60000
     or coalesce(btrim(p_body->>'summary'),'')='' or coalesce(btrim(p_body->>'session_id'),'')=''
     or coalesce(btrim(p_body->>'skill'),'')='' or coalesce(btrim(p_body->>'skill_version'),'')='' then raise exception 'ai_invalid_checkpoint'; end if;
  if p_status='decision' and (p_stage<>'decide' or coalesce(btrim(p_body->>'question'),'')='' or coalesce(btrim(p_body->>'recommendation'),'')='') then raise exception 'ai_invalid_decision'; end if;
  if p_status='review' and (p_stage<>'verify' or coalesce(btrim(p_body->>'evidence'),'')='') then raise exception 'ai_review_evidence_required'; end if;
  if p_body ? 'options' and jsonb_typeof(p_body->'options') is distinct from 'array' then raise exception 'ai_invalid_body'; end if;
  select coalesce(array_agg(value),'{}') into opts from jsonb_array_elements_text(coalesce(p_body->'options','[]'::jsonb));
  update public.growth_ai_missions set status=p_status,stage=p_stage,revision=revision+1,updated_at=now(),
    question=case when p_status='decision' then p_body->>'question' else null end,
    recommendation=case when p_status='decision' then p_body->>'recommendation' else null end,
    options=case when p_status='decision' then opts else '{}'::text[] end
    where id=m.id returning * into m;
  insert into public.growth_ai_mission_events(mission_id,revision,kind,executor,stage,body)
  values(m.id,m.revision,'checkpoint',p_executor,m.stage,p_body);
  return m;
end $$;
revoke all on function public.growth_ai_create_mission(uuid,text,text,text,text) from public,anon;
revoke all on function public.growth_ai_operator_action(uuid,integer,text,jsonb) from public,anon;
revoke all on function public.growth_ai_checkpoint(uuid,integer,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.growth_ai_create_mission(uuid,text,text,text,text) to authenticated;
grant execute on function public.growth_ai_operator_action(uuid,integer,text,jsonb) to authenticated;
grant execute on function public.growth_ai_checkpoint(uuid,integer,text,text,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
