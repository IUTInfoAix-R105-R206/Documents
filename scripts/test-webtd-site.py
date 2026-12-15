#!/usr/bin/env python3
"""Tests de l'émission d'un site de TD et de son contrôle anti-fuite (scripts/webtd_site.py).

Usage : python3 scripts/test-webtd-site.py
"""

import json
import os
import re
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import webtd_site  # noqa: E402

failures = 0
count = 0


def check(name, ok, detail=""):
    global failures, count
    count += 1
    if not ok:
        failures += 1
        print(f"✗ {name}" + (f" : {detail}" if detail else ""), file=sys.stderr)


def questions(**extra_item):
    item = {"type": "question", "id": "q1", "num": "1", "statement": "Les vols.",
            "expectedCols": 2, "expectedRows": 3, "hashesSorted": ["ab"], **extra_item}
    return {"formatVersion": 1, "tdId": "t", "tdLabel": "T", "title": "Titre",
            "database": {"name": "airbase"}, "canon": {}, "sections": [{"name": "S", "items": [item]}]}


SECRET = "SELECT nomPil FROM Pilote WHERE adr = 'NICE'"


def template(tmp, extra_js=""):
    tpl = os.path.join(tmp, "tpl")
    os.makedirs(os.path.join(tpl, "js"))
    with open(os.path.join(tpl, "index.html"), "w", encoding="utf-8") as f:
        f.write("<!doctype html><title>TD</title>")
    with open(os.path.join(tpl, "js", "app.js"), "w", encoding="utf-8") as f:
        f.write("// application\n" + extra_js)
    return tpl


def emit(tmp, tpl, q=None, secrets=(("q1", SECRET),), pdf=None, data=None):
    site = os.path.join(tmp, "site")
    webtd_site.emit_site(tpl, site, q or questions(),
                         data if data is not None else {"schema.sql": "CREATE TABLE Pilote (nomPil TEXT);"},
                         list(secrets), pdf)
    return site


def raises(fn):
    try:
        fn()
    except webtd_site.GenError as e:
        return str(e)
    return None


# 1. Une page propre est écrite en entier.
with tempfile.TemporaryDirectory() as tmp:
    pdf = os.path.join(tmp, "sujet-src.pdf")
    with open(pdf, "wb") as f:
        f.write(b"%PDF-1.4 " + SECRET.encode())  # le PDF n'est pas examiné (5.)
    q = questions()
    q["subjectPdf"] = "sujet.pdf"
    site = emit(tmp, template(tmp), q, pdf=pdf,
                data={"schema.sql": "CREATE TABLE Pilote (nomPil TEXT);", "insert.sql": "INSERT INTO Pilote VALUES ('A');"})
    files = sorted(os.path.relpath(os.path.join(r, f), site) for r, _, fs in os.walk(site) for f in fs)
    check("page propre : fichiers écrits", files == [".nojekyll", "data/insert.sql", "data/schema.sql",
                                                       "index.html", "js/app.js", "questions.json", "sujet.pdf"], files)
    check("page propre : questions.json relu à l'identique",
          json.load(open(os.path.join(site, "questions.json"), encoding="utf-8")) == q)
    check("PDF du sujet copié sans être examiné", open(os.path.join(site, "sujet.pdf"), "rb").read().startswith(b"%PDF"))

# 2. Un corrigé recopié dans un fichier du modèle est détecté, malgré espaces et casse, et le site supprimé.
with tempfile.TemporaryDirectory() as tmp:
    tpl = template(tmp, "const s = `select   NOMPIL from pilote\n  where ADR = 'nice'`;")
    err = raises(lambda: emit(tmp, tpl))
    check("fuite détectée (espaces et casse différents)", err is not None and "ANTI-FUITE" in err and "q1" in err, err)
    check("site supprimé après une fuite", not os.path.exists(os.path.join(tmp, "site")))

# 2 bis. Une fuite dans questions.json (énoncé) est aussi détectée.
with tempfile.TemporaryDirectory() as tmp:
    err = raises(lambda: emit(tmp, template(tmp), questions(statement="Indice : " + SECRET)))
    check("fuite dans questions.json détectée", err is not None and "ANTI-FUITE" in err, err)

# 3. Une clé inconnue est refusée (racine et question) ; les clés des deux générateurs sont admises.
with tempfile.TemporaryDirectory() as tmp:
    err = raises(lambda: emit(tmp, template(tmp), questions(solution="x")))
    check("clé inconnue dans une question refusée", err is not None and "solution" in err, err)
    check("site supprimé après une clé refusée", not os.path.exists(os.path.join(tmp, "site")))
