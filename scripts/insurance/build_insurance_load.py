"""Monta o SQL de carga das fontes de Relatórios | Seguros (jknd).

Uso (gera um .sql e não toca no banco; aplicar com `supabase db query --linked -f <saida>`):
  python -I build_insurance_load.py ga4   --out carga.sql [--start 2026-01-01] [--end AAAA-MM-DD]
  python -I build_insurance_load.py forms --xlsx export.xlsx --cut-date 2026-12-09 --out carga.sql
  python -I build_insurance_load.py media --xlsx Performance_Geral_Seguros.xlsx --cut-date 2026-10-31 --out carga.sql

Regras:
- Cada carga é uma foto inteira da fonte: desativa a anterior, apaga as linhas da fonte e grava
  as novas na mesma transação. Recarregar o mesmo arquivo dá as mesmas contagens.
- Formulários: o CPF só existe em memória para deduplicar pessoa e contrato. Nada de CPF,
  nem hash, vai para o SQL. Linhas de total do rodapé do export são descartadas.
- Contratação = pessoa + produto com DT_CONTR_SEG na data do formulário ou depois; conta uma
  vez, na primeira data válida. Contrato anterior ao formulário fica como "antes".
"""
import argparse, collections, datetime as dt, hashlib, json, sys

PAGES = {
    "/seguro-mulher": ("mulher", "lp"), "/typ-seguro-mulher": ("mulher", "typ"),
    "/assistenciaresidencial24h": ("residencial", "lp"), "/typassistenciaresidencial24h": ("residencial", "typ"),
    "/seguro_celular": ("celular", "lp"), "/typ-seguro-celular": ("celular", "typ"),
}
GA4_PROPERTY = "439540906"
GA4_HOST = "cloud.relacionamento.afinz.com.br"


def q(v):
    if v is None:
        return "null"
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def load_header(source, file_sha, cut, ws, we, read, loaded, totals, notes):
    return f"""begin;
update public.insurance_source_loads set active = false where source = {q(source)} and active;
insert into public.insurance_source_loads (load_id, source, file_sha256, cut_date, window_start, window_end, rows_read, rows_loaded, totals, notes)
values ((select gen_random_uuid()), {q(source)}, {q(file_sha)}, {q(cut)}, {q(ws)}, {q(we)}, {read}, {loaded}, {q(json.dumps(totals, ensure_ascii=False))}::jsonb, {q(notes)});
create temp table _load on commit drop as select load_id from public.insurance_source_loads where source = {q(source)} and active;
"""


def values_insert(table, cols, rows, chunk=500):
    out = []
    for i in range(0, len(rows), chunk):
        vals = ",\n".join("((select load_id from _load), " + ", ".join(q(v) for v in r) + ")" for r in rows[i:i + chunk])
        out.append(f"insert into public.{table} (load_id, {', '.join(cols)}) values\n{vals};")
    return "\n".join(out)


def build_ga4(a):
    import google.auth, google.auth.transport.requests, requests
    cred, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/analytics.readonly"])
    cred.refresh(google.auth.transport.requests.Request())
    end = a.end or (dt.date.today() - dt.timedelta(days=1)).isoformat()
    rows, offset = [], 0
    while True:
        body = {
            "dateRanges": [{"startDate": a.start, "endDate": end}],
            "dimensions": [{"name": n} for n in ("date", "pagePath", "sessionMedium", "sessionSource")],
            "metrics": [{"name": "sessions"}, {"name": "engagedSessions"}],
            "dimensionFilter": {"andGroup": {"expressions": [
                {"filter": {"fieldName": "hostName", "stringFilter": {"matchType": "EXACT", "value": GA4_HOST}}},
                {"filter": {"fieldName": "pagePath", "inListFilter": {"values": list(PAGES)}}},
            ]}},
            "limit": 100000, "offset": offset,
        }
        r = requests.post(f"https://analyticsdata.googleapis.com/v1beta/properties/{GA4_PROPERTY}:runReport",
                          headers={"Authorization": f"Bearer {cred.token}"}, json=body, timeout=120)
        r.raise_for_status()
        data = r.json()
        for row in data.get("rows", []):
            d, path, med, src = (x["value"] for x in row["dimensionValues"])
            s, e = (int(x["value"]) for x in row["metricValues"])
            product, role = PAGES[path]
            rows.append((f"{d[:4]}-{d[4:6]}-{d[6:]}", product, role, path, med, src, s, e))
        offset += 100000
        if offset >= int(data.get("rowCount", 0)):
            break
    tot = collections.Counter()
    for r in rows:
        tot[f"{r[1]}|{r[2]}|{r[0][:7]}"] += r[6]
    totals = {"property": GA4_PROPERTY, "host": GA4_HOST, "sessions": sum(r[6] for r in rows),
              "by_product_role_month": dict(sorted(tot.items()))}
    sql = load_header("ga4_lp", None, end, a.start, end, len(rows), len(rows), totals,
                      "GA4 Data API, sessões por dia, página, meio e origem")
    sql += "delete from public.insurance_lp_ga4_daily;\n"
    sql += values_insert("insurance_lp_ga4_daily",
                         ["session_date", "product", "page_role", "page_path", "session_medium", "session_source", "sessions", "engaged_sessions"], rows)
    return sql + "\ncommit;\n", totals


