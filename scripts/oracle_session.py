#!/usr/bin/env python3
"""Session Oracle simulée sur SQLite : LDD, LMD, transactions, dictionnaire de données.

Moitié Python d'un JUMEAU : `templates/web-td/js/oracle-session.js` fait exactement la
même chose dans le navigateur (parité : scripts/test-oracle-session.mjs ; conformité à
Oracle, instruction par instruction : scripts/verify-oracle-session.py).

SQLite ne sait ni modifier une contrainte ou un type (selon sa version), ni contrôler
les types, ni tenir un dictionnaire. La session garde donc son propre catalogue Oracle
(colonnes, types, contraintes nommées, vues) et en déduit le SQLite :
    - ALTER TABLE : le catalogue change puis la table est recréée avec ses données ;
    - types, NOT NULL, CHECK : déclencheurs (erreurs ORA, arrondi NUMBER(p,s), fonctions
      Oracle utilisables dans un CHECK) ;
    - PRIMARY KEY, UNIQUE, FOREIGN KEY : contraintes SQLite ;
    - vue simple sur une table : modifiable, WITH CHECK OPTION et READ ONLY respectés ;
    - User_Tables, User_Tab_Columns, User_Constraints, User_Cons_Columns, User_Objects,
      User_Views : tables temporaires recalculées après chaque LDD ;
    - un LDD valide la transaction, même s'il échoue ; un LMD ouvre une transaction ;
      un bloc BEGIN … END; est annulé en entier à la première erreur.

Ce qui n'est pas simulé est refusé avec un message explicite, jamais exécuté autrement.

Limite connue : SQLite contrôle l'unicité ligne à ligne, Oracle en fin d'instruction ;
« UPDATE T SET cle = cle + 1 » peut donc être refusé (ORA-00001) à tort, et, à travers
une vue WITH CHECK OPTION, l'unicité est contrôlée avant la condition de la vue.
Limite connue : un nombre rangé sans TO_CHAR dans une colonne de texte prend le format
SQLite (« 0.5 », « 1.0 ») et non celui d'Oracle (« .5 », « 1 »).
"""

import copy
import re
import sqlite3

from webtd_canon import canon_cell

from oracle_compat import (
    ORACLE_FUNCTIONS, ORACLE_SETUP_SQL, _Rewriter, _TOKEN_RE, check_oracle,
    register_oracle_functions, translate_oracle,
)

NOT_SIMULATED = "non simulé : "

_RESERVED = frozenset("""
    ACCESS ADD ALL ALTER AND ANY AS ASC BETWEEN BY CHECK COLUMN CONNECT CREATE CURRENT DATE
    DEFAULT DELETE DESC DISTINCT DROP ELSE EXISTS FOR FROM GRANT GROUP HAVING IN INDEX INSERT
    INTERSECT INTO IS LEVEL LIKE MINUS MODE NOT NULL NUMBER OF ON OPTION OR ORDER PRIOR RAW
    ROW ROWID ROWNUM ROWS SELECT SET SIZE START TABLE THEN TO TRIGGER UNION UNIQUE UPDATE
    USER VALUES VARCHAR VARCHAR2 VIEW WHERE WITH
""".split())

_INTEGER_TYPES = ("INTEGER", "INT", "SMALLINT")
_DECIMAL_TYPES = ("NUMBER", "NUMERIC", "DECIMAL", "DEC")
_FLOAT_TYPES = ("FLOAT", "REAL", "BINARY_FLOAT", "BINARY_DOUBLE")
_TEXT_TYPES = ("VARCHAR2", "VARCHAR", "NVARCHAR2", "CHAR", "NCHAR")

# Commandes SQL*Plus : elles se terminent à la fin de la ligne.
_COMMAND_RE = re.compile(
    r"(?:PROMPT|REM|REMARK|EXIT|QUIT|DESC|DESCRIBE|SHOW|COLUMN|SPOOL)(?=[ \t;\r\n]|$)[^\n]*"
    r"|SET[ \t]+(?!TRANSACTION\b|CONSTRAINTS?\b)[^\n]*",
    re.IGNORECASE,
)
_SLASH_RE = re.compile(r"/[ \t\r]*(?:\n|$)")
_IDENT_RE = re.compile(r"^[A-Za-z_À-ɏ][A-Za-z0-9_$#À-ɏ]*$")

DICTIONARY = (
    ("User_Tables", ("table_Name", "tablespace_Name")),
    ("User_Tab_Columns", ("table_Name", "column_Name", "data_Type", "data_Length",
                          "data_Precision", "data_Scale", "nullable", "column_Id")),
    ("User_Constraints", ("constraint_Name", "constraint_Type", "table_Name", "search_Condition",
                          "r_Constraint_Name", "status", "deferrable", "deferred")),
    ("User_Cons_Columns", ("constraint_Name", "table_Name", "column_Name", "position")),
    ("User_Objects", ("object_Name", "object_Type", "status")),
    ("User_Views", ("view_Name", "text")),
)
_DICTIONARY_KEYS = tuple(name.upper() for name, _ in DICTIONARY)

US, RS, GS = "\x1f", "\x1e", "\x1d"     # séparateurs de webtd_canon


class SessionError(Exception):
    pass


def split_script(text):
    """Découpe un script SQL*Plus en instructions (sans « ; » final ni « / »)."""
    out = []
    pos, n = 0, len(text)
    while pos < n:
        m = _TOKEN_RE.match(text, pos)
        if m.lastgroup in ("ws", "comment") or m.group() == ";":
            pos = m.end()
            continue
        line_start = text.rfind("\n", 0, pos) + 1
        at_line_start = not text[line_start:pos].strip()
        if at_line_start:
            slash = _SLASH_RE.match(text, pos)
            if slash:
                pos = slash.end()
                continue
        command = _COMMAND_RE.match(text, pos)
        if command:
            out.append(re.sub(r"[\s;]+$", "", command.group()))
            pos = command.end()
            continue
        block = m.group().upper() in ("BEGIN", "DECLARE")
        start = end = pos
        while pos < n:
            m = _TOKEN_RE.match(text, pos)
            if m.lastgroup in ("ws", "comment"):
                pos = m.end()
                continue
            if not block and m.group() == ";":
                pos = m.end()
                break
            if m.group() == "/":
                line_start = text.rfind("\n", 0, pos) + 1
                slash = _SLASH_RE.match(text, pos)
                if slash and not text[line_start:pos].strip():
                    pos = slash.end()
                    break
            pos = end = m.end()
        out.append(text[start:end])
    return out


def _quote(name):
    return f"[{name}]"


def _literal(value):
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def _raise(message):
    return f"SELECT RAISE(ABORT, {_literal(message)})"


class _Parser(_Rewriter):
    """Lecture séquentielle des jetons d'une instruction."""

    def __init__(self, sql):
        super().__init__(sql)
        self.k = 0
        self.end = len(self.t)

    def done(self):
        return self.k >= self.end

    def peek(self, *words):
        """Les prochains jetons sont-ils ces mots, dans cet ordre ?"""
        return all(self.k + i < self.end and self.is_word(self.k + i, w) for i, w in enumerate(words))

    def accept(self, *words):
        if self.peek(*words):
            self.k += len(words)
            return True
        return False

    def accept_op(self, op):
        if self.k < self.end and self.is_op(self.k, op):
            self.k += 1
            return True
        return False

    def expect(self, *words):
        if not self.accept(*words):
            raise SessionError(f"ORA-00905: missing keyword - {' '.join(words)} attendu")

    def finish(self):
        if not self.done():
            raise SessionError(f"ORA-03048: SQL reserved word or symbol is not syntactically valid"
                               f" - « {self.t[self.k][1]} » inattendu")

    def name(self, error="ORA-00904: invalid identifier"):
        if self.done() or self.t[self.k][0] not in ("id", "qid"):
            raise SessionError(error)
        kind, text = self.t[self.k][:2]
        if kind == "id" and text.upper() in _RESERVED:
            if "ORA-00903" in error:
                raise SessionError(error)
            hint = " - sous Oracle, ADD et MODIFY s'écrivent sans COLUMN" if text.upper() == "COLUMN" else ""
            raise SessionError(f'ORA-03050: invalid identifier: "{text.upper()}" is a reserved word{hint}')
        if kind == "qid":
            text = text[1:-1]
            if not _IDENT_RE.match(text):
                raise SessionError(error)
        self.k += 1
        return text

    def parenthesized(self):
        """Bornes (début, fin) du contenu du groupe parenthésé courant."""
        if self.done() or not self.is_op(self.k, "("):
            raise SessionError("ORA-00906: missing left parenthesis")
        m = self.match_paren(self.k, self.end)
        if m is None:
            raise SessionError("ORA-00907: missing right parenthesis")
        bounds = self.k + 1, m
        self.k = m + 1
        return bounds

    def text(self, a, b):
        return self.src[self.t[a][2]:self.t[b - 1][3]] if a < b else ""

    def names(self):
        a, b = self.parenthesized()
        out = []
        for x, y in self.split_top(a, b):
            if y - x != 1 or self.t[x][0] not in ("id", "qid"):
                raise SessionError("ORA-00904: invalid identifier")
            out.append(self.t[x][1].strip('"'))
        return out

    def sub(self, a, b):
        part = copy.copy(self)
        part.k, part.end = a, b
        return part


