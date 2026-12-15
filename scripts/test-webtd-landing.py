#!/usr/bin/env python3
"""Tests des pages « PDF seul » et d'accueil (scripts/generate-web-td-landing.py).

La charte n'existe qu'à un endroit, templates/web-td/css/style.css : la page doit
lier sa copie et ne contenir aucun style à elle (ni <style>, ni police, ni couleur).

Usage : python3 scripts/test-webtd-landing.py
"""

import filecmp
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SCRIPT = os.path.join(HERE, "generate-web-td-landing.py")
TEMPLATE = os.path.join(ROOT, "templates", "web-td")

failures = 0
count = 0


def check(name, ok, detail=""):
    global failures, count
    count += 1
    if not ok:
        failures += 1
        print(f"✗ {name}" + (f" : {detail}" if detail else ""), file=sys.stderr)


def generate(out, *args):
    subprocess.run([sys.executable, SCRIPT, "--output", out, "--td-label", "R1.05 - TD3",
                    "--title", "Titre", *args], check=True, capture_output=True)
    with open(os.path.join(out, "index.html"), encoding="utf-8") as f:
        return f.read()


with tempfile.TemporaryDirectory() as tmp:
    pdf = os.path.join(tmp, "s.pdf")
    with open(pdf, "wb") as f:
        f.write(b"%PDF-1.4\n")
    pages = {
        "PDF seul": (os.path.join(tmp, "pdf"), ["--pdf", pdf]),
        "accueil": (os.path.join(tmp, "accueil"), ["--link", "a/", "Exercice 1", "Desc."]),
    }
    for kind, (out, args) in pages.items():
        page = generate(out, *args)
        check(f"{kind} : lie css/style.css",
              re.search(r'<link rel="stylesheet" href="css/style\.css">', page) is not None)
        css = os.path.join(out, "css", "style.css")
        check(f"{kind} : css/style.css copié du modèle",
              os.path.isfile(css) and filecmp.cmp(css, os.path.join(TEMPLATE, "css", "style.css"), shallow=False))
        check(f"{kind} : polices/ copié", os.path.isdir(os.path.join(out, "polices")))
        check(f"{kind} : aucun <style> ni style en ligne",
              "<style" not in page and "style=" not in page)
        check(f"{kind} : aucune police ni couleur dans la page",
              "@font-face" not in page and re.search(r"#[0-9a-fA-F]{3,8}\b", page) is None)
        check(f"{kind} : barre du module", '<span class="bar-module">R1.05</span><span>TD3</span>' in page)
    check("PDF seul : bouton du sujet", 'class="pdf-open"' in generate(os.path.join(tmp, "pdf2"), "--pdf", pdf))

print(f"{count - failures}/{count} tests réussis")
sys.exit(1 if failures else 0)
