#!/usr/bin/env python3
"""Questions LDD/LMD des pages web : point de départ, états attendus, sondes.

Une question dont le corrigé ne contient aucune requête d'interrogation (ALTER, CREATE,
UPDATE, bloc BEGIN … END…) est notée sur l'ÉTAT de la base qu'elle produit, jamais sur
le texte de la réponse :

    - point de départ : les données d'origine (data/oracle.sql), puis les réponses aux
      questions de sa balise `-- @requires Q11, Q19` (et à leurs propres prérequis), chacune
      suivie de COMMIT. Dans le navigateur, ce sont les réponses de l'étudiant, et la
      question reste bloquée tant qu'elles ne sont pas réussies ;
    - état attendu : `canonical_state()` de la session (oracle_session.py) après la réponse,
      une empreinte par table ou vue ;
    - sondes : modifications essayées puis annulées (`probe()`), qui jugent les contraintes
      CHECK ajoutées par la question quel que soit leur nom ou leur écriture.

Trois modes :
    - « state » : toutes les tables et vues sont comparées (TD1 : ALTER, UPDATE…) ;
    - « views » : la question crée des vues (TD6 Q1-Q8). Seules les vues sont jugées, sur
      une session où ne sont rejouées que les instructions CREATE / DROP VIEW de la réponse :
      les insertions de démonstration, libres, ne comptent pas ;
    - « result » : interrogation du dictionnaire (TD6 Q12-Q19), exécutable dans la seule
      session : aucun état comparé.
Une question annotée `c:` est en plus notée sur le résultat de sa dernière requête
d'interrogation, comme une question ordinaire (empreintes de webtd_canon).

Seules des empreintes SHA-256 et les sondes sont publiées : jamais le corrigé.
Utilisé par generate-web-td.py (calcul), verify-web-td.mjs (rejeu en JavaScript) et
verify-oracle-session.py (mêmes scénarios rejoués sous Oracle).
"""

import hashlib
import re

import webtd_canon as canon
from oracle_compat import _Rewriter
from oracle_session import Session, US, _Parser, _condition_columns, _family, split_script

# Variante (alternative) : sans libellé, « V1 », « Version … ». Tout autre bloc PROMPT d'une
# question (« Insertion invalide ») complète chacune de ses variantes.
RE_ALTERNATIVE = re.compile(r"^(?:V[0-9]+|Version\b)", re.IGNORECASE)
RE_QUERY = re.compile(r"^\s*\(*\s*(?:SELECT|WITH)\b", re.IGNORECASE)
RE_TABLE_COUNT = re.compile(r"`(\w+)`\s*:\s*([0-9]+)\s+tuples?")
RE_DICTIONARY = re.compile(r"\bUSER_(?:TABLES|TAB_COLUMNS|CONSTRAINTS|CONS_COLUMNS|OBJECTS|VIEWS)\b", re.IGNORECASE)
RE_VIEW_DDL = re.compile(r"^\s*(?:CREATE\s+(?:OR\s+REPLACE\s+)?VIEW|DROP\s+VIEW)\b", re.IGNORECASE)
RE_ORDER_BY = re.compile(r"\border\s+by\b", re.IGNORECASE)
MAX_PROBE_VALUES = 30


class SessionQuestionError(Exception):
    pass


