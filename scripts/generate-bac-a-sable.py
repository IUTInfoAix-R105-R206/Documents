#!/usr/bin/env python3
"""Génère un bac à sable : une page d'essai libre, sans question ni correction.

La page (templates/bac-a-sable/) s'appuie sur les modules de templates/web-td/ qu'elle
importe, copiés à côté d'elle : ceux qu'atteignent ses points d'entrée (ENTRIES) par leurs
imports statiques, ni plus ni moins ; un module propre aux TD n'y part pas. Les imports sont
lus par l'analyseur de V8 (scripts/module-imports.mjs) : il faut Node. Émet dans --output : la page, js/, css/, vendor/, data/oracle.sql,
sandbox.json, .nojekyll et le workflow de déploiement Pages.

Usage :
    generate-bac-a-sable.py --mode sql --id r2.06-bac-a-sable \\
        --label "R2.06 - Bac à sable" --title SQL \\
        --data docs/shared/data/cm5-conventions/oracle.sql --output output/web/bac-a-sable-r206
"""
import argparse
import json
import os
import posixpath
import shutil
import subprocess
from pathlib import Path

TEMPLATES = Path(__file__).resolve().parent.parent / "templates"
# Points d'entrée du bac à sable : la page, le Worker et le module qu'il charge par son nom.
ENTRIES = ("sandbox.js", "worker.js", "serve.js")
# Après ces mots, « / » ouvre une expression régulière et non une division.
IMPORTS = Path(__file__).resolve().parent / "module-imports.mjs"
MODULES = (".js", ".mjs")  # extensions lues comme modules ES ; un autre import arrête la génération


def static_imports(files):
    """Imports statiques de chaque module (chemin → spécificateurs), lus par l'analyseur de
    V8 (scripts/module-imports.mjs) : ni commentaire ni chaîne ne trompe la lecture. Les
    imports dynamiques n'y figurent pas. Un module illisible arrête la génération."""
    cmd = [os.environ.get("NODE", "node"), "--experimental-vm-modules", "--no-warnings", str(IMPORTS),
           *map(str, files)]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode:
        raise SystemExit(proc.stderr.strip() or f"✗ {IMPORTS.name} en échec")
    return {Path(k): v for k, v in json.loads(proc.stdout).items()}


def needed_modules(page_js, common_js):
    """Modules de common_js atteints, par leurs imports statiques, depuis ENTRIES (page_js
    d'abord) : chemins relatifs à js/, résolus depuis le module qui importe. Un import
    dynamique n'est pas suivi : le module qu'il charge se déclare dans ENTRIES (serve.js).

    Un module importé introuvable, ou hors de js/, arrête la génération."""
    files = sorted(p for d in (page_js, common_js) for p in d.rglob("*") if p.suffix in MODULES and p.is_file())
    imports = static_imports(files)
    seen, todo = set(), [(name, "points d'entrée") for name in ENTRIES]
    while todo:
        name, importer = todo.pop()
        if name in seen:
            continue
        path = page_js / name if (page_js / name).exists() else common_js / name
        if name.startswith("../") or not path.is_file():
            raise SystemExit(f"✗ {importer} importe {name}, introuvable dans {page_js} et {common_js}")
        if path.suffix not in MODULES:
            raise SystemExit(f"✗ {importer} importe {name} : seuls les modules {', '.join(MODULES)} sont pris en charge")
        seen.add(name)
        base = posixpath.dirname(name)
        todo += [(posixpath.normpath(posixpath.join(base, dep)), name)
                 for dep in imports[path] if dep.startswith(("./", "../"))]
    return {name for name in seen if not (page_js / name).exists()}


DATA_FILE = "data/oracle.sql"


def main():
    ap = argparse.ArgumentParser(description="Génère un bac à sable (essais libres).")
    ap.add_argument("--mode", required=True, choices=("sql", "algebra"))
    ap.add_argument("--id", required=True, help="Identifiant (stockage local, nom du fichier enregistré)")
    ap.add_argument("--label", required=True, help="Ex. « R2.06 - Bac à sable »")
    ap.add_argument("--title", required=True, help="Ex. « SQL »")
    ap.add_argument("--data", required=True, type=Path, help="Script Oracle de création de la base")
    ap.add_argument("--output", required=True, type=Path, help="Répertoire du site (écrasé)")
    ap.add_argument("--template-dir", type=Path, default=TEMPLATES, help="Dossier des modèles (templates/)")
    args = ap.parse_args()

    out = args.output
    if out.exists():
        shutil.rmtree(out)
    templates = args.template_dir
    common = templates / "web-td"
    (out / "js").mkdir(parents=True)
    for name in sorted(needed_modules(templates / "bac-a-sable" / "js", common / "js")):
        (out / "js" / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(common / "js" / name, out / "js" / name)
    for name in ("css", "polices", "vendor", ".github"):
        shutil.copytree(common / name, out / name)
    shutil.copytree(templates / "bac-a-sable", out, dirs_exist_ok=True)
    (out / "data").mkdir()
    shutil.copyfile(args.data, out / DATA_FILE)
    config = {"id": args.id, "label": args.label, "title": args.title, "mode": args.mode, "dataFile": DATA_FILE}
    (out / "sandbox.json").write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (out / ".nojekyll").touch()
    print(f"✓ OK - bac à sable prêt dans {out}")


if __name__ == "__main__":
    main()
