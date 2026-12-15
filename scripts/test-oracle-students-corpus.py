#!/usr/bin/env python3
"""test-oracle-students-corpus.py - cohérence du corpus de réponses d'étudiants
(scripts/oracle-students/) et de ses écarts connus (scripts/oracle-students-known.json),
sans Oracle : chaque réponse vise une question du corrigé, a un texte et une étiquette ;
aucun doublon ; chaque écart connu désigne une réponse du corpus et porte une famille."""
import importlib.util
import json
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_DIR = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))
import td_correction  # noqa: E402

KEYS = {"q", "label", "why", "sql"}
errors, ids = [], {}
spec = importlib.util.spec_from_file_location("verify_students", SCRIPT_DIR / "verify-oracle-students.py")
students = importlib.util.module_from_spec(spec)
spec.loader.exec_module(students)
answer_id = students.answer_id   # identifiant des écarts connus, celui du vérificateur


files = sorted((SCRIPT_DIR / "oracle-students").glob("*.json"))
for path in files:
    corpus = json.loads(path.read_text(encoding="utf-8"))
    td = corpus["td"]
    if path.stem != td.replace("/", "-"):
        errors.append(f"{path.name} : td {td} ne correspond pas au nom du fichier")
    correction = next((PROJECT_DIR / "docs" / td).glob("*-correction.sql"), None)
    if correction is None:
        errors.append(f"{path.name} : aucun corrigé dans docs/{td}")
        continue
    parsed = td_correction.parse_sql(correction)
    nums = {f"q{it['num']}".lower() for s in parsed["sections"] for it in s["items"] if it["type"] == "question"}
    for a in corpus["answers"]:
        where = f"{path.name} {a.get('q')} « {' '.join(str(a.get('sql', '')).split())[:50]} »"
        if set(a) != KEYS:
            errors.append(f"{where} : clés {sorted(a)}, attendu {sorted(KEYS)}")
            continue
        if a["q"] not in nums:
            errors.append(f"{where} : question absente du corrigé")
        if a["label"] not in ("juste", "faux") or not a["sql"].strip():
            errors.append(f"{where} : étiquette ou texte invalide")
        key = answer_id(td, a)
        if key in ids:
            errors.append(f"{where} : doublon")
        ids[key] = (td, a["q"])

known = json.loads((SCRIPT_DIR / "oracle-students-known.json").read_text(encoding="utf-8"))["known"]
for key, entry in known.items():
    if key not in ids:
        errors.append(f"écart connu {key} ({entry.get('td')} {entry.get('q')}) : aucune réponse du corpus")
    elif ids[key] != (entry.get("td"), entry.get("q")):
        errors.append(f"écart connu {key} ({entry.get('td')} {entry.get('q')}) : réponse de {ids[key]}")
    if not entry.get("ecart"):
        errors.append(f"écart connu {key} ({entry.get('td')} {entry.get('q')}) : nature de l'écart manquante")
    if not entry.get("famille") or entry["famille"] == "?":
        errors.append(f"écart connu {key} ({entry.get('td')} {entry.get('q')}) : famille manquante")

for e in errors[:30]:
    print(f"  ✗ {e}")
print(f"{'✗' if errors else '✓'} corpus de réponses d'étudiants : {len(files)} TD, {len(ids)} réponses, "
      f"{len(known)} écarts connus, {len(errors)} problème(s)")
sys.exit(1 if errors else 0)
