#!/usr/bin/env python3
"""verify-oracle-students.py - Confronte la page à Oracle sur des réponses d'étudiants.

Corpus : scripts/oracle-students/<ressource>-<td>.json, des réponses plausibles aux questions
d'un TD, justes (autrement écrites que le corrigé) ou fausses (erreurs courantes, syntaxe d'un
autre SGBD). Chacune est jouée sous Oracle et par le chemin de la page, puis comparée :
  - question notée sur une requête : acceptation ou refus, code ORA, résultat (canon.js) ;
  - question LDD/LMD, vue ou dictionnaire (session) : comme verify-oracle-session.py, après
    chaque instruction le code, le résultat, les tables et le dictionnaire, la réponse étant
    jouée après les prérequis de la question et, en mode « state », suivie de ses sondes (les
    autres modes comparent les instructions de la réponse elle-même).
Une réponse est « conforme » quand la page se comporte comme Oracle. Les écarts connus sont
déclarés dans scripts/oracle-students-known.json (clé : identifiant de la réponse) avec leur
famille (voir AUDIT) et leur nature (refusée, acceptée, codes, divergence…) ; un écart nouveau
est une erreur, de même qu'un écart connu qui change de nature, ou devenu conforme, pour que la
liste se vide à mesure des corrections. Une sortie de sqlplus illisible arrête le passage : ce
n'est jamais un verdict.

Usage : python3 scripts/verify-oracle-students.py [--td r2.06-td4] [--update-known] [--verbose]
  --update-known  réécrit la liste des écarts connus d'après ce passage (familles gardées).
Connexion : mêmes variables que test-sql.py. Attention : vide le schéma Oracle utilisé.
"""
import argparse
import datetime
import hashlib
import importlib.util
import json
import re
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_DIR = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))

import td_correction  # noqa: E402
import webtd_js  # noqa: E402

spec = importlib.util.spec_from_file_location("verify_session", SCRIPT_DIR / "verify-oracle-session.py")
vos = importlib.util.module_from_spec(spec)
sys.modules["verify_session"] = vos
spec.loader.exec_module(vos)
parity = vos.parity

CORPUS = SCRIPT_DIR / "oracle-students"
KNOWN = SCRIPT_DIR / "oracle-students-known.json"
RE_CODE = re.compile(r"^((?:ORA|SP2|PLS)-[0-9]+)")
RE_HOUR = re.compile(r"^\d{2}:\d{2}$")
RED, GREEN, YELLOW, NC = "\033[0;31m", "\033[0;32m", "\033[1;33m", "\033[0m"


def answer_id(td, answer):
    text = f"{td}|{answer['q']}|{' '.join(answer['sql'].split())}"
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]


def code(text):
    m = RE_CODE.match(text.strip())
    return m.group(1) if m else "non-ORA"


def nature(gap):
    """Nature d'un écart, qu'un écart connu doit garder : celle d'une requête est le début de sa
    description (codes, acceptée…, refusée…, divergence, ordre) ; celle d'une session, la suite
    des natures de ses instructions (session_nature)."""
    return gap.split(" :")[0]


def session_nature(problem):
    """Nature d'un écart d'instruction de session (verify-oracle-session.compare)."""
    if " : sortie sqlplus absente" in problem:
        raise Unreadable(f"Oracle n'a pas répondu : {short(problem, 200)}")
    m = re.search(r" : Oracle (.*?) \| session (.*)$", problem, re.DOTALL)
    if " : Oracle seul " in problem or not m:
        return "résultat" if m is None or " : Oracle seul " in problem else "autre"
    ora, page = (not x.startswith("accepte") for x in m.groups())
    return "codes" if ora and page else "acceptée par la page" if ora else "refusée par la page"


class Unreadable(SystemExit):
    """Oracle n'a pas répondu (sqlplus illisible) : aucun verdict possible."""


def short(text, n=110):
    return " ".join(str(text).split())[:n]


# ── Questions notées sur une requête ─────────────────────────────────────────