with tempfile.TemporaryDirectory() as tmp:
    q = questions()
    q["corrige"] = "x"
    err = raises(lambda: emit(tmp, template(tmp), q))
    check("clé inconnue à la racine refusée", err is not None and "corrige" in err, err)
with tempfile.TemporaryDirectory() as tmp:
    q = questions(theoryNote="n", session={"mode": "state"})
    q["mode"] = "algebra"
    check("clés SQL et algèbre admises", raises(lambda: emit(tmp, template(tmp), q)) is None)

# 4. Un texte de moins de 12 caractères n'est pas un marqueur fiable : ignoré.
with tempfile.TemporaryDirectory() as tmp:
    check("texte court ignoré", raises(lambda: emit(tmp, template(tmp, "R1 = Pilote"), secrets=[("q2", "R1 = Pilote")])) is None)

# 7. Générateur SQL : le corrigé de chaque question est protégé, même sans solution notée
#    (question de cours, requête Oracle seule, LDD sans script des données).
import importlib.util  # noqa: E402
_spec = importlib.util.spec_from_file_location("generate_web_td", os.path.join(HERE, "generate-web-td.py"))
gwt = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gwt)
parsed = {"sections": [{"name": "S", "items": [
    {"type": "text", "text": "Intro"},
    {"type": "question", "num": "3", "variants": [{"sql": "SELECT LEVEL FROM Module CONNECT BY PRIOR a = b"}]},
    {"type": "question", "num": "4", "variants": [{"sql": ""}]},
]}]}
solutions = [{"id": "q1", "variants": ["SELECT 1 FROM DUAL"], "oracle": ["SELECT 1 FROM DUAL"]},
             {"id": "q2", "variants": ["ALTER TABLE T ADD (x NUMBER)"],
              "session": {"variants": ["ALTER TABLE T ADD (x NUMBER);\nDESCRIBE T;"]}}]
markers = gwt.leak_markers(parsed, solutions)
check("question sans solution protégée", ("q3", "SELECT LEVEL FROM Module CONNECT BY PRIOR a = b") in markers, markers)
check("texte Oracle protégé", ("q1", "SELECT 1 FROM DUAL") in markers)
check("script de session protégé", ("q2", "ALTER TABLE T ADD (x NUMBER);\nDESCRIBE T;") in markers)
check("variante vide ignorée", all(text for _, text in markers))

# 6. Entrée d'une question : construite au même endroit pour les deux générateurs.
KEYS = ["type", "id", "num", "statement", "expectedCols", "expectedRows", "expectedLabel",
        "orderSensitive", "hashesSorted", "hashOrdered", "difficulty", "tags", "sameAs"]
graded = webtd_site.question_entry("7", "Énoncé", cols=2, rows=3, label="2 colonnes, 3 tuples",
                                   hashes_sorted=["h"], tags=["jointure"], same_as="q3")
check("entrée notée : clés dans l'ordre publié", list(graded) == KEYS, list(graded))
check("entrée notée : valeurs", graded["id"] == "q7" and graded["expectedCols"] == 2
      and graded["hashesSorted"] == ["h"] and graded["sameAs"] == "q3" and graded["tags"] == ["jointure"], graded)
theory = webtd_site.question_entry("8", "Cours", label="question de cours")
check("question de cours : rien d'attendu", theory["expectedCols"] is None and theory["hashesSorted"] == []
      and theory["orderSensitive"] is False and "theoryNote" not in theory, theory)
noted = webtd_site.question_entry("9", "Hors simulation", theory_note="non simulé")
check("note de cours en dernière clé", list(noted) == KEYS + ["theoryNote"] and noted["theoryNote"] == "non simulé", noted)
check("clés autorisées", set(noted) <= webtd_site.ALLOWED_QUESTION_KEYS)

# 7. Plus de copie dans les générateurs.
for gen in ("generate-web-td.py", "generate-web-td-algebra.py"):
    text = open(os.path.join(HERE, gen), encoding="utf-8").read()
    found = re.findall(r"^(def (?:emit_site|audit_site|audit_no_leak|git_version)\b|ALLOWED_\w+ =)", text, re.M)
    check(f"{gen} n'a pas sa propre copie", not found, found)
    check(f"{gen} ne recopie pas l'entrée d'une question", '"type": "question"' not in text)

if failures:
    print(f"\n{failures}/{count} échec(s).", file=sys.stderr)
    sys.exit(1)
print(f"\x1b[32m{count}/{count} OK\x1b[0m - émission du site et contrôle anti-fuite.")
