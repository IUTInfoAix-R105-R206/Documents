#!/usr/bin/env python3
"""Génère un site web statique (SQLite WASM) pour un TD SQL.

Le site permet aux étudiants de répondre aux questions du TD directement dans le
navigateur : sql.js exécute leurs requêtes côté client, le résultat s'affiche
dans une table, et un retour automatique compare un hash SHA-256 du résultat au
hash attendu - **précalculé ici sans jamais embarquer la correction**.

Étapes :
    1. Parse le fichier de correction annoté (module `td_correction`).
    2. Filtre les données pour SQLite (schema + insert, module `sqlite_compat`).
    3. Exécute toutes les variantes SELECT avec le moteur JavaScript des pages
       (scripts/webtd-run.mjs, appelé une fois : contrôles stricts, traduction Oracle,
       empreintes de canon.js), puis, pour chaque question, choisit la première variante
       qui s'exécute (référence), vérifie les annotations c:/t: et le déterminisme, et
       vérifie que toutes les variantes fonctionnelles concordent.
    4. Émet le site complet dans --output (copie du template + data/ + questions.json).
    5. Émet un sidecar de vérification dans --verify-out (solutions),
       qui NE DOIT PAS être publié.
    6. Audit anti-fuite : aucun SQL de correction dans le site, clés JSON en liste blanche.

Usage :
    generate-web-td.py CORRECTION.sql --data-dir DIR --output DIR
        --td-id r1.05-td7 --td-label "R1.05 - TD7"
        [--template-dir templates/web-td] [--verify-out DIR]
        [--db-name NAME] [--allow-multiple-hashes]
"""

import os
import re
import sys
import json
import argparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import td_correction
import webtd_js
from sqlite_compat import filter_schema, filter_insert, oracle_times
from webtd_site import GenError, emit_site, question_entry, write_solutions

RE_ORDER_BY = re.compile(r'\border\s+by\b', re.IGNORECASE)

def log(msg):
    print(msg, file=sys.stderr)


def load_data(data_dir):
    """Données SQLite de la page : schema.sql + insert.sql filtrés (sqlite_compat)."""
    schema = os.path.join(data_dir, "schema.sql")
    insert = os.path.join(data_dir, "insert.sql")
    if not os.path.exists(schema):
        raise GenError(f"schema.sql introuvable dans {data_dir}")
    insert_raw = open(insert, encoding="utf-8").read() if os.path.exists(insert) else ""
    schema_sql = filter_schema(open(schema, encoding="utf-8").read(), insert_raw)
    insert_sql = filter_insert(insert_raw)
    return oracle_times(schema_sql, insert_sql)


def oracle_text(sql):
    """Texte Oracle d'une variante, tel qu'un étudiant le saisirait : sans annotation noqa
    ni point-virgule final."""
    return td_correction._strip_noqa(sql).strip().rstrip(";").strip()


RE_QUERY_START = re.compile(r'^\s*(?:--[^\n]*\n\s*)*\(*\s*(select|with)\b', re.IGNORECASE)


def is_query(sql):
    """Vrai si la requête renvoie des lignes (SELECT / WITH ... SELECT). Les autres
    (CREATE, ALTER, INSERT, UPDATE, DELETE, COMMIT... = LDD/LMD/LCT) n'ont pas de
    résultat à comparer : la question est alors non évaluable (comme dans test-sql)."""
    return bool(RE_QUERY_START.match(oracle_text(sql)))


def run_queries(schema_sql, insert_sql, sqls, template_dir=None, oracle=None):
    """Exécute les variantes avec le moteur des pages (webtd-run.mjs), en un appel :
    dict texte Oracle → résultat (forme, empreintes, garde de déterminisme) ou {error}."""
    texts = sorted({oracle_text(s) for s in sqls})
    try:
        out = webtd_js.run(schema_sql, insert_sql, texts, reverse=True, web_root=template_dir,
                           oracle=oracle)
    except webtd_js.RunnerError as e:
        raise GenError(str(e))
    return dict(zip(texts, out["results"]))