def compare_query(sql, ora, web):
    """None si la page se comporte comme Oracle, sinon la description de l'écart."""
    if "error" in ora and "error" in web:
        if code(ora["error"]) == code(web["error"]):
            return None
        return f"codes : Oracle {short(ora['error'], 90)} | page {short(web['error'], 120)}"
    if "error" in ora:
        return f"acceptée par la page, refusée par Oracle : {short(ora['error'], 100)}"
    if "error" in web:
        return f"refusée par la page, acceptée par Oracle : {short(web['error'], 120)}"
    status, detail = parity.compare_variant(sql, ora, web)
    return None if status in ("ok", "ex-aequo") else f"{status} : {short(detail, 160)}"


def readable(sqls, results):
    """Arrête le passage si Oracle n'a pas répondu à une requête."""
    for sql, r in zip(sqls, results):
        if "error" in r and r["error"].startswith("sortie sqlplus illisible"):
            raise Unreadable(f"Oracle n'a pas répondu ({r['error']}) pour « {short(sql, 80)} »")
    return results


def play_queries(engine, td_dir, answers):
    data_dir = td_dir / "data"
    engine.load_schema(data_dir)
    data = parity.gwt.load_data(str(data_dir))
    sqls = [a["sql"] for a in answers]
    # Format de date par défaut d'Oracle (DD-MON-RR), celui que simulent les pages.
    raw = parity.run_oracle_batch(engine, sqls, ["default"] * len(sqls))
    readable(sqls, raw)
    ora = parity.default_shape(data, raw)
    web = parity.default_shape(data, parity.run_web(data, sqls))
    gaps = [compare_query(s, o, w) for s, o, w in zip(sqls, ora, web)]
    # Heures d'Airbase : le format par défaut d'Oracle n'écrit que le jour, la page écrit HH:MM.
    # Ces réponses sont rejouées sous Oracle au format complet, et les heures comparées.
    hours = [i for i, (g, w) in enumerate(zip(gaps, web)) if g and "error" not in ora[i] and "error" not in w and
             any(isinstance(v, str) and RE_HOUR.match(v) for row in w["rows"] for v in row)]
    if hours:
        full = parity.with_page_shape(data, readable([sqls[i] for i in hours], parity.run_oracle_batch(engine, [sqls[i] for i in hours])))
        page = parity.run_web(data, [sqls[i] for i in hours])
        for i, o, w in zip(hours, full, page):
            gaps[i] = compare_query(sqls[i], o, w)
    return gaps


# ── Questions de session ─────────────────────────────────────────────────────

RE_SCENARIO = re.compile(r"^@@S (\d+) (\d+)@@\n(.*?)^@@E \1 \2@@$", re.MULTILINE | re.DOTALL)
# Tous les objets que peut créer une réponse ; un DROP qui échoue n'arrête pas les suivants.
CLEANUP = """BEGIN
  FOR o IN (SELECT object_name, object_type FROM user_objects
            WHERE object_type IN ('VIEW', 'MATERIALIZED VIEW', 'TABLE', 'SEQUENCE', 'SYNONYM',
                                  'PROCEDURE', 'FUNCTION', 'PACKAGE', 'TYPE', 'TRIGGER')
            ORDER BY DECODE(object_type, 'MATERIALIZED VIEW', 0, 'VIEW', 1, 'TABLE', 3, 2)) LOOP
    BEGIN
      EXECUTE IMMEDIATE 'DROP ' || o.object_type || ' "' || o.object_name || '"' ||
        CASE o.object_type WHEN 'TABLE' THEN ' CASCADE CONSTRAINTS PURGE' WHEN 'TYPE' THEN ' FORCE' END;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END LOOP;
END;
/
PURGE RECYCLEBIN;
"""
# Une instruction qui arrêterait sqlplus, lirait un fichier, attendrait une saisie ou changerait
# la session pour les scénarios suivants se joue à part, dans sa propre session.
RE_ALONE = re.compile(r"^\s*(EXIT|QUIT|@|START\b|STA\b|HOST\b|!|CONN(ECT)?\b|DISC(ONNECT)?\b|ACC(EPT)?\b|"
                      r"PAU(SE)?\b|SPO(OL)?\b|PASSW(ORD)?\b|SET\b|ALTER\s+SESSION\b)", re.IGNORECASE)
# Délai d'un appel à sqlplus pour tous les scénarios d'un TD (TD1 : environ 4 minutes).
TIMEOUT = 1200


