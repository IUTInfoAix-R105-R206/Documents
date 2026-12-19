#!/usr/bin/env python3
"""verify-oracle-session.py - Compare la session simulée des pages (oracle-session.js) à
Oracle, instruction par instruction.

Trois jeux de scénarios :
  - chaque corrigé (docs/r*/td*/*-correction.sql), joué en entier sur ses données ;
  - chaque question LDD/LMD notée par les pages web (session-expect.mjs) : son point de
    départ (données, prérequis du corrigé), sa réponse, puis ses sondes de contraintes ;
  - les sondes de scripts/oracle-session-probes.json (LDD, LMD, transactions, refus).

Après chaque instruction sont comparés : le code d'erreur ORA, le résultat (SELECT,
DESCRIBE), puis, si elle peut modifier la base, le contenu de chaque table et le
dictionnaire (tables, colonnes, contraintes, objets). Tout écart est bloquant. La session
simulée est celle des pages, rejouée par scripts/session-run.mjs (via webtd_js.py).

Usage : python3 scripts/verify-oracle-session.py [--only TEXTE]
Connexion : mêmes variables que test-sql.py. Attention : vide le schéma Oracle utilisé.
"""

import argparse
import datetime
import importlib.util
import json
import re
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_DIR = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))

import td_correction  # noqa: E402
import webtd_js  # noqa: E402

spec = importlib.util.spec_from_file_location("verify_parity", SCRIPT_DIR / "verify-oracle-parity.py")
parity = importlib.util.module_from_spec(spec)
sys.modules["verify_parity"] = parity
spec.loader.exec_module(parity)

# La corbeille d'Oracle (BIN$…) n'est pas simulée : vidée avant chaque scénario, ignorée ensuite.
DICTIONARY = {
    "tables": "SELECT table_name FROM user_tables WHERE table_name NOT LIKE 'BIN$%'",
    "colonnes": "SELECT table_name, column_name, data_type, data_length, data_precision, data_scale, nullable,"
                " column_id FROM user_tab_columns WHERE table_name NOT LIKE 'BIN$%'",
    "contraintes": "SELECT constraint_name, constraint_type, table_name, r_constraint_name, deferrable, deferred"
                   " FROM user_constraints WHERE table_name NOT LIKE 'BIN$%'",
    "colonnes contraintes": "SELECT constraint_name, table_name, column_name, position"
                            " FROM user_cons_columns WHERE table_name NOT LIKE 'BIN$%'",
    "objets": "SELECT object_name, object_type FROM user_objects WHERE object_name NOT LIKE 'BIN$%'",
    # Index LOB (SYS_IL…) d'une colonne CLOB : propres au stockage d'Oracle, non simulés.
    "index": "SELECT index_name, table_name, uniqueness FROM user_indexes"
             " WHERE table_name NOT LIKE 'BIN$%' AND index_type <> 'LOB'",
    "colonnes index": "SELECT index_name, table_name, column_name, column_position FROM user_ind_columns"
                      " WHERE table_name NOT LIKE 'BIN$%' AND index_name IN"
                      " (SELECT index_name FROM user_indexes WHERE index_type <> 'LOB')",
    "commentaires": "SELECT table_name, table_type, comments FROM user_tab_comments"
                    " WHERE table_name NOT LIKE 'BIN$%'",
    "commentaires colonnes": "SELECT table_name, column_name, comments FROM user_col_comments"
                             " WHERE table_name NOT LIKE 'BIN$%'",
}
RE_CODE = re.compile(r"^((?:ORA|SP2|PLS)-[0-9]+)")
US = "\x1f"


def parse_describe(block):
    lines = [ln for ln in block.splitlines() if ln.strip()]
    at = next((i for i, ln in enumerate(lines) if re.match(r"^\s*-+\s+-+\s+-+", ln)), None)
    if at is None:
        error = parity.RE_ORA_ERROR.search(block)
        return {"error": error.group(1) if error else "DESCRIBE illisible"}
    rows = []
    for line in lines[at + 1:]:
        words = line.split()
        rows.append([words[0], "NOT NULL" if words[1:3] == ["NOT", "NULL"] else None, words[-1]])
    return {"rows": rows}


def code(result):
    if "error" not in result:
        return None
    m = RE_CODE.match(result["error"].strip())
    return m.group(1) if m else result["error"]


ISO = "YYYY-MM-DD HH24:MI:SS"


def date_format(check, nls):
    """nls == "default" : format de date par défaut d'Oracle (DD-MON-RR) pour les instructions
    du scénario, ISO pour les relevés de l'état (tables, dictionnaire)."""
    if nls != "default":
        return ""
    return f"ALTER SESSION SET NLS_DATE_FORMAT = '{ISO if check['state'] else 'DD-MON-RR'}';\n"


def shown(check, rows, nls):
    """Lignes d'une instruction à comparer : au format par défaut, dates ramenées à AAAA-MM-JJ."""
    return parity.default_dates(rows) if nls == "default" and not check["state"] else rows