def expected_label(q):
    """Libellé lisible du résultat attendu (« 1 attribut, 5 tuples »), sans balise."""
    raw = td_correction.format_expected(q).strip()
    # « [`A` : 14 tuples]{.expected}, [`B` : 18 tuples]{.expected} » → « A : 14 tuples, B : 18 tuples »
    parts = re.findall(r'\[(.*?)\]\{\.expected\}', raw)
    return ", ".join(p.replace("`", "") for p in parts) if parts else raw


def process_question(runs, q, allow_multiple):
    """Choisit la variante de référence, vérifie les annotations et le déterminisme, et
    rassemble les empreintes. `runs` : résultats de run_queries. Renvoie (entry, solution)."""
    num = q["num"]
    qid = "q" + num
    variants = q.get("variants", [])
    raw_sqls = [v["sql"] for v in variants if is_query(v.get("sql", ""))]
    if not raw_sqls:
        raise GenError(f"Q{num} : aucune requête SQL")

    # Variantes qui s'exécutent (dans l'ordre), comme dans le navigateur.
    working = []      # résultats de webtd-run.mjs
    working_raw = []  # SQL d'origine (Oracle) des mêmes variantes
    errors = []
    for raw in raw_sqls:
        r = runs[oracle_text(raw)]
        if "error" in r:
            errors.append(r["error"])
        else:
            working.append(r)
            working_raw.append(raw)
    if not working:
        raise GenError(f"Q{num} : aucune variante exécutable sous SQLite ({'; '.join(errors)})")

    ref = working[0]
    ref_ncols, ref_nrows = ref["ncols"], ref["nrows"]
    # Sur le SQL d'origine : la traduction peut ajouter un ORDER BY interne (parcours
    # en profondeur des requêtes hiérarchiques) qui ne rend pas la question ordonnée.
    order_sensitive = bool(RE_ORDER_BY.search(td_correction._strip_noqa(working_raw[0])))

    # Vérifier les annotations c:/t:.
    if q["cols"] is not None and q["cols"] != ref_ncols:
        raise GenError(f"Q{num} : c:{q['cols']} annoté, {ref_ncols} colonnes réelles")
    if q["rows"] is not None and q["rows"] != ref_nrows:
        raise GenError(f"Q{num} : t:{q['rows']} annoté, {ref_nrows} tuples réels")

    # Valeurs que les empreintes ne représentent pas de façon sûre (BLOB, non-fini, hors plage).
    for r in working:
        if "canonError" in r:
            raise GenError(f"Q{num} : {r['canonError']}")

    ref_sorted = ref["hashSorted"]
    ref_ordered = ref["hashOrdered"] if order_sensitive else None

    # Garde de déterminisme : PRAGMA reverse_unordered_selects doit laisser le hash trié
    # (et ordonné si pertinent) invariant.
    if ref["reverseSorted"] != ref_sorted:
        raise GenError(f"Q{num} : hash trié non déterministe (dépend de l'ordre d'insertion)")
    if order_sensitive and ref["reverseOrdered"] != ref_ordered:
        raise GenError(f"Q{num} : ORDER BY non total (ordre ambigu sur clés non uniques)")

    # Concordance des autres variantes fonctionnelles.
    hashes_sorted = [ref_sorted]
    for r in working[1:]:
        h = r["hashSorted"]
        if h != ref_sorted:
            if allow_multiple:
                if h not in hashes_sorted:
                    hashes_sorted.append(h)
            else:
                raise GenError(
                    f"Q{num} : variantes divergentes (hash trié différent) - "
                    f"utilisez --allow-multiple-hashes si intentionnel")

    entry = question_entry(
        num, q.get("description", ""), cols=ref_ncols, rows=ref_nrows, label=expected_label(q),
        order_sensitive=order_sensitive, hashes_sorted=hashes_sorted, hash_ordered=ref_ordered,
        difficulty=q.get("difficulty"), tags=q.get("tags", []),
        same_as=("q" + q["ref"]) if q.get("ref") else None)
    solution = {
        "id": qid,
        "num": num,
        "orderSensitive": order_sensitive,
        "expectedCols": ref_ncols,
        "expectedRows": ref_nrows,
        "hashesSorted": hashes_sorted,
        "hashOrdered": ref_ordered,
        # SQL exécuté par la page : traduit d'Oracle, ou le texte Oracle lui-même pour un script lu
        # par la session simulée (LDD : translated vaut null).
        "variants": [r["translated"] if r["translated"] is not None else oracle_text(raw)
                     for r, raw in zip(working, working_raw)],
        # Texte Oracle d'origine des mêmes variantes : les vérificateurs le notent comme une
        # saisie d'étudiant (contrôles stricts, traduction, notation de evaluator.js).
        "oracle": [oracle_text(raw) for raw in working_raw],
    }
    return entry, solution


