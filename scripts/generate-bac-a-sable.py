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
import posixpath
import shutil
from pathlib import Path

TEMPLATES = Path(__file__).resolve().parent.parent / "templates"
# Points d'entrée du bac à sable : la page, le Worker et le module qu'il charge par son nom.
ENTRIES = ("sandbox.js", "worker.js", "serve.js")
# Après ces mots, « / » ouvre une expression régulière et non une division.
# Après la parenthèse fermante de ces mots aussi : if (x) /re/.test(y).
CONTROL = {"if", "while", "for", "with"}
REGEX_AFTER = {"return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw",
               "instanceof", "yield", "await"}


def js_tokens(src):
    """Jetons utiles d'un module ES : (genre, texte), sans les commentaires.

    genre vaut "nom", "chaîne" (texte sans ses guillemets) ou "ponct" ; les nombres comptent
    comme des noms, gabarits et expressions régulières sont sautés.
    """
    tokens, i, n = [], 0, len(src)
    parens, control_close = [], False  # parens : vrai pour la parenthèse d'un if, while, for, with
    while i < n:
        regex_ok = (not tokens or control_close or (tokens[-1][0] == "ponct" and tokens[-1][1] not in ")]}")
                    or (tokens[-1][0] == "nom" and tokens[-1][1] in REGEX_AFTER))
        before = len(tokens)
        c = src[i]
        if c.isspace():
            i += 1
        elif src.startswith("//", i):
            end = src.find("\n", i)
            i = n if end < 0 else end
        elif src.startswith("/*", i):
            end = src.find("*/", i + 2)
            i = n if end < 0 else end + 2
        elif c in "'\"":
            j = i + 1
            while j < n and src[j] != c and src[j] != "\n":
                j += 2 if src[j] == "\\" else 1
            tokens.append(("chaîne", src[i + 1:j]))
            i = j + 1
        elif c == "`":
            j = i + 1
            while j < n and src[j] != "`":
                j += 2 if src[j] == "\\" else 1
            i = j + 1
        elif c == "/" and regex_ok:
            j, in_class = i + 1, False
            while j < n and src[j] != "\n" and (in_class or src[j] != "/"):
                if src[j] == "\\":
                    j += 1
                elif src[j] in "[]":
                    in_class = src[j] == "["
                j += 1
            i = j + 1
            while i < n and (src[i].isalnum() or src[i] == "_"):
                i += 1
        elif c.isalnum() or c in "_$":
            j = i
            while j < n and (src[j].isalnum() or src[j] in "_$"):
                j += 1
            tokens.append(("nom", src[i:j]))
            i = j
        else:
            if c == "(":
                parens.append(bool(tokens) and tokens[-1][0] == "nom" and tokens[-1][1] in CONTROL)
            tokens.append(("ponct", c))
            i += 1
        if len(tokens) > before:
            control_close = tokens[-1] == ("ponct", ")") and bool(parens) and parens.pop()
    return tokens


def local_imports(src):
    """Chemins relatifs (« ./x.js », « ../x.js ») qu'importe src : import … from, export … from,
    import "…", import(…) ; ni un import en commentaire, ni une méthode (objet.import(…))."""
    found, tokens = [], js_tokens(src)
    for k, (kind, text) in enumerate(tokens):
        if kind != "nom" or text not in ("import", "from") or (k and tokens[k - 1] == ("ponct", ".")):
            continue
        rest = tokens[k + 1:k + 4]
        if text == "import" and rest[:1] == [("ponct", "(")]:
            # import(…) ne compte que si son argument est une chaîne seule : import("./" + nom)
            # est un chargement par nom (worker.js → serve.js, point d'entrée déclaré).
            rest = rest[1:] if rest[2:3] == [("ponct", ")")] else []
        if rest and rest[0][0] == "chaîne" and rest[0][1].startswith(("./", "../")):
            found.append(rest[0][1])
    return found


def needed_modules(page_js, common_js):
    """Modules de common_js atteints, par leurs import, depuis ENTRIES (page_js d'abord) :
    chemins relatifs à js/, résolus depuis le module qui importe.

    Un module importé qui n'est dans aucun des deux dossiers, ou hors de js/, arrête la génération."""
    seen, todo = set(), [(name, "points d'entrée") for name in ENTRIES]
    while todo:
        name, importer = todo.pop()
        if name in seen:
            continue
        path = page_js / name if (page_js / name).exists() else common_js / name
        if name.startswith("../") or not path.is_file():
            raise SystemExit(f"✗ {importer} importe {name}, introuvable dans {page_js} et {common_js}")
        seen.add(name)
        base = posixpath.dirname(name)
        todo += [(posixpath.normpath(posixpath.join(base, dep)), name)
                 for dep in local_imports(path.read_text(encoding="utf-8"))]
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
