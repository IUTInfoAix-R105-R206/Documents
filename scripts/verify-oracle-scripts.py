#!/usr/bin/env python3
"""verify-oracle-scripts.py - Exécute sous SQL*Plus les scripts de données et les corrigés,
entiers et tels quels, et échoue sur toute erreur ORA, SP2 ou PLS inattendue.

test-sql.py et verify-oracle-parity.py découpent les corrigés en requêtes : ils ne voient ni
une ligne vide qui coupe une requête, ni une instruction LDD/LMD en échec, ni une erreur de
chargement des données. Ce script ne découpe et ne réécrit rien.

Les erreurs voulues par les sujets sont déclarées dans oracle-scripts-expected.json
(« ressource/td libellé du PROMPT » → codes). Une erreur attendue qui ne se produit plus
est aussi un échec : l'insertion invalide d'un sujet doit rester refusée.

Usage : python3 scripts/verify-oracle-scripts.py [--td TD]
Connexion : mêmes variables que test-sql.py. Attention : vide le schéma Oracle utilisé.
"""

import argparse
import importlib.util
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_DIR = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))

spec = importlib.util.spec_from_file_location("test_sql", SCRIPT_DIR / "test-sql.py")
test_sql = importlib.util.module_from_spec(spec)
sys.modules["test_sql"] = test_sql
spec.loader.exec_module(test_sql)

END = "@@FIN DU SCRIPT@@"
RE_LABEL = re.compile(r'^"([^"]+)"$')
RE_WARNING = re.compile(r"^Warning: .*compilation errors", re.MULTILINE)


def run_script(engine, path):
    """Exécute le fichier sans le modifier. Renvoie {libellé du PROMPT: [codes d'erreur]}."""
    text = path.read_text(encoding="utf-8")
    r = engine._run(engine._sqlplus(), input=f"{text}\nPROMPT {END}\nEXIT\n")
    errors = defaultdict(list)
    label = "(début)"
    for line in r.stdout.splitlines():
        line = line.rstrip()
        m = RE_LABEL.match(line)
        if m:
            label = m.group(1)
            continue
        m = test_sql.RE_ORACLE_ERROR.match(line)
        if m:
            errors[label].append(m.group(1))
        elif RE_WARNING.match(line):
            errors[label].append("compilation")
    if r.returncode != 0 or END not in r.stdout:
        errors[label].append("script interrompu")
    return errors


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--td", default="", help="td7 ou r1.05/td7")
    args = ap.parse_args()

    expected = json.loads((SCRIPT_DIR / "oracle-scripts-expected.json").read_text(encoding="utf-8"))["expected"]
    engine = test_sql.OracleEngine()
    failures = checked = 0

    for path in sorted(PROJECT_DIR.glob("docs/r*/td*/*-correction.sql")):
        td_id = f"{path.parent.parent.name}/{path.parent.name}"
        if args.td and args.td not in (path.parent.name, td_id):
            continue
        checked += 1
        engine.cleanup_schema()
        problems = [f"données, {label} : {', '.join(codes)}"
                    for label, codes in run_script(engine, path.parent / "data" / "oracle.sql").items()]

        found = run_script(engine, path)
        wanted = {key[len(td_id) + 1:]: value["errors"]
                  for key, value in expected.items() if key.startswith(td_id + " ")}
        for label in {**wanted, **found}:
            got, want = found.get(label, []), wanted.get(label, [])
            if got != want:
                problems.append(f"{label} : obtenu {', '.join(got) or 'aucune erreur'}"
                                f" ; attendu {', '.join(want) or 'aucune erreur'}")

        failures += len(problems)
        print(f"{'✗' if problems else '✓'} {td_id}")
        for problem in problems:
            print(f"    {problem}")

    if not checked:
        print("Aucun corrigé à vérifier.")
        return 1
    print(f"{checked} corrigés exécutés tels quels, {failures} écart(s).")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
