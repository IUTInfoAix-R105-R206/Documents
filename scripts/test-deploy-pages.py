#!/usr/bin/env python3
"""test-deploy-pages.py - scripts/deploy-pages.sh : dépôt de fichiers sur la branche gh-pages.

Sur des dépôts Git locaux : contenu déposé, fichiers gardés, et deux dépôts simultanés (le second est
refusé par Git, puis rejoué sur la nouvelle version de la branche).
  python3 scripts/test-deploy-pages.py
"""
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent / "deploy-pages.sh"
ENV = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_SYSTEM": os.devnull, "DEPLOY_WAIT": "0"}
failed = 0


def check(label, got, want):
    global failed
    if got != want:
        failed += 1
        print(f"✗ {label}\n  obtenu : {got!r}\n  attendu : {want!r}")


def git(*args, cwd):
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *args], cwd=cwd, env=ENV, check=True,
                          capture_output=True, text=True).stdout.strip()


def write(root, files):
    for name, text in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)


def deploy(clone, *args, path=ENV["PATH"]):
    return subprocess.run(["bash", str(SCRIPT), *args], cwd=clone, env={**ENV, "PATH": path}, capture_output=True, text=True)


def published(remote):
    names = git("ls-tree", "-r", "--name-only", "gh-pages", cwd=remote).splitlines()
    return {n: git("show", f"gh-pages:{n}", cwd=remote) for n in names}


with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    remote, clone = tmp / "remote.git", tmp / "clone"
    git("init", "-q", "--bare", "-b", "main", str(remote), cwd=tmp)
    git("clone", "-q", str(remote), str(clone), cwd=tmp)
    write(clone, {"source.md": "source", ".gitignore": "*.pdf\n"})
    git("checkout", "-q", "-B", "main", cwd=clone)
    git("add", ".", cwd=clone)
    git("commit", "-qm", "source", cwd=clone)
    git("push", "-q", "origin", "main", cwd=clone)
    git("checkout", "-q", "--orphan", "gh-pages", cwd=clone)
    git("rm", "-rqf", ".", cwd=clone)
    write(clone, {".nojekyll": "", "index.html": "ancien", "reports/r.html": "rapport"})
    git("add", "-f", ".", cwd=clone)
    git("commit", "-qm", "pages", cwd=clone)
    git("push", "-q", "origin", "gh-pages", cwd=clone)
    git("checkout", "-q", "main", cwd=clone)

    # Dépôt simple : fichiers remplacés ou ajoutés (même ignorés par .gitignore), les autres gardés.
    write(clone, {"site/index.html": "nouveau", "site/pdfs/td.pdf": "pdf"})
    r = deploy(clone, "site")
    check("dépôt", r.returncode, 0)
    want = {".nojekyll": "", "index.html": "nouveau", "pdfs/td.pdf": "pdf", "reports/r.html": "rapport"}
    check("contenu", published(remote), want)
    check("message", git("log", "-1", "--format=%s", "gh-pages", cwd=remote), "deploy: " + git("rev-parse", "HEAD", cwd=clone))
    check("index du dépôt intact", git("status", "--porcelain", "--untracked-files=no", cwd=clone), "")

    # Même contenu : aucun commit.
    before = git("rev-parse", "gh-pages", cwd=remote)
    check("rien à déposer", deploy(clone, "site").returncode, 0)
    check("aucun commit", git("rev-parse", "gh-pages", cwd=remote), before)

    # Dans un sous-dossier.
    write(clone, {"rapports/s.html": "neuf"})
    check("sous-dossier", deploy(clone, "rapports", "reports").returncode, 0)
    want["reports/s.html"] = "neuf"
    check("contenu du sous-dossier", published(remote), want)

    # Un autre dépôt arrive entre la lecture de la branche et l'envoi : refusé, puis rejoué.
    other = tmp / "other"
    git("clone", "-q", "-b", "gh-pages", str(remote), str(other), cwd=tmp)
    write(other, {"autre.html": "autre"})
    git("add", ".", cwd=other)
    git("commit", "-qm", "autre dépôt", cwd=other)
    hook = clone / ".git/hooks/pre-push"
    hook.write_text(f"#!/bin/sh\n[ -e '{tmp}/fait' ] && exit 0\ntouch '{tmp}/fait'\nunset GIT_DIR GIT_INDEX_FILE\n"
                    f"git -C '{other}' push -q origin gh-pages\n")
    hook.chmod(0o755)
    write(clone, {"site/index.html": "plus récent"})
    r = deploy(clone, "site")
    check("dépôts simultanés", r.returncode, 0)
    check("un refus rejoué", r.stdout.count("nouvel essai"), 1)
    want |= {"index.html": "plus récent", "autre.html": "autre"}
    check("les deux dépôts sont là", published(remote), want)

    # Lecture de la branche en échec une fois (réseau) : rejouée.
    fake = tmp / "bin"
    write(fake, {"git": f"#!/bin/sh\ncase \" $* \" in *' fetch '*) [ -e '{tmp}/lu' ] || {{ touch '{tmp}/lu'; exit 128; }};; esac\n"
                        f"exec {shutil.which('git')} \"$@\"\n"})
    (fake / "git").chmod(0o755)
    write(clone, {"site/index.html": "après une panne"})
    r = deploy(clone, "site", path=f"{fake}:{ENV['PATH']}")
    check("lecture rejouée", (r.returncode, r.stdout.count("nouvel essai")), (0, 1))
    check("contenu après la panne", published(remote)["index.html"], "après une panne")

    # Refus permanent : échec signalé.
    hook.write_text("#!/bin/sh\nexit 1\n")
    write(clone, {"site/index.html": "refusé"})
    check("refus permanent", deploy(clone, "site").returncode, 1)
    check("dossier absent", deploy(clone, "absent").returncode, 1)

print("✓ dépôt sur gh-pages" if not failed else f"✗ {failed} échec(s)")
raise SystemExit(1 if failed else 0)
