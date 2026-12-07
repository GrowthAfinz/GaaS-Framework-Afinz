# Atualização direta do CRM por CSV

Executor: `scripts/activities-csv.mjs`. Skill: `.claude/skills/gaas-activities-csv-ingest/SKILL.md`.
Projeto: obrigatório em `--project`, validado contra o registro em `scripts/crm-import/common.mjs`.
Ativo na contingência: **GaaS Framework 2**, `jkndlhodwjrtwzodushp`. A origem `mipiwxadnpwtcgfcedym`
está em quarentena e o executor recusa consultá-la; projeto desconhecido também é recusado.

## Operação

```powershell
npm run crm:csv -- --project jkndlhodwjrtwzodushp --csv 'C:/caminho/arquivo.csv' --out 'outputs/crm-import/lote-001'
# Aplicação somente quando o pedido autorizar atualizar o banco:
npm run crm:csv -- --project jkndlhodwjrtwzodushp --csv 'C:/caminho/arquivo.csv' --out 'outputs/crm-import/lote-002' --apply
```

Sem `--apply`, o processo emite exclusivamente consultas SELECT. O transporte padrão é
uma ponte com o conector Supabase do agente; o terminal sozinho aguarda essa ponte.
Não pede chave de serviço, PAT, token ou alteração de RLS. Confira `--help`.

O perfil padrão usa a data de São Paulo: Aquisição desde a segunda-feira da semana anterior
até hoje; demais frentes no período completo do arquivo. `--today`, `--acquisition-from` e
`--acquisition-to` tornam o recorte explícito e reproduzível. O perfil fica no plano e no recibo.
Atualizações aplicam apenas métricas observadas, preservando dimensões, notas, templates e
componentes financeiros históricos. Novos disparos usam os builders do app. ANC novo recebe
Meio_de_Funil / N/A pelo contrato confirmado em 26/10/2026.

Ficam em `pending.json`: conflitos do parser, múltiplos alvos, aliases repetidos do mesmo
envio, redução de qualquer métrica conhecida e subgrupo de carrinho em público incompatível.
Não escolha arbitrariamente um UUID ou um nome de jornada para ultrapassar um bloqueio.
O mesmo Activity Name de opt-out em jornadas/safras diferentes não é agregado.

## Contrato compartilhado

- `src/utils/intelligentUpdateEngine.ts`: parser e classificação usados também pelo modal.
- `src/utils/activitySqlMapper.ts`: conversão da linha SQL usada também pelo dataService.
- `src/utils/intelligentUpdatePayload.ts`: patches e inserts usados também pelo serviço do app.
- `src/utils/crmCsvRuntime.ts`: entrada sem React, browser ou cliente Supabase.
- `scripts/crm-import/plan.mjs`: política conservadora de aplicação direta e integridade do plano.
- `scripts/crm-import/sql.mjs`: SQL gerado, aplicação transacional e verificação.

Não há segundo parser nem reescrita de regras por regex sobre o código da interface.
O runtime é compilado com a dependência esbuild fixada no lockfile; seu hash integra o plano.
O identificador da implementação inclui também os módulos do executor. Mudança na política
invalida planos e atalhos anteriores, mesmo quando o parser de origem não mudou.

## Ponte com o conector do agente

1. Confirme o projeto pelo conector e inicie o comando com `exec_command`.
2. Use `nextRequest(out, projectId)` de `scripts/crm-import/mcp-bridge.mjs` para ler a requisição pendente.
3. Encaminhe **sem modificar** `sql` e `projectId` para `supabase_execute_sql`. A ponte recusa
   caixa de correio ou requisição de outro projeto.
4. Salve o resultado bruto do conector, como JSON, em `responsePath`. `apply_patch` permite
   salvar respostas grandes sem expor o conteúdo no chat ou exceder o limite de código do REPL.
5. Continue até `status.json` indicar `complete` ou `failed`; confira o processo e `receipt.json`.

Exemplo de orquestração em `functions.exec`, depois de inicializar o REPL com
`fs = await import('node:fs/promises')`, `bridge = await import(fileURLDaPonte)` e `out` absoluto:

```javascript
const poll = await tools.mcp__node_repl__js({
  code: "nodeRepl.write(JSON.stringify({request:await bridge.nextRequest(out,'jkndlhodwjrtwzodushp'),status:JSON.parse(await fs.readFile(out+'/status.json','utf8'))}));",
  title: 'Conferindo etapa da ingestão'
});
const state = JSON.parse(poll.content.find(c => c.type === 'text').text);
if (state.request) {
  const req = state.request;
  if (req.projectId !== 'jkndlhodwjrtwzodushp') throw new Error('Projeto inesperado');
  // Se o usuário pediu somente simulação, exija /^select\b/i.test(req.sql).
  const result = await tools.mcp__codex_apps__supabase_execute_sql({
    project_id: req.projectId, query: req.sql
  });
  await tools.apply_patch('*** Begin Patch\n*** Add File: '+req.responsePath+
    '\n+'+JSON.stringify(result)+'\n*** End Patch');
}
```

