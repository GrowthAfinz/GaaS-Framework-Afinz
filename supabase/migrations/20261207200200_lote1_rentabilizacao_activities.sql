-- Contingência GaaS · Lote 1 (Dinâmica BI) · destino jkndlhodwjrtwzodushp
--
-- Recria public.rentabilizacao_activities. Não há CREATE TABLE versionado no repositório
-- (o inventário classifica a tabela como "contrato sem CREATE encontrado").
-- Evidência usada: catálogo vivo da origem capturado pelo executor do CSV em 01/12/2026
-- (51 colunas, nomes e udt_name na ordem abaixo, RLS ligada) e os payloads de
-- src/utils/intelligentUpdatePayload.ts (buildRentabilizacaoInsertPayload).
--
-- Incertezas registradas no recibo do Lote 1 (sem evidência autoritativa):
--   * defaults e nulabilidade: o catálogo capturado não traz column_default/is_nullable;
--     aqui seguem o padrão de activities (id gen_random_uuid, prog_gaas false,
--     timestamps now(), demais colunas anuláveis);
--   * activities_id: uuid sem chave estrangeira; o app só o anula
--     (src/services/activityService.ts) e não há prova de FK na origem;
--   * índices: apenas os necessários às consultas do executor e do app.

create table if not exists public.rentabilizacao_activities (
  id uuid primary key default gen_random_uuid(),
  activities_id uuid,
  prog_gaas boolean default false,
  status text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  "BU" text,
  jornada text,
  "Activity name / Taxonomia" text,
  "Canal" text,
  "Data de Disparo" timestamptz,
  "Data Fim" timestamptz,
  "Safra" text,
  "Parceiro" text,
  "SIGLA_Parceiro" text,
  "Segmento" text,
  "SIGLA_Segmento" text,
  "Subgrupos" text,
  "Etapa de aquisição" text,
  "Perfil de Crédito" text,
  "Produto" text,
  "Oferta" text,
  "Promocional" text,
  "SIGLA_Oferta" text,
  "Oferta 2" text,
  "Promocional 2" text,
  "Ordem de disparo" integer,
  "Base Total" numeric,
  "Base Acionável" numeric,
  "% Otimização de base" numeric,
  "Custo Unitário Oferta" numeric,
  "Custo Total da Oferta" numeric,
  "Custo unitário do canal" numeric,
  "Custo total canal" numeric,
  "Custo Total Campanha" numeric,
  "CAC" numeric,
  "Taxa de Entrega" numeric,
  "Taxa de Abertura" numeric,
  "Taxa de Clique" numeric,
  "Taxa de Proposta" numeric,
  "Taxa de Aprovação" numeric,
  "Taxa de Finalização" numeric,
  "Taxa de Conversão" numeric,
  "Cartões Gerados" numeric,
  "Aprovados" numeric,
  "Propostas" numeric,
  "Emissões Independentes" numeric,
  "Emissões Assistidas" numeric,
  "Horário de Disparo" time,
  "Abertura" integer,
  "Cliques" integer
);

create index if not exists idx_rentabilizacao_activities_data
  on public.rentabilizacao_activities ("Data de Disparo");
create index if not exists idx_rentabilizacao_activities_jornada
  on public.rentabilizacao_activities (jornada);
create index if not exists idx_rentabilizacao_activities_dispatch
  on public.rentabilizacao_activities (lower(btrim("Activity name / Taxonomia")), "Canal", "Data de Disparo");

alter table public.rentabilizacao_activities enable row level security;

revoke all on public.rentabilizacao_activities from public, anon, authenticated;
grant select, insert, update, delete on public.rentabilizacao_activities to authenticated;
grant all on public.rentabilizacao_activities to service_role;

drop policy if exists rentabilizacao_activities_approved on public.rentabilizacao_activities;
create policy rentabilizacao_activities_approved on public.rentabilizacao_activities
  for all to authenticated
  using ((select gaas_security.is_approved_member()))
  with check ((select gaas_security.is_approved_member()));