def _parse_type(p):
    if p.done() or p.t[p.k][0] != "id":
        raise SessionError("ORA-02263: need to specify the datatype for this column")
    name = p.t[p.k][1].upper()
    p.k += 1
    args = []
    if not p.done() and p.is_op(p.k, "("):
        a, b = p.parenthesized()
        for x, y in p.split_top(a, b):
            if x < y and p.t[x][1] == "*":
                args.append(None)
            elif x < y and re.match(r"^[0-9]+$", p.t[x][1]):
                args.append(int(p.t[x][1]))
            else:
                raise SessionError("ORA-02017: integer value required")
    spec = {"type": name, "size": None, "precision": None, "scale": None}
    if name in _INTEGER_TYPES:
        spec.update(type="NUMBER", scale=0)
    elif name in _DECIMAL_TYPES:
        spec["type"] = "NUMBER"
        if args:
            if args[0] is not None and not 1 <= args[0] <= 38:
                raise SessionError("ORA-01727: numeric precision specifier is out of range (1 to 38)")
            spec.update(precision=args[0], scale=args[1] if len(args) > 1 else 0)
        elif name != "NUMBER":
            spec["scale"] = 0
    elif name in _FLOAT_TYPES:
        if name in ("FLOAT", "REAL"):
            spec.update(type="FLOAT", precision=args[0] if args else 63 if name == "REAL" else 126)
    elif name in _TEXT_TYPES:
        if name == "VARCHAR":
            spec["type"] = "VARCHAR2"
        if args:
            size = args[0] or 0
        elif name in ("CHAR", "NCHAR"):
            size = 1
        else:
            raise SessionError("ORA-00906: missing left parenthesis - la taille est obligatoire")
        if size < 1:
            raise SessionError("ORA-01723: zero-length columns are not allowed")
        if size > (2000 if name in ("CHAR", "NCHAR") else 4000):
            raise SessionError("ORA-00910: specified length too long for its datatype")
        spec["size"] = size
    elif name not in ("DATE", "TIMESTAMP", "CLOB"):
        raise SessionError(f"ORA-00902: invalid datatype - {name}")
    return spec


def _display_type(col):
    kind = col["type"]
    if col["size"] is not None:
        return f"{kind}({col['size']})"
    if kind == "FLOAT":
        return f"FLOAT({col['precision']})"
    if kind == "NUMBER":
        precision, scale = col["precision"], col["scale"]
        if precision is None and scale is None:
            return kind
        if precision is None:
            precision = 38
        return f"NUMBER({precision},{scale})" if scale else f"NUMBER({precision})"
    return "TIMESTAMP(6)" if kind == "TIMESTAMP" else kind


def _data_length(col):
    kind = col["type"]
    if col["size"] is not None:
        return col["size"] * 2 if kind in ("NCHAR", "NVARCHAR2") else col["size"]
    return {"DATE": 7, "TIMESTAMP": 11, "CLOB": 4000, "BINARY_FLOAT": 4, "BINARY_DOUBLE": 8}.get(kind, 22)


def _family(col):
    if col["type"] in ("NUMBER", "FLOAT", "BINARY_FLOAT", "BINARY_DOUBLE"):
        return "number"
    if col["type"] in ("DATE", "TIMESTAMP"):
        return "date"
    return "text"


def _find(items, name):
    key = name.upper()
    for item in items:
        if item["key"] == key:
            return item
    return None


def _column(table, name):
    col = _find(table["cols"], name)
    if col is None:
        raise SessionError(f'ORA-00904: "{name.upper()}": invalid identifier')
    return col


def _condition_columns(table, cond):
    words = [text.strip('"').upper() for kind, text, _, _ in _Rewriter(cond).t if kind in ("id", "qid")]
    return [c["key"] for c in table["cols"] if c["key"] in words]


