#!/usr/bin/env python3
"""Génère le site web statique d'un TD d'algèbre relationnelle.

L'étudiant écrit une expression en algèbre relationnelle (notation du cours) ;
le navigateur la compile en SQL (algebra.js) et l'exécute (sql.js), puis compare
un hash SHA-256 du résultat au hash attendu - précalculé ici sans jamais embarquer
la correction.

Étapes :
    1. Parse la correction .md (énoncés + blocs d'algèbre de référence).
    2. Compile, exécute et hashe chaque bloc de référence avec le moteur des pages
       (webtd-run.mjs en mode algèbre, par webtd_js.py) : algebra.js, puis engine.js
       comme dans le navigateur, et le catalogue des relations publié dans questions.json.
       Node.js est choisi par la variable NODE (défaut : node).
    3. Émet le site (copie du template + data/ + questions.json avec mode:"algebra").
    4. Émet un sidecar de vérification (jamais publié) + audit anti-fuite.
    5. Signale toute correction qui ne compile/s'exécute pas (drop) ; un drop
       inattendu (hors manifeste theory/expectedDrops) fait échouer la génération.
"""

import os
import re
import sys
import json
import argparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sqlite_compat import filter_schema, filter_insert
import webtd_js
from webtd_site import GenError, emit_site, question_entry, write_solutions

RE_SECTION = re.compile(r'^##\s+(.*?)\s*$')
RE_H1 = re.compile(r'^#\s+(.*?)\s*$')
RE_QNUM = re.compile(r'^Q(\d+[a-z]?)\s*$')
RE_DEF = re.compile(r'^:\s?(.*)$')
RE_FENCE = re.compile(r'^```')
RE_SCHEMA_OPEN = re.compile(r'^::::+\s*schema-relationnel\s*$')
RE_DIV_CLOSE = re.compile(r'^::::+\s*$')


def convert_schema_line(l):
    """Convertit une ligne de schéma relationnel Pandoc en HTML.

    `Rel` -> gras ; [pk]{.pk} -> souligné ; [*fk#*]{.fk} -> italique ;
    [*pkfk#*]{.pkfk} -> souligné + italique (attributs consécutifs d'une clef
    composée soulignés d'un seul trait). Les annotations de domaine
    « : D_XXX » sont retirées et les underscores LaTeX déséchappés.
    """
    l = re.sub(r'\s*:\s*D\\?_[A-Za-z0-9_\\]+', '', l)   # retire les domaines
    l = l.replace('\\_', '_')                           # déséchappe les underscores
    l = l.replace('\\newline ', ' ')                    # coupure de ligne propre au PDF
    l = re.sub(r'`([^`]+)`', r'<strong>\1</strong>', l)
    l = re.sub(r'\[\*([^\]]*?)\*\]\{\.pkfk\}', r'<u><em>\1</em></u>', l)
    l = re.sub(r'\[\*([^\]]*?)\*\]\{\.fk\}', r'<em>\1</em>', l)
    l = re.sub(r'\[([^\]]*?)\]\{\.pk\}', r'<u>\1</u>', l)
    l = l.replace('</u>, <u>', ', ')   # clef composée : un seul soulignement continu
    return l


def relational_schema_html(path, section_marker=None, extra=None):
    """Extrait le(s) bloc(s) `:::: schema-relationnel ... ::::` en lignes HTML.

    Si section_marker est donné, on se limite à la section `# ... marker ...`.
    extra : lignes HTML supplémentaires ajoutées en tête (relations de base non
    présentes dans le bloc, ex. Pilote/Avion/Vol pour l'Airbase étendu du TD2).
    """
    lines = open(path, encoding="utf-8").read().split("\n")
    i = 0
    if section_marker:
        found = False
        while i < len(lines):
            m = RE_H1.match(lines[i])
            if m and section_marker.lower() in m.group(1).lower():
                i += 1
                found = True
                break
            i += 1
        if not found:
            return list(extra or [])
    rels = list(extra or [])
    inside = False
    while i < len(lines):
        if section_marker and RE_H1.match(lines[i]):
            break
        if not inside:
            if RE_SCHEMA_OPEN.match(lines[i]):
                inside = True
        else:
            if RE_DIV_CLOSE.match(lines[i]):
                break
            if lines[i].strip():
                rels.append(convert_schema_line(lines[i].strip()))
        i += 1
    return rels


