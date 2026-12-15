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
    q = r'["\']\./([\w.-]+)["\']'
    return set(re.findall(r'(?:\bfrom|\bimport)\s*' + q, src)) | set(re.findall(r'\bimport\s*\(\s*' + q + r'\s*\)', src))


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

def module(web, name, text="export const x = 1;\n"):
    with open(os.path.join(web, name), "w", encoding="utf-8") as f:
        f.write(text)


# Toutes les formes d'import d'un module ES, et aucune de celles qui n'en sont pas.
FORMES = """
import { a } from './apostrophes.js';
import "./effets.js";
import {
  b,
} from "./sur-plusieurs-lignes.js";
export { c } from "./reexporte.js";
const charger = () => import ("./dynamique.js");
const parNom = (nom) => import("./" + nom);
const url = "https://exemple.org/"; import { d } from "./apres-url.js";
const motif = /["']/; import { e } from "./apres-regex.js";
// import { f } from "./commente.js";
/* import "./bloc.js";
   import "./bloc-suite.js"; */
const texte = "// pas un commentaire"; import { g } from "./apres-chaine.js";
if (true) /["]/.test("x"); import { h } from "./apres-if.js";
if (true) {} /["]/.test("x"); import "./apres-bloc.js";
const loader = { import: () => 0 }; loader.import("./sans-rapport.js");
import { i } from "./sous/entree.js";
import "./statique.mjs";
"""

with tempfile.TemporaryDirectory() as tmp:
    templates = os.path.join(tmp, "templates")
    shutil.copytree(os.path.join(ROOT, "templates"), templates)
    web = os.path.join(templates, "web-td", "js")
    importes = ("apostrophes.js", "effets.js", "sur-plusieurs-lignes.js", "reexporte.js",
                "apres-url.js", "apres-regex.js", "apres-chaine.js", "apres-if.js", "apres-bloc.js", "statique.mjs")
    commentes = ("commente.js", "bloc.js", "bloc-suite.js")
    # Un import dynamique n'est pas suivi : un module chargé ainsi se déclare dans ENTRIES.
    module(web, "dynamique.js")
    for name in importes + commentes:
        module(web, name)
    # Un module dans un sous-dossier, qui importe son voisin (chemin relatif à lui).
    os.mkdir(os.path.join(web, "archive.js"))  # un dossier au nom de module : ignoré
    os.mkdir(os.path.join(web, "sous"))
    module(web, os.path.join("sous", "entree.js"), 'import { v } from "./voisin.js";\nexport const i = v;\n')
    module(web, os.path.join("sous", "voisin.js"), "export const v = 1;\n")
    with open(os.path.join(templates, "bac-a-sable", "js", "sandbox.js"), "a", encoding="utf-8") as f:
        f.write(FORMES)
    shipped = generate(templates, os.path.join(tmp, "out"))
    for name in importes:
        check(f"{name} (importé) livré", name in shipped)
    for name in commentes:
        check(f"{name} (import en commentaire) non livré", name not in shipped)
    check("méthode import d'un objet : ignorée", "sans-rapport.js" not in shipped)
    check("import dynamique non suivi", "dynamique.js" not in shipped)
    for name in ("sous/entree.js", "sous/voisin.js"):
        check(f"{name} livré à sa place", os.path.isfile(os.path.join(tmp, "out", "js", name)))

    # Une dépendance locale introuvable fait échouer la génération, en la nommant.
    module(os.path.join(templates, "bac-a-sable", "js"), "serve.js",
           open(os.path.join(ROOT, "templates", "bac-a-sable", "js", "serve.js"), encoding="utf-8").read()
           + 'import "./absent.js";\n')
    run = subprocess.run([sys.executable, SCRIPT, "--mode", "sql", "--id", "t", "--label", "x", "--title", "SQL",
                          "--data", DATA, "--output", os.path.join(tmp, "out2"), "--template-dir", templates],
                         capture_output=True, text=True)
    check("dépendance absente : la génération échoue", run.returncode != 0)
    check("dépendance absente : nommée dans l'erreur", "absent.js" in run.stderr and "serve.js" in run.stderr,
          run.stderr.strip()[-300:])

    # Un fichier importé qui n'est pas un module JavaScript (.js, .mjs) : échec explicite.
    module(web, "donnees.txt", "x")
    module(os.path.join(templates, "bac-a-sable", "js"), "serve.js", 'import "./donnees.txt";\n')
    run = subprocess.run([sys.executable, SCRIPT, "--mode", "sql", "--id", "t", "--label", "x", "--title", "SQL",
                          "--data", DATA, "--output", os.path.join(tmp, "out4"), "--template-dir", templates],
                         capture_output=True, text=True)
    check("import hors .js/.mjs : la génération échoue", run.returncode != 0)
    check("import hors .js/.mjs : nommé, sans trace Python", "donnees.txt" in run.stderr and "Traceback" not in run.stderr,
          run.stderr.strip()[-300:])

    # Un module illisible (erreur de syntaxe) fait échouer la génération, en le nommant.
    module(os.path.join(templates, "bac-a-sable", "js"), "serve.js", "import { from './x.js';\n")
    run = subprocess.run([sys.executable, SCRIPT, "--mode", "sql", "--id", "t", "--label", "x", "--title", "SQL",
                          "--data", DATA, "--output", os.path.join(tmp, "out3"), "--template-dir", templates],
                         capture_output=True, text=True)
    check("erreur de syntaxe : la génération échoue", run.returncode != 0)
    check("erreur de syntaxe : module nommé", "serve.js" in run.stderr, run.stderr.strip()[-300:])

print(f"{count - failures}/{count} tests réussis")
sys.exit(1 if failures else 0)
