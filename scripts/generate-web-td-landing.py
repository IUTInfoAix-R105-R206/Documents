#!/usr/bin/env python3
"""Génère une page web minimale pour un TD, à la charte R5.10 des pages interactives.

Deux usages :
- TD sans contenu interactif (R1.05 TD3/TD4/TD5 : dépendances fonctionnelles,
  modèle E/A) : un lien vers le PDF du sujet (--pdf), copié dans le site pour
  rester accessible quand le dépôt Documents deviendra privé ;
- page d'accueil d'un TD en plusieurs exercices (R1.05 TD2) : une carte par
  exercice (--link CHEMIN TITRE DESCRIPTION, répété), chacun publié dans son
  sous-dossier.

Émet dans --output : index.html (autonome), polices/, sujet.pdf (avec --pdf),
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
  <style>
    @font-face {{ font-family:"Space Grotesk"; src:url("polices/space-grotesk.woff2") format("woff2"); font-weight:500 700; font-display:swap; }}
    @font-face {{ font-family:"Figtree"; src:url("polices/figtree.woff2") format("woff2"); font-weight:400 700; font-display:swap; }}
    :root {{ color-scheme:light dark; --titre:"Space Grotesk","Helvetica Neue",Arial,sans-serif; --sans:"Figtree",-apple-system,"Segoe UI",Roboto,sans-serif;
      --bg:#f6f7f9; --card:#fff; --ink:#1d1d1b; --text:#3d3d3a; --muted:#62625d; --border:#e2e4e8; --accent:#1f63de; --accent-dark:#174ead; --accent-ink:#fff; }}
    @media (prefers-color-scheme: dark){{ :root{{ --bg:#131416; --card:#1c1e21; --ink:#ededea; --text:#d6d7d3; --muted:#a5a7a3; --border:#33363b; --accent:#7aa5f5; --accent-dark:#a3c1f9; --accent-ink:#0b0e13; }} }}
    * {{ box-sizing:border-box; }}
    body {{ margin:0; font-family:var(--sans); background:var(--bg); color:var(--text); line-height:1.55; -webkit-font-smoothing:antialiased; }}
    .bar {{ display:flex; align-items:center; min-height:3.75rem; padding:.5rem 1.5rem; background:var(--card); border-bottom:1px solid var(--border); }}
    .bar h1 {{ display:flex; flex-wrap:wrap; align-items:center; gap:.3rem .6rem; margin:0; color:var(--ink); font-family:var(--titre); font-size:1.05rem; font-weight:700; letter-spacing:-.01em; }}
    .bar-module {{ background:var(--accent); color:var(--accent-ink); font-size:.8rem; line-height:1; padding:.3rem .45rem; letter-spacing:.02em; }}
    .bar-label {{ color:var(--muted); font-family:var(--sans); font-size:1rem; font-weight:400; letter-spacing:0; }}
    main {{ max-width:44rem; margin:0 auto; padding:2.5rem 1.5rem 4rem; }}
    .cards {{ display:grid; gap:1rem; margin-top:1.5rem; }}
    a.card {{ display:block; text-decoration:none; color:inherit; background:var(--card); border:1px solid var(--border); border-radius:8px; padding:1.2rem 1.4rem; }}
    a.card:hover {{ border-color:var(--accent); }}
    a.card:focus-visible {{ outline:3px solid var(--accent); outline-offset:2px; }}
    a.card h3 {{ margin:0 0 .3rem; color:var(--accent); font-family:var(--titre); font-size:1.15rem; font-weight:600; letter-spacing:-.01em; }}
    a.card h3::after {{ content:" →"; }}
    a.card p {{ margin:0; color:var(--muted); font-size:.95rem; }}
    .card {{ background:var(--card); border:1px solid var(--border); border-radius:8px; padding:1.6rem; }}
    h2 {{ margin:0 0 .4rem; color:var(--ink); font-family:var(--titre); font-size:1.65rem; font-weight:600; letter-spacing:-.02em; line-height:1.2; }}
    p.intro {{ margin:.4rem 0 1.4rem; font-size:1.05rem; }}
    p.intro:last-child {{ margin-bottom:0; }}
    a.pdf {{ display:inline-flex; align-items:center; gap:.5rem; text-decoration:none; background:var(--accent); color:var(--accent-ink);
      font-weight:600; font-size:1rem; border-radius:6px; padding:.65rem 1.15rem; }}
    a.pdf:hover {{ background:var(--accent-dark); }}
    a.pdf::before {{ content:""; width:1.15em; height:1.15em; flex:none; background:currentColor;
      -webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z'/%3E%3Cpath d='M14 2v6h6M8 13h8M8 17h5'/%3E%3C/svg%3E") center / contain no-repeat; mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z'/%3E%3Cpath d='M14 2v6h6M8 13h8M8 17h5'/%3E%3C/svg%3E") center / contain no-repeat; }}
    a.pdf:focus-visible {{ outline:3px solid var(--accent); outline-offset:2px; }}
    footer {{ margin-top:2rem; color:var(--muted); font-size:.82rem; }}
  </style>
</head>
<body>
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
    ap.add_argument("--fonts-dir", default=os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                                        "..", "templates", "web-td", "polices"),
                    help="Dossier des polices de la charte (copié dans polices/)")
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
        pdf_link=(f'\n      <a class="pdf" href="{html.escape(args.pdf_name, quote=True)}" target="_blank" '
                  'rel="noopener">Ouvrir le sujet (PDF)</a>') if args.pdf else "",
        cards=cards_html(args.link),
    )
    with open(os.path.join(args.output, "index.html"), "w", encoding="utf-8") as f:
        f.write(page)

    if args.pdf:
        shutil.copyfile(args.pdf, os.path.join(args.output, args.pdf_name))
    # Polices de la charte R5.10, servies avec la page (aucune dépendance à un autre site).
    shutil.copytree(args.fonts_dir, os.path.join(args.output, "polices"))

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
