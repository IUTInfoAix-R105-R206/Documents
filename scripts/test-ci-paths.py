#!/usr/bin/env python3
"""Teste ci_paths.py et les workflows dont dépendent les contrôles obligatoires de main."""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from ci_paths import needed, push_paths  # noqa: E402

ROOT = Path(__file__).parent.parent
ok = fail = 0


def check(label, got, want=True):
    global ok, fail
    if got == want:
        ok += 1
    else:
        fail += 1
        print(f"  ✗ {label} : {got!r}, attendu {want!r}")


SQL = ["docs/**/*correction*.sql", "docs/shared/data/**", "scripts/test-sql.py", "templates/web-td/js/**", ".sqlfluff"]
for files, want in [
    (["docs/r1.05/td7/td7-correction.sql"], True),
    (["docs/td7-correction.sql"], True),
    (["docs/r1.05/td7/td7.md"], False),
    (["docs/shared/data/voyages/insert.sql"], True),
    (["templates/web-td/js/engine.js"], True),
    (["templates/web-td/css/style.css"], False),
    (["scripts/test-sql.py.bak"], False),
    (["sous/scripts/test-sql.py"], False),
    (["xsqlfluff"], False),
    (["CLAUDE.md", "README.md"], False),
    (["CLAUDE.md", "scripts/test-sql.py"], True),
    ([], True),
]:
    check(f"motifs, {files}", needed(SQL, files), want)
check("sans motif", needed([], ["CLAUDE.md"]))

# Un motif mal lu ferait sauter des contrôles sans bruit : il doit être refusé.
WORKFLOW = "on:\n  push:\n    branches: [main]\n    paths:\n      - 'a/**'\n      - {}\n  pull_request:\n"
check("motifs lus", push_paths(WORKFLOW.format("'b.py'")), ["a/**", "b.py"])
for entry in ['"b.py"', "b.py", "'b.py' # note", "'!b.py'", "'b?.py'"]:
    try:
        push_paths(WORKFLOW.format(entry))
        check(f"motif {entry}", "accepté", "refusé")
    except ValueError:
        check(f"motif {entry}", "refusé", "refusé")

# Une PR doit toujours recevoir les contrôles obligatoires : pas de filtre sur pull_request, et
# toute tâche attend « changes » sans jamais être sautée par son échec.
for name, watched in [("test-sql", "scripts/verify-oracle-session.py"), ("web-td", "templates/web-td/js/app.js")]:
    path = f".github/workflows/{name}.yml"
    text = (ROOT / path).read_text(encoding="utf-8")
    patterns = push_paths(text)
    check(f"{name} : surveille {watched}", needed(patterns, [watched]))
    check(f"{name} : se surveille", needed(patterns, [path]))
    check(f"{name} : pas CLAUDE.md", needed(patterns, ["CLAUDE.md"]), False)
    pr = re.search(r"^  pull_request:\n((?:    .*\n)*)", text, re.M).group(1)
    check(f"{name} : pull_request sans paths", "paths" in pr, False)
    jobs = re.split(r"^  ([\w-]+):\n", text[text.index("\njobs:\n") + 7:], flags=re.M)
    for job, body in zip(jobs[1::2], jobs[2::2]):
        if job != "changes":
            check(f"{name}, tâche {job} : lit changes.needed", "needs.changes.outputs.needed != 'false'" in body)
            check(f"{name}, tâche {job} : survit à un échec de changes",
                  bool(re.search(r"^    if: .*(always\(\)|!cancelled\(\))", body, re.M)))
        # Ces tâches se lancent même sans travail : chaque étape doit alors être sautée.
        if job in ("test-oracle", "check-oracle"):
            for step in re.split(r"^      - ", body, flags=re.M)[1:]:
                check(f"{name}, {job}, étape « {step.splitlines()[0]} » : lit NEEDED",
                      bool(re.search(r"^        if: .*env\.NEEDED == 'true'", step, re.M)))

print(f"{ok}/{ok + fail} OK - déclenchement de la CI sur les PR")
sys.exit(1 if fail else 0)
