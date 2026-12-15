#!/usr/bin/env python3
"""Génère un bac à sable : une page d'essai libre, sans question ni correction.

La page (templates/bac-a-sable/) s'appuie sur les modules de templates/web-td/, copiés à
côté d'elle. Émet dans --output : la page, js/, css/, vendor/, data/oracle.sql,
sandbox.json, .nojekyll et le workflow de déploiement Pages.

Usage :
    generate-bac-a-sable.py --mode sql --id r2.06-bac-a-sable \\
        --label "R2.06 - Bac à sable" --title SQL \\
        --data docs/shared/data/cm5-conventions/oracle.sql --output output/web/bac-a-sable-r206
"""
import argparse
import json
import shutil
from pathlib import Path

TEMPLATES = Path(__file__).resolve().parent.parent / "templates"
# Modules propres aux TD (questions, notation) : inutiles ici.
TD_ONLY = ("app.js", "engine.js", "engine-client.js", "serve-td.js", "session-grade.js", "sheet.js", "evaluator.js", "feedback.js")
DATA_FILE = "data/oracle.sql"


def main():
    ap = argparse.ArgumentParser(description="Génère un bac à sable (essais libres).")
    ap.add_argument("--mode", required=True, choices=("sql", "algebra"))
    ap.add_argument("--id", required=True, help="Identifiant (stockage local, nom du fichier enregistré)")
    ap.add_argument("--label", required=True, help="Ex. « R2.06 - Bac à sable »")
    ap.add_argument("--title", required=True, help="Ex. « SQL »")
    ap.add_argument("--data", required=True, type=Path, help="Script Oracle de création de la base")
    ap.add_argument("--output", required=True, type=Path, help="Répertoire du site (écrasé)")
    args = ap.parse_args()

    out = args.output
    if out.exists():
        shutil.rmtree(out)
    common = TEMPLATES / "web-td"
    shutil.copytree(common / "js", out / "js", ignore=shutil.ignore_patterns(*TD_ONLY))
    for name in ("css", "polices", "vendor", ".github"):
        shutil.copytree(common / name, out / name)
    shutil.copytree(TEMPLATES / "bac-a-sable", out, dirs_exist_ok=True)
    (out / "data").mkdir()
    shutil.copyfile(args.data, out / DATA_FILE)
    config = {"id": args.id, "label": args.label, "title": args.title, "mode": args.mode, "dataFile": DATA_FILE}
    (out / "sandbox.json").write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (out / ".nojekyll").touch()
    print(f"✓ OK - bac à sable prêt dans {out}")


if __name__ == "__main__":
    main()