def log(msg):
    print(msg, file=sys.stderr)


def expected_label(ncols, nrows):
    a = "attribut" if ncols == 1 else "attributs"
    t = "tuple" if nrows == 1 else "tuples"
    return f"{ncols} {a}, {nrows} {t}"


def parse_md(path, section_marker="langage algébrique"):
    """Parse la correction .md. Renvoie (intro, [question...]).

    Chaque question : {num, statement, section, blocks:[{text, kind}]}
    kind ∈ {'reference', 'alternative', 'incorrect'}.
    On ne lit que la région dont le titre `#` contient section_marker.
    """
    lines = open(path, encoding="utf-8").read().split("\n")
    # Trouver le début de la région des requêtes.
    start = None
    for i, l in enumerate(lines):
        m = RE_H1.match(l)
        if m and section_marker.lower() in m.group(1).lower():
            start = i + 1
            break
    if start is None:
        raise GenError(f"section « # ... {section_marker} ... » introuvable dans le .md")

    intro_lines = []
    section = ""
    questions = []
    i = start
    # Intro = paragraphes jusqu'au premier ## ou Qn
    while i < len(lines):
        l = lines[i]
        if RE_SECTION.match(l) or RE_QNUM.match(l) or RE_H1.match(l):
            break
        if l.strip():
            intro_lines.append(l.strip())
        i += 1
    intro = " ".join(intro_lines).strip()

    cur = None            # question en cours
    pending_label = ""    # dernière ligne de prose avant un bloc
    while i < len(lines):
        l = lines[i]
        m1 = RE_H1.match(l)
        if m1:
            break  # fin de la région (nouvelle section de niveau 1)
        ms = RE_SECTION.match(l)
        if ms:
            section = ms.group(1)
            pending_label = ""
            i += 1
            continue
        mq = RE_QNUM.match(l)
        if mq:
            cur = {"num": mq.group(1), "statement": "", "section": section, "blocks": []}
            questions.append(cur)
            pending_label = ""
            # Lire la définition « : ... » et ses continuations
            i += 1
            stmt = []
            if i < len(lines):
                md = RE_DEF.match(lines[i])
                if md:
                    stmt.append(md.group(1).strip())
                    i += 1
                    while i < len(lines) and lines[i].strip() and not RE_QNUM.match(lines[i]) \
                            and not RE_FENCE.match(lines[i]) and not RE_SECTION.match(lines[i]):
                        stmt.append(lines[i].strip())
                        i += 1
            cur["statement"] = " ".join(stmt).strip()
            continue
        if RE_FENCE.match(l):
            # Collecter le bloc jusqu'à la fence fermante
            i += 1
            block_lines = []
            while i < len(lines) and not RE_FENCE.match(lines[i]):
                block_lines.append(lines[i])
                i += 1
            i += 1  # sauter la fence fermante
            text = "\n".join(block_lines).strip()
            label = pending_label.lower()
            if "incorrect" in label:
                kind = "incorrect"
            elif cur and any(b["kind"] in ("reference", "alternative") for b in cur["blocks"]):
                kind = "alternative"
            else:
                kind = "reference"
            if cur is not None and text:
                cur["blocks"].append({"text": text, "kind": kind})
            pending_label = ""
            continue
        if l.strip():
            pending_label = l.strip()
        i += 1

    return intro, questions


