#!/usr/bin/env python3
"""Dit si une PR touche les fichiers qu'un workflow surveille.

Un contrôle obligatoire doit se terminer sur toute PR : filtré par « paths », il ne se lancerait
pas sur une PR hors filtre, et la règle de protection de main l'attendrait sans fin. Les workflows
se lancent donc sur chaque PR, et leur tâche « changes » lit ici si le travail est utile. La liste
surveillée reste à un seul endroit : on.push.paths du workflow.

Usage (dans GitHub Actions, dépôt cloné avec fetch-depth: 2) :
    python3 scripts/ci_paths.py .github/workflows/web-td.yml >> "$GITHUB_OUTPUT"
Écrit needed=true ou needed=false. Hors d'une PR, ou dans le doute : needed=true.
"""
import os
import re
import subprocess
import sys


def push_paths(text):
    """Motifs de on.push.paths, lus sans dépendance (PyYAML n'est pas installé partout)."""
    block = re.search(r"^  push:\n((?:    .*\n|\s*\n)*)", text, re.M)
    paths = block and re.search(r"^    paths:\n((?:      .*\n|\s*\n)*)", block.group(1), re.M)
    entries = re.findall(r"^      - (.*?)\s*$", paths.group(1), re.M) if paths else []
    for entry in entries:
        if not re.fullmatch(r"'[^'!?\[\]+]+'", entry):
            raise ValueError(f"motif non lu : {entry} (attendu : 'chemin', avec * ou ** seulement)")
    return [entry[1:-1] for entry in entries]


def to_regex(pattern):
    """Motif de GitHub : ** traverse les dossiers (**/ peut être vide), * reste dans un dossier."""
    out = ""
    for part in re.split(r"(\*\*/|\*\*|\*)", pattern):
        out += {"**/": "(?:.*/)?", "**": ".*", "*": "[^/]*"}.get(part) or re.escape(part)
    return re.compile(out + r"\Z")


def needed(patterns, files):
    regexes = [to_regex(p) for p in patterns]
    return not patterns or not files or any(r.match(f) for r in regexes for f in files)


def changed_files():
    """Fichiers de la PR : HEAD est la fusion d'essai de GitHub, son premier parent la cible."""
    out = subprocess.run(["git", "-c", "core.quotePath=false", "diff", "--name-only", "--no-renames", "HEAD^1", "HEAD"],
                         check=True, capture_output=True, text=True).stdout
    return out.splitlines()


def main():
    with open(sys.argv[1], encoding="utf-8") as f:
        patterns = push_paths(f.read())
    answer = True
    if os.environ.get("GITHUB_EVENT_NAME") == "pull_request":
        files = changed_files()
        answer = needed(patterns, files)
        print(f"{len(files)} fichier(s) modifié(s), {len(patterns)} motif(s) : "
              f"{'travail utile' if answer else 'rien à vérifier ici'}", file=sys.stderr)
    print(f"needed={'true' if answer else 'false'}")


if __name__ == "__main__":
    main()
