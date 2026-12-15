#!/usr/bin/env python3
"""Génère une page web minimale pour un TD, à la charte R5.10 des pages interactives.

Deux usages :
- TD sans contenu interactif (R1.05 TD3/TD4/TD5 : dépendances fonctionnelles,
  modèle E/A) : un lien vers le PDF du sujet (--pdf), copié dans le site pour
  rester accessible quand le dépôt Documents deviendra privé ;
- page d'accueil d'un TD en plusieurs exercices (R1.05 TD2) : une carte par
  exercice (--link CHEMIN TITRE DESCRIPTION, répété), chacun publié dans son
  sous-dossier.

Émet dans --output : index.html, css/style.css et polices/ (copiés de templates/web-td :
la charte et la mise en page de ces pages n'existent que là), sujet.pdf (avec --pdf),
.nojekyll et le workflow de déploiement Pages (copié depuis --deploy-workflow).

Usage :
    generate-web-td-landing.py --output DIR --td-label "R1.05 - TD3" \\
        --title "Dépendances fonctionnelles et normalisation" \\
        --pdf output/r1.05/td3/td3.pdf --deploy-workflow templates/web-td/.github/workflows/deploy-pages.yml
    generate-web-td-landing.py --output DIR --td-label "R1.05 - TD2" --title "…" --intro "…" \\
        --link airbase/ "Exercice 1 - Base Airbase" "Pilotes, avions…" --link immobilier/ …
"""
import argparse
import html
import os
import shutil
import sys

PAGE = """<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title_attr}</title>
  <link rel="stylesheet" href="css/style.css">
</head>
<body class="landing">
  <header class="bar"><h1>{bar_title}</h1></header>
  <main>
    <div class="card">
      <h2>{title}</h2>
      <p class="intro">{intro}</p>{pdf_link}
    </div>{cards}
    <footer>Contenu sous licence CC BY-NC-SA - IUT d'Aix-Marseille.</footer>
  </main>
</body>
</html>
"""


def cards_html(links):
    """Une carte par exercice : lien vers son sous-dossier, titre et description."""
    if not links:
        return ""
    cards = "".join(
        f'\n      <a class="card" href="{html.escape(href, quote=True)}">'
        f"\n        <h3>{html.escape(title)}</h3>\n        <p>{html.escape(desc)}</p>\n      </a>"
        for href, title, desc in links)
    return f'\n    <div class="cards">{cards}\n    </div>'


def main():
    ap = argparse.ArgumentParser(description="Génère une page web minimale (lien PDF seul) pour un TD.")
    ap.add_argument("--output", required=True, help="Répertoire du site (écrasé)")
    ap.add_argument("--td-label", required=True, help="Ex. « R1.05 - TD3 »")
    ap.add_argument("--title", required=True, help="Titre du TD (sans le label)")
    ap.add_argument("--pdf", help="Chemin du PDF du sujet à copier")
    ap.add_argument("--link", nargs=3, action="append", default=[], metavar=("CHEMIN", "TITRE", "DESCRIPTION"),
                    help="Carte vers un exercice publié dans un sous-dossier (répétable)")
    ap.add_argument("--pdf-name", default="sujet.pdf")
    ap.add_argument("--intro", default="Ce TD se fait sur feuille. Le sujet est disponible en PDF :")
    ap.add_argument("--deploy-workflow", default=None,
                    help="Chemin du workflow deploy-pages.yml à copier (pour le déploiement Pages)")
    ap.add_argument("--template-dir", default=os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                                           "..", "templates", "web-td"),
                    help="Modèle des pages web (css/style.css et polices/ y sont copiés)")
    args = ap.parse_args()

    if not args.pdf and not args.link:
        ap.error("--pdf ou --link est requis")
    if args.pdf and not os.path.isfile(args.pdf):
        print(f"✗ ERREUR : PDF introuvable ({args.pdf})", file=sys.stderr)
        sys.exit(1)

    if os.path.exists(args.output):
        shutil.rmtree(args.output)
    os.makedirs(args.output)

    heading = f"{args.td_label} - {args.title}"
    # Barre du module, comme les pages interactives : « R1.05 - TD3 » → badge R1.05, puis TD3.
    module, _, name = args.td_label.partition(" - ")
    bar_title = f'<span class="bar-module">{html.escape(module)}</span>'
    if name:
        bar_title += f"<span>{html.escape(name)}</span>"
    page = PAGE.format(
        title_attr=html.escape(heading, quote=True),
        bar_title=bar_title,
        title=html.escape(args.title),
        intro=html.escape(args.intro),
        pdf_link=(f'\n      <a class="pdf-open" href="{html.escape(args.pdf_name, quote=True)}" target="_blank" '
                  'rel="noopener">Ouvrir le sujet (PDF)</a>') if args.pdf else "",
        cards=cards_html(args.link),
    )
    with open(os.path.join(args.output, "index.html"), "w", encoding="utf-8") as f:
        f.write(page)

    if args.pdf:
        shutil.copyfile(args.pdf, os.path.join(args.output, args.pdf_name))
    # Charte R5.10 (feuille commune aux pages des TD) et ses polices, servies avec la page.
    os.makedirs(os.path.join(args.output, "css"))
    shutil.copyfile(os.path.join(args.template_dir, "css", "style.css"), os.path.join(args.output, "css", "style.css"))
    shutil.copytree(os.path.join(args.template_dir, "polices"), os.path.join(args.output, "polices"))

    # GitHub Pages : désactiver Jekyll + workflow de déploiement (avec réessai).
    open(os.path.join(args.output, ".nojekyll"), "w").close()
    if args.deploy_workflow and os.path.isfile(args.deploy_workflow):
        wf_dir = os.path.join(args.output, ".github", "workflows")
        os.makedirs(wf_dir, exist_ok=True)
        shutil.copyfile(args.deploy_workflow, os.path.join(wf_dir, "deploy-pages.yml"))

    what = f"sujet : {args.pdf_name}" if args.pdf else f"{len(args.link)} exercice(s)"
    print(f"✓ OK - page minimale générée dans {args.output} ({what})")


if __name__ == "__main__":
    main()
