# Oportunidades em Meu trabalho

Cards gerados por regra determinística, com fonte e data. A decisão é sempre de uma pessoa, na tela.

| Regra | O que procura |
|---|---|
| `base.renovacao` | Base disponível que vence em até 15 dias, já venceu ou está sem validade. Próxima versão parada há 5 dias úteis aumenta a gravidade |
| `mapa.jornada_sem_campanha` | Jornadas com disparo nos últimos 30 dias que não caem em nenhuma campanha do Mapa CRM |

## Rodar uma leitura

```sh
node scripts/oportunidades/rodar.mjs --workdir <pasta ligada ao projeto> --projeto <ref> --versoes <arquivo.json>
```

Sem `--gravar`, só mostra o que apareceria. Com `--gravar`, registra a leitura. Não há agendamento: alguém pede a leitura.

`--versoes` aponta para um JSON **fora deste repositório** que liga versões da mesma base:
`[{ "id": "nome_do_ativo", "atual": "<linha>", "proxima": "<linha>", "confirmada": false }]`. Uma linha só pode estar em um ativo.

## Ciclo da regra

1. A regra nasce em **simulação**: registra o que faria e não cria card.
2. O administrador confere e clica em **Ativar** em Meu trabalho. Só ativa com a simulação completa mais recente.
3. A leitura seguinte com `--gravar` cria os cards.

## Encerramento

- Base: só com confirmação registrada no card (retirada ou substituição, com data e quem confirmou).
- Mapa: só quando todas as jornadas da lista tiverem campanha.
- O Owner também pode encerrar com motivo e evidência.

O detector não acessa rede. O repositório é público: nada de nome de base, jornada ou pessoa em arquivo daqui.
