# Operação IA: contrato de integração assíncrona

A seção Operação IA do módulo Tarefas e acompanhamento usa a tarefa existente como origem de cada missão. Páginas IA continua sendo a projeção das entregas existentes. Apostas e Registros e Wiki continuam nas respectivas superfícies.

## Executor Codex ou Claude Code

Na missão, selecione **Trabalhar com IA**, escolha o executor e copie o briefing. Cole em um chat interativo no aplicativo selecionado. O briefing contém a revisão após a retomada e o ref Supabase do ambiente publicado. O histórico vincula a sessão pelo primeiro checkpoint com o ID real da sessão (ou identificador de execução rotulado).

Ao receber um briefing de missão, sigam as instruções compartilhadas em AGENTS.md e a skill de etapa. As cinco competências são selecionadas conforme necessidade real, não são etapas obrigatórias em todo trabalho. O Operator Owner decide pelo GaaS; o executor não autentica ou representa a aprovação humana.

Utilize o comando `read` antes da retomada. Informe o ref do projeto ativo, verificado para a operação, com SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY disponíveis somente no ambiente de execução autorizado. Use caminho absoluto para mission.mjs se ainda estiver no workspace pai.

```sh
node scripts/ai-operations/mission.mjs read --project <projeto> --mission <uuid>
```

Recupere tarefa, missão, revisão, decisões e checkpoints. Consulte contexto no Vault e use a etapa e a ferramenta especializada adequadas. Registre o executor efetivo e identidade de sessão disponível (se indisponível, use um identificador de execução criado e rotulado como tal, sem alegar ID nativo). Para cada checkpoint, grave um JSON local temporário no seguinte formato:

```json
{
  "summary": "Descrição factual do avanço",
  "skill": "gaas-planning",
  "skill_version": "1.0.0",
  "session_id": "identificador real da sessão ou execução",
  "model": "quando conhecido",
  "sources": ["referência verificada e data"],
  "evidence": "consulta, artefato, resultado e limites",
  "next_action": "Próxima ação",
  "delivery_ref": "chave existente de Páginas IA, se houver"
}
```

```sh
node scripts/ai-operations/mission.mjs checkpoint --project <projeto> --mission <uuid> --revision <revisao> --executor codex --stage plan --status active --body <json>
```

Status decision exige stage decide, question, recommendation e options (alternativas opcionais); review exige stage verify e evidence. Não fabrique evidência. Status queued significa disponível para retomada; active indica trabalho registrado. Uma decisão, revisão ou pausa bloqueia novos checkpoints até intervenção do operador. Se houver conflito, releia e reconcilie o contexto em vez de sobrescrever. Registre uma nova tentativa com a revisão vigente somente se o evento ainda for pertinente.

As decisões e o encerramento da missão são ações do Operator Owner ou do administrador por meio da interface. Concluir a missão certifica a entrega aprovada, não um outcome de negócio. O agente não envia, publica ou altera produção além do escopo explicitamente autorizado. A integração não inicia LLM em background.

A avaliação de skills (gaas-skill-quality) pode ser uma missão própria ou checkpoint quando pertinente. Para aprendizado, proponha contribuição ao Vault ou registro de resultado usando os fluxos existentes e autorizados; não crie versão paralela do conhecimento. A UI apresenta a versão/registro original dos checkpoints, não um estado em tempo real.

As entregas podem ser lidas diretamente dos checkpoints com evidência na seção existente Entregas IA. Um delivery_ref já visível na projeção de Páginas IA é deduplicado. Quando uma fonte antiga estiver indisponível, a interface informa a limitação e oferece as evidências de missões já registradas.