class Session:
    """Une session : une base vide au départ, puis run(script) ou execute(instruction)."""

    def __init__(self):
        self.conn = sqlite3.connect(":memory:", isolation_level=None)
        register_oracle_functions(self.conn)
        self.function_error = None
        # Deux différences de sqlite3 avec sql.js, effacées ici : il masque le message d'une
        # fonction en échec, et distingue les entiers (sql.js renvoie toujours un réel).
        for name, fn in ORACLE_FUNCTIONS.items():
            self.conn.create_function(name, fn.__code__.co_argcount, self._recording(fn), deterministic=True)
        self.conn.executescript(ORACLE_SETUP_SQL)
        self._sql("PRAGMA legacy_alter_table = ON")
        self.tables = []
        self.views = []
        self.serial = 8000
        self.in_transaction = False
        for name, cols in DICTIONARY:
            self._sql(f"CREATE TEMP TABLE {name} ({', '.join(_quote(c) for c in cols)})")
        self._sql("PRAGMA foreign_keys = ON")

    def _recording(self, fn):
        def call(*args):
            try:
                value = fn(*args)
                return float(value) if isinstance(value, int) else value
            except Exception as e:
                self.function_error = str(e)
                raise
        return call

    # ── Accès à SQLite ───────────────────────────────────────────────────────

    def _sql(self, sql):
        self.function_error = None
        try:
            cur = self.conn.execute(sql)
            rows = [list(r) for r in cur.fetchall()]
            cols = [d[0] for d in cur.description] if cur.description else []
            cur.close()
            return cols, rows
        except (sqlite3.Error, sqlite3.Warning) as e:
            raise SessionError(self.function_error or str(e))

    def _rows(self, sql):
        return self._sql(sql)[1]

    def close(self):
        self.conn.close()

    # ── Point d'entrée ───────────────────────────────────────────────────────

    def run(self, script):
        """Exécute un script comme SQL*Plus : une erreur n'arrête pas la suite."""
        return [self.execute(statement) for statement in split_script(script)]

    def execute(self, statement):
        """Exécute une instruction : {sql, cols, rows} ou {sql, error}."""
        out = {"sql": statement}
        try:
            result = self._dispatch(statement)
        except SessionError as e:
            out["error"] = str(e)
        else:
            if result is not None:
                out["cols"], out["rows"] = result
        return out

    def _dispatch(self, statement):
        command = _COMMAND_RE.match(statement)
        if command:
            m = re.match(r"^DESC(?:RIBE)?\s+(\S+?)\s*;?$", statement, re.IGNORECASE)
            if m:
                return self._describe(m.group(1).strip('"'))
            if re.match(r"^DESC", statement, re.IGNORECASE):
                raise SessionError("SP2-0565: Illegal identifier.")
            return None
        p = _Parser(statement)
        if p.done():
            return None
        if p.peek("SELECT") or p.peek("WITH") or p.is_op(0, "("):
            return self._query(statement)
        if p.peek("INSERT") or p.peek("UPDATE") or p.peek("DELETE"):
            return self._dml(statement)
        if p.accept("COMMIT"):
            p.accept("WORK")
            p.finish()
            return self._commit()
        if p.accept("ROLLBACK"):
            p.accept("WORK")
            if p.accept("TO"):
                p.accept("SAVEPOINT")
                name = p.name()
                p.finish()
                if not self.in_transaction:
                    raise SessionError(f"ORA-01086: savepoint '{name.upper()}' never established")
                try:
                    self._sql(f"ROLLBACK TO {_quote(name.upper())}")
                except SessionError:
                    raise SessionError(f"ORA-01086: savepoint '{name.upper()}' never established")
                return None
            p.finish()
            return self._rollback()
        if p.accept("SAVEPOINT"):
            name = p.name()
            p.finish()
            self._begin()
            self._sql(f"SAVEPOINT {_quote(name.upper())}")
            return None
        if p.peek("BEGIN"):
            return self._block(p)
        if p.accept("CREATE"):
            replace = p.accept("OR", "REPLACE")
            if p.accept("VIEW"):
                return self._ddl(lambda: self._create_view(p, replace))
            if p.accept("TABLE") and not replace:
                return self._ddl(lambda: self._create_table(p))
        elif p.accept("ALTER"):
            if p.accept("TABLE"):
                return self._ddl(lambda: self._alter_table(p))
            if p.accept("SESSION"):
                return None
        elif p.accept("DROP"):
            if p.accept("TABLE"):
                return self._ddl(lambda: self._drop_table(p))
            if p.accept("VIEW"):
                return self._ddl(lambda: self._drop_view(p))
        elif p.accept("TRUNCATE"):
            if p.accept("TABLE"):
                return self._ddl(lambda: self._truncate(p))
        elif p.peek("DECLARE"):
            raise SessionError(NOT_SIMULATED + "bloc PL/SQL avec DECLARE")
        else:
            raise SessionError(f"SP2-0734: unknown command beginning « {p.t[0][1]} »")
        words = " ".join(text for _, text, _, _ in p.t[:3])
        raise SessionError(NOT_SIMULATED + words.upper())

    # ── Transactions ─────────────────────────────────────────────────────────

    def _begin(self):
        if not self.in_transaction:
            self._sql("BEGIN")
            self.in_transaction = True

    def _commit(self):
        if self.in_transaction:
            try:
                self._sql("COMMIT")
            except SessionError as e:
                self._sql("ROLLBACK")
                self.in_transaction = False
                if "FOREIGN KEY constraint failed" in str(e):
                    raise SessionError("ORA-02091: transaction rolled back - clé étrangère différée violée (ORA-02291)")
                raise
            self.in_transaction = False

    def _rollback(self):
        if self.in_transaction:
            self._sql("ROLLBACK")
            self.in_transaction = False

    def _block(self, p):
        p.expect("BEGIN")
        if not (p.end > 1 and p.is_op(p.end - 1, ";") and p.is_word(p.end - 2, "END")):
            raise SessionError("ORA-06550: PLS-00103 - un bloc se termine par « END; »")
        body_end = p.end - 2
        words = " ".join(text.upper() for _, text, _, _ in p.t[p.k:body_end])
        # Boucle de nettoyage des scripts du cours : suppression de toutes les vues.
        if re.match(r"^FOR (\S+) IN \( SELECT VIEW_NAME FROM USER_VIEWS \) LOOP EXECUTE IMMEDIATE"
                    r" 'DROP VIEW \"' \|\| \1 \. VIEW_NAME \|\| '\"' ; END LOOP ;$", words):
            return self._ddl(self._drop_all_views)
        statements, start, depth = [], p.k, 0
        for m in range(p.k, body_end):
            if p.is_op(m, "("):
                depth += 1
            elif p.is_op(m, ")"):
                depth -= 1
            elif depth == 0 and p.is_op(m, ";"):
                if start < m:
                    statements.append((start, m))
                start = m + 1
        if start < body_end:
            raise SessionError("ORA-06550: PLS-00103 - « ; » attendu avant END")
        if not statements:
            raise SessionError("ORA-06550: PLS-00103 - un bloc vide contient au moins NULL;")
        for a, b in statements:
            if p.is_word(a, "SELECT", "WITH"):
                raise SessionError("ORA-06550: PLS-00428: an INTO clause is expected in this SELECT statement")
            if p.is_word(a, "CREATE", "ALTER", "DROP", "TRUNCATE", "DESC", "DESCRIBE"):
                raise SessionError("ORA-06550: PLS-00103 - pas de LDD ni de commande SQL*Plus dans un bloc")
            if not p.is_word(a, "INSERT", "UPDATE", "DELETE", "COMMIT", "ROLLBACK", "SAVEPOINT", "NULL"):
                raise SessionError(f"{NOT_SIMULATED}{p.t[a][1].upper()} dans un bloc PL/SQL"
                                   " (seuls LMD et contrôle de transaction le sont)")
        self._begin()
        self._sql("SAVEPOINT ora__block")
        try:
            for a, b in statements:
                if p.is_word(a, "NULL"):
                    continue
                self._dispatch(p.text(a, b))
                if not self.in_transaction:     # COMMIT ou ROLLBACK : le travail suivant repart de là
                    self._begin()
                    self._sql("SAVEPOINT ora__block")
        except SessionError:
            if self.in_transaction:
                try:
                    self._sql("ROLLBACK TO ora__block")
                    self._sql("RELEASE ora__block")
                except SessionError:
                    self._rollback()
            raise
        self._sql("RELEASE ora__block")
        return None

    # ── Interrogation et LMD ─────────────────────────────────────────────────

    def _query(self, statement):
        error = check_oracle(statement)
        if error:
            raise SessionError(error)
        tokens = _Rewriter(statement)
        depth = 0
        for m in range(len(tokens.t)):
            depth += tokens.is_op(m, "(") - tokens.is_op(m, ")")
            # SQLite accepte « WITH … DELETE » : Oracle non, et le LMD échapperait à la transaction.
            if depth == 0 and tokens.is_word(m, "INSERT", "UPDATE", "DELETE"):
                raise SessionError("ORA-00928: SELECT keyword missing")
        # DEFERRABLE : colonne de User_Constraints, mais mot réservé de SQLite.
        for kind, text, a, b in reversed(_Rewriter(statement).t):
            if kind == "id" and text.upper() == "DEFERRABLE":
                statement = f"{statement[:a]}[{text}]{statement[b:]}"
        try:
            return self._sql(translate_oracle(statement))
        except SessionError as e:
            raise SessionError(self._explain(str(e)))

    def _dml(self, statement):
        error = check_oracle(statement)
        if error:
            raise SessionError(error)
        p = _Parser(statement)
        verb = p.t[0][1].upper()
        p.k = 1
        if verb == "INSERT":
            if not p.accept("INTO"):
                raise SessionError("ORA-00925: missing INTO keyword")
        elif verb == "DELETE":
            if not p.accept("FROM"):            # FROM est facultatif sous Oracle
                statement = "DELETE FROM " + statement[p.t[0][3]:]
        named = p.k
        target = p.name("ORA-00903: invalid table name")
        if verb in ("UPDATE", "DELETE") and not p.done() and p.t[p.k][0] == "id":
            if p.t[p.k][1].upper() not in ("SET", "WHERE", "AS", "RETURNING"):
                # « UPDATE table alias » : SQLite exige AS.
                statement = f"{p.src[:p.t[named][3]]} AS {p.src[p.t[p.k][2]:]}"
                if verb == "DELETE" and named == 1:
                    statement = "DELETE FROM " + statement[p.t[0][3]:]
        if target.upper() in _DICTIONARY_KEYS:
            raise SessionError("ORA-01031: insufficient privileges - le dictionnaire ne se modifie pas")
        if not _find(self.tables, target) and not _find(self.views, target):
            raise SessionError(f'ORA-00942: table or view "{target.upper()}" does not exist')
        self._begin()
        try:
            self._sql(translate_oracle(statement))
        except SessionError as e:
            raise SessionError(self._explain(str(e), verb, target, p))
        return None

    def _explain(self, message, verb=None, target=None, p=None):
        """Message SQLite → erreur Oracle."""
        if re.match(r"^(ORA|SP2|PLS)-", message):
            return message
        m = re.match(r"^UNIQUE constraint failed: (.+)$", message)
        if m:
            parts = [x.strip().split(".") for x in m.group(1).split(",")]
            table = _find(self.tables, parts[0][0])
            keys = sorted(x[-1].upper() for x in parts)
            for c in table["cons"] if table else []:
                if c["type"] in ("P", "U") and sorted(c["cols"]) == keys:
                    return f"ORA-00001: unique constraint ({c['key']}) violated"
            return "ORA-00001: unique constraint violated"
        if "FOREIGN KEY constraint failed" in message:
            parent = verb == "DELETE"
            table = _find(self.tables, target) if target else None
            if verb == "UPDATE" and table:
                referenced = [k for t in self.tables for c in t["cons"]
                              if c["type"] == "R" and c["ref"] == table["key"] for k in c["refcols"]]
                words = [text.upper() for _, text, _, _ in p.t[p.k:]]
                changed = words[:words.index("WHERE")] if "WHERE" in words else words
                parent = any(k in changed for k in referenced)
            return ("ORA-02292: integrity constraint violated - child record found" if parent
                    else "ORA-02291: integrity constraint violated - parent key not found")
        m = re.search(r"no such table: (?:main\.|temp\.)?(\S+)", message)
        if m:
            return f'ORA-00942: table or view "{m.group(1).upper()}" does not exist'
        m = re.search(r"no such column: (\S+)", message) or re.search(r"has no column named (\S+)", message)
        if m:
            return f'ORA-00904: "{m.group(1).strip("[]").upper()}": invalid identifier'
        if "ambiguous column name" in message:
            return "ORA-00918: column ambiguously defined"
        m = (re.search(r"has ([0-9]+) columns but ([0-9]+) values", message)
             or re.search(r"^([0-9]+) values for ([0-9]+) columns", message))
        if m:
            first, second = int(m.group(1)), int(m.group(2))
            values, cols = (first, second) if "values for" in message else (second, first)
            return "ORA-00913: too many values" if values > cols else "ORA-00947: not enough values"
        if "because it is a view" in message:
            view = _find(self.views, target) if target else None
            if verb == "INSERT" and view and view["virtual"]:
                return "ORA-01733: virtual column not allowed here"
            return "ORA-01732: data manipulation operation not legal on this view"
        return message

    # ── LDD : validation implicite, atomicité ────────────────────────────────

    def _ddl(self, action):
        self._commit()
        saved = copy.deepcopy((self.tables, self.views, self.serial))
        self._sql("PRAGMA foreign_keys = OFF")
        self._sql("BEGIN")
        try:
            action()
            self._refresh_dictionary()
            self._sql("COMMIT")
        except SessionError as e:
            self._sql("ROLLBACK")
            self.tables, self.views, self.serial = saved
            raise SessionError(self._explain(str(e)))
        finally:
            self._sql("PRAGMA foreign_keys = ON")
        return None

    def _system_name(self):
        self.serial += 1
        return f"SYS_C00{self.serial}"

    def _table(self, name):
        table = _find(self.tables, name)
        if table is None:
            raise SessionError(f'ORA-00942: table or view "{name.upper()}" does not exist')
        return table

    def _check_free_name(self, name):
        if (name.upper() in ("DUAL",) + _DICTIONARY_KEYS or name.upper().startswith(("ORA__", "SQLITE_"))
                or _find(self.tables, name) or _find(self.views, name)):
            raise SessionError("ORA-00955: name is already used by an existing object")

    def _referencing(self, table, key=None):
        return [(t, c) for t in self.tables for c in t["cons"]
                if c["type"] == "R" and c["ref"] == table["key"]
                and (key is None or sorted(c["refcols"]) == sorted(key["cols"]))]

    # ── Colonnes et contraintes ──────────────────────────────────────────────

    def _constraint_body(self, p, col, name):
        """Corps d'une contrainte (de colonne si col est fourni, sinon de table)."""
        c = {"key": name.upper() if name else None, "cols": [], "cond": None, "notnull": False,
             "ref": None, "refcols": [], "action": None, "deferrable": False, "deferred": False}
        if col and p.accept("NOT", "NULL"):
            c.update(type="C", cols=[col], notnull=True)
        elif p.accept("PRIMARY", "KEY"):
            c.update(type="P", cols=[col] if col else [x.upper() for x in p.names()])
        elif p.accept("UNIQUE"):
            c.update(type="U", cols=[col] if col else [x.upper() for x in p.names()])
        elif p.accept("CHECK"):
            a, b = p.parenthesized()
            for m in range(a, b):
                if p.is_word(m, "SELECT"):
                    raise SessionError("ORA-02251: subquery not allowed here")
                if p.is_word(m, "SYSDATE"):
                    raise SessionError("ORA-02436: date or system variable wrongly specified in CHECK constraint")
            if a == b:
                raise SessionError("ORA-00936: missing expression")
            c.update(type="C", cond=p.text(a, b), column=col)
        elif (col and p.peek("REFERENCES")) or (not col and p.accept("FOREIGN", "KEY")):
            c.update(type="R", cols=[col] if col else [x.upper() for x in p.names()])
            p.expect("REFERENCES")
            c["ref"] = p.name("ORA-00903: invalid table name").upper()
            if not p.done() and p.is_op(p.k, "("):
                c["refcols"] = [x.upper() for x in p.names()]
            if p.accept("ON", "DELETE"):
                if p.accept("CASCADE"):
                    c["action"] = "CASCADE"
                elif p.accept("SET", "NULL"):
                    c["action"] = "SET NULL"
                else:
                    raise SessionError("ORA-00905: missing keyword - CASCADE ou SET NULL attendu")
        else:
            raise SessionError("ORA-00904: invalid identifier - contrainte attendue")
        while True:
            if p.accept("NOT", "DEFERRABLE"):
                c["deferrable"] = False
            elif p.accept("DEFERRABLE"):
                c["deferrable"] = True
            elif p.accept("INITIALLY", "DEFERRED"):
                c.update(deferrable=True, deferred=True)
            elif p.accept("INITIALLY", "IMMEDIATE"):
                c["deferred"] = False
            elif not p.accept("ENABLE"):
                break
        if c["deferrable"] and c["type"] != "R":
            raise SessionError(NOT_SIMULATED + "DEFERRABLE ailleurs que sur une clé étrangère")
        return c

    def _column_tail(self, p, col, constraints):
        """DEFAULT et contraintes qui suivent un nom de colonne et son type."""
        nullable = None
        while not p.done():
            if p.accept("DEFAULT"):
                start, depth = p.k, 0
                while not p.done():
                    if depth == 0 and (p.peek("CONSTRAINT") or p.peek("PRIMARY") or p.peek("UNIQUE")
                                       or p.peek("CHECK") or p.peek("REFERENCES") or p.peek("NOT", "NULL")
                                       or (p.k > start and p.peek("NULL"))):
                        break
                    depth += p.is_op(p.k, "(") - p.is_op(p.k, ")")
                    p.k += 1
                if start == p.k:
                    raise SessionError("ORA-00936: missing expression")
                text = p.text(start, p.k)
                col["default"] = None if text.upper() == "NULL" else text
            elif p.accept("NULL"):
                nullable = True
            else:
                name = p.name() if p.accept("CONSTRAINT") else None
                c = self._constraint_body(p, col["key"], name)
                if c["notnull"]:
                    nullable = False
                constraints.append(c)
        return nullable

    def _element(self, p, cols, constraints):
        """Élément de CREATE TABLE ou de ALTER TABLE … ADD."""
        if p.done():
            raise SessionError("ORA-00904: invalid identifier")
        if p.accept("CONSTRAINT"):
            constraints.append(self._constraint_body(p, None, p.name()))
        elif p.peek("PRIMARY") or p.peek("UNIQUE") or p.peek("CHECK") or p.peek("FOREIGN"):
            constraints.append(self._constraint_body(p, None, None))
        else:
            name = p.name()
            col = {"key": name.upper(), "name": name, "default": None, **_parse_type(p)}
            cols.append(col)
            self._column_tail(p, col, constraints)
        p.finish()

    def _add_columns(self, table, cols):
        for col in cols:
            if _find(table["cols"], col["key"]):
                if table["created"]:
                    raise SessionError("ORA-01430: column being added already exists in table")
                raise SessionError("ORA-00957: duplicate column name")
            table["cols"].append(col)

    def _add_constraints(self, table, constraints):
        # Clés d'abord : une clé étrangère peut viser une clé de la même instruction.
        for c in [x for x in constraints if x["type"] != "R"] + [x for x in constraints if x["type"] == "R"]:
            if c["key"]:
                if any(x["key"] == c["key"] for t in self.tables + [table] for x in t["cons"]):
                    raise SessionError("ORA-02264: name already used by an existing constraint")
            else:
                c["key"] = self._system_name()
            cols = [_column(table, k) for k in c["cols"]]
            if len(set(c["cols"])) != len(c["cols"]):
                raise SessionError("ORA-00957: duplicate column name")
            if c["notnull"]:
                if any(x["notnull"] and x["cols"] == c["cols"] for x in table["cons"]):
                    raise SessionError("ORA-01442: column to be modified to NOT NULL is already NOT NULL")
            elif c["type"] in ("P", "U"):
                if c["type"] == "P" and any(x["type"] == "P" for x in table["cons"]):
                    raise SessionError("ORA-02260: table can have only one primary key")
                if any(x["type"] in ("P", "U") and sorted(x["cols"]) == sorted(c["cols"]) for x in table["cons"]):
                    raise SessionError("ORA-02261: such unique or primary key already exists in the table")
            elif c["type"] == "R":
                parent = table if c["ref"] == table["key"] else self._table(c["ref"])
                keys = [x for x in parent["cons"] if x["type"] in ("P", "U")]
                if not c["refcols"]:
                    primary = [x for x in keys if x["type"] == "P"]
                    if not primary:
                        raise SessionError("ORA-02268: referenced table does not have a primary key")
                    c["refcols"] = list(primary[0]["cols"])
                if len(c["refcols"]) != len(c["cols"]):
                    raise SessionError("ORA-02256: number of referencing columns must match referenced columns")
                refs = [_column(parent, k) for k in c["refcols"]]
                if not any(sorted(x["cols"]) == sorted(c["refcols"]) for x in keys):
                    raise SessionError("ORA-02270: no matching unique or primary key for this column-list")
                if any(_family(a) != _family(b) for a, b in zip(cols, refs)):
                    raise SessionError("ORA-02267: column type incompatible with referenced column type")
            else:
                c["cols"] = _condition_columns(table, c["cond"])
                if c.get("column") and c["cols"] != [c["column"]]:
                    raise SessionError("ORA-02438: column check constraint cannot reference other columns")
            table["cons"].append(c)

    # ── Catalogue → SQLite ───────────────────────────────────────────────────

    def _table_sql(self, table, name):
        items = []
        for col in table["cols"]:
            affinity = "NUMERIC" if _family(col) == "number" else "TEXT"
            default = f" DEFAULT ({translate_oracle(col['default'])})" if col["default"] else ""
            items.append(f"{_quote(col['name'])} {affinity}{default}")
        for c in table["cons"]:
            cols = ", ".join(_quote(k) for k in c["cols"])
            if c["type"] == "P":
                items.append(f"PRIMARY KEY ({cols})")
            elif c["type"] == "U":
                items.append(f"UNIQUE ({cols})")
            elif c["type"] == "R":
                refs = ", ".join(_quote(k) for k in c["refcols"])
                item = f"FOREIGN KEY ({cols}) REFERENCES {_quote(c['ref'])} ({refs})"
                if c["action"]:
                    item += f" ON DELETE {c['action']}"
                if c["deferred"]:
                    item += " DEFERRABLE INITIALLY DEFERRED"
                items.append(item)
        return f"CREATE TABLE {_quote(name)} ({', '.join(items)})"

    def _table_triggers(self, table):
        name = _quote(table["name"])
        for event in ("INSERT", "UPDATE"):
            trigger = self._trigger_name(table, event)
            this = "rowid = NEW.rowid"
            body = []
            for col in table["cols"]:
                c, kind = _quote(col["name"]), col["type"]
                new = f"NEW.{c}"
                if _family(col) == "number":
                    body.append(f"{_raise('ORA-01722: invalid number')} WHERE typeof({new}) = 'text'")
                    if kind == "NUMBER" and col["scale"] is not None:
                        rounded = f"ORA_ROUND({c}, {col['scale']})"
                        body.append(f"UPDATE {name} SET {c} = {rounded} WHERE {this} AND {c} <> {rounded}")
                    if kind == "NUMBER" and col["precision"] is not None:
                        limit = f"1e{col['precision'] - col['scale']}"
                        message = _raise("ORA-01438: value larger than specified precision allowed for this column")
                        body.append(f"{message} WHERE EXISTS (SELECT 1 FROM {name} WHERE {this} AND abs({c}) >= {limit})")
                elif _family(col) == "date":
                    message = _raise("ORA-01861: literal does not match format string")
                    body.append(f"{message} WHERE {new} IS NOT NULL AND NOT"
                                f" ({new} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*')")
                elif col["size"] is not None:
                    fixed = kind in ("CHAR", "NCHAR")
                    length = f"length({new})" if kind.startswith("N") else f"length(CAST({new} AS BLOB))"
                    message = _raise(f'ORA-12899: value too large for column "{table["key"]}"."{col["key"]}"'
                                     f' (maximum: {col["size"]})')
                    body.append(f"{message} WHERE {length} > {col['size']}")
                    if fixed:
                        body.append(f"UPDATE {name} SET {c} = ORA_RPAD({c}, {col['size']}, ' ')"
                                    f" WHERE {this} AND length({c}) < {col['size']}")
            required = []
            for c in table["cons"]:
                if c["type"] == "P" or c["notnull"]:
                    required += [k for k in c["cols"] if k not in required]
            for key in required:
                where = f'("{table["key"]}"."{key}")'
                message = (f"ORA-01400: cannot insert NULL into {where}" if event == "INSERT"
                           else f"ORA-01407: cannot update {where} to NULL")
                body.append(f"{_raise(message)} WHERE NEW.{_quote(key)} IS NULL")
            for c in table["cons"]:
                if c["type"] == "C" and not c["notnull"]:
                    message = _raise(f"ORA-02290: check constraint ({c['key']}) violated")
                    body.append(f"{message} WHERE EXISTS (SELECT 1 FROM {name} WHERE {this}"
                                f" AND NOT ({translate_oracle(c['cond'])}))")
                elif c["type"] == "U" and len(c["cols"]) > 1:
                    # Oracle : (A, NULL) deux fois viole l'unicité ; SQLite l'accepte.
                    same = " AND ".join(f"{_quote(k)} IS NEW.{_quote(k)}" for k in c["cols"])
                    some = " OR ".join(f"NEW.{_quote(k)} IS NOT NULL" for k in c["cols"])
                    message = _raise(f"ORA-00001: unique constraint ({c['key']}) violated")
                    body.append(f"{message} WHERE ({some}) AND EXISTS"
                                f" (SELECT 1 FROM {name} WHERE rowid <> NEW.rowid AND {same})")
            self._sql(f"DROP TRIGGER IF EXISTS {trigger}")
            if body:
                self._sql(f"CREATE TRIGGER {trigger} AFTER {event} ON {name} BEGIN {'; '.join(body)}; END")

    def _exists(self, table, where):
        return bool(self._rows(f"SELECT 1 FROM {_quote(table['name'])} WHERE {where} LIMIT 1"))

    def _duplicates(self, table, c):
        cols = ", ".join(_quote(k) for k in c["cols"])
        some = " OR ".join(f"{_quote(k)} IS NOT NULL" for k in c["cols"])
        return bool(self._rows(f"SELECT 1 FROM {_quote(table['name'])} WHERE {some}"
                               f" GROUP BY {cols} HAVING COUNT(*) > 1 LIMIT 1"))

    def _rebuild(self, table, before, added):
        """Recrée la table d'après le catalogue ; valide les contraintes ajoutées sur les données."""
        for c in added:
            # Avant recréation : contrôles qui, sinon, échoueraient à la copie des données.
            if c["type"] in ("P", "U") and all(_find(before["cols"], k) for k in c["cols"]):
                if self._duplicates(before, c):
                    raise SessionError("ORA-02437: cannot validate primary key - duplicates" if c["type"] == "P"
                                       else "ORA-02299: cannot validate - duplicate keys found")
        kept = [x for x in before["cols"] if _find(table["cols"], x["key"])]
        name, temp = _quote(table["name"]), _quote("ora__new")
        self._sql(self._table_sql(table, "ora__new"))
        if kept:
            cols = ", ".join(_quote(x["name"]) for x in kept)
            self._sql(f"INSERT INTO {temp} ({cols}) SELECT {cols} FROM {name} ORDER BY rowid")
        self._sql(f"DROP TABLE {name}")
        self._sql(f"ALTER TABLE {temp} RENAME TO {name}")
        for c in added:
            if c["notnull"] or c["type"] == "P":
                for key in c["cols"]:
                    if self._exists(table, f"{_quote(key)} IS NULL"):
                        if not _find(before["cols"], key):
                            raise SessionError("ORA-01758: table must be empty to add mandatory (NOT NULL) column")
                        raise SessionError("ORA-01449: column contains NULL values; cannot alter to NOT NULL"
                                           if c["type"] == "P" else "ORA-02296: cannot enable - null values found")
            elif c["type"] == "C":
                if self._exists(table, f"NOT ({translate_oracle(c['cond'])})"):
                    raise SessionError(f"ORA-02293: cannot validate ({c['key']}) - check constraint violated")
            elif c["type"] == "R":
                if self._rows(f"PRAGMA foreign_key_check({name})"):
                    raise SessionError(f"ORA-02298: cannot validate ({c['key']}) - parent keys not found")
        self._table_triggers(table)

    # ── Instructions LDD ─────────────────────────────────────────────────────

    def _create_table(self, p):
        if_missing = p.accept("IF", "NOT", "EXISTS")
        name = p.name("ORA-00903: invalid table name")
        if if_missing and _find(self.tables, name):
            return
        self._check_free_name(name)
        if p.peek("AS"):
            raise SessionError(NOT_SIMULATED + "CREATE TABLE … AS SELECT : déclarez les colonnes et leurs types,"
                               " puis faites INSERT INTO … SELECT")
        a, b = p.parenthesized()
        p.finish()
        cols, constraints = [], []
        for x, y in p.split_top(a, b):
            self._element(p.sub(x, y), cols, constraints)
        if not cols:
            raise SessionError("ORA-00904: invalid identifier - aucune colonne")
        table = {"key": name.upper(), "name": name, "cols": [], "cons": [], "created": False}
        self._add_columns(table, cols)
        self._add_constraints(table, constraints)
        table["created"] = True
        self.tables.append(table)
        self._sql(self._table_sql(table, name))
        for c in table["cons"]:
            if c["type"] == "C" and not c["notnull"]:   # colonne ou fonction inconnue : erreur dès le LDD
                self._exists(table, f"NOT ({translate_oracle(c['cond'])})")
        self._table_triggers(table)

    def _items(self, p):
        """« ( a, b ) » ou un seul élément : liste de sous-analyseurs."""
        if not p.done() and p.is_op(p.k, "("):
            a, b = p.parenthesized()
            p.finish()
            return [p.sub(x, y) for x, y in p.split_top(a, b)]
        part = p.sub(p.k, p.end)
        p.k = p.end
        return [part]

    def _alter_table(self, p):
        table = self._table(p.name("ORA-00903: invalid table name"))
        before = copy.deepcopy(table)
        added = []
        if p.accept("ADD"):
            cols = []
            for part in self._items(p):
                self._element(part, cols, added)
            self._add_columns(table, cols)
            self._add_constraints(table, added)
        elif p.accept("MODIFY"):
            if p.peek("CONSTRAINT") or p.peek("PRIMARY"):
                raise SessionError(NOT_SIMULATED + "MODIFY CONSTRAINT : supprimez puis recréez la contrainte")
            for part in self._items(p):
                self._modify_column(table, part, added)
            self._add_constraints(table, added)
        elif p.accept("DROP"):
            self._alter_drop(table, p)
        else:
            what = "" if p.done() else p.t[p.k][1].upper()
            raise SessionError(f"{NOT_SIMULATED}ALTER TABLE … {what}")
        self._rebuild(table, before, added)

    def _modify_column(self, table, p, added):
        col = _column(table, p.name())
        constraint_first = any(p.peek(w) for w in ("DEFAULT", "NULL", "NOT", "CONSTRAINT",
                                                   "PRIMARY", "UNIQUE", "CHECK", "REFERENCES"))
        if not p.done() and not constraint_first:
            new = {**col, **_parse_type(p)}
            self._check_type_change(table, col, new)
            col.update(new)
        if self._column_tail(p, col, added) is True:
            existing = [c for c in table["cons"] if c["notnull"] and c["cols"] == [col["key"]]]
            if not existing:
                raise SessionError("ORA-01451: column to be modified to NULL cannot be modified to NULL")
            table["cons"].remove(existing[0])

    def _check_type_change(self, table, old, new):
        name = _quote(old["name"])
        if not self._exists(table, f"{name} IS NOT NULL"):
            return
        if old["type"] != new["type"]:
            raise SessionError("ORA-01439: column to be modified must be empty to change datatype")
        if new["size"] is not None and new["size"] < old["size"]:
            if self._exists(table, f"length(CAST({name} AS BLOB)) > {new['size']}"):
                raise SessionError("ORA-01441: cannot decrease column length because some value is too big")
        if new["type"] == "NUMBER":
            p0, s0, p1, s1 = old["precision"], old["scale"], new["precision"], new["scale"]
            smaller = (s1 is not None and (s0 is None or s1 < s0)) or (
                p1 is not None and (p0 is None or p1 - s1 < p0 - s0))
            if smaller:
                raise SessionError("ORA-01440: column to be modified must be empty to decrease precision or scale")

    def _alter_drop(self, table, p):
        if p.accept("COLUMN") or (not p.done() and p.is_op(p.k, "(")):
            names = p.names() if not p.done() and p.is_op(p.k, "(") else [p.name()]
            cascade = p.accept("CASCADE", "CONSTRAINTS")
            p.finish()
            keys = [_column(table, n)["key"] for n in names]
            if len(keys) >= len(table["cols"]):
                raise SessionError("ORA-12983: cannot drop all columns in a table")
            for c in list(table["cons"]):
                if not any(k in keys for k in c["cols"]):
                    continue
                if c["type"] in ("P", "U"):
                    children = self._referencing(table, c)
                    if children and not cascade:
                        raise SessionError("ORA-12992: cannot drop parent key column")
                    self._drop_references(table, children)
                if not all(k in keys for k in c["cols"]) and not cascade:
                    raise SessionError("ORA-12991: column is referenced in a multi-column constraint")
                if c in table["cons"]:
                    table["cons"].remove(c)
            table["cols"] = [c for c in table["cols"] if c["key"] not in keys]
            return
        if p.accept("CONSTRAINT"):
            key = p.name().upper()
            found = [c for c in table["cons"] if c["key"] == key]
            missing = "ORA-02443: Cannot drop constraint - nonexistent constraint"
        elif p.accept("PRIMARY", "KEY"):
            found = [c for c in table["cons"] if c["type"] == "P"]
            missing = "ORA-02441: Cannot drop nonexistent primary key"
        elif p.accept("UNIQUE"):
            keys = sorted(x.upper() for x in p.names())
            found = [c for c in table["cons"] if c["type"] == "U" and sorted(c["cols"]) == keys]
            missing = "ORA-02442: Cannot drop nonexistent unique key"
        else:
            raise SessionError("ORA-00905: missing keyword - COLUMN, CONSTRAINT, PRIMARY KEY ou UNIQUE attendu")
        cascade = p.accept("CASCADE")
        p.finish()
        if not found:
            raise SessionError(missing)
        c = found[0]
        if c["type"] in ("P", "U"):
            children = self._referencing(table, c)
            if children and not cascade:
                raise SessionError("ORA-02273: this unique/primary key is referenced by some foreign keys")
            self._drop_references(table, children)
        table["cons"].remove(c)

    def _drop_references(self, table, children):
        for child, c in children:
            before = copy.deepcopy(child)
            if c in child["cons"]:
                child["cons"].remove(c)
            if child is not table:
                self._rebuild(child, before, [])

    def _drop_table(self, p):
        if_exists = p.accept("IF", "EXISTS")
        name = p.name("ORA-00903: invalid table name")
        cascade = p.accept("CASCADE", "CONSTRAINTS")
        p.accept("PURGE")
        p.finish()
        if if_exists and not _find(self.tables, name):
            return
        table = self._table(name)
        children = [(t, c) for t, c in self._referencing(table) if t is not table]
        if children and not cascade:
            raise SessionError("ORA-02449: unique/primary keys in table referenced by foreign keys")
        self._drop_references(table, children)
        self._sql(f"DROP TABLE {_quote(table['name'])}")
        self.tables.remove(table)

    def _truncate(self, p):
        table = self._table(p.name("ORA-00903: invalid table name"))
        p.finish()
        if any(t is not table for t, _ in self._referencing(table)):
            raise SessionError("ORA-02266: unique/primary keys in table referenced by enabled foreign keys")
        self._sql(f"DELETE FROM {_quote(table['name'])}")

    # ── Vues ─────────────────────────────────────────────────────────────────

    def _create_view(self, p, replace):
        if_missing = p.accept("IF", "NOT", "EXISTS")
        name = p.name("ORA-00903: invalid table name")
        existing = _find(self.views, name)
        if existing and if_missing:
            return
        if not (existing and replace):
            self._check_free_name(name)
        aliases = p.names() if not p.done() and p.is_op(p.k, "(") else []
        if not p.accept("AS"):
            raise SessionError("ORA-00905: missing keyword - AS attendu")
        start, end = p.k, p.end
        check = read_only = False
        option = None
        if end - 2 > start and p.is_word(end - 2, "CONSTRAINT"):
            option = p.t[end - 1][1].upper()
            end -= 2
        if end - 3 > start and p.is_word(end - 3, "WITH"):
            check = p.is_word(end - 2, "CHECK") and p.is_word(end - 1, "OPTION")
            read_only = p.is_word(end - 2, "READ") and p.is_word(end - 1, "ONLY")
            if check or read_only:
                end -= 3
        if option and not (check or read_only):
            raise SessionError("ORA-00933: SQL command not properly ended")
        if start >= end:
            raise SessionError("ORA-00928: missing SELECT keyword")
        body = p.text(start, end)
        error = check_oracle(body)
        if error:
            raise SessionError(error)
        if existing:
            self._sql(f"DROP VIEW {_quote(existing['name'])}")
            self.views.remove(existing)

        simple = self._simple_select(p.sub(start, end))
        source = body
        if simple and simple["star"]:
            # Oracle fige la liste des colonnes d'un SELECT * à la création de la vue.
            listed = ", ".join(_quote(c["name"]) for c in simple["table"]["cols"])
            source = f"SELECT {listed} {p.text(simple['from'], end)}"
        listing = f" ({', '.join(_quote(a) for a in aliases)})" if aliases else ""
        self._sql(f"CREATE VIEW {_quote(name)}{listing} AS {translate_oracle(source)}")
        try:
            names, rows = self._sql(f"SELECT * FROM {_quote(name)} LIMIT 1")
        except SessionError as e:
            if "columns" in str(e) and aliases:
                raise SessionError("ORA-01730: invalid number of column names specified")
            raise
        if not aliases:
            for col in names:
                if re.search(r":[0-9]+$", col):
                    raise SessionError("ORA-00957: duplicate column name")
                if not _IDENT_RE.match(col):
                    raise SessionError("ORA-00998: must name this expression with a column alias")

        bases = simple["cols"] if simple and len(simple["cols"]) == len(names) else None
        origins = self._select_origins(p.sub(start, end), len(names))
        cols = []
        for i, col_name in enumerate(names):
            value = rows[0][i] if rows else None
            origin = (simple["table"], bases[i]) if bases else origins[i]
            if origin:
                col = {**origin[1], "not_null": self._not_null(origin[0], origin[1]["key"])}
            elif isinstance(value, str):
                col = {"type": "VARCHAR2", "size": 4000, "precision": None, "scale": None}
            else:
                col = {"type": "NUMBER", "size": None, "precision": None, "scale": None}
            col.update(key=col_name.upper(), name=col_name, default=None)
            cols.append(col)
        option_key = (option or self._system_name()) if check or read_only else None
        view = {"key": name.upper(), "name": name, "text": body, "cols": cols,
                "virtual": not bases and None in origins,
                "check": check, "read_only": read_only, "option": option_key}
        self.views.append(view)
        if read_only:
            for event in ("INSERT", "UPDATE", "DELETE"):
                message = _raise("ORA-42399: cannot perform a DML operation on a read-only view")
                self._sql(f"CREATE TRIGGER {self._trigger_name(view, event)} INSTEAD OF {event}"
                          f" ON {_quote(name)} BEGIN {message}; END")
        elif simple and bases:
            self._view_triggers(view, simple)
        elif check:
            raise SessionError(NOT_SIMULATED + "WITH CHECK OPTION sur une vue qui n'est pas"
                               " « SELECT colonnes FROM table WHERE condition »")

    def _select_origins(self, p, count):
        """(table, colonne) dont vient chaque colonne d'un SELECT, None pour une expression :
        Oracle en reporte le type dans User_Tab_Columns."""
        none = [None] * count
        if not p.accept("SELECT"):
            return none
        if not p.accept("DISTINCT"):
            p.accept("ALL")
        first, depth = p.k, 0
        while not p.done() and not (depth == 0 and p.peek("FROM")):
            depth += p.is_op(p.k, "(") - p.is_op(p.k, ")")
            p.k += 1
        items = p.split_top(first, p.k)
        if p.done() or len(items) != count:
            return none
        sources = []                            # (nom dans la requête, table)
        for m in range(p.k + 1, p.end):
            if p.t[m][0] in ("id", "qid") and not p.is_op(m - 1, "."):
                table = _find(self.tables, p.t[m][1].strip('"'))
                if table:
                    sources.append((table["key"], table))
                    if m + 1 < p.end and p.t[m + 1][0] == "id":
                        sources.append((p.t[m + 1][1].upper(), table))
        out = []
        for a, b in items:
            qualifier = None
            if b - a >= 3 and p.is_op(a + 1, "."):
                qualifier = p.t[a][1].upper()
                a += 2
            origin = None
            rest = b - a
            if (rest == 1 or (rest == 2 and p.t[a + 1][0] in ("id", "qid"))
                    or (rest == 3 and p.is_word(a + 1, "AS"))):
                for name, table in sources:
                    col = _find(table["cols"], p.t[a][1].strip('"'))
                    if col and qualifier in (None, name):
                        origin = table, col
                        break
            out.append(origin)
        return out

    def _simple_select(self, p):
        """SELECT colonnes FROM table [alias] [WHERE …] : base d'une vue modifiable."""
        if not p.accept("SELECT"):
            return None
        first, depth = p.k, 0
        while not p.done() and not (depth == 0 and p.peek("FROM")):
            depth += p.is_op(p.k, "(") - p.is_op(p.k, ")")
            p.k += 1
        if p.done():
            return None
        last, from_ = p.k, p.k
        p.k += 1
        if p.done() or p.t[p.k][0] not in ("id", "qid"):
            return None
        base = _find(self.tables, p.t[p.k][1].strip('"'))
        if base is None:
            return None
        p.k += 1
        alias = base["name"]
        if not p.done() and p.t[p.k][0] == "id" and p.t[p.k][1].upper() not in (
                _RESERVED | {"JOIN", "INNER", "LEFT", "RIGHT", "FULL", "CROSS", "NATURAL", "FETCH", "OFFSET"}):
            alias = p.t[p.k][1]
            p.k += 1
        cond = None
        if p.accept("WHERE"):
            a, depth = p.k, 0
            while not p.done():
                if p.is_op(p.k, "("):
                    depth += 1
                elif p.is_op(p.k, ")"):
                    depth -= 1
                elif depth == 0 and any(p.peek(w) for w in ("GROUP", "ORDER", "UNION", "MINUS", "INTERSECT",
                                                            "EXCEPT", "CONNECT", "START", "FETCH", "OFFSET")):
                    return None
                p.k += 1
            cond = p.text(a, p.k)
        if not p.done():
            return None
        star = last - first == 1 and p.is_op(first, "*")
        if star:
            cols = list(base["cols"])
        else:
            cols = []
            for a, b in p.split_top(first, last):
                if b - a >= 3 and p.is_op(a + 1, "."):
                    a += 2
                rest = b - a
                if not (rest == 1 or (rest == 2 and p.t[a + 1][0] in ("id", "qid"))
                        or (rest == 3 and p.is_word(a + 1, "AS"))):
                    return None
                col = _find(base["cols"], p.t[a][1].strip('"'))
                if col is None or col in cols:
                    return None
                cols.append(col)
        return {"table": base, "alias": alias, "cond": cond, "cols": cols, "star": star, "from": from_}

    def _view_triggers(self, view, simple):
        name, base = _quote(view["name"]), _quote(simple["table"]["name"])
        alias = _quote(simple["alias"])
        shown = {b["key"]: _quote(v["name"]) for b, v in zip(simple["cols"], view["cols"])}

        def value(prefix, col):
            ref = f"{prefix}.{shown[col['key']]}"
            # Une colonne de vue perd l'affinité de sa colonne : on la redonne avant de comparer.
            if _family(col) == "number":
                return f"ORA_TO_NUMBER({ref})"
            return f"CAST({ref} AS TEXT)"

        cond = translate_oracle(simple["cond"]) if simple["cond"] else None
        found = " AND ".join([f"{_quote(b['name'])} IS OLD.{shown[b['key']]}" for b in simple["cols"]]
                             + ([f"({cond})"] if cond else []))
        row = f"(SELECT {alias}.rowid FROM {base} AS {alias} WHERE {found} LIMIT 1)"
        checks = {"INSERT": ""}
        if view["check"] and cond:
            message = _raise("ORA-01402: view WITH CHECK OPTION where-clause violation")
            fields = [f"{value('NEW', col) if col['key'] in shown else 'NULL'} AS {_quote(col['name'])}"
                      for col in simple["table"]["cols"]]
            checks["INSERT"] = (f"{message} WHERE NOT EXISTS (SELECT 1 FROM"
                                f" (SELECT {', '.join(fields)}) AS {alias} WHERE {cond}); ")
        cols = ", ".join(_quote(b["name"]) for b in simple["cols"])
        new = ", ".join(f"NEW.{shown[b['key']]}" for b in simple["cols"])
        sets = ", ".join(f"{_quote(b['name'])} = NEW.{shown[b['key']]}" for b in simple["cols"])
        # En UPDATE, Oracle contrôle la ligne de base (types, CHECK, clés étrangères) avant
        # WITH CHECK OPTION ; en INSERT, WITH CHECK OPTION d'abord.
        after = ""
        if view["check"] and cond:
            for c in simple["table"]["cons"]:
                if c["type"] == "R" and not c["deferred"] and all(k in shown for k in c["cols"]):
                    by_key = {b["key"]: b for b in simple["cols"]}
                    given = " AND ".join(f"{value('NEW', by_key[k])} IS NOT NULL" for k in c["cols"])
                    match = " AND ".join(f"{_quote(r)} = {value('NEW', by_key[k])}" for k, r in zip(c["cols"], c["refcols"]))
                    message = _raise("ORA-02291: integrity constraint violated - parent key not found")
                    after += f"; {message} WHERE {given} AND NOT EXISTS (SELECT 1 FROM {_quote(c['ref'])} WHERE {match})"
            same = " AND ".join(f"{_quote(b['name'])} IS {value('NEW', b)}" for b in simple["cols"])
            message = _raise("ORA-01402: view WITH CHECK OPTION where-clause violation")
            after += (f"; {message} WHERE NOT EXISTS (SELECT 1 FROM {base} AS {alias}"
                      f" WHERE {same} AND ({cond}))")
        for event, body in (
                ("INSERT", f"{checks['INSERT']}INSERT INTO {base} ({cols}) VALUES ({new})"),
                ("UPDATE", f"UPDATE {base} SET {sets} WHERE rowid = {row}{after}"),
                ("DELETE", f"DELETE FROM {base} WHERE rowid = {row}")):
            self._sql(f"CREATE TRIGGER {self._trigger_name(view, event)} INSTEAD OF {event}"
                      f" ON {name} BEGIN {body}; END")

    def _trigger_name(self, obj, event):
        return _quote(f"ora__{obj['key']}_{event}")

    def _drop_view(self, p):
        if_exists = p.accept("IF", "EXISTS")
        name = p.name("ORA-00903: invalid table name")
        p.accept("CASCADE", "CONSTRAINTS")
        p.finish()
        view = _find(self.views, name)
        if view is None:
            if if_exists:
                return
            raise SessionError(f'ORA-00942: table or view "{name.upper()}" does not exist')
        self._sql(f"DROP VIEW {_quote(view['name'])}")
        self.views.remove(view)

    def _drop_all_views(self):
        for view in self.views:
            self._sql(f"DROP VIEW {_quote(view['name'])}")
        self.views = []

    # ── Dictionnaire de données ──────────────────────────────────────────────

    def _not_null(self, table, key):
        return any((c["type"] == "P" or c["notnull"]) and key in c["cols"] for c in table["cons"])

    def _refresh_dictionary(self):
        rows = {name: [] for name, _ in DICTIONARY}
        for obj, is_table in [(t, True) for t in self.tables] + [(v, False) for v in self.views]:
            key = obj["key"]
            rows["User_Objects"].append([key, "TABLE" if is_table else "VIEW", "VALID"])
            for i, col in enumerate(obj["cols"]):
                not_null = self._not_null(obj, col["key"]) if is_table else col.get("not_null")
                nullable = "N" if not_null else "Y"
                rows["User_Tab_Columns"].append([key, col["key"], col["type"], _data_length(col),
                                                 col["precision"], col["scale"], nullable, i + 1])
            if not is_table:
                rows["User_Views"].append([key, obj["text"]])
                if obj["option"]:
                    rows["User_Constraints"].append([obj["option"], "V" if obj["check"] else "O", key, None,
                                                     None, "ENABLED", "NOT DEFERRABLE", "IMMEDIATE"])
                continue
            rows["User_Tables"].append([key, "USERS"])
            for c in obj["cons"]:
                cond = f'"{c["cols"][0]}" IS NOT NULL' if c["notnull"] else c["cond"]
                ref = None
                if c["type"] == "R":
                    for x in _find(self.tables, c["ref"])["cons"]:
                        if x["type"] in ("P", "U") and sorted(x["cols"]) == sorted(c["refcols"]):
                            ref = x["key"]
                rows["User_Constraints"].append(
                    [c["key"], c["type"], key, cond, ref, "ENABLED",
                     "DEFERRABLE" if c["deferrable"] else "NOT DEFERRABLE",
                     "DEFERRED" if c["deferred"] else "IMMEDIATE"])
                for i, col in enumerate(c["cols"]):
                    position = i + 1 if c["type"] != "C" else None
                    rows["User_Cons_Columns"].append([c["key"], key, col, position])
                if c["type"] in ("P", "U"):
                    rows["User_Objects"].append([c["key"], "INDEX", "VALID"])
        for name, _ in DICTIONARY:
            self._sql(f"DELETE FROM temp.{name}")
            for row in rows[name]:
                self._sql(f"INSERT INTO temp.{name} VALUES ({', '.join(_literal(v) for v in row)})")

    def _describe(self, name):
        table, view = _find(self.tables, name), _find(self.views, name)
        obj = table or view
        if obj is None:
            raise SessionError(f"ORA-04043: object {name.upper()} does not exist")
        rows = []
        for c in obj["cols"]:
            not_null = self._not_null(table, c["key"]) if table else c.get("not_null")
            rows.append([c["key"], "NOT NULL" if not_null else None, _display_type(c)])
        return ["Name", "Null?", "Type"], rows

    # ── État, pour les tests et la notation ──────────────────────────────────

    def state(self):
        """Contenu de chaque table : {NOM: lignes}, dans l'ordre d'insertion."""
        return {t["key"]: self._rows(f"SELECT * FROM {_quote(t['name'])} ORDER BY rowid") for t in self.tables}

    def canonical_state(self):
        """État noté d'une question LDD/LMD : {OBJET: texte canonique}.

        Table : colonnes (nom, type, nullabilité) dans l'ordre, clés primaires, uniques et
        étrangères (sans leur nom), lignes triées. Vue : nombre de colonnes et lignes triées.
        Les contraintes CHECK sont jugées par les sondes (probe), le jour de SYSDATE masqué."""
        today = str(self._rows("SELECT ORA_SYSDATE()")[0][0])[:10]

        def rows(name):
            out = []
            for row in self._rows(f"SELECT * FROM {_quote(name)}"):
                cells = ["\x00SYSDATE" if isinstance(v, str) and v[:10] == today else canon_cell(v) for v in row]
                out.append(US.join(cells))
            return RS.join(sorted(out))

        objects = {}
        for t in self.tables:
            cols = RS.join(US.join([c["key"], _display_type(c), "N" if self._not_null(t, c["key"]) else "Y"])
                           for c in t["cols"])
            keys = []
            for c in t["cons"]:
                if c["type"] in ("P", "U"):
                    keys.append(US.join([c["type"], ",".join(sorted(c["cols"]))]))
                elif c["type"] == "R":
                    keys.append(US.join(["R", ",".join(c["cols"]), c["ref"], ",".join(c["refcols"])]))
            objects[t["key"]] = GS.join(["TABLE", cols, RS.join(sorted(keys)), rows(t["name"])])
        for v in self.views:
            objects[v["key"]] = GS.join(["VIEW", str(len(v["cols"])), rows(v["name"])])
        return objects

    def probe(self, statements):
        """Essaie chaque instruction puis l'annule : code d'erreur ORA, ou OK.

        Juge le comportement des contraintes (CHECK, vue WITH CHECK OPTION) quel que
        soit leur nom ou leur écriture."""
        outcomes = []
        for statement in statements:
            self.execute("SAVEPOINT ora__probe")
            r = self.execute(statement)
            self.execute("ROLLBACK TO ora__probe")
            if "error" in r:
                m = re.match(r"^((?:ORA|SP2|PLS)-[0-9]+)", r["error"])
                outcomes.append(m.group(1) if m else "ERREUR")
            else:
                outcomes.append("OK")
        return outcomes