def sha256(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def is_session_question(question):
    """Question qui demande la session : LDD/LMD (aucune variante ne commence par une
    interrogation), ou interrogation du dictionnaire de données."""
    sqls = [v.get("sql", "") for v in question.get("variants", [])]
    if not any(s.strip() for s in sqls):
        return False
    return not any(RE_QUERY.match(s) for s in sqls) or any(RE_DICTIONARY.search(s) for s in sqls)


def mode(question):
    sqls = [v.get("sql", "") for v in question.get("variants", [])]
    if any(RE_QUERY.match(s) for s in sqls):
        return "result"
    if any(RE_VIEW_DDL.match(st) for s in sqls for st in split_script(s)):
        return "views"
    return "state"


def view_statements(script):
    """Instructions notées en mode « views » (jumeau : session-grade.js)."""
    return "\n".join(f"{st}\n/" for st in split_script(script) if RE_VIEW_DDL.match(st))


def scripts(question):
    """Un script complet par variante, blocs annexes compris."""
    variants = question["variants"]
    alternatives = [v for v in variants if not v.get("label") or RE_ALTERNATIVE.match(v["label"])]
    extras = [v["sql"] for v in variants if v not in alternatives]
    return ["\n".join([v["sql"], *extras]) for v in alternatives]


def questions_by_num(parsed):
    return {item["num"]: item for section in parsed["sections"] for item in section["items"]
            if item["type"] == "question"}


def prerequisites(parsed, num):
    """Prérequis de la question, transitifs, dans l'ordre du sujet."""
    by_num = questions_by_num(parsed)
    order = list(by_num)
    found, todo = set(), list(by_num[num].get("requires", []))
    while todo:
        n = todo.pop()
        if n not in by_num:
            raise SessionQuestionError(f"Q{num} : prérequis Q{n} inconnu")
        if order.index(n) >= order.index(num):
            raise SessionQuestionError(f"Q{num} : le prérequis Q{n} doit la précéder")
        if not is_session_question(by_num[n]):
            raise SessionQuestionError(f"Q{num} : le prérequis Q{n} ne modifie pas la base")
        if n not in found:
            found.add(n)
            todo.extend(by_num[n].get("requires", []))
    return [n for n in order if n in found]


def start_session(data_script, prefix):
    """Session au point de départ : données d'origine, puis chaque prérequis validé."""
    session = Session()
    for script in [data_script, *prefix]:
        session.run(script)
        session.execute("COMMIT")
    return session


# ── Sondes ───────────────────────────────────────────────────────────────────


def _literals(text):
    """Chaînes et nombres écrits dans un texte SQL."""
    out = []
    for kind, value, _, _ in _Rewriter(text).t:
        if kind == "str" and len(value) >= 2:
            out.append(value[1:-1].replace("''", "'"))
        elif kind == "num":
            out.append(float(value) if "." in value or "e" in value.lower() else int(value))
    return out


def _number(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return int(number) if number.is_integer() else number


def _sql_value(value, col):
    if value is None:
        return "NULL"
    family = _family(col)
    if family == "number":
        number = _number(value)
        return repr(number) if number is not None else "'" + str(value).replace("'", "''") + "'"
    if family == "date":
        return f"TO_DATE('{str(value)[:10]}', 'YYYY-MM-DD')"
    return "'" + str(value).replace("'", "''") + "'"


def _candidates(col, data, literals):
    """Valeurs essayées pour une colonne : NULL, celles des données et du corrigé, leurs voisines."""
    values = []
    if _family(col) == "number":
        for v in [*data, *literals]:
            n = _number(v)
            if n is not None:
                values += [n, n - 1, n + 1]
        values += [0, -1]
    elif _family(col) == "text":
        for v in [*data, *literals]:
            if isinstance(v, str):
                values += [v, v.lower()]
        values.append("ZZZ")
    unique = []
    for v in values:
        if v not in unique:
            unique.append(v)
    # NULL : accepté par un CHECK, refusé par une vue WITH CHECK OPTION (la ligne en sortirait).
    return [None] + sorted(unique, key=lambda v: (str(type(v)), v))[:MAX_PROBE_VALUES]


def _view_probes(end, literals):
    """Vues WITH CHECK OPTION : modifications de leur première ligne."""
    probes = []
    for view in end.views:
        if not view["check"]:
            continue
        simple = end._simple_select(_Parser(view["text"]))
        base = simple["table"]
        shown = [c["key"] for c in view["cols"]]
        keys = next((c["cols"] for c in base["cons"] if c["type"] == "P"), [])
        # La clé primaire n'est pas modifiée : la ligne visée resterait sinon à identifier, et
        # Oracle contrôle l'unicité après WITH CHECK OPTION (limite de oracle_session.py).
        columns = [k for k in _condition_columns(base, simple["cond"] or "") if k in shown and k not in keys]
        rows = end._rows(f"SELECT * FROM [{view['name']}]")
        if not rows or not all(k in shown for k in keys):
            continue
        row = rows[0]
        where = " AND ".join(f"{k} = {_sql_value(row[shown.index(k)], next(c for c in base['cols'] if c['key'] == k))}"
                             for k in keys)
        for key in columns:
            col = next(c for c in base["cols"] if c["key"] == key)
            data = sorted({r[shown.index(key)] for r in rows if r[shown.index(key)] is not None},
                          key=lambda v: (str(type(v)), v))
            for value in _candidates(col, data, literals):
                probes.append(f"UPDATE {view['name']} SET {key} = {_sql_value(value, col)} WHERE {where}")
    return probes


def make_probes(start, end, question_text):
    """Instructions qui sondent les contraintes CHECK ajoutées par la question, et les vues
    WITH CHECK OPTION."""
    before = {(t["key"], c["cond"]) for t in start.tables for c in t["cons"]
              if c["type"] == "C" and not c["notnull"]}
    literals = _literals(question_text)
    probes = []
    for table in end.tables:
        added = [c for c in table["cons"] if c["type"] == "C" and not c["notnull"]
                 and (table["key"], c["cond"]) not in before]
        columns = []
        for c in added:
            columns += [k for k in c["cols"] if k not in columns]
        if not columns:
            continue
        rows = end._rows(f"SELECT * FROM [{table['name']}] ORDER BY rowid")
        keys = next((c["cols"] for c in table["cons"] if c["type"] == "P"), [])
        names = [c["key"] for c in table["cols"]]
        for key in columns:
            col = next(c for c in table["cols"] if c["key"] == key)
            data = sorted({row[names.index(key)] for row in rows if row[names.index(key)] is not None},
                          key=lambda v: (str(type(v)), v))
            for value in _candidates(col, data, literals):
                if rows and keys:
                    row = rows[0]
                    where = " AND ".join(
                        f"{k} = {_sql_value(row[names.index(k)], next(c for c in table['cols'] if c['key'] == k))}"
                        for k in keys)
                    probes.append(f"UPDATE {table['name']} SET {key} = {_sql_value(value, col)} WHERE {where}")
                else:
                    filler = {"number": "1", "text": "'Z'", "date": "TO_DATE('2000-01-01', 'YYYY-MM-DD')"}
                    values = [_sql_value(value, col) if c["key"] == key else filler[_family(c)]
                              for c in table["cols"]]
                    probes.append(f"INSERT INTO {table['name']} ({', '.join(names)}) VALUES ({', '.join(values)})")
    return probes + _view_probes(end, literals)


# ── États attendus ───────────────────────────────────────────────────────────


def graded_objects(session, how):
    """Textes canoniques notés : tout l'état, les seules vues, ou rien."""
    if how == "result":
        return {}
    views = {v["key"] for v in session.views}
    return {k: t for k, t in session.canonical_state().items() if how == "state" or k in views}


def fingerprint(session, probes, how):
    """Empreintes publiées : une par objet, une pour les sondes."""
    objects = {key: sha256(text) for key, text in sorted(graded_objects(session, how).items())}
    return {"objects": objects, "probes": sha256(US.join(session.probe(probes)))}


def last_result(steps):
    """Dernier résultat d'une requête d'interrogation (pas d'un DESCRIBE)."""
    results = [s for s in steps if "rows" in s and RE_QUERY.match(s["sql"])]
    return results[-1] if results else None


def _check_annotations(question, steps, session):
    """Les annotations du corrigé (t:, « `Table` : N tuples ») décrivent bien l'état obtenu."""
    num = question["num"]
    counts = RE_TABLE_COUNT.findall(question.get("raw_expected") or "")
    state = session.state()
    for table, n in counts:
        got = len(state.get(table.upper(), []))
        if got != int(n):
            raise SessionQuestionError(f"Q{num} : {table} annoté à {n} tuples, {got} obtenus")
    result = last_result(steps)
    if question.get("rows") is not None and not counts:
        if not result or len(result["rows"]) != question["rows"]:
            got = len(result["rows"]) if result else "aucun résultat"
            raise SessionQuestionError(f"Q{num} : t:{question['rows']} annoté, {got} obtenus")
    if question.get("cols") is not None:
        if not result or len(result["cols"]) != question["cols"]:
            got = len(result["cols"]) if result else "aucun résultat"
            raise SessionQuestionError(f"Q{num} : c:{question['cols']} annoté, {got} obtenus")


def graded_script(script, how):
    """Script rejoué pour juger l'état (le résultat, lui, vient toujours du script entier)."""
    return view_statements(script) if how == "views" else script


def expected(parsed, data_script, num):
    """Tout ce qu'il faut pour noter la question : prérequis, scripts, sondes, empreintes,
    et résultat attendu si la question est annotée c:."""
    by_num = questions_by_num(parsed)
    question = by_num[num]
    how = mode(question)
    requires = prerequisites(parsed, num)
    prefix = [scripts(by_num[n])[0] for n in requires]
    variants = scripts(question)
    text = "\n".join(v["sql"] for v in question["variants"])
    probes, states, results = None, [], []
    for script in variants:
        full = start_session(data_script, prefix)
        steps = full.run(script)
        if probes is None:
            _check_annotations(question, steps, full)
        result = last_result(steps)
        if question.get("cols") is not None:
            ordered = bool(RE_ORDER_BY.search(result["sql"]))
            try:
                results.append((canon.hash_result(len(result["cols"]), result["rows"], False, strict=True),
                                canon.hash_result(len(result["cols"]), result["rows"], True, strict=True)
                                if ordered else None, ordered, len(result["cols"]), len(result["rows"])))
            except canon.CanonError as e:
                raise SessionQuestionError(f"Q{num} : {e}")
        if how == "views":
            full.close()
            full = start_session(data_script, prefix)
            full.run(graded_script(script, how))
        if probes is None:
            probes = make_probes(start_session(data_script, prefix), full, text) if how != "result" else []
        state = fingerprint(full, probes, how)
        if state not in states:
            states.append(state)
        full.close()
    out = {"requires": requires, "prefix": prefix, "variants": variants, "probes": probes,
           "states": [] if how == "result" else states, "mode": how}
    if results:
        out["result"] = {
            "hashesSorted": list(dict.fromkeys(r[0] for r in results)), "hashOrdered": results[0][1],
            "orderSensitive": results[0][2], "expectedCols": results[0][3], "expectedRows": results[0][4],
        }
    return out
