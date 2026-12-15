#!/usr/bin/env python3
"""Tests du générateur des bacs à sable (scripts/generate-bac-a-sable.py).

Les modules livrés sont ceux qu'importent les points d'entrée du bac à sable, ni plus ni
moins : un module propre aux TD n'y part pas, un module partagé n'y manque jamais.

Usage : python3 scripts/test-generate-bac-a-sable.py
"""

import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SCRIPT = os.path.join(HERE, "generate-bac-a-sable.py")
DATA = os.path.join(ROOT, "docs", "shared", "data", "cm2-etudiants", "oracle.sql")

failures = 0
count = 0


def check(name, ok, detail=""):
    global failures, count
    count += 1
    if not ok:
        failures += 1
        print(f"✗ {name}" + (f" : {detail}" if detail else ""), file=sys.stderr)


def generate(templates, out):
    subprocess.run([sys.executable, SCRIPT, "--mode", "algebra", "--id", "t", "--label", "R1.05 - Bac à sable",
                    "--title", "Algèbre", "--data", DATA, "--output", out, "--template-dir", templates],
                   check=True, capture_output=True)
    return set(os.listdir(os.path.join(out, "js")))


def imports(path):
    src = open(path, encoding="utf-8").read()
    return set(re.findall(r'from\s+"\./([\w.-]+)"', src)) | set(re.findall(r'import\(\s*"\./([\w.-]+)"\s*\)', src))


with tempfile.TemporaryDirectory() as tmp:
    templates = os.path.join(tmp, "templates")
    shutil.copytree(os.path.join(ROOT, "templates"), templates)
    web = os.path.join(templates, "web-td", "js")
    # Un nouveau module propre aux TD, importé par app.js seulement.
    with open(os.path.join(web, "nouveau-td.js"), "w", encoding="utf-8") as f:
        f.write("export const x = 1;\n")
    with open(os.path.join(web, "app.js"), "a", encoding="utf-8") as f:
        f.write('\nimport { x } from "./nouveau-td.js";\n')
    shipped = generate(templates, os.path.join(tmp, "out"))
    js = os.path.join(tmp, "out", "js")

    check("module propre aux TD non livré", "nouveau-td.js" not in shipped)
    for name in ("app.js", "engine.js", "engine-client.js", "serve-td.js", "session-grade.js", "sheet.js", "evaluator.js"):
        check(f"{name} (TD seulement) non livré", name not in shipped)
    for name in ("sandbox.js", "worker.js", "serve.js", "workspace.js", "remote.js", "oracle-session.js", "editor.js"):
        check(f"{name} livré", name in shipped)
    # Fermeture : chaque import d'un module livré l'est aussi, et chaque module livré est atteint.
    missing = {d for f in shipped for d in imports(os.path.join(js, f))} - shipped
    check("aucun import manquant", not missing, ", ".join(sorted(missing)))
    reached, todo = set(), ["sandbox.js", "worker.js", "serve.js"]
    while todo:
        f = todo.pop()
        if f in reached or f not in shipped:
            continue
        reached.add(f)
        todo += imports(os.path.join(js, f))
    check("aucun module livré inutile", shipped == reached, ", ".join(sorted(shipped - reached)))

print(f"{count - failures}/{count} tests réussis")
sys.exit(1 if failures else 0)
