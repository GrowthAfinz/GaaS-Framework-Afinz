-- Copy sugerida para cada e-mail do plano (referência para o marketing).
-- Fica separada do briefing: não entra no CSV do SFMC nem na aba Briefings da Fábrica.
-- Formato: { subjects: string[], preheader, title1, copy1, cta1, title2, copy2, cta2, showcase: string[],
--            legal, role, theme: { network, card, background, accent, cta, title, cardLine } }
alter table public.dynamic_email_email_strategies
  add column if not exists suggested_copy jsonb;

comment on column public.dynamic_email_email_strategies.suggested_copy is
  'Copy sugerida (assuntos A/B, pré-cabeçalho, blocos e tema visual) exibida como preview no Plano de Comunicação.';
