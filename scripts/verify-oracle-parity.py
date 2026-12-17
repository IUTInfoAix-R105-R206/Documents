#!/usr/bin/env python3
"""verify-oracle-parity.py - Vérifie, requête par requête, que la version web des TD
(SQLite + couche de compatibilité Oracle) produit exactement le résultat d'Oracle.

Les pages web simulent Oracle, SGBD du cours : les corrigés sont écrits en syntaxe
Oracle et le générateur (generate-web-td.py) calcule les empreintes attendues en les
exécutant sous SQLite, après traduction (UDF TO_DATE, réécriture ALL/ANY...).
test-sql.py ne compare que le NOMBRE de colonnes et de lignes : une construction Oracle
mal traduite (ex. `dateDep + duree`, qui vaut 2008 sous SQLite) y passe inaperçue.

Ce script compare les VALEURS. Pour chaque variante SELECT de chaque corrigé :
    1. exécution sous Oracle (sqlplus, sortie CSV typée) ;
    2. exécution par le moteur JavaScript des pages (scripts/webtd-run.mjs : mêmes données
       filtrées, mêmes contrôles stricts, même traduction, même sql.js que la page) ;
    3. comparaison des empreintes canoniques (canon.js), triées, et ordonnées si la
       requête contient ORDER BY.

Statuts par variante :
    ok            résultats identiques
    divergence    les deux s'exécutent mais les valeurs diffèrent         → erreur
    ordre         ORDER BY : les NULL ne sont pas placés comme sous Oracle → erreur
    ex-aequo      ORDER BY non total, ex æquo départagés différemment      → avertissement
    oracle        la variante échoue sous Oracle                           → erreur
    non-traduite  la variante échoue sous SQLite (le générateur l'écarte)  → information
    connue        divergence déclarée dans oracle-parity-known.json        → tolérée
Par question, un avertissement signale les variantes non équivalentes sous Oracle.

Usage :
    python3 scripts/verify-oracle-parity.py [--td TD] [--report FILE.csv]
        [--known FILE.json] [--verbose]

    --td      filtre : nom de répertoire (td7) ou ressource/td (r1.05/td7)
    --report  écrit un rapport CSV (une ligne par variante)
    --known   divergences connues (défaut : scripts/oracle-parity-known.json)

Connexion Oracle : mêmes variables que test-sql.py (ORACLE_USER, ORACLE_PASS,
ORACLE_SID, ORACLE_DOCKER_CONTAINER). Code de sortie : 0 si aucune erreur, 1 sinon.
"""

import argparse
import glob
import importlib.util
import json
import os
import re
import subprocess
import sys
from decimal import Decimal, InvalidOperation
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_DIR = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))

import td_correction  # noqa: E402
import webtd_js  # noqa: E402