def theory_entry(q, note):
    """Item non évaluable (énoncé seul) : en-tête sans SQL, question de cours, ou
    requête Oracle non transposable en SQLite. expectedCols=None → app.js le rend
    via renderTheory (pas d'éditeur, pas d'auto-évaluation)."""
    return question_entry(q["num"], q.get("description", ""), theory_note=note)


def session_expectations(parsed, data_script):
    """Questions LDD/LMD du corrigé (session-expect.mjs, un appel à Node) : dict numéro →
    attendu, ou {error}. Vide sans script Oracle des données."""
    if data_script is None:
        return {}
    questions = [item for section in parsed["sections"] for item in section["items"]
                 if item["type"] == "question"]
    try:
        return webtd_js.session("expected", data=data_script, questions=questions)["sessions"]
    except webtd_js.RunnerError as e:
        raise GenError(str(e))


def session_entry(q, e):
    """Question LDD/LMD (voir scripts/session-expect.mjs) : notée sur l'état de la base.
    `e` : son attendu. Renvoie (entrée publiée, solution du sidecar)."""
    if "error" in e:
        raise GenError(e["error"])
    entry = question_entry(q["num"], q.get("description", ""), label=expected_label(q) or None,
                           difficulty=q.get("difficulty"), tags=q.get("tags", []))
    entry.update(
        session={"requires": ["q" + n for n in e["requires"]], "mode": e["mode"],
                 "probes": e["probes"], "states": e["states"]},
    )
    if "result" in e:          # noté aussi sur le résultat de la dernière interrogation
        entry.update(e["result"])
    solution = {
        "id": entry["id"], "num": q["num"],
        # Instructions du corrigé, pour l'audit anti-fuite.
        "variants": e["statements"],
        "session": {"prefix": e["prefix"], "variants": e["variants"], "mode": e["mode"]},
    }
    return entry, solution


def graded_by_result(item, theory, sessions):
    """Vrai si la question est notée sur le résultat de ses variantes SELECT (ni cours, ni
    LDD/LMD simulée, ni modification sans script Oracle des données)."""
    variants = item.get("variants", [])
    if item["num"] in theory or not any(v.get("sql", "").strip() for v in variants):
        return False
    if item["num"] in sessions:
        return False
    return any(is_query(v.get("sql", "")) for v in variants)


