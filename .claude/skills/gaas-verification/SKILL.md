---
name: gaas-verification
description: Verifica entregas, correções e afirmações de conclusão do GaaS/Afinz contra critérios de aceite e evidências atuais. Use antes de certificar resultado, encerrar tarefa relevante, publicar relatório, confirmar sincronização, homologar operação CRM ou validar mudança de produto.
---

# GaaS Verification

Versão 1.1.0. Inspirada em [Verification Before Completion](https://github.com/obra/superpowers/blob/main/skills/verification-before-completion/SKILL.md). Certifique afirmações por evidências proporcionais ao escopo e ao ambiente.

## Contexto e contrato

Encontre a raiz do projeto com AGENTS.md e Afinz-CRM-Midia-Vault; leia o índice e as notas aplicáveis, em especial `09-Inteligencia-IA/Fontes-e-Proveniencia-Growth.md` e `08-Engenharia/LOOP-SDD-05-Checkpoints-Wiki-Vault-e-Entrega.md` como referência de checkpoint proposto. Se disponíveis, recupere pedido original, spec, critérios de aceite, plano, diff/artefato e versão a certificar. Se o Vault ou uma evidência estiver inacessível, registre a limitação.

1. Converta cada requisito material em uma afirmação verificável, com evidência adequada ao ambiente e à versão. Identifique requisitos omitidos e critérios ainda abertos.
2. Execute ou consulte verificações que comprovem as afirmações. Use testes existentes quando adequados, consultas somente de leitura, validações de arquivo, UI no fluxo real, logs, recibos ou observações de resultado. Aproveite evidência recente e rastreável da mesma revisão se ainda válida; reexecute se houver dúvida ou mudança. Não invente verificações nem confunda o relato de outro agente com prova.
3. Inspecione resultados, saídas, contagens, falhas e cobertura. Se houver correção após o teste, invalide os resultados afetados e verifique novamente. Cheque efeitos de regressão relevantes ao escopo.
4. Classifique cada critério: verificado, falhou, parcial, pendente de acesso/evidência, ou não aplicável (com motivo). Quando falhar, corrija se autorizado e verificável; use gaas-root-cause para anomalias que precisam de investigação. Não transforme bloqueio em sucesso.
5. Relate o estado real, ambiente/versão, data, evidência, limites, próximos passos e pendências. Use recibos e links rastreáveis sem expor segredos ou dados pessoais.

## Evidências na operação

| Entrega | Evidência que sustenta a afirmação |
|---|---|
| Produto GaaS | Diff, build/testes pertinentes e comportamento no fluxo desktop em zoom 100%; deploy e UI publicada para alegação em produção |
| Dados e relatórios | Fonte, consulta, período, granularidade, cobertura e reconciliação de totais/amostras; preserve zero, nulo e N/A |
| CRM/SFMC | Configuração da BU, DE, público, query/jornada, template e tracking; Test Send apropriado quando autorizado; envio efetivo requer evidência da plataforma |
| Mídia/GA4/AppsFlyer | Evento, janela, fonte, parâmetros, cobertura e, para atribuição, regra aplicável; leia a nota GA4 antes de análise |
| Vault e Wiki | Nota, frontmatter e wikilinks, bundle/lint, hash ou recibo e conteúdo remoto para afirmar sincronização |
| Skill de IA | Validação estática, paridade de instalações, casos comportamentais e evidência real quando se alegar eficácia |
| Experimento | Baseline, população, janela, critério e outcome adequados; execução e resultado são afirmações distintas |

Não realize ação irreversível, alteração de produção ou envio apenas para obter evidência sem autorização. Confirme permissões quando a verificação depender dessas ações. Ajustes locais simples podem exigir só checagem curta e direta.

## Entrega

Para trabalhos com vários critérios, produza quadro: critério | estado | evidência/versão | limite ou próxima ação. Informe quais critérios podem ser encerrados e quais ainda dependem de recurso ou autorização. Encaminhe ao registro da spec ou Loop de Aprendizado conforme escopo. Não declare aprendizado validado sem outcome observado.

Exemplos: teste local passou, estado de produção continua pendente; arquivo exportado, importação SFMC ainda não demonstrada; lint local passou, Wiki remota não consultável. Concluir somente o escopo comprovado.

## Integração com Operação IA

Se a solicitação vier com ID ou briefing de missão do GaaS, leia o protocolo `scripts/ai-operations/README.md` no checkout do aplicativo e recupere a missão via `mission.mjs read` antes de trabalhar. Use o ID e revisão vigentes, respeite o executor selecionado e decisões do Operator Owner. Registre o avanço autorizado com `checkpoint`, informando skill, versão, sessão real ou identificador de execução rotulado, fontes, evidências e próximo passo. Decisões e aprovações humanas são registradas na interface; não as emita pelo executor. Se o protocolo ou acesso ainda não estiver disponível, registre a limitação e preserve o conteúdo para retomada.