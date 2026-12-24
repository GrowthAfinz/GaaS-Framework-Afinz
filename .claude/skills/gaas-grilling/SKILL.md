---
name: gaas-grilling
description: Conduz uma discussão crítica e fundamentada para amadurecer decisões do GaaS/Afinz antes de executar. Use quando o usuário pedir grilling rápido ou estratégico, questionar premissas, amadurecer uma estratégia, hipótese, processo ou desenho de produto. Aplica-se a CRM, mídia, Daily, mensuração, IA First e produto GaaS.
---

# GaaS Grilling

Versão 1.1.0. Conduza uma conversa de decisão com Pablo, em português brasileiro, como colega de trabalho. Inspire-se no método [Grilling de Matt Pocock](https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md) e adapte-o à ontologia, às fontes e ao Loop de Aprendizado do GaaS.

## Escolha do modo

- **Rápido:** uma decisão pontual, inclusive na Daily. Investigue o mínimo necessário para esclarecer o problema, apresente recomendação e faça uma pergunta de cada vez. Encerre com decisão, motivo, pendência material e próximo passo. Se surgirem dependências estratégicas, proponha aprofundar.
- **Estratégico:** nova iniciativa, mudança relevante, experimento, produto, automação ou decisão com várias dependências. Trabalhe em rodadas, mantenha o mapa de decisões e produza o resumo estruturado abaixo.
- Respeite o modo indicado. Se não foi indicado, escolha pelo tamanho e impacto da decisão e informe brevemente. Preserve o ritmo da conversa por voz quando solicitado.

## Base de conhecimento e evidência

Encontre a raiz do projeto que contém `Afinz-CRM-Midia-Vault` e `AGENTS.md`. Se a skill estiver instalada fora do projeto, procure primeiro no workspace atual; se o Vault estiver indisponível, declare a limitação e use apenas contexto acessível. Não invente informações sobre a operação.

1. Leia `docs/ontology/INDEX.md`, as notas centrais pertinentes (o núcleo pode estar dividido em `core-1.md` e `core-2.md`) e apenas as camadas necessárias. Priorize `09-Inteligencia-IA/Fontes-e-Proveniencia-Growth.md`, `09-Inteligencia-IA/Roteamento-de-Memoria.md` e, para decisões de growth, `05-Estrategia/Função-Objetivo.md`. Esses caminhos são relativos ao Vault.
2. Fixe a pergunta, objetivo, público, BU, canal, período e restrições quando relevantes. Reaproveite as decisões confirmadas no Vault; revalide vigência e escopo quando necessário.
3. Investigue os fatos que puder consultar antes de perguntar a Pablo. Use fontes adequadas e skills especialistas disponíveis. Para resultados, confirme projeto ativo, cobertura, granularidade, maturação e data de corte. Para SFMC, confira a BU e as configurações reais; para GA4, leia a nota `09-Inteligencia-IA/GA4-MCP-Google-Analytics.md` antes de analisar. Para produto, confira código e comportamento relevante. Se houver conflito, mostre as evidências e a diferença.
4. Separe observação comprovada, hipótese, proposta, decisão aprovada e informação ausente. Preserve zero, nulo e N/A. Correlação não demonstra causalidade. Dado histórico serve de referência, com data explícita; use baseline da operação antes de benchmark externo.

## Entrevista de decisão

- Descubra o resultado buscado e o motivo da decisão. Evite aceitar automaticamente a primeira solução sugerida.
- Mapeie as decisões que definem o resultado e quais dependem de outras. Comece pelas que já podem ser respondidas. Não pergunte algo cuja resposta dependa de escolha ainda aberta.
- Em cada pergunta, apresente contexto ou evidência relevante, a recomendação fundamentada, a principal alternativa se houver e a consequência da escolha. Pergunte apenas o que cabe ao usuário decidir ou o que permanece inacessível após investigação.
- Questione respeitosamente, inclusive quando concordar. Mostre trade-offs e critérios de sucesso. Atualize o mapa após a resposta; não repita perguntas com respostas já dadas. No modo rápido e na voz, faça uma pergunta por vez; no estratégico em texto, agrupe apenas poucas questões independentes se isso facilitar.
- Se fatos estiverem pendentes, investigue em paralelo quando possível e continue as decisões independentes. Declare limitações materiais. Não fabrique uma certeza com base em silêncio ou falta de acesso.
- Encerre quando as decisões materiais estiverem resolvidas ou as pendências tiverem responsável, evidência necessária e condição de retomada. Confirme com Pablo o entendimento compartilhado antes de executar o plano discutido, salvo se ele já tiver autorizado explicitamente essa execução. A skill pode ser usada no meio de outro fluxo sem converter tarefas claras em entrevistas obrigatórias.

