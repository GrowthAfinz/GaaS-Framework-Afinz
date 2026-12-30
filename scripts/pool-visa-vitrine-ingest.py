"""Validate one complete SFMC export pair and optionally stage an idempotent SQL load."""
import argparse
import csv
from datetime import date
import hashlib
import json
from pathlib import Path

GROUPS = {"MODA", "SAUDE_BELEZA", "FAMILIA_PRESENTES", "GENERICO"}
POSITION_FIELDS = "OFERTA_ID ATIVA MOTIVO DT_RODADA VERSAO_TEMA VERSAO GRUPO CELULA POSICAO".split()
BRIEFING_FIELDS = (
    "ID TIPO VERSAO ATIVA INICIO FIM MARCA GRUPO LOGO FOTO ALT PREFIXO VALOR SUFIXO "
    "COMPLEMENTO COR RESGATE CUPOM LINK CONDICOES HERO HERO_IMG HERO_ALT HERO_LINK "
    "NOME_CARTAO TEMA ASSUNTO PREHEADER ASSUNTO_V2 PREHEADER_V2 SAUDACAO "
    "SAUDACAO_SEM_NOME INTRO CARTAO_PADRAO CTA TITULO_CONDICOES RODAPE_CONDICOES "
    "COR_FUNDO COR_TEXTO COR_TITULO COR_TEMA"
).split()


def read_export(path, fields):
    with path.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        headers = reader.fieldnames or []
        if set(headers) != set(fields) or len(headers) != len(fields):
            raise ValueError(f"Colunas diferentes do contrato em {path.name}")
        rows = list(reader)
    if not rows or any(None in row or None in row.values() for row in rows):
        raise ValueError(f"Export vazio ou inválido em {path.name}")
    return [{name: row[name] for name in fields} for row in rows]


def unique(rows, fields):
    keys = [tuple(row[field].strip().casefold() for field in fields) for row in rows]
    if any(not all(key) for key in keys) or len(set(keys)) != len(keys):
        raise ValueError(f"Chave vazia ou duplicada: {fields}")
    return set(keys)


def stage(args):
    positions = read_export(args.positions, POSITION_FIELDS)
    briefing = read_export(args.briefing, BRIEFING_FIELDS)
    unique(positions, ("VERSAO", "GRUPO", "CELULA", "POSICAO"))
    unique(briefing, ("ID",))
    if any(row["GRUPO"] not in GROUPS or row["POSICAO"] not in "1 2 3 4 5 6".split() for row in positions):
        raise ValueError("Grupo ou posição inválida no export")
    if args.expect_round:
        offers = {row["ID"]: row for row in briefing if row["TIPO"].upper() == "OFERTA"}
        for group in GROUPS:
            top = [row for row in positions if row["VERSAO"] == args.expect_round and
                   row["GRUPO"] == group and row["CELULA"] == "TODAS" and
                   row["POSICAO"] in ("1", "2", "3") and row["ATIVA"].lower() in ("true", "1")]
            brands = {offers.get(row["OFERTA_ID"], {}).get("MARCA", "").strip().casefold()
                      for row in top}
            if len(top) != 3 or len(brands) != 3 or "" in brands:
                raise ValueError(f"Rodada {args.expect_round}: posições principais incompletas em {group}")
    payload = [args.positions_date.isoformat(), args.briefing_date.isoformat(), positions, briefing]
    key = hashlib.sha256(json.dumps(payload, ensure_ascii=False).encode()).hexdigest()
    print(f"{len(positions)} posições, {len(briefing)} linhas de briefing, chave {key}")
    if args.output:
        def literal(value):
            return "'" + value.replace("'", "''") + "'"
        values = [*payload[:2], key, *(json.dumps(rows, ensure_ascii=False) for rows in payload[2:])]
        args.output.write_text(
            "set standard_conforming_strings = on;\n"
            "insert into public.pool_visa_vitrine_snapshots "
            "(positions_date, briefing_date, source_key, positions, briefing) values ("
            + ", ".join(map(literal, values)) + ") on conflict (source_key) do nothing;\n",
            encoding="utf-8",
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--positions", type=Path, required=True)
    parser.add_argument("--briefing", type=Path, required=True)
    parser.add_argument("--positions-date", type=date.fromisoformat, required=True)
    parser.add_argument("--briefing-date", type=date.fromisoformat, required=True)
    parser.add_argument("--expect-round")
    parser.add_argument("--output", type=Path)
    try:
        stage(parser.parse_args())
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{exc}\n")
