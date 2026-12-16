#!/usr/bin/env python3
"""Tests de l'exécution des corrigés par le moteur des pages (webtd-run.mjs, webtd_js.py), des
contrôles du générateur SQL qui en dépendent (process_question) et du calcul des questions
LDD/LMD (session-run.mjs, session-expect.mjs).

    python3 scripts/test-webtd-run.py
"""

import datetime
import importlib.util
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import webtd_js  # noqa: E402

_spec = importlib.util.spec_from_file_location("generate_web_td", os.path.join(HERE, "generate-web-td.py"))
gwt = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gwt)

GREEN, RED, NC = "\033[32m", "\033[31m", "\033[0m"
ok = ko = 0


def check(cond, msg):
    global ok, ko
    if cond:
        ok += 1
    else:
        ko += 1
        print(f"{RED}✗{NC} {msg}")


SCHEMA = "CREATE TABLE T (a INTEGER PRIMARY KEY, b INTEGER, h DATE);"
INSERT = "INSERT INTO T VALUES (1, 10, NULL); INSERT INTO T VALUES (2, 10, NULL); INSERT INTO T VALUES (3, 20, NULL);"

QUERIES = [
    "SELECT a, b FROM T",                                   # 0 ordinaire
    "SELECT a FROM T",                                      # 1 sans ORDER BY
    "SELECT b, COUNT(*) FROM T",                            # 2 refusée comme sous Oracle (ORA-00937)
    "SELECT 1e10 FROM DUAL",                                # 3 hors plage des empreintes
    "SELECT TO_DATE('18', 'HH24') FROM DUAL",               # 4 heure seule
    "SELECT NVL(NULL, 5) / 2 FROM DUAL",                    # 5 traduction Oracle
    "SELECT a FROM T ORDER BY a",                           # 6 ORDER BY total
]
out = webtd_js.run(SCHEMA, INSERT, QUERIES, reverse=True, rows=True,
                   rowsets=[(1, [["2026-01-01 18:30:00"], [None]])])
r = out["results"]

check(r[0]["ncols"] == 2 and r[0]["nrows"] == 3, f"forme de la requête ordinaire : {r[0]}")
check(r[0]["hashSorted"] == r[0]["reverseSorted"], "empreinte triée indépendante de l'ordre des lignes")
check(r[1]["hashSorted"] == r[1]["reverseSorted"] and r[1]["hashOrdered"] != r[1]["reverseOrdered"],
      "garde de déterminisme : lignes non ordonnées produites dans l'ordre inverse")
check(r[6]["hashOrdered"] == r[6]["reverseOrdered"], "ORDER BY total : empreinte ordonnée stable")
check(r[2].get("error", "").startswith("ORA-00937"), f"contrôle strict d'Oracle : {r[2]}")
check("hors plage" in r[3].get("canonError", ""), f"valeur hors plage signalée : {r[3]}")
check(r[4].get("rows") == [["18:00"]], f"heure seule réduite à HH:MM : {r[4].get('rows')}")
check(r[5].get("rows") == [[2.5]] and "ORA_NVL" in r[5]["translated"],
      f"traduction Oracle (NVL, division décimale) : {r[5]}")
check("rows" in r[0] and r[0]["rows"][0] == [1, 10], "lignes renvoyées avec rows=True")
check(out["rowsets"][0]["rows"] == [["2026-01-01 18:30:00"], [None]] or
      out["rowsets"][0]["rows"][1] == [None], "lignes venues d'Oracle mises sous la forme de la page")
check(len(out["rowsets"][0]["hashSorted"]) == 64, "empreinte des lignes venues d'Oracle")

# Sans Node : erreur claire.
saved = os.environ.get("NODE")
os.environ["NODE"] = "/inexistant/node"
try:
    webtd_js.run(SCHEMA, INSERT, ["SELECT 1 FROM DUAL"])
    check(False, "Node absent : une erreur était attendue")
except webtd_js.RunnerError as e:
    check("Node.js" in str(e), f"message sans Node : {e}")
finally:
    if saved is None:
        del os.environ["NODE"]
    else:
        os.environ["NODE"] = saved

# ── Algèbre : compilée par algebra.js, exécutée par engine.js comme dans la page ────────

# Heure Oracle : TO_DATE('18:30', 'HH24:MI') donne le 1er du mois courant à 18:30.
HOUR = datetime.date.today().strftime("%Y-%m-01 18:30:00")
ALG_INSERT = (f"INSERT INTO T VALUES (1, 10, '{HOUR}'); INSERT INTO T VALUES (2, 10, NULL); "
              "INSERT INTO T VALUES (3, 20, NULL);")
