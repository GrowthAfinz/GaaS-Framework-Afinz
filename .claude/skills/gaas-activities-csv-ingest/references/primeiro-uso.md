# Primeiro uso em outra conta

## Instalação e acessos

Baixe o ZIP na Wiki do GaaS, na biblioteca Skills do time. Importe-o como skill quando
o produto oferecer essa opção; caso contrário, extraia/anexe os arquivos e peça para ler
SKILL.md. Anexar instruções não instala ferramentas nem concede acesso ao banco.

A conta precisa conseguir executar Node e usar um conector Supabase com execute_sql,
autorizado ao projeto ativo do executor (contingência: GaaS Framework 2, jkndlhodwjrtwzodushp;
a origem mipiwxadnpwtcgfcedym está em quarentena).
Use a autenticação própria da conta. Não coloque tokens ou senhas no pacote.

## Localizar o executor

A fonte canônica é https://github.com/growthafinz/GaaS-Framework-Afinz.
Procure primeiro um checkout existente que contenha scripts/activities-csv.mjs.
Confira git remote -v, git status --short e a referência origin/main atualizada.
Não sobrescreva mudanças locais; use um checkout limpo quando necessário.
Se não houver checkout, clone esse repositório em uma pasta de trabalho nova.

Leia docs/reference/activities-csv-ingest.md nesse checkout. Use a versão Node de
.nvmrc (atualmente 24.11.1) e npm ci para instalar o lockfile quando necessário.
Não copie apenas o executor: ele importa o parser e os contratos compartilhados do app.

## Conferência antes da primeira carga

- Confirme que scripts/activities-csv.mjs e scripts/crm-import/mcp-bridge.mjs existem.
- Localize a ferramenta execute_sql do conector e confirme acesso ao projeto correto
  com uma consulta somente leitura. Não altere schema, RLS ou permissões.
- Localize o CSV anexado em um caminho acessível ao executor. Use caminhos absolutos.
- Execute o comando de simulação de SKILL.md, sem --apply, e atenda as solicitações da
  ponte MCP conforme a documentação do checkout. A simulação exige acesso de leitura
  ao banco, mas não aplica os disparos.
- Confira o recibo, o recorte e as pendências antes de prosseguir para a aplicação
  já autorizada pelo pedido de atualização. Não peça novamente o mesmo consentimento.

Se faltar execução de scripts ou o conector, informe exatamente a dependência ausente.
Não substitua o parser por SQL gerado manualmente nem diga que atualizou sem o recibo.

## Uso diário

Anexe o CSV e envie: “Atualize o CRM com este arquivo usando gaas-activities-csv-ingest”.
Para outro período, informe datas explícitas, por exemplo: “Aquisição de 23/11/2026 a
30/11/2026; demais frentes no período completo do arquivo”.

O agente prepara e aplica os registros aptos usando o executor oficial, deixa conflitos
pendentes e verifica a persistência. A resposta deve informar novos, atualizados,
pendências e período efetivamente processado. Arquivos de auditoria e cache permanecem
no ambiente da execução, fora da Wiki e do pacote público.