def product_of(p):
    p = (p or "").upper()
    if "MULHER" in p: return "mulher"
    if "RESID" in p: return "residencial"
    if "CELULAR" in p: return "celular"
    return None


def build_forms(a):
    import openpyxl, itertools
    raw = open(a.xlsx, "rb").read()
    sha = hashlib.sha256(raw).hexdigest()
    ws = openpyxl.load_workbook(a.xlsx, read_only=True, data_only=True).worksheets[0]
    it = ws.iter_rows(values_only=True)
    head = next(it)
    recs, dropped = [], 0
    for r in it:
        d = dict(itertools.zip_longest(head, r))
        if not isinstance(d.get("DT_PREENCHIMENTO"), dt.datetime) or not product_of(d.get("PRODUTO")):
            if any(v is not None for v in r):
                dropped += 1
            continue
        recs.append(d)
    ok = lambda x: isinstance(x, dt.datetime) and x.year > 2000
    nd = lambda x: (str(x).strip() if x not in (None, "") else "N/D")
    daily = collections.defaultdict(lambda: collections.Counter())
    monthly = collections.defaultdict(lambda: {"forms": 0, "pessoas": set(), "coorte": set(), "antes": 0})
    contr_mes = collections.Counter()
    motivos = collections.Counter()
    first_contract = {}  # (pessoa, produto) -> (data, dims)
    for d in recs:
        p = product_of(d["PRODUTO"])
        dims = (p, nd(d.get("CANAL")), nd(d.get("ORIGEM")), nd(d.get("PARCEIRO")), nd(d.get("FRANQUIA")), nd(d.get("RAMO")))
        fd = d["DT_PREENCHIMENTO"].date()
        key = (fd.isoformat(), "preenchimento") + dims
        c = daily[key]
        c["forms"] += 1
        env, sftp_dt = str(d.get("ENV. SFTP") or "").upper(), d.get("DT_ENVIO_SFTP")
        if env == "SIM":
            c["sftp_enviado" if ok(sftp_dt) else "sftp_historico"] += 1
        elif env in ("NAO", "NÃO"):
            c["sftp_nao_enviado"] += 1
        else:
            c["sftp_pendente"] += 1
        if d.get("MOTIVO_NAO_SFTP"):
            motivos[(p, str(d["MOTIVO_NAO_SFTP"]).strip())] += 1
        m = monthly[(fd.replace(day=1).isoformat(), p)]
        m["forms"] += 1
        m["pessoas"].add(d["CPF"])
        cd = d.get("DT_CONTR_SEG")
        if ok(cd) and cd.date() >= fd:
            m["coorte"].add(d["CPF"])
            pair = (d["CPF"], p)
            if pair not in first_contract or cd.date() < first_contract[pair][0]:
                first_contract[pair] = (cd.date(), dims)
        elif ok(cd):
            c["contratacoes_antes"] += 1
            m["antes"] += 1
    for (cd, dims) in first_contract.values():
        daily[(cd.isoformat(), "contratacao") + dims]["contratacoes"] += 1
        contr_mes[(cd.replace(day=1).isoformat(), dims[0])] += 1
    months = set(monthly) | set(contr_mes)
    metrics = ["forms", "sftp_enviado", "sftp_historico", "sftp_nao_enviado", "sftp_pendente", "contratacoes", "contratacoes_antes"]
    drows = [k + tuple(daily[k][x] for x in metrics) for k in sorted(daily)]
    mrows = []
    for (mo, p) in sorted(months):
        m = monthly.get((mo, p), {"forms": 0, "pessoas": set(), "coorte": set(), "antes": 0})
        mrows.append((mo, p, m["forms"], len(m["pessoas"]), contr_mes[(mo, p)], len(m["coorte"]), m["antes"]))
    by_prod = collections.Counter(product_of(d["PRODUTO"]) for d in recs)
    by_canal = collections.Counter(nd(d.get("CANAL")) for d in recs)
    totals = {
        "forms": len(recs), "rows_dropped": dropped,
        "pessoas": len({d["CPF"] for d in recs}),
        "pessoas_produto": len({(d["CPF"], product_of(d["PRODUTO"])) for d in recs}),
        "contratacoes": len(first_contract),
        "linhas_contrato_pos": sum(1 for d in recs if ok(d.get("DT_CONTR_SEG")) and d["DT_CONTR_SEG"].date() >= d["DT_PREENCHIMENTO"].date()),
        "linhas_contrato": sum(1 for d in recs if ok(d.get("DT_CONTR_SEG"))),
        "contratacoes_antes": sum(1 for d in recs if ok(d.get("DT_CONTR_SEG")) and d["DT_CONTR_SEG"].date() < d["DT_PREENCHIMENTO"].date()),
        "por_produto": dict(by_prod), "por_canal": dict(by_canal),
        "bi_card": {"forms": 924, "mulher": 505, "residencial": 419,
                    "por_canal": {"N/D": 345, "SFMC": 310, "Midia Paga": 251, "VIBE": 8, "Carrinho": 7, "wpp": 3}},
        "contratacoes_validadas": False,
        "pendencias_in": [
            "Explicar os 10 formulários a menos no export (data de corte ou filtro)",
            "Confirmar o filtro da Executiva (Residencial nov: 24 preenchimentos e 5 contratações parecem ser só Mídia Paga) e a origem dos 4.009 enviados",
            "Regra de status da contratação e tratamento das contratações com data anterior ao formulário",
            "ID técnico de formulário e de contrato, sem CPF, ou agregados homologados",
        ],
    }
    first = min(d["DT_PREENCHIMENTO"] for d in recs).date().isoformat()
    sql = load_header("in_forms", sha, a.cut_date, first, a.cut_date, len(recs) + dropped, len(recs), totals,
                      "Export de formulários da equipe de IN; só agregados, sem CPF")
    sql += "delete from public.insurance_lp_form_daily;\ndelete from public.insurance_lp_form_monthly;\ndelete from public.insurance_lp_form_motivos;\n"
    sql += values_insert("insurance_lp_form_daily", ["fact_date", "date_kind", "product", "canal", "origem", "parceiro", "franquia", "ramo"] + metrics, drows) + "\n"
    sql += values_insert("insurance_lp_form_monthly", ["month", "product", "forms", "pessoas", "contratacoes_mes", "contratacoes_coorte", "contratacoes_antes"], mrows) + "\n"
    sql += values_insert("insurance_lp_form_motivos", ["product", "motivo", "forms"], [(p, mo, n) for (p, mo), n in sorted(motivos.items())])
    return sql + "\ncommit;\n", totals


