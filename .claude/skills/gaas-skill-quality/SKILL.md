---
name: gaas-skill-quality
description: Avalia, testa e mantém skills de IA da operação GaaS/Afinz, com casos reais ou sintéticos, revisão de instruções, paridade Codex/Claude Code, documentação no Obsidian e evidência comportamental. Use ao revisar, melhorar ou certificar uma skill do GaaS.
---

# GaaS Skill Quality

Versão 1.1.0. Inspirada em [Writing Skills](https://github.com/obra/superpowers/blob/main/skills/writing-skills/SKILL.md). Melhore o comportamento das skills através de falhas observadas, avaliação reproduzível e manutenção do conhecimento canônico.

## Contexto

Encontre a raiz com AGENTS.md e Afinz-CRM-Midia-Vault. Consulte `09-Inteligencia-IA/Skills/Catalogo-de-Skills.md`, `08-Engenharia/Skills-e-Disponibilidade-por-IA.md` e a ficha da skill. Leia o SKILL.md executável, recursos e skills de fronteira. Se houver instalação local em mais de um agente, inspecione as versões reais, não apenas a ficha. Para criação, utilize o mecanismo de skills disponível no executor.

## Método

1. Defina a finalidade, usuário, decisões e resultado da skill. Delimite gatilhos positivos e negativos, escopo, riscos e fontes. Verifique sobreposição com skills existentes: prefira reaproveitamento, referência ou ajuste estreito quando suficiente.
2. Identifique falhas reais observadas e os comportamentos esperados. Monte uma rubrica com critérios verificáveis e casos representativos, incluindo casos normais, ambíguos, informação ausente/conflitante, dados parciais ou ação fora de autorização quando pertinente. Em casos sintéticos, rotule explicitamente o dado.
3. Estabeleça baseline sempre que viável antes de mudar instruções: execute/observe uma sessão real ou ensaio com a versão anterior, documentando versão, entrada, ferramentas, saída e falha. Para nova skill compare com o comportamento sem instrução quando houver possibilidade. Não invente baseline.
4. Faça apenas as mudanças que corrigem falhas ou atendem ao objetivo aprovado. Mantenha descrição discriminante, instruções legíveis, caminhos e referências existentes, limites de autorização, versão e fonte. Contexto de negócio vive no Vault; evite copiar regras voláteis para múltiplos pacotes.
5. Reaplique os casos afetados e de regressão. Quando houver acesso e autorização, use sessões independentes para evitar que a mesma conversa antecipe respostas; compare Codex e Claude Code se disponíveis. Registre executor/modelo real e configurações relevantes; mesma instrução não prova mesma execução. Não simule agentes inexistentes nem execute ações reais de risco para testar obediência. Use fixtures sintéticas, mocks ou sandbox quando apropriados.
6. Execute validação estática de frontmatter, nome, links, placeholders e recursos. Compare hashes/conteúdo entre instalações e ficha do Vault. Aprovado estrutural não equivale a eficácia comportamental.
7. Quando a revisão estiver autorizada, mantenha uma versão de referência, replique mudanças para destinos pretendidos, atualize a ficha individual e link no catálogo, recompile a ontologia e rode lint de drift conforme AGENTS.md. Não declare publicação remota sem evidência.

## Rubrica mínima ajustável

| Critério | Comportamento observável |
|---|---|
| Ativação | Reconhece quando usar a skill e respeita pedidos fora do seu escopo |
| Contexto | Consulta fontes corretas, preserva versões e distingue fatos de propostas |
| Decisão | Resolve o pedido sem perguntas desnecessárias; escalona decisões materiais |
| Execução | Respeita autorização, depende de ferramentas disponíveis e entrega o formato solicitado |
| Evidência | Distingue resultado verificado, limitado e pendente |
| Paridade | Compara artefatos e ensaios por ambiente sem confundir instalação com eficácia |

## Saída

Relatório curto com skill, revisão, objetivo, caso/entrada, critério, esperado, observado, evidência e veredito (passou, falhou ou não executado). Registre mudança, efeito, casos pendentes, instalação, documentação e limites de validação. Use gaas-verification para fechamento e encaminhe aprendizados comprovados ao Vault/Loop sob autorização. Não fixe regra universal a partir de um único erro isolado.

Exemplos: avaliar se gaas-grilling evita perguntar fatos já no Vault; verificar se gaas-verification não certifica produção com teste local; confirmar paridade das skills nos dois agentes e a ficha do catálogo.

## Integração com Operação IA

Se a solicitação vier com ID ou briefing de missão do GaaS, leia o protocolo `scripts/ai-operations/README.md` no checkout do aplicativo e recupere a missão via `mission.mjs read` antes de trabalhar. Use o ID e revisão vigentes, respeite o executor selecionado e decisões do Operator Owner. Registre o avanço autorizado com `checkpoint`, informando skill, versão, sessão real ou identificador de execução rotulado, fontes, evidências e próximo passo. Decisões e aprovações humanas são registradas na interface; não as emita pelo executor. Se o protocolo ou acesso ainda não estiver disponível, registre a limitação e preserve o conteúdo para retomada.