def run_oracle_scenarios(engine, data, runs):
    """Joue sous Oracle, en une session sqlplus, les instructions de chaque scénario rejoué dans
    la session simulée (runs : listes de checks), en repartant chaque fois d'un schéma vidé et
    des données. Renvoie, pour chaque scénario, les résultats alignés sur ses checks."""
    out = [None] * len(runs)
    batch = [s for s, checks in enumerate(runs) if not any(RE_ALONE.match(c["sql"]) for c in checks)]
    for s, checks in enumerate(runs):
        if s not in batch:
            out[s] = vos.run_oracle(engine, data, checks, "default")
    parts = []
    for s in batch:
        # Réglages avant les données : chaque scénario les charge dans le même état.
        parts.append("WHENEVER SQLERROR CONTINUE\nROLLBACK;\nCLEAR BUFFER\n" + parity.SQLPLUS_SETTINGS + CLEANUP +
                     data + "\nCOMMIT;\n" + parity.SQLPLUS_SETTINGS)
        for i, c in enumerate(runs[s]):
            parts.append(vos.date_format(c, "default") + f"PROMPT @@S {s} {i}@@\n{c['sql']}" + ("\n" if c["describe"] else "\n/\n") +
                         f"PROMPT @@E {s} {i}@@\n")
        parts.append("ROLLBACK;\nCLEAR BUFFER\n")
    if batch:
        cmd = ["env", "NLS_LANG=AMERICAN_AMERICA.AL32UTF8"] + engine._sqlplus()
        output = engine._run(cmd, input="".join(parts) + "EXIT\n", timeout=TIMEOUT).stdout
        blocks = {(int(m.group(1)), int(m.group(2))): m.group(3) for m in RE_SCENARIO.finditer(output)}
        if batch and not blocks:
            raise Unreadable(f"Oracle n'a pas répondu (aucun scénario lu) : {short(output, 200)}")
        for s in batch:
            out[s] = [None if (s, i) not in blocks else
                      vos.parse_describe(blocks[(s, i)]) if c["describe"] else parity.parse_csv_block(blocks[(s, i)])
                      for i, c in enumerate(runs[s])]
    return out


def play_sessions(engine, td_dir, answers, expected):
    data = (td_dir / "data" / "oracle.sql").read_text(encoding="utf-8")
    scripts = []
    for a in answers:
        e = expected[a["q"][1:]]
        if "error" in e:
            raise SystemExit(f"{a['q']} : {e['error']}")
        start = "".join(f"{s}\nCOMMIT;\n" for s in e["prefix"])
        probes = "".join(f"\nSAVEPOINT ora__probe;\n{p};\nROLLBACK TO ora__probe;" for p in e["probes"])
        script = a["sql"].strip()
        if not script.endswith((";", "/")):
            script += ";"
        scripts.append(start + script + (probes if e["mode"] == "state" else ""))
    plays = webtd_js.session("play", dictionary=vos.DICTIONARY,
                             scenarios=[{"data": data, "script": s} for s in scripts])["plays"]
    oracle = run_oracle_scenarios(engine, data, [p["checks"] for p in plays])
    today = datetime.datetime.now(datetime.timezone.utc).date()
    days = sorted({str(today + datetime.timedelta(days=n)) for n in (-1, 0, 1)})
    results = []
    for run, theirs in zip(plays, oracle):
        checks = run["checks"]
        both = [i for i, (c, o) in enumerate(zip(checks, theirs))
                if o is not None and "error" not in o and vos.code(o) == vos.code(c["result"])]
        sets = [vos.shown(checks[i], rows, "default") for i in both
                for rows in (checks[i]["result"].get("rows", []), theirs[i]["rows"])]
        signed = webtd_js.session("signatures", days=days, sets=sets)["signatures"]
        signatures = {i: (signed[2 * k], signed[2 * k + 1]) for k, i in enumerate(both)}
        compared = vos.compare(checks, theirs, signatures)
        kinds = ["simulation"] * len(run["problems"]) + [session_nature(p) for p in compared]
        problems = run["problems"] + compared
        results.append(None if not problems else
                       f"session {'/'.join(dict.fromkeys(kinds))} : " + " ; ".join(short(p, 200) for p in problems[:2]))
    return results


