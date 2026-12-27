-- Somente leitura. Devolve o que o detector precisa: bases, disparos dos últimos 30 dias, vínculos e cards abertos.
begin transaction read only;
with c as (select max("Data de Disparo")::date as cut from public.activities where "Data de Disparo" <= (now() at time zone 'America/Sao_Paulo')::date)
select json_build_object(
 'at', now(), 'today', (now() at time zone 'America/Sao_Paulo')::date, 'cut', (select cut from c), 'window_start', (select cut - 30 from c),
 'bases', (select json_agg(json_build_object('id', r.id, 'name', r.data->'properties'->>'prop_title', 'status', r.data->'properties'->>'prop_status', 'valid_to', r.data->'properties'->>'prop_expiry', 'deadline', r.data->'properties'->>'prop_deadline', 'status_since', e.d, 'status_event', e.i) order by r.id)
   from public.nt_rows r left join lateral (
     select (x.created_at at time zone 'America/Sao_Paulo')::date as d, 'evento ' || x.id as i from public.nt_events x
     where x.entity_id = r.id and x.data->'properties'->>'prop_status' = r.data->'properties'->>'prop_status'
       and x.id > coalesce((select max(y.id) from public.nt_events y where y.entity_id = r.id and y.data->'properties'->>'prop_status' is distinct from r.data->'properties'->>'prop_status'), 0)
     order by x.id limit 1) e on true
   where r.database_id like 'db_credit_bases%'),
 'dispatches', (select json_agg(x) from (select a.jornada as name, a."BU" as bu, count(*) as n from public.activities a, c where a."Data de Disparo"::date between c.cut - 30 and c.cut and a.jornada is not null group by 1, 2) x),
 'rules', (select json_agg(x) from (select id, priority, pattern, front, card_id, group_label from public.sfmc_consumo_rules order by priority) x),
 'links', (select json_agg(x) from (select journey, card_id, front, group_label from public.sfmc_journey_map) x),
 'cards', (select json_agg(x) from (select id, title, archived from public.crm_structure_cards) x),
 'open_group', (select json_agg(d->>'id') from public.growth_opportunities o, jsonb_array_elements(o.details) d where o.rule_key = 'mapa.jornada_sem_campanha' and o.state <> 'encerrada'),
 'confirmations', (select json_agg(json_build_object('entity', o.entity_id, 'kind', e.body->'request'->>'fact', 'effective_at', e.body->'request'->>'date', 'source', e.body->'request'->>'source', 'ref', 'confirmacao:' || e.request_id) order by e.id desc)
   from public.growth_opportunity_events e join public.growth_opportunities o on o.id = e.opportunity_id where e.kind = 'confirmed' and o.state <> 'encerrada')
) as r;