def run_algebra(web_root, schema_sql, insert_sql, jobs):
    """Compile et exécute les blocs de chaque question avec le moteur des pages, en un seul
    appel à Node (webtd-run.mjs, mode algèbre). Renvoie (catalogue, {id: [résultat par bloc]}) ;
    un résultat est {ncols, nrows, hashSorted, stable} ou {error, kind}."""
    texts = [text for job in jobs for text in job["blocks"]]
    try:
        out = webtd_js.run(schema_sql, insert_sql, texts, mode="algebra", reverse=True,
                           web_root=web_root)
    except webtd_js.RunnerError as e:
        raise GenError(str(e))
    results = iter(out["results"])
    by_id = {}
    for job in jobs:
        blocks = []
        for _ in job["blocks"]:
            r = next(results)
            if "error" in r:
                blocks.append({"error": r["error"], "kind": r["kind"]})
            elif "canonError" in r:
                blocks.append({"error": r["canonError"], "kind": "sql"})
            else:
                blocks.append({"ncols": r["ncols"], "nrows": r["nrows"], "hashSorted": r["hashSorted"],
                               # Garde de déterminisme : même empreinte, lignes dans l'ordre inverse.
                               "stable": r["reverseSorted"] == r["hashSorted"]})
        by_id[job["id"]] = blocks
    return out["catalog"], by_id