Repita o passo enquanto `running`, com pausas curtas quando não houver requisição (o parser
está calculando localmente). Em outras IAs, implemente o mesmo contrato de mailbox usando
o conector disponível. Cada processo tem diretório próprio; uma resposta antiga não é reutilizada.
Os nomes de ferramentas do host podem mudar: descubra-os em vez de copiar um nome inexistente.

## Ponte pela Supabase CLI

Quando o conector do agente não tem acesso ao projeto, `scripts/crm-import/cli-bridge.mjs`
encaminha a mesma caixa de correio pelo login da Supabase CLI do operador
(`supabase db query --linked`), numa pasta de trabalho temporária por projeto, sem alterar o
link do checkout e sem gravar credenciais. O SQL vai byte a byte; a resposta JSON da CLI é
salva bruta. Em simulação use `--read-only`: qualquer SQL que não seja um SELECT único é
recusado e o executor falha fechado.

```powershell
npm run crm:csv -- --project jkndlhodwjrtwzodushp --csv 'C:/caminho/arquivo.csv' --out 'outputs/crm-import/lote-001'
node scripts/crm-import/cli-bridge.mjs --project jkndlhodwjrtwzodushp --out 'outputs/crm-import/lote-001' --read-only
```

## Cache e eficiência

Padrão: `outputs/crm-import/cache/<projeto>` no checkout. O preflight lê a identidade do cluster
(`pg_control_system().system_identifier`); cache de outro projeto ou de outro banco é recusado.
O plano grava projeto e identidade do banco, e o SQL de aplicação aborta se o banco mudou. O cache contém dados de negócio e é ignorado
pelo Git; não publicar em Pages, skill ZIP, vault ou Storage.

A primeira leitura pagina o histórico necessário ao parser. Depois, o executor compara a
contagem e o fingerprint de **todas as linhas**, calculado no banco. Sem mudança, não baixa o
histórico. Com watermark novo, busca apenas linhas alteradas. Hash, contagem e leitura final
precisam fechar; exclusão, edição sem updated_at ou cache corrompido causam leitura completa
da tabela afetada. Não usa timestamps como prova única de consistência.

`downloads` no recibo informa quantas linhas foram transferidas. A classificação continua
usando o histórico local completo, mantendo a mesma evidência do parser. O cache evita
transferência; não elimina o custo de parsing/classificação local ou da consulta de hash.
Há lock por cache para impedir duas cargas simultâneas. Se sobrar `executor.lock`, confirme
que o PID não está ativo e confira a persistência do run antes de remover apenas esse lock.

Após uma aplicação verificada, o cache só é atualizado com o after da auditoria se o hash
reconstruído fechar com toda a tabela viva. Arquivo idêntico, mesmo perfil e mesma implementação
recebem um atalho: uma consulta confirma que dados e contrato continuam iguais aos da carga
concluída; nesse caso o recibo retorna `already_processed`, zero gravações e referência às
pendências originais. Alteração dos dados, do vínculo exato dos cards ou do contrato
invalida o atalho e faz nova conciliação.

## Aplicação e recuperação

O plano recebe hash do CSV original, runtime, recorte, contrato vivo e alterações propostas.
Para aplicar um plano revisado sem recalcular:

```powershell
npm run crm:csv -- --project jkndlhodwjrtwzodushp --apply-plan 'outputs/crm-import/lote-001/plan.json' --expect-plan-id HASH --out 'outputs/crm-import/aplicacao-001'
npm run crm:csv -- --project jkndlhodwjrtwzodushp --verify-run UUID --out 'outputs/crm-import/verificacao-001'
```

A primeira etapa registra o run e os candidatos em `reviewing` / `ready`. São apenas o plano;
ainda não alteram os disparos. O SQL final verifica schema, RPC financeiro, triggers e staging;
trava as tabelas de destino; verifica o hash da linha anterior; aplica tudo na mesma transação;
captura before/after completos e marca o run como aplicado. Um erro desfaz **todos** os disparos
do lote; o plano continua disponível para diagnóstico. Não remover guardas para forçar a carga.

IDs de inserts e auditoria são determinísticos. Repetir a transação confere o after salvo e não
reescreve os registros; se alguém alterou o destino posteriormente, a repetição é bloqueada.
Depois do commit, outra consulta confere existência, campos importados e igualdade com a
auditoria. Custos e CAC derivados continuam governados pelo RPC/trigger e pelos testes do app.

Se houver timeout durante aplicação, **não suponha rollback**: consulte o run com `--verify-run`.
Um processo encerrado pode ter perdido apenas o recibo. Nunca faça rollback cego; use o before
auditado para preparar uma correção inversa, protegida pelo after atual e autorizada pelo usuário.

## Saídas

`source.csv` preservado; `source-audit.json`; `plan.json`; `summary.json`; `pending.json`;
`excluded.json`; SQLs de staging/aplicação quando utilizados; `receipt.json`; `status.json`.
Before/after completos ficam também em `gaas_update_candidates`, associados ao run do recibo.
Um pedido de atualizar CRM não ativa jornadas SFMC nem carrega a tabela de consumo SFMC.

