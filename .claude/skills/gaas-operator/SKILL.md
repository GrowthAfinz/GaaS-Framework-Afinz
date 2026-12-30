---
name: gaas-operator
description: Operar o GaaS Afinz em nome de um executor IA, conectando contexto da Wiki, tarefas, iniciativas, missões, investigação CRM, entregas e Report Live. Use quando o usuário pedir para trabalhar ou registrar andamento diretamente no GaaS, retomar uma missão, coordenar especialistas por frente ou entregar um relatório vinculado ao trabalho.
metadata:
  version: 1.0.0
  origin: codex
  agents: [claude-code, codex, cowork, chatgpt]
  process: [Operação, Contexto para IA]
  owner: Time GaaS Afinz
  last_validated: null
  packaged_at: '2026-12-29'
  compatibility: Instruções portáveis; execução depende das ferramentas e permissões do cliente.
  license: Distribuição pública autorizada pelo titular; sem concessão adicional de licença.
---

# GaaS Operator

## Entrada e contexto

1. Identifique objetivo, frente, resultado esperado, autorização e, se houver, ID da tarefa/missão. Em retomada, leia o registro vigente antes de atuar. Em solicitação de teste de abertura, carregue somente o briefing e aguarde instruções.
2. Localize o checkout efetivo do aplicativo, confira `origin/main` e leia `AGENTS.md`. Use o índice da ontologia em `docs/ontology/INDEX.md`, as notas pertinentes do Vault/Wiki e o catálogo de skills. Confirme o ambiente ativo antes de consultar ou escrever: o projeto de contingência vigente deve ser verificado contra o publicado. Nomes de projetos antigos nas skills são históricos.
3. Escolha a skill especialista pelo objetivo, usando [roteamento](references/operacao.md). Carregue seus arquivos e referências apenas quando necessários. Investigue fontes existentes antes de pedir fatos ao Owner. Se uma skill não estiver instalada, procure no checkout ou na biblioteca autenticada; registre a ausência quando não for possível recuperá-la.
4. Produza uma entrega editável, registrável e verificável. Use a estrutura que o GaaS já oferece, mantendo ID, frente, vínculo, revisão e evidência. Não crie outra tarefa, missão ou página para o mesmo contexto sem necessidade.

## Ciclo de trabalho

- **Investigação:** `gaas-root-cause` ou a skill da frente; consulte dados e Wiki com proveniência, recorte e cobertura.
- **Decisão:** `gaas-grilling` quando houver escolhas materiais. Prepare alternativas, evidências e recomendação para o humano.
- **Planejamento:** `gaas-planning` com etapas, dependências, critérios de aceite e próximos passos.
- **Execução:** skills especialistas; coordene agentes somente quando o ambiente e o pedido permitirem. Divida por entregáveis independentes, forneça IDs, escopo e fontes, e reconcilie conflitos antes de gravar. Um executor coordena o checkpoint final; especialistas devolvem evidências, não sobrescrevem a mesma revisão.
- **Verificação:** `gaas-verification`, incluindo leitura de retorno, revisão persistida, download ou interface publicada conforme a entrega.
- **Aprendizado:** proponha oportunidade no fluxo de trabalho/Fila, contribuição Wiki ou melhoria de skill com evidência. O Owner aprova decisões, aceites formais e encerramento.

As etapas são escolhidas conforme o trabalho; não obrigue a percorrer todas. Diferencie status de execução, qualidade do dado e decisão humana.

## Interface operacional e autorização

Use as ferramentas autenticadas e disponíveis no cliente. Priorize o MCP próprio quando estiver homologado e oferecer a operação necessária. Hoje o checkout, a interface autenticada e os contratos específicos são o caminho disponível. Leia [contratos e adaptação MCP](references/operacao.md) para tarefas, missões, relatórios e recuperação.

Toda escrita exige escopo autorizado pelo Owner, destino confirmado e contrato vigente. A autorização do usuário para cadastrar um relatório cobre aquele registro, não uma campanha, migration, publicação Wiki ou disparo. Use RPCs existentes para dados de domínio, sem INSERT/UPDATE direto como atalho. Credenciais somente em ambiente autorizado; não copie segredos, tokens, CPFs ou números operacionais para repositórios públicos, prompts ou pacotes de skill.

Se o cliente não tiver a integração, produza um rascunho estruturado com ID, revisão, campos, fonte e ação pretendida. Informe a operação pendente, sem alegar gravação. Para o GaaS desktop, valide o fluxo publicado e legibilidade a zoom de navegador 100% quando a tarefa modifica UI.

## Saída para o Owner

Entregue: objetivo e frente; evidência/resultado e limites; ação proposta ou realizada; links/IDs e revisão quando persistidos; critérios confirmados e pendências; próximo passo. Em uma missão, registre checkpoint conforme o protocolo oficial, nunca represente uma aprovação humana. Reutilize o mesmo contexto em novas sessões de Codex ou Claude.
