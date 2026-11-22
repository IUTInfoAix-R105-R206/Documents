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

Seules des empreintes SHA-256 et les sondes sont publiées : jamais le corrigé.
Utilisé par generate-web-td.py (calcul), verify-web-td.mjs (rejeu en JavaScript) et
verify-oracle-session.py (mêmes scénarios rejoués sous Oracle).
"""

import hashlib
import re

from oracle_compat import _Rewriter
from oracle_session import Session, US, _family

# Variante (alternative) : sans libellé, « V1 », « Version … ». Tout autre bloc PROMPT d'une
# question (« Insertion invalide ») complète chacune de ses variantes.
RE_ALTERNATIVE = re.compile(r"^(?:V[0-9]+|Version\b)", re.IGNORECASE)
RE_QUERY = re.compile(r"^\s*\(*\s*(?:SELECT|WITH)\b", re.IGNORECASE)
RE_TABLE_COUNT = re.compile(r"`(\w+)`\s*:\s*([0-9]+)\s+tuples?")
MAX_PROBE_VALUES = 30


class SessionQuestionError(Exception):
    pass


def sha256(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def is_session_question(question):
    """Vraie pour une question LDD/LMD : du SQL, mais aucune requête d'interrogation."""
    sqls = [v.get("sql", "") for v in question.get("variants", [])]
    return any(s.strip() for s in sqls) and not any(RE_QUERY.match(s) for s in sqls)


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
    """Valeurs essayées pour une colonne : celles des données et du corrigé, leurs voisines."""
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
    return sorted(unique, key=lambda v: (str(type(v)), v))[:MAX_PROBE_VALUES]


def make_probes(start, end, question_text):
    """Instructions qui sondent les contraintes CHECK ajoutées par la question."""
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
    return probes


# ── États attendus ───────────────────────────────────────────────────────────


def fingerprint(session, probes):
    """Empreintes publiées : une par objet, une pour les sondes."""
    objects = {key: sha256(text) for key, text in sorted(session.canonical_state().items())}
    return {"objects": objects, "probes": sha256(US.join(session.probe(probes)))}


def _check_annotations(question, steps, session):
    """Les annotations du corrigé (t:, « `Table` : N tuples ») décrivent bien l'état obtenu."""
    num = question["num"]
    counts = RE_TABLE_COUNT.findall(question.get("raw_expected") or "")
    state = session.state()
    for table, n in counts:
        got = len(state.get(table.upper(), []))
        if got != int(n):
            raise SessionQuestionError(f"Q{num} : {table} annoté à {n} tuples, {got} obtenus")
    if question.get("rows") is not None and not counts:
        results = [s for s in steps if "rows" in s and RE_QUERY.match(s["sql"])]
        if not results or len(results[-1]["rows"]) != question["rows"]:
            got = len(results[-1]["rows"]) if results else "aucun résultat"
            raise SessionQuestionError(f"Q{num} : t:{question['rows']} annoté, {got} obtenus")


def expected(parsed, data_script, num):
    """Tout ce qu'il faut pour noter la question : prérequis, scripts, sondes, empreintes."""
    by_num = questions_by_num(parsed)
    question = by_num[num]
    if question.get("cols") is not None:
        raise SessionQuestionError(f"Q{num} : résultat attendu (c:) d'une question LDD/LMD non pris en charge")
    requires = prerequisites(parsed, num)
    prefix = [scripts(by_num[n])[0] for n in requires]
    variants = scripts(question)
    text = "\n".join(v["sql"] for v in question["variants"])
    probes, states = None, []
    for script in variants:
        start = start_session(data_script, prefix)
        steps = start.run(script)
        if probes is None:
            probes = make_probes(start_session(data_script, prefix), start, text)
            _check_annotations(question, steps, start)
        states.append(fingerprint(start, probes))
        start.close()
    return {"requires": requires, "prefix": prefix, "variants": variants, "probes": probes, "states": states}