# ── Programme ────────────────────────────────────────────────────────────────

def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--td", default="", help="corpus dont le nom contient ce texte (r2.06-td4)")
    ap.add_argument("--update-known", action="store_true", help="réécrit la liste des écarts connus")
    ap.add_argument("--verbose", action="store_true", help="affiche aussi les écarts connus")
    args = ap.parse_args()
    known_doc = json.loads(KNOWN.read_text(encoding="utf-8")) if KNOWN.exists() else {"known": {}}
    known = known_doc.get("known", {})
    engine = parity.test_sql.OracleEngine()
    seen, new, fixed, tolerated, total = {}, [], [], 0, 0

    for path in sorted(CORPUS.glob("*.json")):
        if args.td not in path.stem:
            continue
        corpus = json.loads(path.read_text(encoding="utf-8"))
        td = corpus["td"]
        td_dir = PROJECT_DIR / "docs" / td
        correction = next(td_dir.glob("*-correction.sql"))
        parsed = td_correction.parse_sql(correction)
        questions = [it for s in parsed["sections"] for it in s["items"] if it["type"] == "question"]
        oracle_data = td_dir / "data" / "oracle.sql"
        expected = {}
        if oracle_data.exists():
            expected = webtd_js.session("expected", data=oracle_data.read_text(encoding="utf-8"),
                                        questions=questions)["sessions"]
        answers = corpus["answers"]
        in_session = [a for a in answers if a["q"][1:] in expected]
        in_query = [a for a in answers if a["q"][1:] not in expected]
        gaps = dict(zip(map(id, in_query), play_queries(engine, td_dir, in_query) if in_query else []))
        if in_session:
            gaps.update(zip(map(id, in_session), play_sessions(engine, td_dir, in_session, expected)))
        print(f"\n=== {td} : {len(answers)} réponses ===")
        for a in answers:
            total += 1
            key = answer_id(td, a)
            gap = gaps[id(a)]
            seen[key] = {"td": td, "q": a["q"], "gap": gap}
            expected_nature = known.get(key, {}).get("ecart")
            label = f"{a['q']} « {short(a['sql'], 70)} »"
            if gap is None and key in known:
                fixed.append(key)
                print(f"  {YELLOW}↑{NC} {label} : conforme, à retirer des écarts connus ({known[key].get('famille', '?')})")
            elif gap is not None and key in known and expected_nature not in (None, nature(gap)):
                new.append(key)
                print(f"  {RED}✗{NC} {label} : écart connu ({expected_nature}) devenu autre : {gap}")
            elif gap is not None and key in known:
                tolerated += 1
                if args.verbose:
                    print(f"  {YELLOW}≈{NC} {label} [{known[key].get('famille', '?')}] : {gap}")
            elif gap is not None:
                new.append(key)
                print(f"  {RED}✗{NC} {label} : {gap}")

    if not total:
        print(f"{RED}Aucune réponse rejouée{NC} (--td {args.td!r} ne désigne aucun corpus de {CORPUS})")
        return 1
    print(f"\n{total} réponses : {total - len(new) - tolerated - len(fixed)} conformes, "
          f"{tolerated} écarts connus, {len(new)} écart(s) nouveau(x), {len(fixed)} devenu(s) conforme(s).")
    engine.cleanup_schema()
    if args.update_known:
        # Entrées des seuls corpus non rejoués (--td) : celles d'une réponse modifiée disparaissent.
        played = {s["td"] for s in seen.values()}
        kept = {k: v for k, v in known.items() if v["td"] not in played}
        for key, s in seen.items():
            if s["gap"] is not None:
                kept[key] = {"td": s["td"], "q": s["q"], "famille": known.get(key, {}).get("famille", "?"),
                             "ecart": nature(s["gap"])}
        known_doc["known"] = dict(sorted(kept.items(), key=lambda kv: (kv[1]["td"], kv[1]["q"], kv[0])))
        KNOWN.write_text(json.dumps(known_doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"Écarts connus réécrits : {KNOWN} ({len(kept)})")
        return 0
    return 1 if new or fixed else 0


if __name__ == "__main__":
    sys.exit(main())
