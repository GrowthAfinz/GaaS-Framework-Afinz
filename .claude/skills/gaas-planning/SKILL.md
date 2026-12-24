---
name: gaas-planning
description: Transforma decisões, especificações e iniciativas GaaS/Afinz em planos de ação executáveis e verificáveis para CRM, mídia, dados, produto e IA First. Use quando houver objetivo definido e trabalho com dependências, critérios de aceite ou passagem entre Codex e Claude Code.
---

# GaaS Planning

Versão 1.1.0. Inspirada em [Writing Plans](https://github.com/obra/superpowers/blob/main/skills/writing-plans/SKILL.md). Produza um plano que outro executor consiga retomar a partir de evidências e decisões registradas.

## Contexto e entrada

Encontre a raiz do projeto com AGENTS.md e Afinz-CRM-Midia-Vault. Leia o índice da ontologia e as notas relevantes, em particular `08-Engenharia/Como-Trabalhar-SDD-no-GaaS.md`, `09-Inteligencia-IA/Fontes-e-Proveniencia-Growth.md` e, quando aplicável, a spec e os registros já existentes. Se o Vault estiver indisponível, declare a limitação.

Use a decisão do usuário, a saída de gaas-grilling ou uma spec aprovada como entrada. Se uma decisão material estiver aberta, investigue primeiro e use gaas-grilling para resolvê-la quando necessário. Não reinicie uma discussão já concluída. Dimensione o plano pelo impacto: ajuste simples pode ter poucos passos no chat; iniciativa transversal requer contratos e evidências mais completos.

## Construção

1. Confirme objetivo, escopo autorizado, resultado perceptível e restrições. Diferencie requisito, hipótese, preferência e premissa que depende de validação.
2. Investigue estado atual, fontes, interfaces, dependências e pontos de entrada reais antes de especificar mudanças. Para produto, consulte código e fluxo do operador; para dados, confirme projeto ativo, schema, cobertura, granularidade e vigência.
3. Modele entregas pequenas com valor ou condição verificável. Ordene dependências reais; agrupe atividades independentes, sem impor paralelismo. Reutilize componentes, consultas, contratos e skills existentes.
4. Para cada entrega, descreva ações concretas, entradas, arquivos/tabelas ou plataformas quando confirmados, executor/skill sugerida, dependências e critérios de aceite observáveis. Indique como verificar, com qual fonte e em qual ambiente. Não invente responsável, prazo, caminho ou endpoint.
5. Considere falha parcial, retomada e recuperação quando a mudança afetar estado persistente, dados, permissões, envio ou publicação. Diferencie passos autorizados de decisões ainda necessárias. Defina checkpoints proporcionais.
6. Revise o plano contra o objetivo e cada critério, verificando se todas as entregas solicitadas têm caminho de execução. Sinalize fatos inacessíveis e seus efeitos; mantenha o restante executável.

## Ajuste ao domínio

- CRM: público/BU/safra, elegibilidade, pressão e opt-out, DE/jornada, template, tracking, testes e janela de resultado.
- Mídia: objetivo, evento de otimização, audiência, verba, fonte de atribuição, janela e controle.
- Produto GaaS: comportamento atual e esperado, cenário de erro, dados, permissões e validação desktop em zoom 100% nos tamanhos de janela pertinentes.
- Dados: contratos, contagem, qualidade, idempotência, reconciliação, rollback quando aplicável.
- Experimento: hipótese, baseline, população, métrica primária, controle quando necessário, janela, critério de sucesso e evidência de outcome.
- IA First: gatilho, fontes, skill responsável, fronteira de autonomia, critérios de qualidade e revisão humana necessária.

## Saída

- Objetivo, decisão de referência, escopo, estado atual e evidência.
- Entregas numeradas, cada uma com ação, dependência, artefato esperado, critério de aceite e verificação.
- Decisões abertas, riscos materiais e condições de retomada.
- Próximo passo executável e ponto de passagem para outro agente, quando pertinente.

Use Markdown ou a spec/tarefa GaaS já vinculada quando existir e estiver autorizada. Não crie documentos concorrentes ou tickets sem autorização. Ao passar para execução, registre o estado, versão e fontes; use gaas-verification para confrontar os critérios. Encaminhe hipóteses ao Loop de Aprendizado, respeitando o escopo autorizado.

Exemplos: plano para redesenhar Launch Planner; plano de teste de afinidade versus genérico; plano de reconciliação de importação CRM. Um pedido claro de execução já autorizado pode seguir após planejamento proporcional sem nova aprovação rotineira.

## Integração com Operação IA

Se a solicitação vier com ID ou briefing de missão do GaaS, leia o protocolo `scripts/ai-operations/README.md` no checkout do aplicativo e recupere a missão via `mission.mjs read` antes de trabalhar. Use o ID e revisão vigentes, respeite o executor selecionado e decisões do Operator Owner. Registre o avanço autorizado com `checkpoint`, informando skill, versão, sessão real ou identificador de execução rotulado, fontes, evidências e próximo passo. Decisões e aprovações humanas são registradas na interface; não as emita pelo executor. Se o protocolo ou acesso ainda não estiver disponível, registre a limitação e preserve o conteúdo para retomada.