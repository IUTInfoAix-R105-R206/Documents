"""Appel, depuis Python, du moteur JavaScript des pages web (scripts/webtd-run.mjs).

La simulation d'Oracle (contrôles stricts, traduction vers SQLite, fonctions ORA_*) et le
calcul des empreintes n'existent qu'en JavaScript : le générateur et les contrôles Oracle
exécutent donc le code livré aux étudiants, avec la même version de SQLite (sql.js).
Voir docs/adr/0001-simulation-oracle-en-javascript.md.
"""

import json
import os
import subprocess
from pathlib import Path

RUNNER = Path(__file__).resolve().with_name("webtd-run.mjs")


class RunnerError(RuntimeError):
    """Le script Node n'a pas pu s'exécuter (Node absent, erreur JavaScript…)."""


def run(schema, insert, queries=(), *, mode="sql", rowsets=(), reverse=False, rows=False,
        web_root=None, oracle=None):
    """Exécute `queries` (syntaxe Oracle, ou algèbre relationnelle si mode="algebra") sur une
    base créée depuis `schema` et `insert`, en un seul appel à Node. Renvoie
    {"results": [...], "rowsets": [...]}, plus "catalog" en algèbre : voir webtd-run.mjs.
    `oracle` : script Oracle des données (data/oracle.sql) ; comme dans la page, une requête qui
    contient du LDD est alors lue par la session simulée."""
    cmd = [os.environ.get("NODE", "node"), str(RUNNER)]
    if web_root:
        cmd += ["--web-root", str(web_root)]
    job = {"schema": schema, "insert": insert, "mode": mode, "queries": list(queries),
           "rowsets": [{"ncols": n, "rows": r} for n, r in rowsets],
           "reverse": reverse, "rows": rows, "oracle": oracle}
    try:
        proc = subprocess.run(cmd, input=json.dumps(job, ensure_ascii=False),
                              capture_output=True, text=True, encoding="utf-8")
    except OSError as e:
        raise RunnerError(f"{cmd[0]} introuvable ({e}) : Node.js ≥ 18 est nécessaire") from e
    if proc.returncode != 0:
        raise RunnerError(f"webtd-run.mjs a échoué : {proc.stderr.strip()[-2000:]}")
    return json.loads(proc.stdout)


SESSION_RUNNER = Path(__file__).resolve().with_name("session-run.mjs")


def session(op, **job):
    """Opération de la session Oracle simulée (session-run.mjs) : "expected", "play" ou
    "signatures". Renvoie le résultat JSON décodé."""
    cmd = [os.environ.get("NODE", "node"), str(SESSION_RUNNER)]
    try:
        proc = subprocess.run(cmd, input=json.dumps({"op": op, **job}, ensure_ascii=False),
                              capture_output=True, text=True, encoding="utf-8")
    except OSError as e:
        raise RunnerError(f"{cmd[0]} introuvable ({e}) : Node.js ≥ 18 est nécessaire") from e
    if proc.returncode != 0:
        raise RunnerError(f"session-run.mjs a échoué : {proc.stderr.strip()[-2000:]}")
    return json.loads(proc.stdout)
