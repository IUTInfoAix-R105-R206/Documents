"""Émission d'un site de TD (pages web SQL et algèbre) et contrôle anti-fuite.

Utilisé par generate-web-td.py et generate-web-td-algebra.py. emit_site écrit le site
puis le contrôle aussitôt : on ne peut pas publier un site sans ce contrôle. S'il
échoue, le site est supprimé avant l'erreur, pour ne laisser aucune fuite sur le disque.

Tests : python3 scripts/test-webtd-site.py
"""

import json
import os
import re
import shutil


class GenError(Exception):
    pass


# Clés autorisées dans questions.json (les deux générateurs ; tout le reste est refusé).
ALLOWED_TOP_KEYS = {
    "formatVersion", "tdId", "tdLabel", "title", "intro", "mode",
    "database", "canon", "sections", "subjectPdf",
}
ALLOWED_QUESTION_KEYS = {
    "type", "id", "num", "statement",
    "expectedCols", "expectedRows", "expectedLabel",
    "orderSensitive", "hashesSorted", "hashOrdered",
    "difficulty", "tags", "sameAs", "theoryNote", "session",
}

def question_entry(num, statement, *, cols=None, rows=None, label=None, order_sensitive=False,
                   hashes_sorted=(), hash_ordered=None, difficulty=None, tags=(), same_as=None,
                   theory_note=None):
    """Entrée d'une question dans questions.json, dans l'ordre des clés publié. Sans `cols`,
    c'est une question de cours (rien d'attendu, pas d'auto-évaluation) ; `theory_note`, s'il
    est donné, explique pourquoi elle n'est pas notée."""
    entry = {
        "type": "question", "id": "q" + num, "num": num, "statement": statement,
        "expectedCols": cols, "expectedRows": rows, "expectedLabel": label,
        "orderSensitive": order_sensitive, "hashesSorted": list(hashes_sorted),
        "hashOrdered": hash_ordered, "difficulty": difficulty, "tags": list(tags),
        "sameAs": same_as,
    }
    if theory_note is not None:
        entry["theoryNote"] = theory_note
    return entry


# En dessous, un texte de corrigé n'est pas un marqueur fiable (« R1 = Pilote »).
MIN_SECRET_LENGTH = 12


def _norm(text):
    return re.sub(r"\s+", " ", text).strip().lower()


def emit_site(template_dir, site_dir, questions, data_files, secrets, pdf_src=None):
    """Écrit le site puis le contrôle.

    template_dir : modèle recopié tel quel (templates/web-td) ;
    questions    : contenu de questions.json ;
    data_files   : {nom: texte} écrits dans data/ ;
    secrets      : [(étiquette, texte de corrigé)] qui ne doivent apparaître nulle part ;
    pdf_src      : sujet PDF, copié sous questions["subjectPdf"].
    """
    if os.path.exists(site_dir):
        shutil.rmtree(site_dir)
    try:
        _write(template_dir, site_dir, questions, data_files, pdf_src)
        audit_site(site_dir, questions, secrets)
    except BaseException:
        shutil.rmtree(site_dir, ignore_errors=True)
        raise


def _write(template_dir, site_dir, questions, data_files, pdf_src):
    shutil.copytree(template_dir, site_dir)
    data_dir = os.path.join(site_dir, "data")
    os.makedirs(data_dir, exist_ok=True)
    for name, text in data_files.items():
        with open(os.path.join(data_dir, name), "w", encoding="utf-8") as f:
            f.write(text)
    # Seul le SUJET est publié (jamais un corrigé) : copié pour rester accessible
    # quand le dépôt Documents sera privé.
    if pdf_src:
        shutil.copyfile(pdf_src, os.path.join(site_dir, questions["subjectPdf"]))
    with open(os.path.join(site_dir, "questions.json"), "w", encoding="utf-8") as f:
        json.dump(questions, f, ensure_ascii=False, indent=2)
    # GitHub Pages : désactiver Jekyll (préserve les fichiers commençant par _).
    open(os.path.join(site_dir, ".nojekyll"), "w").close()


def audit_site(site_dir, questions, secrets):
    """Clés de questions.json en liste blanche, et aucun texte de corrigé (espaces et
    casse ignorés) dans un fichier du site, PDF du sujet excepté."""
    extra = set(questions) - ALLOWED_TOP_KEYS
    if extra:
        raise GenError(f"Audit : clés inattendues au niveau racine : {extra}")
    for section in questions["sections"]:
        for item in section["items"]:
            if item.get("type") == "question":
                bad = set(item) - ALLOWED_QUESTION_KEYS
                if bad:
                    raise GenError(f"Audit : clés inattendues dans une question : {bad}")

    texts = {}
    for root, _, files in os.walk(site_dir):
        for fn in files:
            if fn.lower().endswith(".pdf"):
                continue  # sujet PDF (binaire, ne contient pas la correction)
            path = os.path.join(root, fn)
            with open(path, encoding="utf-8", errors="ignore") as f:
                texts[path] = _norm(f.read())
    for label, secret in secrets:
        marker = _norm(secret)
        if len(marker) < MIN_SECRET_LENGTH:
            continue
        for path, text in texts.items():
            if marker in text:
                raise GenError(f"Audit ANTI-FUITE : le corrigé de {label} apparaît dans {path}")


def write_solutions(verify_dir, solutions):
    """Fichier des vérificateurs (output/web-verify/…, jamais publié)."""
    os.makedirs(verify_dir, exist_ok=True)
    with open(os.path.join(verify_dir, "solutions.json"), "w", encoding="utf-8") as f:
        json.dump({"solutions": solutions}, f, ensure_ascii=False, indent=2)
