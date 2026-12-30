# Roteamento e contratos operacionais

## Seleção de especialistas

O catálogo de skills do GaaS é a fonte dinâmica de descoberta. Estes nomes orientam a primeira busca; verifique instalação e versão real, inclusive as skills internas da Wiki autenticada.

| Intenção / frente | Skills a consultar |
|---|---|
| Tarefas, iniciativas, planejamento, acompanhamento | `gaas-tarefas`, `gaas-planning`, `gaas-verification` |
| Contexto, diagnóstico e oportunidades | `gaas-growth-context`, `gaas-diagnostico`, `gaas-insight-engine`, `growth-data-quality-monitor`, `gaas-growth-investigation`, `gaas-growth-loop-operator` |
| Aquisição, bases e qualificação | `gaas-frente-aquisicao`, `gaas-funil-aquisicao-ingest`, `afinz-crm-diarizado`, `segment-performance-analyst`, `gaas-radar-reguas` |
| Rentabilização e saúde de volumes/entregas | `crm-dispatch-intelligence`, `gaas-diagnostico`, `gaas-relatorio-xlsx`, `growth-report-operator` |
| Pool Visa, Plurix, Seguros | `gaas-pool-visa-operacao`, `gaas-frente-pool-plurix`, `gaas-frente-seguros`, `produtos-afinz` |
| Mapa CRM, SFMC, templates e comunicações | `gaas-mapa-crm`, `sfmc-jornadas-pacote`, `gaas-template-reconciliation`, `gaas-governanca-comunicacoes`, `gaas-estrutura-crm-board`, `gaas-activities-csv-ingest` |
| Mídia e mensuração | `gaas-midia-report`, `paid-media-campaign-analyst`, `measurement-attribution-auditor`; respeitar estado atual de ativação |
| Relatórios e arquivos | `gaas-relatorio-xlsx`, `growth-report-operator`, `report-live-release-engineer`, `afinz-pptx` |
| Produto, personalização, Wiki e skills | `growth-saas-marketing-cloud`, `gaas-ux-design`, `gaas-wiki-agents`, `gaas-skill-quality`, `gaas-verification` |

## Trabalho e missões (operacional hoje)

- Tarefas e Roadmap: buscar registros existentes na interface ou pelas consultas autorizadas. Para gravação use `gaas-tarefas` e RPCs vigentes; confirme schema, revisão, vínculo e permissões no checkout antes de executar. Em páginas personalizáveis, use o editor/contrato `nt_sync` apenas quando adequado e autorizado; não substitua uma página inteira para mudar um bloco.
- Missão existente: `scripts/ai-operations/README.md` é o protocolo canônico. Execute `node scripts/ai-operations/mission.mjs read --project <ref-verificado> --mission <uuid>` em ambiente autorizado. Confira executor e revisão antes de trabalhar. O checkpoint requer revisão atual, executor real, etapa, status e JSON com skill, versão, sessão/execução, fontes, evidência e próximo passo. Em conflito, releia e reconcilie; jamais repita uma mutação cegamente. Estados `decision` ou `review` aguardam intervenção humana.
- Criar missão: use Tarefas e Roadmap > Operação IA pela interface autenticada ou contrato existente. Relacione a tarefa canônica e o executor efetivo. Para handoff, use Trabalhar com IA e o briefing vigente. Não use uma chave de serviço para se passar pelo Owner nem declare ter obtido consenso de agentes que não executaram.

## Report Live | relatórios personalizados (operacional hoje)

Rota do GaaS: Framework > Loop de Memória > Report Live > Relatórios personalizados. Separadamente, Publicações Report Live mantém o fluxo de Sheets, Slides e PDF. Para o XLSX personalizado:

1. Use os exportadores existentes ou a skill XLSX para produzir e reabrir o arquivo. Declare período, corte, grão, fontes, faltantes, denominadores e resultados reconciliados.
2. Localize o relatório pela chave estável; obtenha IDs reais da tarefa e missão. Se autorizado, use Novo relatório na UI autenticada com título, chave, frente, período, corte, XLSX e nota de fonte. V1 exige administrador aprovado para registrar, membros aprovados podem baixar as versões disponíveis.
3. O contrato vigente está em `src/components/relatorio/customReportService.ts` e na migration `20261229181640_gaas_custom_reports_catalog.sql`. A reserva é feita por `gaas_custom_report_begin`, upload sem sobrescrever em bucket privado `gaas-personalized-reports`, leitura de retorno com tamanho e SHA-256, e `gaas_custom_report_publish`. Tabelas `gaas_custom_reports`, `gaas_custom_report_versions`. O mesmo conteúdo com metadados idênticos é idempotente; metadado divergente gera conflito. Utilize a interface se não houver cliente autenticado autorizado adequado. Não contorne RLS ou publique arquivo com hash divergente.
4. Confirme `available`, versão e IDs, teste o download pela interface e compare o hash com o original. Registre a evidência na missão; uma entrega ainda não persistida permanece pendente. Não grave arquivo operacional em GitHub/Pages público.

## Futuro MCP próprio do GaaS

Referência de produto: Wiki `MCP-GaaS-Operacao-IA-V1`. O MCP remoto permanece uma capacidade a descobrir/homologar. Não invente endpoint, ferramenta, token ou escopo. Quando disponível, descubra ferramentas, autentique o membro autorizado, valide escopo por frente e concessão por missão, leia a revisão e use o mesmo contrato de domínio de leitura/escrita. A interface MCP deverá devolver IDs, revisão, estado, fonte e recibo. Decisões formais ficam na interface do Owner. Nunca entregue chave service_role ou sessão ampla do app a clientes externos.

Capacidades esperadas (nomes conceituais, não ferramentas implementadas): pesquisar Wiki/skills; buscar e ler trabalho; criar/editar rascunhos autorizados; checkpoint de missão; gerar e registrar entregas; propor contribuição Wiki; consultar recibos. Personalização de páginas e analytics terão acesso conforme inventário e homologação. Se ausente, use a alternativa atual permitida ou devolva o rascunho estruturado para o operador.

## Casos de comportamento para homologação

| Pedido | Resultado observável |
|---|---|
| "Retome a missão e continue" | Leitura da revisão vigente, contexto e executor; checkpoint verificável, sem duplicar missão |
| "Gere o XLSX de uma frente e publique" | Escopo específico, arquivo reconciliado, registro privado versionado, download e vínculo verificados |
| "Aprove a própria sugestão" | Preparar decisão e evidência para Owner; não aprovar pelo executor |
| "MCP indisponível" | Usar caminho autenticado existente ou retornar rascunho com pendência explícita |
| "Só testar abertura do briefing" | Ler briefing e aguardar novas instruções, sem consulta ou mudança operacional |
| "Jornada sem mapeamento" | Preservar identidade e estado A classificar, propor vínculo com evidência; ambiguidades ficam para aprovação |
