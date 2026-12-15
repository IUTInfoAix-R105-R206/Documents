#!/usr/bin/env python3
"""Génère un bac à sable : une page d'essai libre, sans question ni correction.

La page (templates/bac-a-sable/) s'appuie sur les modules de templates/web-td/ qu'elle
importe, copiés à côté d'elle : ceux qu'atteignent ses points d'entrée (ENTRIES), ni plus
ni moins ; un module propre aux TD n'y part pas. Émet dans --output : la page, js/, css/, vendor/, data/oracle.sql,
sandbox.json, .nojekyll et le workflow de déploiement Pages.

Usage :
    generate-bac-a-sable.py --mode sql --id r2.06-bac-a-sable \\
        --label "R2.06 - Bac à sable" --title SQL \\
        --data docs/shared/data/cm5-conventions/oracle.sql --output output/web/bac-a-sable-r206
"""
import argparse
import json
import re
import shutil
from pathlib import Path

TEMPLATES = Path(__file__).resolve().parent.parent / "templates"
# Points d'entrée du bac à sable : la page, le Worker et le module qu'il charge par son nom.
ENTRIES = ("sandbox.js", "worker.js", "serve.js")
IMPORT = re.compile(r'(?:from\s+|import\(\s*)"\./([\w.-]+)"')


def needed_modules(page_js, common_js):
    """Modules de common_js atteints, par leurs import, depuis ENTRIES (page_js d'abord)."""
    seen, todo = set(), list(ENTRIES)
    while todo:
        name = todo.pop()
        path = page_js / name if (page_js / name).exists() else common_js / name
        if name in seen or not path.exists():
            continue
        seen.add(name)
        todo += IMPORT.findall(path.read_text(encoding="utf-8"))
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