ALGEBRA = [
    "R1 := PROJECTION (T / b)",                                      # 0 doublons supprimés
    "R1 := SELECTION (T / b = 10)\nR2 := PROJECTION (R1 / a)",      # 1 deux étapes
    "R1 := PROJECTION (Inconnue / a)",                               # 2 erreur de compilation
    "R1 := SELECTION (T / a = 1)\nR2 := PROJECTION (R1 / h)",       # 3 heure, comme dans la page
]
alg = webtd_js.run(SCHEMA, ALG_INSERT, ALGEBRA, mode="algebra", reverse=True, rows=True)
a = alg["results"]
sql_twin = webtd_js.run(SCHEMA, ALG_INSERT, ["SELECT DISTINCT b FROM T"])["results"][0]
check(alg.get("catalog") == {"T": ["a", "b", "h"]}, f"catalogue du moteur, sans DUAL : {alg.get('catalog')}")
check(a[0].get("ncols") == 1 and a[0].get("nrows") == 2, f"projection sans doublons : {a[0]}")
check(a[0].get("hashSorted") == sql_twin["hashSorted"], "empreinte de l'algèbre = celle du SQL équivalent")
check("SELECT" in a[0].get("translated", ""), f"SQL compilé renvoyé : {a[0].get('translated')}")
check(sorted(a[1].get("rows", [])) == [[1], [2]] and a[1].get("reverseSorted") == a[1].get("hashSorted"),
      f"expression en deux étapes, garde de déterminisme : {a[1]}")
check(a[2].get("kind") == "algebra" and "Inconnue" in a[2].get("error", ""),
      f"erreur de compilation signalée comme telle : {a[2]}")
check(a[3].get("rows") == [["18:30"]], f"heure réduite à HH:MM comme dans la page : {a[3].get('rows')}")
check("catalog" not in out, "pas de catalogue en mode SQL")

# Générateur d'algèbre : un résultat par bloc, rangé par question.
_spec_alg = importlib.util.spec_from_file_location("generate_web_td_algebra",
                                                   os.path.join(HERE, "generate-web-td-algebra.py"))
gwa = importlib.util.module_from_spec(_spec_alg)
_spec_alg.loader.exec_module(gwa)
cat, by_id = gwa.run_algebra(None, SCHEMA + " CREATE TABLE G (v NUMBER);",
                             ALG_INSERT + " INSERT INTO G VALUES (1e10);",
                             [{"id": "q1", "blocks": [ALGEBRA[0], ALGEBRA[2]]},
                              {"id": "q2", "blocks": ["R1 := PROJECTION (G / v)"]}])
check(set(cat) == {"G", "T"}, f"catalogue renvoyé au générateur : {cat}")
check(by_id["q1"][0] == {"ncols": 1, "nrows": 2, "hashSorted": a[0]["hashSorted"], "stable": True},
      f"bloc exécuté : {by_id['q1'][0]}")
check(by_id["q1"][1]["kind"] == "algebra", f"bloc qui ne compile pas : {by_id['q1'][1]}")
check("hors plage" in by_id["q2"][0].get("error", ""), f"valeur que le générateur refuse de publier : {by_id['q2']}")


# ── process_question : contrôles du générateur sur les résultats du moteur ──────────────

def question(*sqls, cols=None, rows=None):
    return {"num": "1", "variants": [{"sql": s} for s in sqls], "cols": cols, "rows": rows,
            "ref": None, "value": None, "description": ""}


runs = gwt.run_queries(SCHEMA, INSERT, QUERIES + ["SELECT a, b FROM T WHERE a > 0", "SELECT a FROM T ORDER BY b"])
# Garde « ORDER BY non total » : SQLite n'inverse pas les ex æquo d'un tri ; on simule ici
# un résultat dont l'ordre change, pour tester le refus du générateur.
runs["SELECT a FROM T ORDER BY b"] = dict(runs["SELECT a FROM T ORDER BY b"], reverseOrdered="autre")


def gen_error(q, allow=False):
    try:
        gwt.process_question(runs, q, allow)
        return None
    except gwt.GenError as e:
        return str(e)


entry, sol = gwt.process_question(runs, question("SELECT b, COUNT(*) FROM T", "SELECT a, b FROM T;",
                                                 "SELECT a, b FROM T WHERE a > 0", cols=2, rows=3), False)
check(entry["expectedCols"] == 2 and entry["expectedRows"] == 3 and len(entry["hashesSorted"]) == 1,
      f"référence = première variante qui s'exécute : {entry}")
check(sol["oracle"] == ["SELECT a, b FROM T", "SELECT a, b FROM T WHERE a > 0"],
      f"texte Oracle des variantes retenues, sans point-virgule : {sol['oracle']}")