## Simulação de restauração de uma foto do cache

Para levar uma foto verificada do cache (por exemplo, a de outro projeto) para um banco novo,
mantendo os IDs, existe só o modo de simulação. Ele não grava nada e não tem modo de aplicação:

```powershell
node scripts/crm-import/restore-snapshot.mjs --project <destino> --source-project <origem> --snapshot <pasta-do-cache> --out <pasta-privada>
node scripts/crm-import/cli-bridge.mjs --out <pasta-privada> --project <destino> --read-only
```

Confere, em SELECTs únicos por lote: integridade da foto contra o hash calculado pelo banco de
origem, colunas da foto que o destino não tem, colunas geradas (fora da lista de inserção, com a
regra recalculada sobre a linha tipada), colisão por ID e por disparo (mesma regra do executor),
hash da linha tipada contra o hash de origem, vínculo de `activities_id` e destino dos
`template_id` em `communication_templates`. O cache passou por números do JavaScript; diferença
de hash em linha com valor numérico é classificada à parte das inexplicadas, que bloqueiam.
Saídas: `restore-plan.json`, `restore-summary.json`, `restore-templates.json`,
`restore-mismatch-ids.json`.

A carga autorizada usa `scripts/crm-import/restore-apply.mjs` em três modos:
`--mode plan` (só leitura: refaz a simulação e decide cada linha entre restaurar, restaurar
com template nulo ou segurar, com motivos e interseções), `--mode stage --authorized` (grava só
no esquema privado `gaas_restore`) e `--mode apply --authorized` (chama
`gaas_restore.apply_run`, uma transação: confere banco, plano e staging, exige as tabelas
vazias, suspende o trigger de CAC só durante a inserção, confere o hash reconstruído de cada
linha e grava a cobertura em `gaas_data_coverage`). Hash divergente e par ambíguo ficam
segurados no esquema privado; template sem destino entra nulo com o original na auditoria.
Reexecutar um run aplicado não grava nada. As telas de Aquisição mostram o aviso de histórico
parcial enquanto a cobertura for parcial.

### Liberação de linhas seguradas

`scripts/crm-import/restore-release.mjs` devolve linhas seguradas para `activities` com o ID
original, nos mesmos três modos (`plan` só leitura; `stage` e `apply` com `--authorized`):

```powershell
node scripts/crm-import/restore-release.mjs --mode plan --project <destino> --restore <saida-do-restore-apply> --snapshot <pasta-do-cache> --csv <dinamica-bi.csv> --out <pasta-privada>
```

Cada linha segurada precisa de uma base de prova:

- `hash_reconstruido`: o cache perdeu só a escala dos números ("1.9060" virou 1.906; o CAC que o
  Postgres divide com 16 ou mais casas virou um número curto). `restore-proof.mjs` reescreve o
  texto numérico do jsonb e só aceita a variante cujo md5 é igual ao hash que o banco de origem
  calculou. Valor diferente nunca é provado.
- `par_bi_hash` / `par_bi`: num par ambíguo (o mesmo disparo gravado duas vezes na origem), sai só
  a linha que a Dinâmica BI casa; a outra fica segurada como `duplicata_do_par`.
- `bi_0712`: sem prova de hash, mas a Dinâmica BI confirma o disparo; a linha gravada tem de ser
  igual ao payload segurado, e a BI atualiza as métricas depois.

`gaas_restore.apply_release` grava numa transação: exige que cada linha esteja segurada no run,
fora de `activities` e sem outro disparo vivo com a mesma identidade; suspende o trigger de CAC
só durante a inserção; confere cada linha pela sua prova e atualiza a cobertura. O executor da
Dinâmica BI lê as linhas ainda seguradas: uma inclusão de Aquisição para um desses disparos vira
pendência (`restore_held_dispatch`, ou `restore_held_other_journey` quando muda só a jornada)
em vez de ganhar um ID novo.

### Pendências escolhidas pelo operador

Depois de revisar uma simulação, `--hold-keys <arquivo.json>` (lista de `{key, reason}`, com a
`key` do candidato) mantém esses candidatos como pendência `operator_hold` com o motivo dado. As
chaves ficam gravadas no plano (entram no `planId`), e uma chave que não existe na fonte derruba o
plano, para que um erro de digitação não passe calado.

## Verificação do executor

```powershell
npm run test:crm-csv
npm test -- src/components/admin/IntelligentFrameworkUpdate.test.ts src/services/intelligentUpdateService.test.ts src/components/admin/importSelection.test.ts
npm run typecheck:release
npm run build
```

Os testes PostgreSQL isolados cobrem aplicação, concorrência, rollback, idempotência, auditoria,
patch parcial, cache, período, aliases e reduções. A certificação com CSV real deve ser executada
somente no projeto confirmado, inicialmente em simulação; fixtures não certificam integrações
de templates e observação do crescimento dos triggers de produção.
