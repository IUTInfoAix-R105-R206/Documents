#!/usr/bin/env python3
"""verify-oracle-session.py - Compare la session simulée (oracle_session.py) à Oracle,
instruction par instruction.

Trois jeux de scénarios :
  - chaque corrigé (docs/r*/td*/*-correction.sql), joué en entier sur ses données ;
  - chaque question LDD/LMD notée par les pages web (session_questions.py) : son point de
    départ (données, prérequis du corrigé), sa réponse, puis ses sondes de contraintes ;
  - les sondes de scripts/oracle-session-probes.json (LDD, LMD, transactions, refus).

Après chaque instruction sont comparés : le code d'erreur ORA, le résultat (SELECT,
DESCRIBE), puis, si elle peut modifier la base, le contenu de chaque table et le
dictionnaire (tables, colonnes, contraintes, objets). Tout écart est bloquant.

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

from oracle_session import Session, split_script  # noqa: E402
import session_questions  # noqa: E402
import td_correction  # noqa: E402
import webtd_canon as canon  # noqa: E402
from oracle_compat import hour_only  # noqa: E402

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
}
RE_CODE = re.compile(r"^((?:ORA|SP2|PLS)-[0-9]+)")
RE_QUERY = re.compile(r"^(?:SELECT\b|WITH\b|\()", re.IGNORECASE)
RE_DESC = re.compile(r"^DESC(?:RIBE)?\s", re.IGNORECASE)
RE_IGNORED = re.compile(r"^(?:PROMPT|REM|REMARK|SET|EXIT|QUIT|SHOW|COLUMN|SPOOL)\b", re.IGNORECASE)


def mask(value, days):
    """Valeurs qui diffèrent par nature : SYSDATE, noms de contraintes générés."""
    if isinstance(value, str):
        if value[:10] in days:
            return "SYSDATE"
        if re.match(r"^SYS_C[0-9]+$", value):
            return "SYS_C*"
    return value


def signature(rows, days):
    return sorted(canon.US.join(canon.canon_cell(mask(hour_only(v), days)) for v in row) for row in rows)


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


def play(engine, data, script, days):
    """Joue un scénario des deux côtés. Renvoie (écarts, nombre de comparaisons)."""
    session = Session()
    problems = [f"données : {r['error']}" for r in (session.run(data) if data else []) if "error" in r]
    session.execute("COMMIT")

    body, checks = [], []

    def ask(sql, expected, label, describe=False):
        body.append(f"PROMPT @@BEGIN {len(checks)}@@\n{sql}" + ("\n" if describe else "\n/\n")
                    + f"PROMPT @@END {len(checks)}@@\n")
        checks.append((expected, label, describe))

    def ask_state(label):
        for table in session.tables:
            query = f"SELECT * FROM {table['name']}"
            ask(query, session.execute(query), f"{label} → table {table['key']}")
        for name, query in DICTIONARY.items():
            ask(query, session.execute(query), f"{label} → dictionnaire, {name}")

    ask_state("état initial")
    for statement in split_script(script):
        if RE_IGNORED.match(statement):
            continue
        label = f"« {' '.join(statement.split())[:90]} »"
        result = session.execute(statement)
        if RE_DESC.match(statement):
            ask(statement, result, label, describe=True)
            continue
        ask(statement, result, label)
        if not RE_QUERY.match(statement):
            ask_state(label)
    session.close()

    engine.cleanup_schema()
    engine._run(engine._sqlplus(), input="PURGE RECYCLEBIN;\nEXIT\n")
    settings = parity.SQLPLUS_SETTINGS
    text = (f"{data}\nCOMMIT;\n" if data else "") + settings + "".join(body) + "ROLLBACK;\nEXIT\n"
    cmd = ["env", "NLS_LANG=AMERICAN_AMERICA.AL32UTF8"] + engine._sqlplus()
    output = engine._run(cmd, input=text).stdout
    blocks = {int(m.group(1)): m.group(2) for m in parity.RE_BLOCK.finditer(output)}

    for i, (ours, label, describe) in enumerate(checks):
        if i not in blocks:
            problems.append(f"{label} : sortie sqlplus absente")
            break
        oracle = parse_describe(blocks[i]) if describe else parity.parse_csv_block(blocks[i])
        if code(oracle) != code(ours):
            problems.append(f"{label} : Oracle {oracle.get('error', 'accepte')[:110]}"
                            f" | session {ours.get('error', 'accepte')[:110]}")
        elif "error" not in oracle:
            theirs, mine = signature(oracle["rows"], days), signature(ours.get("rows", []), days)
            if theirs != mine:
                only = [x.replace(canon.US, ",") for x in theirs if x not in mine][:3]
                extra = [x.replace(canon.US, ",") for x in mine if x not in theirs][:3]
                problems.append(f"{label} : Oracle seul {only} | session seule {extra}")
    return problems, len(checks)


def scenarios():
    for path in sorted(PROJECT_DIR.glob("docs/r*/td*/*-correction.sql")):
        data = path.parent / "data" / "oracle.sql"
        yield (f"corrigé {path.parent.parent.name}/{path.parent.name}",
               data.read_text(encoding="utf-8"), path.read_text(encoding="utf-8"))
    for path in sorted(PROJECT_DIR.glob("docs/r*/td*/*-correction.sql")):
        data = (path.parent / "data" / "oracle.sql").read_text(encoding="utf-8")
        parsed = td_correction.parse_sql(path)
        for num, question in session_questions.questions_by_num(parsed).items():
            if not session_questions.is_session_question(question):
                continue
            e = session_questions.expected(parsed, data, num)
            # Prérequis rejoués dans la partie comparée : leurs erreurs voulues aussi.
            start = "".join(f"{script}\nCOMMIT;\n" for script in e["prefix"])
            probes = "".join(f"\nSAVEPOINT ora__probe;\n{p};\nROLLBACK TO ora__probe;" for p in e["probes"])
            name = f"question {path.parent.parent.name}/{path.parent.name} Q{num}"
            for i, script in enumerate(e["variants"]):
                label = f" v{i + 1}" if len(e["variants"]) > 1 else ""
                if e["mode"] == "state":
                    yield f"{name}{label}", data, start + script + probes
                    continue
                # Réponse entière (résultat noté), puis, en mode « views », l'état noté :
                # les seules instructions de vue, suivies des sondes.
                yield f"{name}{label}", data, start + script
                if e["mode"] == "views":
                    graded = session_questions.graded_script(script, "views")
                    yield f"{name}{label} (vues notées)", data, start + graded + probes
    probes = json.loads((SCRIPT_DIR / "oracle-session-probes.json").read_text(encoding="utf-8"))
    for probe in probes["scenarios"]:
        data = ""
        if probe.get("data"):
            data = (PROJECT_DIR / "docs/shared/data" / probe["data"] / "oracle.sql").read_text(encoding="utf-8")
        yield f"sonde {probe['name']}", data, "\n".join(probe["script"])


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--only", default="", help="scénarios dont le nom contient ce texte")
    args = ap.parse_args()
    today = datetime.datetime.now(datetime.timezone.utc).date()
    days = {str(today + datetime.timedelta(days=n)) for n in (-1, 0, 1)}
    engine = parity.test_sql.OracleEngine()

    played = compared = failed = 0
    for name, data, script in scenarios():
        if args.only not in name:
            continue
        problems, n = play(engine, data, script, days)
        played += 1
        compared += n
        failed += len(problems)
        print(f"{'✗' if problems else '✓'} {name} ({n} comparaisons)")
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