check(entry["hashesSorted"][0] == runs["SELECT a, b FROM T"]["hashSorted"], "empreinte publiée = celle du moteur")
check("t:2 annoté, 3 tuples" in (gen_error(question("SELECT a, b FROM T", rows=2)) or ""), "annotation t: contrôlée")
check("c:1 annoté, 2 colonnes" in (gen_error(question("SELECT a, b FROM T", cols=1)) or ""), "annotation c: contrôlée")
check("ORDER BY non total" in (gen_error(question("SELECT a FROM T ORDER BY b")) or ""), "ORDER BY non total refusé")
check(gen_error(question("SELECT a FROM T ORDER BY a")) is None, "ORDER BY total accepté")
check("hors plage" in (gen_error(question("SELECT 1e10 FROM DUAL")) or ""), "valeur hors plage refusée")
check("aucune variante exécutable" in (gen_error(question("SELECT b, COUNT(*) FROM T")) or ""),
      "aucune variante exécutable")
check("variantes divergentes" in (gen_error(question("SELECT a, b FROM T", "SELECT a FROM T")) or ""),
      "variantes divergentes refusées")
e2, _ = gwt.process_question(runs, question("SELECT a, b FROM T", "SELECT a FROM T"), True)
check(len(e2["hashesSorted"]) == 2, "--allow-multiple-hashes garde les deux empreintes")
check(gwt.is_query("-- commentaire\n(SELECT 1 FROM DUAL);  -- noqa: AM04") and not gwt.is_query("UPDATE T SET b = 1"),
      "reconnaissance des requêtes d'interrogation")

# ── Questions LDD/LMD : session-expect.mjs par session-run.mjs ──────────────────────────

DATA = "CREATE TABLE P (id NUMBER PRIMARY KEY, prix NUMBER);\nINSERT INTO P VALUES (1, 10);\nINSERT INTO P VALUES (2, 20);"


def q(num, sql, requires=(), rows=None, cols=None, raw=None):
    return {"num": num, "variants": [{"sql": sql, "label": ""}], "requires": list(requires),
            "rows": rows, "cols": cols, "raw_expected": raw}


QS = [
    q("1", "SELECT * FROM P"),                                                     # pas de session
    q("2", "ALTER TABLE P ADD CONSTRAINT ck_prix CHECK (prix > 5);"),              # état + sondes
    q("3", "UPDATE P SET prix = prix * 2;", requires=["2"], raw="`P` : 2 tuples"),
    q("4", "DELETE FROM P;", raw="`P` : 1 tuples"),                                # annotation fausse
    q("5", "UPDATE P SET prix = 0;", requires=["9"]),                              # prérequis inconnu
    q("6", "UPDATE P SET prix = 1;", requires=["1"]),                              # prérequis sans session
    q("7", "SELECT table_name FROM User_Tables", cols=1),                          # dictionnaire
]
S = webtd_js.session("expected", data=DATA, questions=QS)["sessions"]
check(sorted(S) == ["2", "3", "4", "5", "6", "7"], f"questions de session reconnues : {sorted(S)}")
check(S["2"]["mode"] == "state" and len(S["2"]["states"]) == 1 and set(S["2"]["states"][0]["objects"]) == {"P"},
      f"état attendu par table : {S['2']}")
check(any("SET PRIX = 5 " in p for p in S["2"]["probes"]) and S["2"]["probes"][0] == "UPDATE P SET PRIX = NULL WHERE ID = 1",
      f"sondes de la contrainte CHECK ajoutée (valeur du corrigé, NULL d'abord) : {S['2']['probes'][:3]}")
check(S["3"]["requires"] == ["2"] and S["3"]["prefix"] == [QS[1]["variants"][0]["sql"]], "prérequis rejoués")
check("P annoté à 1 tuples, 0 obtenus" in S["4"].get("error", ""), f"annotation contrôlée : {S['4']}")
check("prérequis Q9 inconnu" in S["5"].get("error", ""), f"prérequis inconnu : {S['5']}")
check("ne modifie pas la base" in S["6"].get("error", ""), f"prérequis sans session : {S['6']}")
check(S["7"]["mode"] == "result" and S["7"]["result"]["expectedCols"] == 1 and S["7"]["states"] == [],
      f"interrogation du dictionnaire notée sur son résultat : {S['7']}")
check(S["2"]["statements"] == ["ALTER TABLE P ADD CONSTRAINT ck_prix CHECK (prix > 5)"],
      f"instructions du corrigé pour l'audit anti-fuite : {S['2']['statements']}")

