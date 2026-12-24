---
name: gaas-root-cause
description: Investiga sistematicamente a causa de falhas, anomalias e resultados inesperados no GaaS/Afinz, incluindo CRM, mídia, SFMC, dados, produto e automações. Use quando for necessário explicar por que algo falhou ou mudou antes de propor uma correção.
---

# GaaS Root Cause

Versão 1.1.0. Inspirada em [Systematic Debugging](https://github.com/obra/superpowers/blob/main/skills/systematic-debugging/SKILL.md). Busque uma explicação sustentada por observações e um teste que possa refutá-la.

## Contexto

Localize a raiz com AGENTS.md e Afinz-CRM-Midia-Vault. Consulte o índice da ontologia, `09-Inteligencia-IA/Fontes-e-Proveniencia-Growth.md` e notas pertinentes ao recorte. Leia as skills especialistas disponíveis. Em diagnóstico de aquisição CRM, reutilize gaas-diagnostico, que trata cobertura, composição, funil, mix e maturação. Se alguma fonte estiver indisponível, registre a limitação.

## Quatro fases

1. **Investigar o problema.** Registre sintoma, resultado esperado, primeiro momento conhecido, ambiente/BU, versão, período, amostra e impacto. Colete mensagens de erro, logs, consultas, recibos e exemplos reproduzíveis. Verifique cobertura, qualidade, vigência e alterações recentes. Trace o fluxo da fonte até o ponto em que o observado diverge do esperado.
2. **Comparar padrões.** Encontre caso comparável que funciona ou período de referência, controlando diferenças relevantes. Localize a primeira divergência e investigue contratos e entradas de cada fronteira. Separe sintomas downstream, falhas primárias e efeitos secundários. Se a evidência não permitir comparação válida, explicite isso.
3. **Testar hipóteses.** Liste causas plausíveis com evidência a favor e contra, teste discriminante e resultado esperado. Priorize uma hipótese pela capacidade de explicar o sintoma. Faça a menor verificação possível, preferencialmente leitura ou ambiente de teste. Atualize a hipótese com o resultado; não acumule correções especulativas. Se a mesma correção falhar repetidamente, volte ao diagnóstico e examine dependências/arquitetura.
4. **Encaminhar correção.** Explique a causa sustentada, ou por que ela permanece indeterminada. Proponha a intervenção mínima que trata o mecanismo identificado, não apenas o sintoma. Execute somente dentro do escopo autorizado. Para mudança complexa, use gaas-planning; para validar a correção, use gaas-verification com evidência do problema original e do comportamento esperado.

## Particularidades da operação

- CRM e mídia: preserve nulo, zero e N/A; valide cobertura, safra, denominador, etapa de funil, mix e maturação. Associação de canal/template e resultado não comprova causalidade. Incrementalidade exige desenho adequado.
- SFMC: confira BU, DE, query, automação, jornada, template, logs e versão do teste pertinentes. Prévia local não certifica lookup ou envio real.
- Dados: confirme destino ativo, schema e rastreio de cargas; data máxima sozinha não prova cobertura.
- GA4: leia a nota `09-Inteligencia-IA/GA4-MCP-Google-Analytics.md` antes da análise; diferencie evento observado no navegador, relatório processado e atribuição.
- GaaS: diferencie worktree, versão publicada e runtime; reproduza no fluxo real do operador quando possível.

## Resultado

Registre o sintoma, recorte, linha do tempo, evidência com fonte/data, hipóteses e testes, causa confirmada/provável/indeterminada, impacto, intervenção recomendada e critérios de validação. Se permanecer indeterminada, declare exatamente a evidência que falta e a próxima investigação. Em resultados de negócio, encaminhe hipóteses ao Loop de Aprendizado e preserve a diferença entre correção operacional e aprendizado validado.

Exemplos: queda mensal de aquisição com carga parcial; jornada SFMC que não recebe registros; divergência entre UI, banco e relatório. Investigue antes de atribuir culpa ou alterar a operação.

## Integração com Operação IA

Se a solicitação vier com ID ou briefing de missão do GaaS, leia o protocolo `scripts/ai-operations/README.md` no checkout do aplicativo e recupere a missão via `mission.mjs read` antes de trabalhar. Use o ID e revisão vigentes, respeite o executor selecionado e decisões do Operator Owner. Registre o avanço autorizado com `checkpoint`, informando skill, versão, sessão real ou identificador de execução rotulado, fontes, evidências e próximo passo. Decisões e aprovações humanas são registradas na interface; não as emita pelo executor. Se o protocolo ou acesso ainda não estiver disponível, registre a limitação e preserve o conteúdo para retomada.