def _load_module(name, filename):
    spec = importlib.util.spec_from_file_location(name, SCRIPT_DIR / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# Mêmes données et même détection des requêtes que le générateur web, et même chargement
# Oracle que test-sql.py.
gwt = _load_module("generate_web_td", "generate-web-td.py")
test_sql = _load_module("test_sql", "test-sql.py")

RED, GREEN, YELLOW, NC = "\033[0;31m", "\033[0;32m", "\033[1;33m", "\033[0m"
ERROR_STATUSES = {"divergence", "ordre", "oracle"}

# ── Exécution Oracle ─────────────────────────────────────────────────────────

SQLPLUS_SETTINGS = """\
SET MARKUP CSV ON QUOTE ON
SET HEADING ON
SET PAGESIZE 50000
SET FEEDBACK OFF
SET ECHO OFF
SET VERIFY OFF
SET DEFINE OFF
SET SQLBLANKLINES ON
SET TRIMOUT ON
SET LINESIZE 32767
SET NUMWIDTH 50
SET NULL ''
ALTER SESSION SET NLS_DATE_FORMAT = 'YYYY-MM-DD HH24:MI:SS';
ALTER SESSION SET NLS_TIMESTAMP_FORMAT = 'YYYY-MM-DD HH24:MI:SS';
ALTER SESSION SET NLS_NUMERIC_CHARACTERS = '.,';
WHENEVER SQLERROR CONTINUE
"""

RE_BLOCK = re.compile(r"^@@BEGIN (\d+)@@\n(.*?)^@@END \1@@$", re.MULTILINE | re.DOTALL)
RE_SETUP = re.compile(r"^@@SETUP (\d+)@@\n(.*?)^@@SETUPEND \1@@$", re.MULTILINE | re.DOTALL)
RE_ORA_ERROR = re.compile(r"^((?:ORA|SP2|PLS)-\d+:.*)$", re.MULTILINE)
RE_MIDNIGHT = re.compile(r"^(\d{4}-\d{2}-\d{2}) 00:00:00$")


def oracle_sql(sql):
    """Prépare une variante pour sqlplus : sans point-virgule final, sinon telle quelle."""
    return sql.strip().rstrip(";").strip()


def js_reserved_words():
    """RESERVED du catalogue et, comme témoins, les autres mots-clés de la page."""
    js = PROJECT_DIR / "templates" / "web-td" / "js"
    code = (f"const f = await import({json.dumps((js / 'oracle-functions.js').as_uri())});"
            f"const c = await import({json.dumps((js / 'oracle-compat.js').as_uri())});"
            "const r = [...f.RESERVED].sort();"
            "const o = [...new Set([...c.KEYWORDS, 'FIRST', 'KEY', 'NEXT'])]"
            ".filter((w) => !f.RESERVED.has(w)).sort();"
            "console.log(JSON.stringify([r, o]));")
    try:
        proc = subprocess.run(["node", "--input-type=module", "-e", code],
                              capture_output=True, text=True)
    except FileNotFoundError:
        sys.exit("Erreur : node est requis pour lire la liste des mots réservés (oracle-functions.js).")
    if proc.returncode != 0:
        sys.exit(f"Erreur : lecture des mots réservés par node impossible :\n{proc.stderr.strip()}")
    return json.loads(proc.stdout)


def oracle_alias_verdicts(engine, words):
    """{mot: 'ok' ou 'ORA-xxxxx'} pour SELECT 1 AS mot FROM DUAL, analysé par DBMS_SQL."""
    plsql = ["SET SERVEROUTPUT ON SIZE UNLIMITED FEEDBACK OFF PAGESIZE 0 LINESIZE 200",
             "DECLARE",
             "  PROCEDURE p(w VARCHAR2) IS c INTEGER := DBMS_SQL.OPEN_CURSOR; BEGIN",
             "    BEGIN DBMS_SQL.PARSE(c, 'SELECT 1 AS ' || w || ' FROM DUAL', DBMS_SQL.NATIVE);",
             "      DBMS_OUTPUT.PUT_LINE('@@' || w || ' ok');",
             "    EXCEPTION WHEN OTHERS THEN DBMS_OUTPUT.PUT_LINE('@@' || w || ' ' || SUBSTR(SQLERRM, 1, 9));",
             "    END; DBMS_SQL.CLOSE_CURSOR(c);",
             "  END;",
             "BEGIN"]
    plsql += [f"  p('{w}');" for w in words if re.fullmatch(r"[A-Z][A-Z0-9_$#]*", w)]
    plsql += ["END;", "/", "EXIT", ""]
    cmd = ["env", "NLS_LANG=AMERICAN_AMERICA.AL32UTF8"] + engine._sqlplus()
    proc = engine._run(cmd, input="\n".join(plsql))
    return dict(re.findall(r"^@@(\S+) (\S+)$", proc.stdout, re.MULTILINE))


def run_oracle_batch(engine, queries, nls=None, setups=None):
    """Exécute une liste de requêtes en une seule session sqlplus.

    Renvoie une liste alignée de dicts {ncols, rows} ou {error}. ncols vaut None quand
    le résultat est vide (sqlplus n'affiche alors pas d'en-tête). nls[i] == "default" :
    la requête i est évaluée avec le format de date Oracle par défaut (DD-MON-RR).
    setups[i] : instructions jouées avant la requête i (une erreur Oracle y devient
    l'erreur de la requête) ; les tables créées restent jusqu'au rechargement du schéma."""
    parts = [SQLPLUS_SETTINGS]
    for i, sql in enumerate(queries):
        setup = (setups[i] if setups else None) or []
        if setup:
            parts.append(f"PROMPT @@SETUP {i}@@\n" +
                         "".join(f"{oracle_sql(s)}\n/\n" for s in setup) +
                         f"PROMPT @@SETUPEND {i}@@\n")
        default = bool(nls) and nls[i] == "default"
        if default:
            parts.append("ALTER SESSION SET NLS_DATE_FORMAT = 'DD-MON-RR';\n")
        parts.append(f"PROMPT @@BEGIN {i}@@\n{oracle_sql(sql)}\n/\nPROMPT @@END {i}@@\n")
        if default:
            parts.append("ALTER SESSION SET NLS_DATE_FORMAT = 'YYYY-MM-DD HH24:MI:SS';\n")
    parts.append("EXIT\n")
    cmd = ["env", "NLS_LANG=AMERICAN_AMERICA.AL32UTF8"] + engine._sqlplus()
    proc = engine._run(cmd, input="".join(parts))
    blocks = {int(m.group(1)): m.group(2) for m in RE_BLOCK.finditer(proc.stdout)}
    setup_errors = {int(m.group(1)): e.group(1) for m in RE_SETUP.finditer(proc.stdout)
                    if (e := RE_ORA_ERROR.search(m.group(2)))}
    results = []
    for i in range(len(queries)):
        if i in setup_errors:
            results.append({"error": setup_errors[i], "setup": True})
            continue
        if i not in blocks:
            detail = (proc.stderr or proc.stdout).strip().splitlines()[-1:] or ["sortie vide"]
            results.append({"error": f"sortie sqlplus illisible ({detail[0][:120]})"})
            continue
        results.append(parse_csv_block(blocks[i]))
    return results


def parse_csv_line(line):
    """Découpe une ligne CSV sqlplus en (valeur, entre_guillemets)."""
    fields, i, n = [], 0, len(line)
    while True:
        if i < n and line[i] == '"':
            i += 1
            buf = []
            while i < n:
                if line[i] == '"':
                    if i + 1 < n and line[i + 1] == '"':
                        buf.append('"')
                        i += 2
                        continue
                    i += 1
                    break
                buf.append(line[i])
                i += 1
            fields.append(("".join(buf), True))
        else:
            j = line.find(",", i)
            j = n if j < 0 else j
            fields.append((line[i:j], False))
            i = j
        if i >= n:
            break
        i += 1  # virgule
        if i == n:  # virgule finale : dernier champ vide
            fields.append(("", False))
            break
    return fields


MONTHS = {m: i + 1 for i, m in enumerate(
    ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"])}
RE_DEFAULT_DATE = re.compile(r"^(\d{2})-([A-Z]{3})-(\d{2})$")
RE_ISO_TIME = re.compile(r"^(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}(:\d{2})?$")


def default_dates(rows):
    """Résultat joué au format de date par défaut d'Oracle (DD-MON-RR, sans heure) : chaque
    cellule JJ-MON-AA ou AAAA-MM-JJ HH:MI[:SS] devient AAAA-MM-JJ (RR : 00-49 → 20xx). À
    appliquer aux deux côtés d'une comparaison."""
    def cell(v):
        if not isinstance(v, str):
            return v
        m = RE_DEFAULT_DATE.match(v)
        if m and m.group(2) in MONTHS:
            yy = int(m.group(3))
            return f"{2000 + yy if yy < 50 else 1900 + yy}-{MONTHS[m.group(2)]:02d}-{m.group(1)}"
        m = RE_ISO_TIME.match(v)
        return m.group(1) if m else v
    return [[cell(v) for v in row] for row in rows]


def default_shape(data, results):
    """Résultats (Oracle ou page) d'une requête jouée au format par défaut : dates ramenées à
    AAAA-MM-JJ (default_dates), empreintes recalculées par la forme des pages."""
    for r in results:
        if "error" not in r:
            r["rows"] = default_dates(r["rows"])
    return with_page_shape(data, results)


def oracle_value(text, quoted):
    """Convertit un champ CSV sqlplus vers la représentation du jeu SQLite :
    texte/date (entre guillemets) → str, date à minuit → 'YYYY-MM-DD',
    vide non quoté → NULL, sinon nombre (int si entier, float sinon). Les heures seules
    sont réduites à HH:MM ensuite, par le moteur des pages (with_page_shape)."""
    if quoted:
        m = RE_MIDNIGHT.match(text)
        return m.group(1) if m else text
    if text == "":
        return None
    try:
        d = Decimal(text)
    except InvalidOperation:
        return text
    return int(d) if d == d.to_integral_value() else float(d)


def parse_csv_block(block):
    err = RE_ORA_ERROR.search(block)
    if err:
        return {"error": err.group(1).strip()}
    # Résultat vide : sqlplus n'affiche rien, pas même l'en-tête. Sinon chaque ligne qui suit
    # l'en-tête est une ligne du résultat, y compris une ligne vide : celle d'une ligne dont
    # toutes les colonnes sont NULL (SET NULL '').
    lines = block.split("\n")
    while lines and not lines[0].strip():
        lines.pop(0)
    if lines and lines[-1] == "":
        lines.pop()
    # L'en-tête est entre guillemets (QUOTE ON) : un message de sqlplus (« Commit complete. »,
    # avertissement…) n'en est pas un, et l'instruction n'a pas de résultat.
    if not lines or not lines[0].startswith('"'):
        return {"ncols": None, "rows": []}
    # L'en-tête (lines[0]) n'est pas fiable pour compter les colonnes : sqlplus n'y échappe
    # pas les guillemets d'une expression non aliasée. Les données, elles, sont échappées.
    rows = [[oracle_value(t, q) for t, q in parse_csv_line(ln)] for ln in lines[1:]]
    return {"ncols": len(rows[0]) if rows else None, "rows": rows}


# ── Exécution par le moteur des pages ────────────────────────────────────────


def page_oracle(data_dir):
    """Script Oracle des données (data/oracle.sql), que la page charge : le LDD saisi y est lu
    par la session simulée. None si la base n'en a pas."""
    path = Path(data_dir) / "oracle.sql"
    return path.read_text(encoding="utf-8") if path.exists() else None


def run_web(data, sqls, oracle=None):
    """Chemin exact du navigateur (engine.js) : contrôles stricts, traduction, exécution ; LDD
    par la session simulée partie d'`oracle` (data/oracle.sql), comme la page.
    Renvoie une liste alignée de {ncols, nrows, rows, hashSorted, hashOrdered} ou {error}."""
    return webtd_js.run(*data, [gwt.oracle_text(s) for s in sqls], rows=True, oracle=oracle)["results"]


def with_page_shape(data, results):
    """Met les résultats Oracle sous la forme des pages (heures seules réduites à HH:MM) et
    calcule leurs empreintes avec canon.js. Un résultat vide garde ncols = None."""
    ok = [r for r in results if "error" not in r]
    shaped = webtd_js.run(*data, rowsets=[(r["ncols"] or 0, r["rows"]) for r in ok])["rowsets"]
    for r, s in zip(ok, shaped):
        r.update(s)
    return results


# ── Comparaison ──────────────────────────────────────────────────────────────


def column_order_free(rows):
    """Signature insensible à l'ordre des colonnes (pour qualifier un écart entre variantes)."""
    return sorted("\x1f".join(sorted(json.dumps(c) for c in r)) for r in rows)


def compare_variant(sql, ora, lite, ordered=None):
    """Compare un résultat Oracle et un résultat de la page. Renvoie (statut, détail).
    ordered : comparer aussi l'ordre des lignes (par défaut : si la requête a un ORDER BY)."""
    if "error" in ora:
        return "oracle", ora["error"]
    if "error" in lite:
        if lite["error"].startswith("ORA-"):
            # Refus de la couche de compatibilité (contrôle strict) alors qu'Oracle accepte.
            return "divergence", f"refusée à tort par la version web : {lite['error'][:90]}"
        return "non-traduite", lite["error"]
    if ora["ncols"] is not None and ora["ncols"] != lite["ncols"]:
        return "divergence", f"colonnes : Oracle {ora['ncols']}, SQLite {lite['ncols']}"
    # Résultat vide sous Oracle (sqlplus n'affiche alors pas d'en-tête) : identique si vide aussi.
    same = lite["nrows"] == 0 if ora["ncols"] is None else ora["hashSorted"] == lite["hashSorted"]
    if not same:
        return "divergence", (f"Oracle {shape(ora)} {preview(ora['rows'])} | "
                              f"SQLite {shape(lite)} {preview(lite['rows'])}")
    if (gwt.RE_ORDER_BY.search(sql) if ordered is None else ordered) and \
            ora["ncols"] is not None and ora["hashOrdered"] != lite["hashOrdered"]:
        first = next(i for i, (a, b) in enumerate(zip(ora["rows"], lite["rows"])) if a != b)
        window = f"à partir de la ligne {first + 1} : Oracle {preview(ora['rows'][first:])} | " \
                 f"SQLite {preview(lite['rows'][first:])}"
        if null_positions(ora["rows"]) != null_positions(lite["rows"]):
            # Oracle : NULL en dernier en ASC, en premier en DESC ; SQLite : l'inverse.
            return "ordre", f"placement des NULL différent, {window}"
        # Même contenu, NULL aux mêmes places : ex æquo départagés différemment.
        # Le navigateur (sql.js) reproduit l'ordre SQLite : pas d'impact sur l'évaluation,
        # mais l'ORDER BY du corrigé n'est pas total.
        return "ex-aequo", f"ORDER BY non total (ex æquo ordonnés différemment), {window}"
    return "ok", shape(lite)


def compare_probe(sql, ora, lite, ordered=None):
    """Sonde : comme compare_variant, mais deux erreurs = conforme et une requête
    refusée d'un seul côté est une divergence."""
    if "error" in ora and "error" in lite:
        return "ok", f"erreur des deux côtés ({ora['error'][:60]})"
    if "error" in ora:
        return "divergence", f"Oracle refuse ({ora['error'][:70]}) ; la version web renvoie {preview(lite['rows'])}"
    if "error" in lite:
        return "divergence", f"Oracle renvoie {preview(ora['rows'])} ; la version web échoue ({lite['error'][:70]})"
    return compare_variant(sql, ora, lite, ordered)


def null_positions(rows):
    return [i for i, r in enumerate(rows) if any(c is None for c in r)]


def shape(res):
    ncols = res["ncols"] if res["ncols"] is not None else "?"
    return f"{ncols}c × {len(res['rows'])}r"


def preview(rows, n=3):
    text = json.dumps(rows[:n], ensure_ascii=False, default=str)
    return text if len(text) <= 120 else text[:117] + "..."


# ── Découverte des corrigés ──────────────────────────────────────────────────


def discover(td_filter):
    out = []
    for path in sorted(glob.glob(str(PROJECT_DIR / "docs" / "r*" / "td*" / "*-correction.sql"))):
        p = Path(path)
        td_id = f"{p.parent.parent.name}/{p.parent.name}"
        if td_filter and td_filter not in (p.parent.name, td_id):
            continue
        out.append((td_id, p))
    return out


def load_manifest(td_dir):
    path = td_dir / "web-td.json"
    if not path.exists():
        return set()
    data = json.loads(path.read_text(encoding="utf-8"))
    return {str(x) for x in data.get("theoryQuestions", [])}


# ── Programme principal ──────────────────────────────────────────────────────


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--td", default="")
    ap.add_argument("--report", default="")
    ap.add_argument("--known", default=str(SCRIPT_DIR / "oracle-parity-known.json"))
    ap.add_argument("--probes", default=str(SCRIPT_DIR / "oracle-compat-probes.json"),
                    help="sondes de la couche de compatibilité (exécutées sans --td, ou avec --td probes)")
    ap.add_argument("--verbose", action="store_true", help="affiche aussi les variantes identiques")
    args = ap.parse_args()

    known = {}
    if os.path.exists(args.known):
        known = json.loads(Path(args.known).read_text(encoding="utf-8")).get("known", {})

    engine = test_sql.OracleEngine()
    csv_rows = []
    counts = {"ok": 0, "divergence": 0, "ordre": 0, "oracle": 0, "non-traduite": 0,
              "connue": 0, "ex-aequo": 0}
    errors, warnings = [], []
    known_seen = set()
    last_data = None

    print("╔══════════════════════════════════════════════════════════════╗")
    print("║  Parité Oracle / version web (SQLite) - comparaison des valeurs")
    print("╚══════════════════════════════════════════════════════════════╝")

    for td_id, correction in discover(args.td):
        data_dir = correction.parent / "data"
        if not (data_dir / "schema.sql").exists() or not engine.has_data_files(data_dir):
            print(f"\n=== {YELLOW}{td_id} ignoré : données SQLite ou Oracle absentes{NC} ===")
            continue
        if str(data_dir) != last_data:
            engine.load_schema(data_dir)
            last_data = str(data_dir)
        data = gwt.load_data(str(data_dir))
        theory = load_manifest(correction.parent)
        parsed = td_correction.parse_sql(str(correction))

        # Collecte des variantes SELECT évaluées par la version web.
        items = []
        for section in parsed["sections"]:
            for q in section["items"]:
                if q["type"] != "question" or q["num"] in theory:
                    continue
                for v in q.get("variants", []):
                    if gwt.is_query(v.get("sql", "")):
                        items.append((q["num"], v.get("label") or "", v["sql"]))
        if not items:
            continue

        print(f"\n=== {td_id} ({correction.name}) : {len(items)} variantes ===\n")
        oracle_results = with_page_shape(
            data, run_oracle_batch(engine, [td_correction._strip_noqa(s) for _, _, s in items]))
        web_results = run_web(data, [s for _, _, s in items], page_oracle(data_dir))

        by_question = {}
        for (num, label, sql), ora, lite in zip(items, oracle_results, web_results):
            status, detail = compare_variant(sql, ora, lite)
            key = f"{td_id} Q{num}"
            if status in ERROR_STATUSES and key in known:
                known_seen.add(key)
                detail = f"{detail} [connue : {known[key]}]"
                status = "connue"
            counts[status] += 1
            by_question.setdefault(num, []).append((label, ora, status, detail))
            csv_rows.append((td_id, f"Q{num}", label, status, detail))

            name = f"Q{num} {label}".strip()
            if status in ERROR_STATUSES:
                print(f"  {RED}✗{NC} {name} - {status} : {detail}")
                errors.append(f"{td_id} {name} - {status} : {detail}")
            elif status == "connue":
                print(f"  {YELLOW}≈{NC} {name} - {detail}")
            elif status == "non-traduite":
                print(f"  {YELLOW}⊘{NC} {name} - non traduite pour SQLite : {detail}")
            elif status == "ex-aequo":
                print(f"  {YELLOW}!{NC} {name} - {detail}")
                warnings.append(f"{td_id} {name} - {detail}")
            elif args.verbose:
                print(f"  {GREEN}✓{NC} {name} - {detail}")

        # Variantes d'une même question non équivalentes sous Oracle.
        for num, variants in by_question.items():
            ok = [(lbl, o) for lbl, o, _, _ in variants if "error" not in o]
            hashes = {(o["ncols"], o["hashSorted"]) for _, o in ok}
            if len(hashes) > 1:
                same = len({json.dumps(column_order_free(o["rows"])) for _, o in ok}) == 1
                why = "ordre des colonnes différent" if same else "résultats différents"
                labels = ", ".join(lbl or "?" for lbl, _ in ok)
                msg = f"{td_id} Q{num} : variantes non équivalentes sous Oracle ({why} ; {labels})"
                print(f"  {YELLOW}!{NC} Q{num} - variantes non équivalentes sous Oracle ({why})")
                warnings.append(msg)

    # Sondes : spécification exécutable de la couche de compatibilité.
    if os.path.exists(args.probes) and args.td in ("", "probes"):
        probes = json.loads(Path(args.probes).read_text(encoding="utf-8"))["probes"]
        by_db = {}
        for probe in probes:
            by_db.setdefault(probe["db"], []).append(probe)
        for db, items in by_db.items():
            data_dir = PROJECT_DIR / "docs" / "shared" / "data" / db
            engine.load_schema(data_dir)
            data = gwt.load_data(str(data_dir))
            print(f"\n=== sondes {db} : {len(items)} ===\n")
            results = with_page_shape(data, run_oracle_batch(
                engine, [p["sql"] for p in items], [p.get("nls") for p in items],
                [p.get("setup") for p in items]))
            # Page : préparation et requête dans une même saisie, comme l'écrirait un étudiant ;
            # la préparation est aussi jouée seule, pour qu'un refus ne passe pas pour conforme.
            oracle = page_oracle(data_dir)
            web_results = run_web(data, [";\n".join(p.get("setup", []) + [p["sql"]]) for p in items], oracle)
            prepared = [p for p in items if p.get("setup")]
            web_setup = dict(zip((p["id"] for p in prepared), run_web(
                data, [";\n".join(p["setup"] + ["SELECT 1 FROM DUAL"]) for p in prepared], oracle)))
            for probe, ora, lite in zip(items, results, web_results):
                status, detail = compare_probe(probe["sql"], ora, lite, probe.get("ordered"))
                page_setup = web_setup.get(probe["id"], {})
                if ora.get("setup"):
                    status, detail = "oracle", f"préparation refusée par Oracle ({ora['error'][:90]})"
                elif "error" in page_setup and page_setup["error"].startswith("ORA-"):
                    status, detail = "divergence", f"préparation refusée par la page ({page_setup['error'][:90]})"
                elif "error" in page_setup:
                    # « non simulé » de la session : écartée comme une requête non traduite.
                    status, detail = "non-traduite", f"préparation non simulée par la page ({page_setup['error'][:90]})"
                key = f"probe {probe['id']}"
                if status in ERROR_STATUSES and key in known:
                    known_seen.add(key)
                    detail = f"{detail} [connue : {known[key]}]"
                    status = "connue"
                counts[status] += 1
                csv_rows.append(("probes", probe["id"], db, status, detail))
                if status in ERROR_STATUSES:
                    print(f"  {RED}✗{NC} {probe['id']} - {status} : {detail}")
                    errors.append(f"sonde {probe['id']} - {status} : {detail}")
                elif status == "connue":
                    print(f"  {YELLOW}≈{NC} {probe['id']} - {detail}")
                elif status == "ex-aequo":
                    print(f"  {YELLOW}!{NC} {probe['id']} - {detail}")
                    warnings.append(f"sonde {probe['id']} - {detail}")
                elif args.verbose:
                    print(f"  {GREEN}✓{NC} {probe['id']} - {detail}")

    # Mots réservés : la liste du catalogue (oracle-functions.js, RESERVED) doit être celle
    # d'Oracle. Chaque mot de la liste est refusé comme alias (SELECT 1 AS mot FROM DUAL) ;
    # chaque autre mot-clé de la page (KEYWORDS, plus FIRST, KEY, NEXT) y est admis.
    if args.td in ("", "probes"):
        reserved, others = js_reserved_words()
        print(f"\n=== mots réservés : {len(reserved)} réservés, {len(others)} témoins ===\n")
        verdicts = oracle_alias_verdicts(engine, reserved + others)
        for w in reserved:
            if verdicts.get(w) == "ok":
                errors.append(f"mot réservé {w} : admis comme alias par Oracle, à retirer de RESERVED")
        for w in others:
            if verdicts.get(w, "ok") != "ok":
                errors.append(f"mot {w} : refusé comme alias par Oracle ({verdicts[w]}), "
                              "absent de RESERVED")
        missing = [w for w in reserved + others if w not in verdicts]
        if missing:
            errors.append(f"mots réservés : verdict Oracle illisible pour {', '.join(missing[:5])}")

    for key in sorted(set(known) - known_seen):
        if not args.td or args.td in key:
            warnings.append(f"{key} : déclarée connue mais aucune divergence constatée "
                            "→ à retirer de oracle-parity-known.json")

    if args.report:
        os.makedirs(os.path.dirname(args.report) or ".", exist_ok=True)
        with open(args.report, "w", encoding="utf-8") as f:
            f.write("td_id;question;variant;status;detail\n")
            for row in csv_rows:
                f.write(";".join(str(c).replace(";", ",").replace("\n", " ") for c in row) + "\n")

    print("\n═══════════════════════════════════════════════════════════════")
    print(f"  {GREEN}✓ Identiques        :{NC} {counts['ok']}")
    print(f"  {RED}✗ Erreurs           :{NC} {len(errors)}"
          f"  (divergence {counts['divergence']}, ordre {counts['ordre']}, oracle {counts['oracle']})")
    print(f"  {YELLOW}≈ Connues           :{NC} {counts['connue']}")
    print(f"  {YELLOW}! Ex æquo           :{NC} {counts['ex-aequo']}  (ORDER BY non total)")
    print(f"  {YELLOW}⊘ Non traduites     :{NC} {counts['non-traduite']}  (écartées par la version web)")
    if warnings:
        print(f"\n  {YELLOW}Avertissements :{NC}")
        for w in warnings:
            print(f"    {YELLOW}•{NC} {w}")
    if errors:
        print(f"\n  {RED}Erreurs :{NC}")
        for e in errors:
            print(f"    {RED}•{NC} {e}")
    print("═══════════════════════════════════════════════════════════════")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