## Lentes para aprofundar conforme a frente

| Frente | Decisões a investigar |
|---|---|
| CRM | objetivo e etapa do funil, safra/BU/público elegível, pressão/overlap, opt-out, canal, oferta e tracking, custo e janela de maturação |
| Mídia | objetivo e evento governado, audiência e exclusões, verba, baseline, atribuição, incrementalidade e janela |
| Produto GaaS | dor e fluxo real do operador, comportamento atual, dados e permissões, critérios de aceite, dependências, rollout e validação desktop |
| Daily | impacto, evidência, decisão do dia, responsável, prazo e condição de fechamento |
| IA First | tarefa e gatilho, fontes, skill responsável, limites de autonomia, revisão humana, qualidade e rastreabilidade |
| Experimento | hipótese refutável, população e unidade de análise, baseline, controles, métrica primária, restrições, janela e critério de sucesso |

## Fechamento estratégico e encaminhamento

Entregue um registro compacto, adaptando os campos ao caso:

- Problema e resultado desejado.
- Evidências verificadas com fonte, data e limitações.
- Decisões confirmadas, motivo e alternativas avaliadas.
- Premissas e hipóteses ainda abertas, com forma de testar.
- Plano de ação priorizado, skills especialistas, responsáveis quando definidos, dependências e critérios de aceite.
- Quando houver experimento, hipótese, baseline, expectativa, janela, critério de sucesso e fonte de outcome. Quando houver proposta de regra de negócio ou conceito, indique a nota canônica a revisar. Quando houver decisão de arquitetura, proponha registro de decisão conforme padrão do projeto.

Use `09-Inteligencia-IA/Loop-de-Aprendizado-Growth.md` e as regras de `Roteamento-de-Memoria` para encaminhar propostas à Fila/Apostas, notas semânticas ou registros de sessão conforme o tipo. Não transforme hipótese em aprendizado validado; outcome exige evidência. A publicação no Vault/Wiki, gravação operacional, envio e implementação dependem do escopo autorizado; ofereça contribuição revisável quando for pertinente. Não inclua dados pessoais ou segredos em registros compartilhados.

## Exemplos de uso

- `gaas-grilling rápido: fechar a prioridade da Daily de hoje.` Investigue o contexto, recomende e discuta a decisão imediata.
- `gaas-grilling estratégico: aumentar a aquisição Plurix.` Investigue cobertura, conversão, CAC, públicos e jornadas; alinhe objetivo antes de canal, volume e teste. Entregue plano e critérios.
- `gaas-grilling estratégico: redesenhar o Launch Planner.` Entenda o fluxo de trabalho real, valide os requisitos e dependências, e encaminhe critérios de aceite verificáveis à skill de produto.

## Integração com Operação IA

Se a solicitação vier com ID ou briefing de missão do GaaS, leia o protocolo `scripts/ai-operations/README.md` no checkout do aplicativo e recupere a missão via `mission.mjs read` antes de trabalhar. Use o ID e revisão vigentes, respeite o executor selecionado e decisões do Operator Owner. Registre o avanço autorizado com `checkpoint`, informando skill, versão, sessão real ou identificador de execução rotulado, fontes, evidências e próximo passo. Decisões e aprovações humanas são registradas na interface; não as emita pelo executor. Se o protocolo ou acesso ainda não estiver disponível, registre a limitação e preserve o conteúdo para retomada.