def build_questions_json(parsed, data, meta, allow_multiple, oracle_only=None, theory=None,
                         data_script=None, template_dir=None):
    oracle_only = oracle_only or set()
    theory = theory or set()
    # Questions LDD/LMD, puis toutes les variantes notées sur leur résultat : un appel à Node
    # pour chacun.
    sessions = session_expectations(parsed, data_script)
    queries = [v["sql"] for section in parsed["sections"] for item in section["items"]
               if item["type"] == "question" and graded_by_result(item, theory, sessions)
               for v in item.get("variants", []) if is_query(v.get("sql", ""))]
    runs = run_queries(*data, queries, template_dir, data_script)
    sections_out = []
    solutions = []
    nquestions = 0
    for section in parsed["sections"]:
        items_out = []
        for item in section["items"]:
            t = item["type"]
            if t in ("instruction", "text"):
                items_out.append({"type": t, "text": item["text"]})
            elif t in ("remark", "remark_teacher"):
                continue  # jamais dans le sujet - non exposé aux étudiants
            elif t == "question":
                num = item["num"]
                has_query = any(is_query(v.get("sql", "")) for v in item.get("variants", []))
                # En-tête sans SQL, question LDD/LMD/LCT (non-SELECT), ou marquée
                # « de cours » → non évaluable (énoncé seul).
                has_sql = any(v.get("sql", "").strip() for v in item.get("variants", []))
                if num in theory or not has_sql:
                    items_out.append(theory_entry(
                        item, "Question de cours - pas d'auto-évaluation."))
                    continue
                if num in sessions:
                    # LDD / LMD (ALTER, CREATE, UPDATE, bloc…) ou dictionnaire : session simulée.
                    entry, solution = session_entry(item, sessions[num])
                    items_out.append(entry)
                    solutions.append(solution)
                    nquestions += 1
                    continue
                if not has_query:
                    # LDD / LMD / LCT sans script Oracle des données : pas de résultat à comparer.
                    items_out.append(theory_entry(
                        item, "Modification du schéma ou des données (LDD/LMD) : pas d'auto-évaluation ; "
                              "exécutez-la sous Oracle."))
                    continue
                # Requête Oracle non transposable : tolérée si déclarée, sinon erreur.
                try:
                    entry, solution = process_question(runs, item, allow_multiple)
                except GenError as e:
                    if num in oracle_only:
                        items_out.append(theory_entry(
                            item, "Requête Oracle - non auto-évaluable en ligne (à exécuter sous Oracle)."))
                        log(f"  Q{num} : non évaluable en SQLite ({e}) → rendue non évaluable")
                        continue
                    raise
                items_out.append(entry)
                solutions.append(solution)
                nquestions += 1
        # Ne conserver une section que si elle a du contenu.
        if items_out or section["name"]:
            sections_out.append({"name": section["name"], "items": items_out})

    questions = {
        "formatVersion": 1,
        "tdId": meta["td_id"],
        "tdLabel": meta["td_label"],
        "title": parsed.get("title", ""),
        "intro": parsed.get("intro", ""),
        "database": {
            "name": meta["db_name"],
            "schemaFile": "data/schema.sql",
            "insertFile": "data/insert.sql",
        },
        "canon": {"algo": "sha256", "specVersion": 1},
        "sections": sections_out,
    }
    return questions, solutions, nquestions


def leak_markers(parsed, solutions):
    """Textes du corrigé qui ne doivent apparaître nulle part dans le site : le SQL de
    toutes les questions du corrigé, notées ou non (cours, Oracle seul, LDD sans script
    des données), puis, pour les questions notées, variantes traduites, texte Oracle
    d'origine et script complet des questions de session."""
    markers = [("q" + item["num"], v["sql"])
               for section in parsed["sections"] for item in section["items"]
               if item["type"] == "question"
               for v in item.get("variants", []) if v.get("sql")]
    return markers + [(sol["id"], text)
                      for sol in solutions
                      for text in sol["variants"] + sol.get("oracle", []) + sol.get("session", {}).get("variants", [])
                      if text]