def build_media(a):
    import openpyxl
    raw = open(a.xlsx, "rb").read()
    wb = openpyxl.load_workbook(a.xlsx, read_only=True, data_only=True)
    ws = next(s for s in wb.worksheets if s.title.lower().startswith("investimentos em m"))
    rows = []
    for r in ws.iter_rows(values_only=True):
        cells = [c for c in r if c is not None]
        if len(cells) < 3 or not isinstance(cells[0], dt.datetime) or not product_of(cells[1]):
            continue
        rows.append((cells[0].date().replace(day=1).isoformat(), product_of(cells[1]), "midia_paga", round(float(cells[2] or 0), 2)))
    totals = {"spend": round(sum(r[3] for r in rows), 2), "sheet": ws.title,
              "by_product": {p: round(sum(r[3] for r in rows if r[1] == p), 2) for p in {r[1] for r in rows}},
              "fonte": "planilha do comitê (referência); Meta Ads ainda não está no Supabase novo"}
    ws_, we = min(r[0] for r in rows), max(r[0] for r in rows)
    sql = load_header("media_plan", hashlib.sha256(raw).hexdigest(), a.cut_date, ws_, a.cut_date, len(rows), len(rows), totals,
                      "Investimento mensal por produto da planilha Performance_Geral_Seguros")
    sql += "delete from public.insurance_media_monthly;\n"
    sql += values_insert("insurance_media_monthly", ["month", "product", "platform", "spend"], rows)
    return sql + "\ncommit;\n", totals


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("source", choices=["ga4", "forms", "media"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--xlsx")
    ap.add_argument("--cut-date")
    ap.add_argument("--start", default="2026-01-01")
    ap.add_argument("--end")
    a = ap.parse_args()
    sql, totals = {"ga4": build_ga4, "forms": build_forms, "media": build_media}[a.source](a)
    open(a.out, "w", encoding="utf-8").write(sql)
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps({k: v for k, v in totals.items() if k not in ("by_product_role_month",)}, ensure_ascii=False, indent=1))