def main():
    ap = argparse.ArgumentParser(description="Génère un site web d'algèbre relationnelle.")
    ap.add_argument("correction", metavar="CORRECTION.md")
    ap.add_argument("--data-dir", required=True)
    ap.add_argument("--output", required=True)
    ap.add_argument("--verify-out", required=True)
    ap.add_argument("--td-id", required=True)
    ap.add_argument("--td-label", required=True)
    ap.add_argument("--title", default="Algèbre relationnelle")
    ap.add_argument("--db-name", default=None)
    ap.add_argument("--manifest", default=None)
    ap.add_argument("--section-marker", default="langage algébrique",
                    help="Sous-chaîne du titre # de la région à générer (ex. 'Exercice n° 1')")
    ap.add_argument("--schema-md", default=None,
                    help="Fichier .md d'où extraire le schéma relationnel (défaut : la correction)")
    ap.add_argument("--schema-extra", default=None,
                    help="Lignes HTML de schéma ajoutées en tête (séparées par |), ex. relations de base")
    ap.add_argument("--intro", default=None,
                    help="Texte d'introduction de la page (remplace celui lu dans la correction ; "
                         "'' = aucun). Utile quand la correction recopie un énoncé (schéma, tableaux) "
                         "avant la première question.")
    ap.add_argument("--template-dir",
                    default=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                                         "templates", "web-td"))
    ap.add_argument("--pdf", default=None,
                    help="Chemin du PDF du sujet à copier dans le site (facultatif). "
                         "Ignoré avec un avertissement si le fichier est absent.")
    ap.add_argument("--pdf-name", default="sujet.pdf",
                    help="Nom du PDF dans le site (défaut : sujet.pdf).")
    args = ap.parse_args()

    db_name = args.db_name or os.path.basename(os.path.normpath(args.data_dir))
    manifest = json.load(open(args.manifest, encoding="utf-8")) if args.manifest and os.path.exists(args.manifest) else {}
    theory = set(str(x) for x in manifest.get("theoryQuestions", []))
    expected_drops = set(str(x) for x in manifest.get("expectedDrops", []))

    log(f"→ Parsing {args.correction}")
    intro, questions = parse_md(args.correction, args.section_marker)
    if args.intro is not None:
        intro = args.intro

    insert_path = os.path.join(args.data_dir, "insert.sql")
    insert_raw = open(insert_path, encoding="utf-8").read() if os.path.exists(insert_path) else ""
    schema_sql = filter_schema(open(os.path.join(args.data_dir, "schema.sql"), encoding="utf-8").read(), insert_raw)
    insert_sql = filter_insert(insert_raw)

    # Jobs : uniquement les questions non-théoriques ayant au moins un bloc de référence/alternative.
    jobs = []
    for q in questions:
        if q["num"] in theory:
            continue
        blocks = [b for b in q["blocks"] if b["kind"] in ("reference", "alternative")]
        if not blocks:
            continue
        jobs.append({"id": "q" + q["num"], "blocks": [b["text"] for b in blocks]})

    log(f"→ Compilation + exécution + hash par le moteur des pages ({len(jobs)} questions)")
    catalog, by_id = run_algebra(args.template_dir, schema_sql, insert_sql, jobs)

    # Assembler questions.json + solutions + rapport de drops.
    sections_map = {}
    order = []
    solutions = []
    drops = []
    nq = 0
    for q in questions:
        qid = "q" + q["num"]
        sec = q["section"]
        if sec not in sections_map:
            sections_map[sec] = []
            order.append(sec)
        if q["num"] in theory:
            sections_map[sec].append(question_entry(q["num"], q["statement"], label="question de cours"))
            continue
        res = by_id.get(qid)
        ref_blocks = [b for b in q["blocks"] if b["kind"] in ("reference", "alternative")]
        if not res:
            drops.append((q["num"], "aucun bloc de référence"))
            continue
        ref = res[0]
        if "error" in ref:
            drops.append((q["num"], ref["error"]))
            continue
        # Alternatives : même hash trié que la référence.
        hashes = [ref["hashSorted"]]
        for k, alt in enumerate(res[1:], start=1):
            if "error" in alt:
                drops.append((q["num"], f"variante {k+1} : {alt['error']}"))
                continue
            if alt["hashSorted"] != ref["hashSorted"]:
                drops.append((q["num"], f"variante {k+1} : hash différent de la référence"))
                continue
        if not ref.get("stable", True):
            drops.append((q["num"], "hash non déterministe"))
            continue
        sections_map[sec].append(question_entry(
            q["num"], q["statement"], cols=ref["ncols"], rows=ref["nrows"],
            label=expected_label(ref["ncols"], ref["nrows"]), hashes_sorted=hashes))
        solutions.append({"id": qid, "num": q["num"], "blocks": ref_blocks,
                          "expectedCols": ref["ncols"], "expectedRows": ref["nrows"],
                          "hashesSorted": hashes})
        nq += 1

    # Vérifier les drops inattendus.
    unexpected = [(n, why) for (n, why) in drops if n not in expected_drops]
    for n, why in drops:
        tag = "attendu" if n in expected_drops else "INATTENDU"
        log(f"   • Q{n} non générée ({tag}) : {why}")
    if unexpected:
        raise GenError(f"{len(unexpected)} correction(s) inattendue(s) en échec : "
                       + ", ".join(f"Q{n}" for n, _ in unexpected))

    # Pas d'horodatage ni de version dans questions.json : la sortie doit être
    # stable pour un contenu inchangé (l'auto-publication ne republie alors que
    # les pages réellement modifiées).
    questions_json = {
        "formatVersion": 1, "tdId": args.td_id, "tdLabel": args.td_label,
        "title": args.title, "intro": intro, "mode": "algebra",
        "database": {"name": db_name, "schemaFile": "data/schema.sql",
                     "insertFile": "data/insert.sql", "catalog": catalog,
                     "relationalSchema": relational_schema_html(
                         args.schema_md or args.correction,
                         args.section_marker if args.schema_md else None,
                         (args.schema_extra.split("|") if args.schema_extra else None))},
        "canon": {"algo": "sha256", "specVersion": 1},
        "sections": [{"name": s, "items": sections_map[s]} for s in order if sections_map[s]],
    }

    pdf_src = None
    if args.pdf:
        if os.path.isfile(args.pdf):
            questions_json["subjectPdf"] = args.pdf_name
            pdf_src = args.pdf
            log(f"→ Sujet PDF : {args.pdf} → {args.pdf_name}")
        else:
            log(f"⚠ PDF introuvable ({args.pdf}) - page générée sans lien vers le sujet")

    log(f"→ Émission du site dans {args.output}, puis audit anti-fuite")
    markers = [(sol["id"], b["text"]) for sol in solutions for b in sol["blocks"]]
    emit_site(args.template_dir, args.output, questions_json,
              {"schema.sql": schema_sql, "insert.sql": insert_sql}, markers, pdf_src)
    write_solutions(args.verify_out, solutions)

    log(f"✓ OK - {nq} questions générées, {len(theory)} question(s) de cours, "
        f"{len(drops)} drop(s). Site : {args.output}")


if __name__ == "__main__":
    try:
        main()
    except GenError as e:
        log(f"✗ ERREUR : {e}")
        sys.exit(1)