# LDD dans un corrigé : avec le script Oracle des données (data/oracle.sql), le générateur le
# fait lire par la session simulée, comme la page ; sans lui, par le chemin des requêtes.
ORACLE = ("CREATE TABLE T (a NUMBER(4) PRIMARY KEY, b NUMBER(4), h DATE);\n"
          "INSERT INTO T VALUES (1, 10, NULL);\nINSERT INTO T VALUES (2, 10, NULL);\nCOMMIT;")
LDD = ["CREATE TABLE Z (a);\nSELECT 1 FROM DUAL",
       "CREATE VIEW V AS SELECT a FROM T;\nSELECT COUNT(*) FROM V"]
with_session = webtd_js.run(SCHEMA, INSERT, LDD, rows=True, oracle=ORACLE)["results"]
check(with_session[0].get("error", "").startswith("ORA-02263"),
      f"générateur : colonne sans type refusée par la session : {with_session[0]}")
check(with_session[1].get("rows") == [[2]], f"générateur : vue lue dans la session : {with_session[1]}")
# Garde de déterminisme (reverse) : le script est rejoué par la session, lignes à l'envers.
rev = webtd_js.run(SCHEMA, INSERT, ["CREATE VIEW V AS SELECT a FROM T;\nSELECT a FROM V",
                                    "CREATE VIEW V AS SELECT a FROM T;\nSELECT a FROM V ORDER BY a"],
                   reverse=True, oracle=ORACLE)["results"]
check(rev[0].get("hashSorted") == rev[0].get("reverseSorted")
      and rev[0].get("hashOrdered") != rev[0].get("reverseOrdered"),
      f"générateur : garde de déterminisme rejouée par la session : {rev[0]}")
check(rev[1].get("hashOrdered") == rev[1].get("reverseOrdered"), f"générateur : ORDER BY stable par la session : {rev[1]}")
# Une erreur du rejeu à l'envers n'est pas effacée : le résultat de la variante est une erreur.
flaky = webtd_js.run(SCHEMA, INSERT, [
    "CREATE VIEW V AS SELECT a FROM T;\nSELECT a FROM V WHERE (SELECT CASE WHEN a = 1 THEN 0 "
    "ELSE TO_NUMBER('bad') END FROM T FETCH FIRST 1 ROW ONLY) = 1"], reverse=True, oracle=ORACLE)["results"]
check("ORA-01722" in flaky[0].get("error", ""), f"générateur : erreur du rejeu à l'envers remontée : {flaky[0]}")
# Générateur complet (generate-web-td.py), jusqu'à l'émission du site et l'audit anti-fuite : un
# corrigé qui contient du LDD, lu par la session (translated: null).
import subprocess, tempfile  # noqa: E401,E402
with tempfile.TemporaryDirectory() as tmp:
    data = os.path.join(tmp, "data")
    os.makedirs(data)
    for name, text in (("schema.sql", SCHEMA), ("insert.sql", INSERT), ("oracle.sql", ORACLE)):
        open(os.path.join(data, name), "w", encoding="utf-8").write(text)
    corr = os.path.join(tmp, "td-correction.sql")
    open(corr, "w", encoding="utf-8").write(
        "-- @title Essai\n\n-- @section S\n\n-- Q1 - c:1, t:2\n-- Les valeurs de a, par une vue.\nPROMPT \"Q1\";\n\n"
        "SELECT a FROM T;\nCREATE VIEW V AS SELECT a FROM T;\nSELECT a FROM V ORDER BY a;\n")
    proc = subprocess.run([sys.executable, os.path.join(HERE, "generate-web-td.py"), corr, "--data-dir", data,
                           "--output", os.path.join(tmp, "site"), "--td-id", "essai", "--td-label", "Essai",
                           "--verify-out", os.path.join(tmp, "verify")], capture_output=True, text=True)
    check(proc.returncode == 0, f"générateur complet, corrigé avec LDD : {proc.stderr[-1500:]}")
    if proc.returncode == 0:
        import json  # noqa: E402
        sol = json.load(open(os.path.join(tmp, "verify", "solutions.json"), encoding="utf-8"))["solutions"][0]
        check(all(isinstance(v, str) and v for v in sol["variants"]), f"variantes du sidecar : {sol['variants']}")
without = webtd_js.run(SCHEMA, INSERT, LDD[1:], rows=True)["results"]
check(without[0].get("rows") == [[3]], f"générateur sans oracle.sql : base de la page : {without[0]}")

print(f"{GREEN if ko == 0 else RED}{ok}/{ok + ko} OK{NC} - exécution des corrigés par le moteur des pages.")
sys.exit(0 if ko == 0 else 1)
