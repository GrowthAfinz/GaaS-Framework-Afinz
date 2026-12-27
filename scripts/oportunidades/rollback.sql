-- Desfaz a migration growth_opportunities. Recusa se já houver decisão de pessoa. Rodar com tudo parado.
-- Rodar com o detector e a tela parados. Sem CASCADE: se algo externo depender destas estruturas, falha e nada muda.
begin;
do $$ declare f record; begin
  lock table public.growth_detector_rules, public.growth_opportunities, public.growth_opportunity_events, public.growth_detector_rule_events in access exclusive mode;
  if exists (select 1 from public.growth_opportunity_events where actor_id is not null) or exists (select 1 from public.growth_detector_rule_events) then
    raise exception 'rollback_blocked: há decisões gravadas. Pause as regras em vez de apagar.';
  end if;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where ((n.nspname = 'public' and (p.proname like 'growth_opportunity\_%' or p.proname like 'growth_detector\_%')) or (n.nspname = 'gaas_security' and p.proname like 'opportunity\_%')) and p.proname <> 'opportunity_can_read' loop
    execute format('drop function %s', f.sig);
  end loop;
  drop table public.growth_opportunity_prefs, public.growth_opportunity_events, public.growth_opportunity_runs, public.growth_opportunities, public.growth_detector_runs, public.growth_detector_rule_events, public.growth_detector_rules;
  drop function gaas_security.opportunity_can_read(text);
end $$;
commit;