def run_oracle(engine, data, checks, nls=None):
    """Joue sous Oracle les instructions d'un scénario rejoué dans la session simulée.
    Renvoie les résultats Oracle alignés sur `checks`, None quand la sortie manque.
    nls == "default" : format de date par défaut d'Oracle (DD-MON-RR), celui que simulent
    les pages pour les conversions implicites, au lieu du format ISO de lecture."""
    body = "".join(date_format(c, nls) + f"PROMPT @@BEGIN {i}@@\n{c['sql']}" + ("\n" if c["describe"] else "\n/\n")
                   + f"PROMPT @@END {i}@@\n" for i, c in enumerate(checks))
    engine.cleanup_schema()
    engine._run(engine._sqlplus(), input="PURGE RECYCLEBIN;\nEXIT\n")
    text = ((f"{data}\nCOMMIT;\n" if data else "") + parity.SQLPLUS_SETTINGS
            + body + "ROLLBACK;\nEXIT\n")
    cmd = ["env", "NLS_LANG=AMERICAN_AMERICA.AL32UTF8"] + engine._sqlplus()
    output = engine._run(cmd, input=text).stdout
    blocks = {int(m.group(1)): m.group(2) for m in parity.RE_BLOCK.finditer(output)}
    return [None if i not in blocks else
            parse_describe(blocks[i]) if c["describe"] else parity.parse_csv_block(blocks[i])
            for i, c in enumerate(checks)]


def compare(checks, oracle, signatures):
    """Écarts entre la session simulée et Oracle. signatures : lignes comparables (session,
    Oracle) de chaque instruction acceptée des deux côtés."""
    problems = []
    for i, (c, theirs) in enumerate(zip(checks, oracle)):
        ours, label = c["result"], c["label"]
        if theirs is None:
            problems.append(f"{label} : sortie sqlplus absente")
            break
        if code(theirs) != code(ours):
            problems.append(f"{label} : Oracle {theirs.get('error', 'accepte')[:110]}"
                            f" | session {ours.get('error', 'accepte')[:110]}")
        elif i in signatures:
            mine, other = signatures[i]
            if other != mine:
                only = [x.replace(US, ",") for x in other if x not in mine][:3]
                extra = [x.replace(US, ",") for x in mine if x not in other][:3]
                problems.append(f"{label} : Oracle seul {only} | session seule {extra}")
    return problems


def scenarios():
    corrections = sorted(PROJECT_DIR.glob("docs/r*/td*/*-correction.sql"))
    for path in corrections:
        data = path.parent / "data" / "oracle.sql"
        yield (f"corrigé {path.parent.parent.name}/{path.parent.name}",
               data.read_text(encoding="utf-8"), path.read_text(encoding="utf-8"), None)
    for path in corrections:
        data = (path.parent / "data" / "oracle.sql").read_text(encoding="utf-8")
        parsed = td_correction.parse_sql(path)
        questions = [item for section in parsed["sections"] for item in section["items"]
                     if item["type"] == "question"]
        for num, e in webtd_js.session("expected", data=data, questions=questions)["sessions"].items():
            name = f"question {path.parent.parent.name}/{path.parent.name} Q{num}"
            if "error" in e:
                raise SystemExit(f"{name} : {e['error']}")
            # Prérequis rejoués dans la partie comparée : leurs erreurs voulues aussi.
            start = "".join(f"{script}\nCOMMIT;\n" for script in e["prefix"])
            probes = "".join(f"\nSAVEPOINT ora__probe;\n{p};\nROLLBACK TO ora__probe;" for p in e["probes"])
            for i, script in enumerate(e["variants"]):
                label = f" v{i + 1}" if len(e["variants"]) > 1 else ""
                if e["mode"] == "state":
                    yield f"{name}{label}", data, start + script + probes, None
                    continue
                # Réponse entière (résultat noté), puis, en mode « views », l'état noté :
                # les seules instructions de vue (graded), suivies des sondes.
                yield f"{name}{label}", data, start + script, None
                if e["mode"] == "views":
                    yield f"{name}{label} (vues notées)", data, start + e["graded"][i] + probes, None
    probes = json.loads((SCRIPT_DIR / "oracle-session-probes.json").read_text(encoding="utf-8"))
    for probe in probes["scenarios"]:
        data = ""
        if probe.get("data"):
            data = (PROJECT_DIR / "docs/shared/data" / probe["data"] / "oracle.sql").read_text(encoding="utf-8")
        yield f"sonde {probe['name']}", data, "\n".join(probe["script"]), probe.get("nls")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--only", default="", help="scénarios dont le nom contient ce texte")
    args = ap.parse_args()
    today = datetime.datetime.now(datetime.timezone.utc).date()
    days = {str(today + datetime.timedelta(days=n)) for n in (-1, 0, 1)}
    engine = parity.test_sql.OracleEngine()

    chosen = [s for s in scenarios() if args.only in s[0]]
    plays = webtd_js.session("play", dictionary=DICTIONARY,
                             scenarios=[{"data": data, "script": script} for _, data, script, _ in chosen])["plays"]
    played = compared = failed = 0
    for (name, data, _, nls), run in zip(chosen, plays):
        checks = run["checks"]
        oracle = run_oracle(engine, data, checks, nls)
        both = [i for i, (c, o) in enumerate(zip(checks, oracle))
                if o is not None and "error" not in o and code(o) == code(c["result"])]
        sets = [shown(checks[i], rows, nls) for i in both
                for rows in (checks[i]["result"].get("rows", []), oracle[i]["rows"])]
        signed = webtd_js.session("signatures", days=sorted(days), sets=sets)["signatures"]
        signatures = {i: (signed[2 * k], signed[2 * k + 1]) for k, i in enumerate(both)}
        problems = run["problems"] + compare(checks, oracle, signatures)
        played += 1
        compared += len(checks)
        failed += len(problems)
        print(f"{'✗' if problems else '✓'} {name} ({len(checks)} comparaisons)", flush=True)
        for problem in problems[:25]:
            print(f"    {problem}")
        if len(problems) > 25:
            print(f"    … et {len(problems) - 25} autres")
    engine.cleanup_schema()
    if not played:
        print("Aucun scénario à vérifier.")
        return 1
    print(f"{played} scénarios, {compared} comparaisons, {failed} écart(s).")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