def main():
    ap = argparse.ArgumentParser(description="Génère un site web statique SQLite WASM pour un TD.")
    ap.add_argument("correction", metavar="CORRECTION.sql")
    ap.add_argument("--data-dir", required=True)
    ap.add_argument("--output", required=True, help="Répertoire du site (écrasé)")
    ap.add_argument("--td-id", required=True)
    ap.add_argument("--td-label", required=True)
    ap.add_argument("--template-dir",
                    default=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                                         "templates", "web-td"))
    ap.add_argument("--verify-out", default=None)
    ap.add_argument("--db-name", default=None)
    ap.add_argument("--allow-multiple-hashes", action="store_true")
    ap.add_argument("--manifest", default=None,
                    help="JSON facultatif : {\"oracleOnlyQuestions\":[...], \"theoryQuestions\":[...]}. "
                         "oracleOnly = tolère une question dont aucune variante ne tourne sous SQLite "
                         "(rendue non évaluable) ; theory = force l'énoncé seul.")
    ap.add_argument("--pdf", default=None,
                    help="Chemin du PDF du sujet à copier dans le site (facultatif). "
                         "Ignoré avec un avertissement si le fichier est absent.")
    ap.add_argument("--title", default=None,
                    help="Titre de la page (défaut : @title du corrigé, qui peut être l'intitulé "
                         "d'une partie du sujet plutôt que son titre).")
    ap.add_argument("--pdf-name", default="sujet.pdf",
                    help="Nom du PDF dans le site (défaut : sujet.pdf).")
    args = ap.parse_args()

    db_name = args.db_name or os.path.basename(os.path.normpath(args.data_dir))
    verify_dir = args.verify_out or os.path.join(
        os.path.dirname(os.path.normpath(args.output).rstrip("/")) or ".",
        "..", "web-verify", os.path.basename(os.path.normpath(args.output)))

    log(f"→ Parsing {args.correction}")
    parsed = td_correction.parse_sql(args.correction)
    if args.title:
        parsed["title"] = args.title

    log(f"→ Données SQLite depuis {args.data_dir}")
    schema_sql, insert_sql = load_data(args.data_dir)

    meta = {
        "td_id": args.td_id,
        "td_label": args.td_label,
        "db_name": db_name,
    }

    manifest = json.load(open(args.manifest, encoding="utf-8")) if args.manifest and os.path.exists(args.manifest) else {}
    oracle_only = set(str(x) for x in manifest.get("oracleOnlyQuestions", []))
    theory = set(str(x) for x in manifest.get("theoryQuestions", []))

    # Script Oracle des données : obligatoire, la page y lit le LDD saisi (session simulée) ; sans
    # lui, un CREATE TABLE passerait par SQLite, sans les contrôles d'Oracle.
    oracle_path = os.path.join(args.data_dir, "oracle.sql")
    if not os.path.exists(oracle_path):
        raise GenError(f"{oracle_path} absent : une page SQL lit le LDD dans la session simulée, "
                       "partie de ce script (voir scripts/sqlite_compat.py)")
    data_script = open(oracle_path, encoding="utf-8").read()

    log("→ Exécution des corrections et calcul des hashes")
    questions, solutions, nq = build_questions_json(
        parsed, (schema_sql, insert_sql), meta, args.allow_multiple_hashes, oracle_only, theory,
        data_script, args.template_dir)
    # Script Oracle des données : point de départ des questions LDD/LMD et du LDD saisi dans
    # une requête (la page le fait lire par la session simulée).
    if data_script is not None:
        questions["database"]["oracleFile"] = "data/oracle.sql"

    pdf_src = None
    if args.pdf:
        if os.path.isfile(args.pdf):
            questions["subjectPdf"] = args.pdf_name
            pdf_src = args.pdf
            log(f"→ Sujet PDF : {args.pdf} → {args.pdf_name}")
        else:
            log(f"⚠ PDF introuvable ({args.pdf}) - page générée sans lien vers le sujet")

    # Données SQLite-propres (filtrées) ; script Oracle : point de départ des questions
    # LDD/LMD, à charger tel quel sous Oracle par les étudiants.
    data_files = {"schema.sql": schema_sql, "insert.sql": insert_sql}
    if data_script is not None:
        data_files["oracle.sql"] = data_script
    log(f"→ Émission du site dans {args.output}, puis audit anti-fuite")
    emit_site(args.template_dir, args.output, questions, data_files, leak_markers(parsed, solutions), pdf_src)

    log(f"→ Émission du sidecar de vérification dans {verify_dir}")
    write_solutions(verify_dir, solutions)

    log(f"✓ OK - {nq} questions générées, site prêt dans {args.output}")


if __name__ == "__main__":
    try:
        main()
    except GenError as e:
        log(f"✗ ERREUR : {e}")
        sys.exit(1)
