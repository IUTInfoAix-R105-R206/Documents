#!/usr/bin/env python3
"""Couche de compatibilité Oracle → SQLite (côté Python / générateur).

Les pages web des TD simulent Oracle, SGBD du cours, avec SQLite. Ce module est la
moitié Python d'un JUMEAU : `templates/web-td/js/oracle-compat.js` implémente
exactement la même traduction et les mêmes fonctions dans le navigateur. Les deux
doivent produire la même sortie (prouvé par scripts/test-oracle-compat.mjs), sinon
les empreintes précalculées par le générateur ne correspondent plus à ce que calcule
le navigateur. Le comportement attendu est défini par Oracle lui-même :
scripts/oracle-compat-probes.json, vérifié par scripts/verify-oracle-parity.py.

Traduction (translate_oracle), idempotente, qui laisse intacts chaînes, identifiants
entre guillemets, commentaires et instructions CREATE TABLE / ALTER TABLE (SQLite y
interdit les fonctions non déterministes, que sql.js ne sait pas déclarer) :
    - comparaisons quantifiées ALL / ANY / SOME (sql_quantifiers) ;
    - opérateurs binaires + - / || → ORA_ADD, ORA_SUB, ORA_DIV, ORA_CONCAT, en respectant
      les priorités (|| > * / % > + -), l'associativité à gauche et le moins unaire ;
    - fonctions Oracle → ORA_<NOM>(…) avec arguments optionnels complétés (NVL, NVL2,
      MOD, LPAD, RPAD, INITCAP, SUBSTR, INSTR, REGEXP_LIKE, TO_NUMBER, TO_CHAR, TO_DATE, ADD_MONTHS,
      MONTHS_BETWEEN, LAST_DAY, TRUNC) ; DECODE → CASE ; GREATEST / LEAST → MAX / MIN
      scalaires ; EXTRACT(YEAR FROM d) → ORA_EXTRACT('YEAR', d) ;
    - SYSDATE → ORA_SYSDATE() ; littéral DATE '…' → '…' ; '' → NULL (Oracle) ;
    - MINUS → EXCEPT ; OFFSET n ROWS / FETCH FIRST n ROWS ONLY → LIMIT / OFFSET ;
    - ORDER BY : NULL en dernier en ordre croissant, en premier en décroissant (Oracle).

Base (setup_oracle) : fonctions ci-dessous, table DUAL, LIKE sensible à la casse.
Les dates sont stockées en texte ISO 'YYYY-MM-DD' (ou 'YYYY-MM-DD HH:MM:SS') ; le
calendrier est calculé en arithmétique entière (identique en JavaScript).
"""

import datetime
import math
import re

from sql_quantifiers import rewrite_quantifiers

# ── Tokenisation ─────────────────────────────────────────────────────────────

_TOKEN_RE = re.compile(
    r"(?P<ws>\s+)"
    r"|(?P<comment>--[^\n]*|/\*[\s\S]*?(?:\*/|$))"
    r"|(?P<str>'(?:[^']|'')*'?)"
    r"|(?P<qid>\"(?:[^\"]|\"\")*\"?|`[^`]*`?|\[[^\]]*\]?)"
    r"|(?P<num>(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)"
    r"|(?P<id>[A-Za-z_À-ɏ][A-Za-z0-9_$#À-ɏ]*)"
    r"|(?P<op>\|\||<=|>=|<>|!=|==|->>|->|::|[^\s])"
)

# Mots réservés qui ne peuvent pas être un opérande (ils terminent une expression).
KEYWORDS = frozenset("""
    SELECT FROM WHERE GROUP BY HAVING ORDER ASC DESC AND OR NOT IN IS LIKE GLOB REGEXP
    MATCH ESCAPE BETWEEN EXISTS AS ON USING JOIN INNER LEFT RIGHT FULL OUTER CROSS
    NATURAL UNION ALL ANY SOME INTERSECT EXCEPT MINUS DISTINCT WHEN THEN ELSE END WITH
    RECURSIVE LIMIT OFFSET FETCH FIRST NEXT ROWS ROW ONLY OVER PARTITION WINDOW FILTER
    RANGE PRECEDING FOLLOWING UNBOUNDED CURRENT INSERT INTO VALUES UPDATE SET DELETE
    CREATE TABLE VIEW DROP ALTER ADD CONSTRAINT PRIMARY FOREIGN KEY REFERENCES UNIQUE
    CHECK DEFAULT INDEX BEGIN COMMIT ROLLBACK START CONNECT PRIOR NULLS COLLATE
    RETURNING ISNULL NOTNULL
""".split())

_HOUR_LITERAL = re.compile(r"^'\s*[0-9]{1,2}\s*(?:[:hH]\s*[0-9]{0,2}(?::[0-9]{0,2})?)?\s*'$")
_COMPARISONS = ("=", "<>", "!=", "<", "<=", ">", ">=")
_LEVELS = (("||",), ("*", "/", "%"), ("+", "-"))
_WRAP = {"+": "ORA_ADD", "-": "ORA_SUB", "/": "ORA_DIV", "||": "ORA_CONCAT"}

# Fonctions Oracle : nom → (cible, nb min d'arguments, nb max, valeurs des arguments omis).
FUNCTIONS = {
    "NVL": ("ORA_NVL", 2, 2, ()),
    "NVL2": ("ORA_NVL2", 3, 3, ()),
    "MOD": ("ORA_MOD", 2, 2, ()),
    "LPAD": ("ORA_LPAD", 2, 3, ("' '",)),
    "RPAD": ("ORA_RPAD", 2, 3, ("' '",)),
    "INITCAP": ("ORA_INITCAP", 1, 1, ()),
    "SUBSTR": ("ORA_SUBSTR", 2, 3, ("NULL",)),
    "INSTR": ("ORA_INSTR", 2, 4, ("1", "1")),
    "REGEXP_LIKE": ("ORA_REGEXP_LIKE", 2, 3, ("NULL",)),
    "TO_NUMBER": ("ORA_TO_NUMBER", 1, 1, ()),
    "TO_CHAR": ("ORA_TO_CHAR", 1, 2, ("NULL",)),
    "TO_DATE": ("ORA_TO_DATE", 1, 2, ("NULL",)),
    "ADD_MONTHS": ("ORA_ADD_MONTHS", 2, 2, ()),
    "MONTHS_BETWEEN": ("ORA_MONTHS_BETWEEN", 2, 2, ()),
    "LAST_DAY": ("ORA_LAST_DAY", 1, 1, ()),
    "TRUNC": ("ORA_TRUNC", 1, 2, ("NULL",)),
    "ROUND": ("ORA_ROUND", 1, 2, ("NULL",)),
}
_NUMBER_TYPES = ("NUMBER", "NUMERIC", "DECIMAL", "DEC")
_FLOAT_TYPES = ("FLOAT", "REAL", "DOUBLE", "BINARY_DOUBLE", "BINARY_FLOAT")
_EXTRACT_FIELDS = ("YEAR", "MONTH", "DAY", "HOUR", "MINUTE", "SECOND")


def _bracket(text):
    """"X" → [X] : SQLite prend "X" pour une chaîne si aucune colonne X n'existe ; [X] est
    toujours un identifiant, comme "X" sous Oracle."""
    if text.startswith('"') and text.endswith('"') and len(text) >= 2:
        inner = text[1:-1].replace('""', '"')
        if "]" not in inner:
            return f"[{inner}]"
    return text


def _tokenize(sql):
    """Renvoie les jetons significatifs : (type, texte, début, fin)."""
    toks = []
    pos = 0
    while pos < len(sql):
        m = _TOKEN_RE.match(sql, pos)
        kind = m.lastgroup
        if kind not in ("ws", "comment"):
            toks.append((kind, m.group(), m.start(), m.end()))
        pos = m.end()
    return toks


class _Rewriter:
    def __init__(self, sql):
        self.src = sql
        self.t = _tokenize(sql)

    # Utilitaires sur les jetons
    def is_op(self, k, *texts):
        return k < len(self.t) and self.t[k][0] == "op" and self.t[k][1] in texts

    def is_word(self, k, *words):
        return k < len(self.t) and self.t[k][0] == "id" and self.t[k][1].upper() in words

    def gap(self, a, b):
        """Texte source (espaces, commentaires) entre le jeton a et le jeton b."""
        return self.src[self.t[a][3]:self.t[b][2]]

    def match_paren(self, k, j):
        depth = 0
        for m in range(k, j):
            if self.is_op(m, "("):
                depth += 1
            elif self.is_op(m, ")"):
                depth -= 1
                if depth == 0:
                    return m
        return None

    def match_case(self, k, j):
        depth = 0
        for m in range(k, j):
            if self.is_word(m, "CASE"):
                depth += 1
            elif self.is_word(m, "END"):
                depth -= 1
                if depth == 0:
                    return m
        return None

    def split_top(self, a, b):
        """Découpe [a, b) aux virgules de premier niveau : liste de (début, fin)."""
        parts, start, depth = [], a, 0
        for m in range(a, b):
            if self.is_op(m, "("):
                depth += 1
            elif self.is_op(m, ")"):
                depth -= 1
            elif depth == 0 and self.is_op(m, ","):
                parts.append((start, m))
                start = m + 1
        parts.append((start, b))
        return parts

    def group(self, k, m):
        """Texte du groupe [k, m] (délimiteurs inclus), contenu réécrit."""
        if m == k + 1:
            return self.t[k][1] + self.gap(k, m) + self.t[m][1]
        return (self.t[k][1] + self.gap(k, k + 1) + self.transform(k + 1, m)
                + self.gap(m - 1, m) + self.t[m][1])

    def string(self, k):
        return "NULL" if self.t[k][1] == "''" else self.t[k][1]

    def call(self, name, k, m):
        """Appel de fonction Oracle name( … ) avec parenthèses en k et m : texte
        traduit, ou None si la forme n'est pas reconnue (laissée telle quelle)."""
        if name == "EXTRACT":
            if (m - k >= 4 and self.t[k + 1][0] == "id"
                    and self.t[k + 1][1].upper() in _EXTRACT_FIELDS and self.is_word(k + 2, "FROM")):
                return f"ORA_EXTRACT('{self.t[k + 1][1].upper()}', {self.transform(k + 3, m)})"
            return None
        if name == "CAST":
            return self.cast(k, m)
        if m == k + 1:
            return None
        args = self.split_top(k + 1, m)
        if any(a == b for a, b in args):
            return None
        texts = [self.transform(a, b) for a, b in args]
        n = len(texts)
        if name == "DECODE":
            if n < 3:
                return None
            expr, rest = texts[0], texts[1:]
            whens = " ".join(f"WHEN ({expr}) IS ({rest[i]}) THEN {rest[i + 1]}"
                             for i in range(0, len(rest) - 1, 2))
            other = f" ELSE {rest[-1]}" if len(rest) % 2 else ""
            return f"CASE {whens}{other} END"
        if name in ("GREATEST", "LEAST"):
            if n == 1:
                return f"({texts[0]})"
            return f"{'MAX' if name == 'GREATEST' else 'MIN'}({', '.join(texts)})"
        target, lo, hi, defaults = FUNCTIONS[name]
        if not lo <= n <= hi:
            return None
        texts += list(defaults[n - lo:])
        return f"{target}({', '.join(texts)})"

    def cast(self, k, m):
        """CAST(expr AS type) avec sémantique Oracle (NUMBER(p,s) arrondit, etc.)."""
        depth, as_idx = 0, None
        for x in range(k + 1, m):
            depth += self.is_op(x, "(") - self.is_op(x, ")")
            if depth == 0 and self.is_word(x, "AS"):
                as_idx = x
        if as_idx is None or as_idx == k + 1 or as_idx + 1 >= m or self.t[as_idx + 1][0] != "id":
            return None
        expr, tname = self.transform(k + 1, as_idx), self.t[as_idx + 1][1].upper()
        params = []
        if self.is_op(as_idx + 2, "("):
            g = self.match_paren(as_idx + 2, m)
            if g is not None:
                params = [self.t[x][1] for x in range(as_idx + 3, g) if self.t[x][0] == "num"]
        if tname in _NUMBER_TYPES:
            if params:
                return f"ORA_ROUND({expr}, {params[1] if len(params) > 1 else '0'})"
            return f"ORA_TO_NUMBER({expr})"
        if tname in ("INTEGER", "INT", "SMALLINT"):
            return f"ORA_ROUND({expr}, 0)"
        if tname in _FLOAT_TYPES:
            return f"ORA_TO_NUMBER({expr})"
        if tname in ("VARCHAR2", "VARCHAR", "NVARCHAR2"):
            return f"ORA_TO_CHAR({expr}, NULL)"
        if tname in ("CHAR", "NCHAR"):
            return f"ORA_RPAD(ORA_TO_CHAR({expr}, NULL), {params[0] if params else '1'}, ' ')"
        if tname == "DATE":
            return f"ORA_CAST_DATE({expr})"
        return None

    # Analyse d'expression arithmétique
    def atom(self, k, j):
        """Opérande sans opérateur binaire : littéral, nom (qualifié), appel de fonction
        (avec OVER/FILTER), groupe parenthésé, CASE … END. Renvoie (suivant, texte)."""
        if k >= j:
            return None
        kind, text = self.t[k][0], self.t[k][1]
        callable_ = False
        if self.is_op(k, "("):
            m = self.match_paren(k, j)
            if m is None:
                return None
            nxt, out = m + 1, self.group(k, m)
        elif kind == "num":
            nxt, out = k + 1, text
        elif kind == "str":
            nxt, out = k + 1, self.string(k)
        elif kind == "qid":
            nxt, out, callable_ = k + 1, _bracket(text), True
        elif kind == "id":
            up = text.upper()
            if up == "CASE":
                m = self.match_case(k, j)
                if m is None:
                    return None
                nxt, out = m + 1, self.group(k, m)
            elif up in KEYWORDS:
                return None
            elif up == "DATE" and k + 1 < j and self.t[k + 1][0] == "str":
                nxt, out = k + 2, self.string(k + 1)          # littéral DATE '…'
            elif up == "SYSDATE" and not self.is_op(k + 1, "(", "."):
                nxt, out = k + 1, "ORA_SYSDATE()"
            else:
                nxt, out, callable_ = k + 1, text, True
                special = up in FUNCTIONS or up in ("DECODE", "GREATEST", "LEAST", "EXTRACT", "CAST")
                if special and self.is_op(k + 1, "(") and not (k > 0 and self.is_op(k - 1, ".")):
                    m = self.match_paren(k + 1, j)
                    translated = self.call(up, k + 1, m) if m is not None else None
                    if translated is not None:
                        nxt, out, callable_ = m + 1, translated, False
        else:
            return None
        while nxt < j:
            if self.is_op(nxt, ".") and nxt + 1 < j and (
                    self.t[nxt + 1][0] in ("id", "qid") or self.is_op(nxt + 1, "*")):
                out += self.gap(nxt - 1, nxt) + "." + self.gap(nxt, nxt + 1) + self.t[nxt + 1][1]
                nxt += 2
            elif callable_ and self.is_op(nxt, "("):
                m = self.match_paren(nxt, j)
                if m is None:
                    break
                out += self.gap(nxt - 1, nxt) + self.group(nxt, m)
                nxt, callable_ = m + 1, False
                # Fonction de fenêtrage / agrégat filtré : OVER (…), OVER nom, FILTER (…)
                while self.is_word(nxt, "OVER", "FILTER") and nxt + 1 < j:
                    if self.is_op(nxt + 1, "("):
                        m = self.match_paren(nxt + 1, j)
                        if m is None:
                            break
                        out += (self.gap(nxt - 1, nxt) + self.t[nxt][1]
                                + self.gap(nxt, nxt + 1) + self.group(nxt + 1, m))
                        nxt = m + 1
                    elif self.t[nxt + 1][0] == "id" and self.is_word(nxt, "OVER"):
                        out += (self.gap(nxt - 1, nxt) + self.t[nxt][1]
                                + self.gap(nxt, nxt + 1) + self.t[nxt + 1][1])
                        nxt += 2
                    else:
                        break
            else:
                break
        return nxt, out

    def unary(self, k, j):
        """Opérande précédé d'éventuels + / - unaires (conservés tels quels)."""
        start = k
        while self.is_op(k, "+", "-"):
            k += 1
        res = self.atom(k, j)
        if res is None:
            return None
        nxt, out = res
        if k > start:
            out = self.src[self.t[start][2]:self.t[k][2]] + out
        return nxt, out

    def expression(self, k, j):
        first = self.unary(k, j)
        if first is None:
            return None
        nxt, text = first
        items, ops = [text], []
        while nxt < j and self.is_op(nxt, "||", "*", "/", "%", "+", "-"):
            right = self.unary(nxt + 1, j)
            if right is None:
                break
            ops.append((self.t[nxt][1], self.gap(nxt - 1, nxt), self.gap(nxt, nxt + 1)))
            items.append(right[1])
            nxt = right[0]
        for level in _LEVELS:
            merged, kept = [items[0]], []
            for (op, g1, g2), item in zip(ops, items[1:]):
                if op in level:
                    left = merged[-1]
                    merged[-1] = (f"{_WRAP[op]}({left}, {item})" if op in _WRAP
                                  else f"{left}{g1}{op}{g2}{item}")
                else:
                    kept.append((op, g1, g2))
                    merged.append(item)
            items, ops = merged, kept
        return nxt, items[0]

    # Clauses
    def order_by(self, k, j):
        """ORDER BY en k : (fin, texte) avec le placement Oracle des NULL explicité."""
        end, depth = k + 2, 0
        while end < j:
            if self.is_op(end, "("):
                depth += 1
            elif self.is_op(end, ")"):
                if depth == 0:
                    break
                depth -= 1
            elif depth == 0 and (self.is_op(end, ";") or self.is_word(
                    end, "LIMIT", "OFFSET", "FETCH", "UNION", "EXCEPT", "INTERSECT", "MINUS",
                    "ROWS", "RANGE", "GROUPS")):
                break
            end += 1
        if end == k + 2:
            return None
        out = self.t[k][1] + self.gap(k, k + 1) + self.t[k + 1][1] + self.gap(k + 1, k + 2)
        parts = self.split_top(k + 2, end)
        for idx, (a, b) in enumerate(parts):
            if a == b:
                return None
            text = self.transform(a, b)
            depth, has_nulls = 0, False
            for m in range(a, b):
                depth += self.is_op(m, "(") - self.is_op(m, ")")
                has_nulls = has_nulls or (depth == 0 and self.is_word(m, "NULLS"))
            if not has_nulls:
                text += " NULLS FIRST" if self.is_word(b - 1, "DESC") else " NULLS LAST"
            out += text
            if idx < len(parts) - 1:
                out += self.gap(b - 1, b) + "," + self.gap(b, parts[idx + 1][0])
        return end, out

    def fetch(self, k, j):
        """FETCH FIRST|NEXT [n] ROW|ROWS ONLY en k : (suivant, nombre) ou None."""
        if not (self.is_word(k, "FETCH") and self.is_word(k + 1, "FIRST", "NEXT")):
            return None
        p = k + 2
        if self.is_word(p, "ROW", "ROWS"):
            count, p = "1", p + 1
        else:
            res = self.expression(p, j)
            if res is None or not self.is_word(res[0], "ROW", "ROWS"):
                return None
            count, p = res[1], res[0] + 1
        if not self.is_word(p, "ONLY"):
            return None
        return p + 1, count

    def conversion(self, k, nxt):
        """Conversion qu'Oracle impose à l'autre opérande d'une comparaison avec [k, nxt) : date
        (TO_DATE(…), SYSDATE, DATE '…') ou nombre littéral ; None pour toute autre expression."""
        if self.is_word(k, "SYSDATE"):
            return "ORA_AS_DATE" if nxt == k + 1 else None
        if self.is_word(k, "DATE"):
            return "ORA_AS_DATE" if nxt == k + 2 and self.t[k + 1][0] == "str" else None
        if self.is_word(k, "TO_DATE"):
            call = self.is_op(k + 1, "(") and self.match_paren(k + 1, nxt) == nxt - 1
            return "ORA_AS_DATE" if call else None
        n = k + 1 if self.is_op(k, "+", "-") else k
        return "ORA_AS_NUM" if nxt == n + 1 and self.t[n][0] == "num" else None

    def conversion_from_right(self, k, nxt, j):
        """Conversion imposée à [k, nxt) par l'opérande situé à sa droite (comparaison ou BETWEEN)."""
        m = nxt
        if not self.is_op(m, *_COMPARISONS):
            if self.is_word(m, "NOT"):
                m += 1
            if not self.is_word(m, "BETWEEN"):
                return None
        m += 1
        if m >= j or not (self.t[m][0] == "num" or self.is_op(m, "+", "-")
                          or self.is_word(m, "TO_DATE", "SYSDATE", "DATE")):
            return None
        right = self.expression(m, j)
        return None if right is None else self.conversion(m, right[0])

    def hour_operand(self, k, j, prev_text):
        """Texte littéral en k qui ressemble à une heure ('18', '18:00', '18h30') et comparé à
        une expression : texte traduit de celle-ci, sinon None."""
        if self.t[k][0] != "str" or not _HOUR_LITERAL.match(self.t[k][1]):
            return None
        if prev_text is not None and (self.is_op(k - 1, *_COMPARISONS) or self.is_word(k - 1, "BETWEEN")):
            return prev_text
        if not self.is_op(k + 1, *_COMPARISONS) or k + 2 >= j:
            return None
        right = self.expression(k + 2, j)
        return None if right is None else right[1]

    def text_operand(self, k, nxt, text):
        """« x [NOT] LIKE … » et « x [NOT] IN ('18:00', …) » : x, s'il est une date, est converti
        en texte (LIKE) ou refusé (IN). Renvoie la traduction de x."""
        if self.is_word(k, "ORA_DATE_TEXT", "ORA_NOT_DATE"):
            return text
        m = nxt + 1 if self.is_word(nxt, "NOT") else nxt
        if self.is_word(m, "LIKE"):
            return f"ORA_DATE_TEXT({text})"
        if not self.is_word(m, "IN") or not self.is_op(m + 1, "("):
            return text
        close = self.match_paren(m + 1, len(self.t))
        if close is None:
            return text
        # Que des heures avec séparateur : un texte numérique ('18') doit garder la conversion de SQLite.
        hours = all(b == a + 1 and self.t[a][0] == "str" and _HOUR_LITERAL.match(self.t[a][1])
                    and re.search(r"[:hH]", self.t[a][1]) for a, b in self.split_top(m + 2, close))
        return f"ORA_NOT_DATE({text}, {self.t[m + 2][1]})" if hours else text

    def transform(self, i, j, top=False):
        out = []
        k = i
        prev = None        # début de l'expression précédente
        prev_text = None   # et sa traduction
        assigning = False  # dans UPDATE … SET : « = » affecte, il ne compare pas
        while k < j:
            if k > i:
                out.append(self.gap(k - 1, k))
            statement_start = top and (k == 0 or self.is_op(k - 1, ";"))
            if statement_start and self.is_word(k, "CREATE", "ALTER") and self.is_word(k + 1, "TABLE"):
                m = k
                depth = 0
                while m < j - 1 and not (depth == 0 and self.is_op(m, ";")):
                    depth += self.is_op(m, "(") - self.is_op(m, ")")
                    m += 1
                out.append(self.src[self.t[k][2]:self.t[m][3]])
                k = m + 1
                continue
            if self.is_word(k, "ORDER") and self.is_word(k + 1, "BY"):
                res = self.order_by(k, j)
                if res is not None:
                    k, text = res
                    out.append(text)
                    continue
            if self.is_word(k, "OFFSET"):
                res = self.expression(k + 1, j)
                if res is not None and self.is_word(res[0], "ROW", "ROWS"):
                    fetched = self.fetch(res[0] + 1, j)
                    if fetched is not None:
                        out.append(f"LIMIT {fetched[1]} OFFSET {res[1]}")
                        k = fetched[0]
                    else:
                        out.append(f"LIMIT -1 OFFSET {res[1]}")
                        k = res[0] + 1
                    continue
            fetched = self.fetch(k, j)
            if fetched is not None:
                out.append(f"LIMIT {fetched[1]}")
                k = fetched[0]
                continue
            res = self.expression(k, j)
            if res is None:
                if self.is_word(k, "SET"):
                    assigning = True
                elif self.is_word(k, "WHERE") or self.is_op(k, ";"):
                    assigning = False
                out.append("EXCEPT" if self.is_word(k, "MINUS") else self.t[k][1])
                k += 1
            else:
                nxt, text = res
                convert = None
                if (not assigning and self.conversion(k, nxt) is None
                        and not self.is_word(k, "ORA_AS_NUM", "ORA_AS_DATE")):
                    convert = self.conversion_from_right(k, nxt, j)
                    if convert is None and prev is not None and self.is_op(k - 1, *_COMPARISONS):
                        convert = self.conversion(prev, k - 1)
                other = self.hour_operand(k, j, prev_text) if not assigning and nxt == k + 1 else None
                if other is not None:
                    out.append(f"ORA_HOUR_TEXT({text}, {other})")
                else:
                    out.append(f"{convert}({text})" if convert else self.text_operand(k, nxt, text))
                prev_text = text
                prev = k
                k = nxt
        return "".join(out)

    def run(self):
        if not self.t:
            return self.src
        body = self.transform(0, len(self.t), top=True)
        return self.src[:self.t[0][2]] + body + self.src[self.t[-1][3]:]


# ── Contrôles stricts : ce qu'Oracle refuse et que SQLite accepterait ─────────

AGGREGATES = frozenset("""
    COUNT SUM AVG MIN MAX STDDEV VARIANCE MEDIAN LISTAGG COLLECT GROUPING GROUPING_ID
    STDDEV_POP STDDEV_SAMP VAR_POP VAR_SAMP CORR COVAR_POP COVAR_SAMP
""".split())
_CONSTANTS = frozenset("""
    NULL TRUE FALSE SYSDATE SYSTIMESTAMP CURRENT_DATE CURRENT_TIMESTAMP USER LEVEL ROWNUM
    LEADING TRAILING BOTH INTERVAL
""".split())
_CLAUSES = ("FROM", "WHERE", "GROUP", "HAVING", "ORDER", "FETCH", "OFFSET", "LIMIT", "WINDOW",
            "CONNECT", "START")


class _Checker(_Rewriter):
    def norm(self, a, b):
        return "".join(self.t[m][1] if self.t[m][0] == "str" else self.t[m][1].upper()
                       for m in range(a, b))

    def block_end(self, k):
        depth, m = 0, k + 1
        while m < len(self.t):
            if self.is_op(m, "("):
                depth += 1
            elif self.is_op(m, ")"):
                if depth == 0:
                    break
                depth -= 1
            elif depth == 0 and (self.is_op(m, ";") or self.is_word(
                    m, "UNION", "INTERSECT", "EXCEPT", "MINUS")):
                break
            m += 1
        return m

    def clauses(self, k, end):
        """Positions des clauses de premier niveau du bloc SELECT en k."""
        pos, depth = {}, 0
        for m in range(k + 1, end):
            if self.is_op(m, "("):
                depth += 1
            elif self.is_op(m, ")"):
                depth -= 1
            elif depth == 0 and self.t[m][0] == "id":
                up = self.t[m][1].upper()
                if up in _CLAUSES and up not in pos and (
                        up not in ("GROUP", "ORDER") or self.is_word(m + 1, "BY")):
                    pos[up] = m
        return pos

    def region(self, pos, name, end, skip=1):
        if name not in pos:
            return None
        start = pos[name] + skip
        after = [p for p in pos.values() if p > pos[name]]
        return start, min(after) if after else end

    def is_subquery(self, m):
        return self.is_word(m + 1, "SELECT", "WITH")

    def has_aggregate(self, a, b):
        m = a
        while m < b:
            if self.is_op(m, "("):
                g = self.match_paren(m, b)
                if g is None:
                    return False
                if not self.is_subquery(m) and self.has_aggregate(m + 1, g):
                    return True
                m = g + 1
                continue
            if self.t[m][0] == "id" and self.t[m][1].upper() in AGGREGATES and self.is_op(m + 1, "("):
                g = self.match_paren(m + 1, b)
                if g is not None and not self.is_word(g + 1, "OVER"):
                    return True
            m += 1
        return False

    def uncovered(self, a, b, keys, columns):
        """Première colonne de [a, b) hors agrégat et hors GROUP BY, ou None."""
        m = a
        while m < b:
            kind, text = self.t[m][0], self.t[m][1]
            up = text.upper()
            if self.is_op(m, "("):
                g = self.match_paren(m, b)
                if g is None:
                    return None
                if not self.is_subquery(m) and self.norm(m, g + 1) not in keys:
                    found = self.uncovered(m + 1, g, keys, columns)
                    if found:
                        return found
                m = g + 1
                continue
            if kind == "id" and self.is_op(m + 1, "(") and up not in KEYWORDS:
                g = self.match_paren(m + 1, b)
                if g is None:
                    return None
                nxt = g + 1
                if self.is_word(nxt, "OVER") and self.is_op(nxt + 1, "("):
                    window = self.match_paren(nxt + 1, b)
                    nxt = (window if window is not None else g) + 1
                    m = nxt                                    # fonction de fenêtrage
                    continue
                if up not in AGGREGATES and self.norm(m, g + 1) not in keys:
                    found = self.uncovered(m + 2, g, keys, columns)
                    if found:
                        return found
                m = nxt
                continue
            if kind in ("id", "qid"):
                if (kind == "id" and (up in KEYWORDS or up in _CONSTANTS or up == "CASE")) \
                        or self.is_word(m - 1, "AS"):
                    m += 1
                    continue
                if up == "DATE" and m + 1 < b and self.t[m + 1][0] == "str":
                    m += 2
                    continue
                if up in _EXTRACT_FIELDS and self.is_word(m + 1, "FROM"):
                    m += 1
                    continue
                qual, name, end = None, up, m + 1
                if self.is_op(m + 1, ".") and m + 2 < b:
                    if self.is_op(m + 2, "*"):
                        m += 3
                        continue
                    qual, name, end = up, self.t[m + 2][1].upper(), m + 3
                if name.startswith('"'):
                    name = name[1:-1]
                # Le qualificatif de table n'est pas comparé : Oracle accepte P.numPil quand le
                # GROUP BY porte sur V.numPil (colonnes égalées par la jointure).
                covered = self.norm(m, end) in keys or any(n == name for _, n in columns)
                if not covered:
                    return name
                m = end
                continue
            m += 1
        return None

    def select_items(self, a, b):
        """Éléments du SELECT, sans leur alias : liste de (début, fin, alias)."""
        if self.is_word(a, "DISTINCT", "UNIQUE", "ALL"):
            a += 1
        items = []
        for s, e in self.split_top(a, b):
            alias = None
            if e - s >= 3 and self.is_word(e - 2, "AS"):
                alias, e = self.t[e - 1][1].upper(), e - 2
            elif (e - s >= 2 and self.t[e - 1][0] in ("id", "qid")
                  and not (self.t[e - 1][0] == "id" and self.t[e - 1][1].upper() in KEYWORDS)
                  and not (self.t[e - 2][0] == "op" and self.t[e - 2][1] != ")")):
                alias, e = self.t[e - 1][1].upper(), e - 1
            items.append((s, e, alias))
        return items

    def check_block(self, k):
        end = self.block_end(k)
        pos = self.clauses(k, end)
        first_clause = min(pos.values()) if pos else end
        frm = self.region(pos, "FROM", end)
        if frm:
            depth = 0
            for m in range(*frm):
                depth += self.is_op(m, "(") - self.is_op(m, ")")
                if depth == 0 and self.is_word(m, "AS"):
                    return (f"ORA-03048: SQL reserved word 'AS' is not syntactically valid following "
                            f"'{self.t[m - 1][1]}' - en Oracle, un alias de table s'écrit sans AS : "
                            f"FROM Vol V")
        items = self.select_items(k + 1, first_clause)
        group = self.region(pos, "GROUP", end, skip=2)
        having = self.region(pos, "HAVING", end)
        aggregated = group is not None or any(self.has_aggregate(s, e) for s, e, _ in items)
        if not aggregated:
            return None
        keys, columns = set(), []
        if group:
            exprs = []
            for s, e in self.split_top(*group):
                if self.is_word(s, "ROLLUP", "CUBE") and self.is_op(s + 1, "("):
                    exprs += self.split_top(s + 2, e - 1)
                elif self.is_word(s, "GROUPING") and self.is_word(s + 1, "SETS"):
                    exprs += [(x + (self.is_op(x, "(")), y - (self.is_op(y - 1, ")")))
                              for x, y in self.split_top(s + 3, e - 1)]
                else:
                    exprs.append((s, e))
            for s, e in exprs:
                keys.add(self.norm(s, e))
                if e - s == 1 and self.t[s][0] in ("id", "qid"):
                    columns.append((None, self.t[s][1].upper().strip('"')))
                elif e - s == 3 and self.is_op(s + 1, "."):
                    columns.append((self.t[s][1].upper(), self.t[s + 2][1].upper().strip('"')))
        for s, e, alias in items:
            if self.norm(s, e) in keys or (alias and (None, alias.strip('"')) in columns):
                continue
            name = self.uncovered(s, e, keys, columns)
            if name:
                if group is None:
                    return (f"ORA-00937: not a single-group group function - « {name} » n'est pas "
                            f"agrégé : ajoutez un GROUP BY sur cette colonne ou retirez-la du SELECT")
                return (f'ORA-00979: "{name}": must appear in the GROUP BY clause or be used in an '
                        f"aggregate function - toute colonne du SELECT hors fonction d'agrégat doit "
                        f"figurer dans le GROUP BY")
        if having:
            name = self.uncovered(*having, keys, columns)
            if name:
                return (f'ORA-00979: "{name}": must appear in the GROUP BY clause or be used in an '
                        f"aggregate function - dans HAVING, une colonne doit être groupée ou agrégée")
        return None

    def quoted_aliases(self):
        """Identifiants entre guillemets définis comme alias dans la requête."""
        defs = set()
        for m, (kind, text, _, _) in enumerate(self.t):
            if kind == "qid" and text.startswith('"') and m > 0 and (
                    self.is_word(m - 1, "AS") or (self.t[m - 1][0] in ("qid", "num", "str")
                                                  or self.is_op(m - 1, ")")
                                                  or (self.t[m - 1][0] == "id"
                                                      and self.t[m - 1][1].upper() not in KEYWORDS))
                    and (self.is_op(m + 1, ",") or self.is_word(m + 1, "FROM") or m + 1 == len(self.t))):
                defs.add(text)
        return defs

    def run_checks(self):
        defs = None
        for m, (kind, text, _, _) in enumerate(self.t):
            if kind == "qid" and text.startswith('"') and len(text) >= 2:
                inner = text[1:-1]
                if inner != inner.upper():
                    defs = self.quoted_aliases() if defs is None else defs
                    if text not in defs:
                        return (f'ORA-00904: {text}: invalid identifier - entre guillemets doubles, '
                                f"un identifiant respecte la casse ; les chaînes s'écrivent entre "
                                f"apostrophes ('…')")
        for m in range(len(self.t)):
            if self.is_word(m, "SELECT"):
                err = self.check_block(m)
                if err:
                    return err
        return None


def check_oracle(sql):
    """Message d'erreur Oracle (ORA-… + explication) si la requête serait refusée par
    Oracle alors que SQLite l'accepterait ; None sinon. Appelé avant l'exécution."""
    return _Checker(sql).run_checks()


# ── Requêtes hiérarchiques : START WITH / CONNECT BY → WITH RECURSIVE ────────

_SET_OPS = ("UNION", "INTERSECT", "EXCEPT", "MINUS")


class _Hierarchy(_Checker):
    """Traduit un bloc SELECT hiérarchique (table unique) en requête récursive :
        WITH RECURSIVE _hN AS (
            SELECT a.*, 1 AS LEVEL_, <chemin> AS _path FROM T a WHERE <START WITH>
            UNION ALL
            SELECT _c.*, _p.LEVEL_ + 1, _p._path || '/' || <id> FROM T _c JOIN _hN _p
                ON <CONNECT BY : PRIOR col → _p.col, col → _c.col>
                WHERE <ligne absente du chemin : arrêt sur cycle>
            ORDER BY _path)                       -- file : parcours en profondeur (Oracle)
        SELECT <liste, LEVEL → LEVEL_> FROM _hN a [WHERE …] [ORDER BY …]
    Le WHERE d'origine s'applique après la construction de la hiérarchie, comme sous Oracle."""

    def is_hierarchical(self, k, end):
        pos = self.clauses(k, end)
        return "CONNECT" in pos and self.is_word(pos["CONNECT"] + 1, "BY")

    def text(self, a, b):
        return self.src[self.t[a][2]:self.t[b - 1][3]] if b > a else ""

    def with_level(self, a, b):
        """Texte de [a, b) où LEVEL (pseudo-colonne) devient LEVEL_."""
        out = []
        for m in range(a, b):
            if m > a:
                out.append(self.gap(m - 1, m))
            bare = self.is_word(m, "LEVEL") and not self.is_op(m + 1, "(") \
                and not (m > a and self.is_op(m - 1, "."))
            out.append("LEVEL_" if bare else self.t[m][1])
        return "".join(out)

    def column(self, m, b, names):
        """Référence de colonne en m : (suivant, nom) ; qualifiée par la table ou son alias."""
        if self.t[m][0] == "qid":
            return m + 1, self.t[m][1]
        if self.t[m][0] != "id":
            return None
        up = self.t[m][1].upper()
        if self.is_op(m + 1, ".") and m + 2 < b and self.t[m + 2][0] in ("id", "qid"):
            return (m + 3, self.t[m + 2][1]) if up in names else None
        if up in KEYWORDS or up in _CONSTANTS or up == "CASE" or self.is_op(m + 1, "("):
            return None
        return m + 1, self.t[m][1]

    def connect_condition(self, a, b, names):
        out, m = [], a
        while m < b:
            if m > a:
                out.append(self.gap(m - 1, m))
            if self.is_op(m, "(") and self.is_subquery(m):
                return None
            if self.is_word(m, "PRIOR"):
                ref = self.column(m + 1, b, names)
                if ref is None:
                    return None
                out.append(f"_p.{ref[1]}")
                m = ref[0]
                continue
            if self.is_word(m, "LEVEL") and not self.is_op(m + 1, "("):
                out.append("(_p.LEVEL_ + 1)")
                m += 1
                continue
            ref = self.column(m, b, names)
            if ref is not None:
                out.append(f"_c.{ref[1]}")
                m = ref[0]
                continue
            out.append(self.t[m][1])
            m += 1
        return "".join(out)

    def translate_block(self, k, end, n):
        pos = self.clauses(k, end)
        if "FROM" not in pos or "GROUP" in pos or "HAVING" in pos:
            return None
        if "START" in pos and not self.is_word(pos["START"] + 1, "WITH"):
            return None

        def part(name, skip):
            if name not in pos:
                return None
            after = [p for p in pos.values() if p > pos[name]]
            return pos[name] + skip, min(after) if after else end

        fa, fb = part("FROM", 1)
        if fb - fa == 1 and self.t[fa][0] == "id":
            table = alias = self.t[fa][1]
        elif (fb - fa == 2 and self.t[fa][0] == "id" and self.t[fa + 1][0] == "id"
              and self.t[fa + 1][1].upper() not in KEYWORDS):
            table, alias = self.t[fa][1], self.t[fa + 1][1]
        else:
            return None                              # jointure : non simulé
        ca, cb = part("CONNECT", 2)
        if self.is_word(ca, "NOCYCLE"):
            ca += 1
        if any(self.is_word(m, "PRIOR") and not ca <= m < cb for m in range(k, end)):
            return None
        if "ORDER" in pos and self.is_word(pos["ORDER"] + 1, "SIBLINGS"):
            return None
        cond = self.connect_condition(ca, cb, {table.upper(), alias.upper()})
        if cond is None:
            return None
        start, where, order = part("START", 2), part("WHERE", 1), part("ORDER", 2)
        name, row_id = f"_h{n}", "printf('%010d', {}.rowid)"
        base = (f"SELECT {alias}.*, 1 AS LEVEL_, {row_id.format(alias)} AS _path FROM {table} {alias}"
                + (f" WHERE {self.text(*start)}" if start else ""))
        step = (f"SELECT _c.*, _p.LEVEL_ + 1, _p._path || '/' || {row_id.format('_c')} "
                f"FROM {table} _c JOIN {name} _p ON {cond} "
                f"WHERE instr('/' || _p._path || '/', '/' || {row_id.format('_c')} || '/') = 0")
        cte = f"WITH RECURSIVE {name} AS ({base} UNION ALL {step} ORDER BY _path)"
        final = (f"SELECT {self.with_level(k + 1, pos['FROM'])} FROM {name} {alias}"
                 + (f" WHERE {self.with_level(*where)}" if where else "")
                 + (f" ORDER BY {self.with_level(*order)}" if order else ""))
        # WITH doit ouvrir l'instruction : bloc pris dans une opération ensembliste, ou
        # précédé d'un WITH de premier niveau → encapsulé dans une sous-requête.
        compound = (self.is_word(end, *_SET_OPS) or self.is_word(k - 1, *_SET_OPS)
                    or (self.is_word(k - 1, "ALL") and self.is_word(k - 2, "UNION")))
        depth, stmt = 0, k
        while stmt > 0 and not self.is_op(stmt - 1, ";"):
            stmt -= 1
        for m in range(stmt, k):
            depth += self.is_op(m, "(") - self.is_op(m, ")")
        if compound or (depth == 0 and self.is_word(stmt, "WITH")):
            return f"SELECT * FROM ({cte} {final})"
        return f"{cte} {final}"

    def rewrite_one(self, n):
        blocks = [(k, self.block_end(k)) for k in range(len(self.t)) if self.is_word(k, "SELECT")]
        blocks = [(k, e) for k, e in blocks if self.is_hierarchical(k, e)]
        for k, end in blocks:
            if any(k < k2 < end for k2, _ in blocks):
                continue                             # du plus imbriqué vers l'extérieur
            text = self.translate_block(k, end, n)
            if text is not None:
                return self.src[:self.t[k][2]] + text + self.src[self.t[end - 1][3]:]
        return None


def rewrite_hierarchical(sql):
    """START WITH / CONNECT BY → WITH RECURSIVE (voir _Hierarchy). Les formes non prises
    en charge (jointure dans le FROM, ORDER SIBLINGS BY, PRIOR hors CONNECT BY…) sont
    laissées telles quelles."""
    for n in range(1, 50):
        rewritten = _Hierarchy(sql).rewrite_one(n)
        if rewritten is None:
            break
        sql = rewritten
    return sql


def rewrite_oracle_syntax(sql):
    """Traduction syntaxique Oracle → SQLite (voir docstring du module), hors ALL/ANY."""
    return _Rewriter(sql).run()


def translate_oracle(sql):
    """Traduction complète Oracle → SQLite appliquée à toute requête exécutée."""
    return rewrite_oracle_syntax(rewrite_hierarchical(rewrite_quantifiers(sql)))


# ── Fonctions à sémantique Oracle ────────────────────────────────────────────


class OracleError(Exception):
    pass


_DATE_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2}))?$")
_NUM_RE = re.compile(r"^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$")
_INT_RE = re.compile(r"^[+-]?[0-9]+$")
_MONTHS = ("JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST",
           "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER")
_DAYS = ("SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY")
_ROMAN = ("I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII")


def _idiv(a, b):
    """Division entière arrondie vers −∞ (identique à Math.floor(a / b) en JS)."""
    return a // b


def _leap(y):
    return y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)


def _month_len(y, m):
    return (31, 29 if _leap(y) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)[m - 1]


def _days_from_civil(y, m, d):
    """Jours depuis le 1970-01-01 (algorithme de H. Hinnant, entiers uniquement)."""
    y -= m <= 2
    era = _idiv(y, 400)
    yoe = y - era * 400
    doy = _idiv(153 * (m - 3 if m > 2 else m + 9) + 2, 5) + d - 1
    doe = yoe * 365 + _idiv(yoe, 4) - _idiv(yoe, 100) + doy
    return era * 146097 + doe - 719468


def _civil_from_days(z):
    z += 719468
    era = _idiv(z, 146097)
    doe = z - era * 146097
    yoe = _idiv(doe - _idiv(doe, 1460) + _idiv(doe, 36524) - _idiv(doe, 146096), 365)
    doy = doe - (365 * yoe + _idiv(yoe, 4) - _idiv(yoe, 100))
    mp = _idiv(5 * doy + 2, 153)
    d = doy - _idiv(153 * mp + 2, 5) + 1
    m = mp + 3 if mp < 10 else mp - 9
    return yoe + era * 400 + (m <= 2), m, d


def _as_date(v):
    """(jours, secondes) si v est une date ISO valide (texte), sinon None."""
    if not isinstance(v, str):
        return None
    m = _DATE_RE.match(v)
    if not m:
        return None
    y, mo, d, h, mi, s = (int(x) if x else 0 for x in m.groups())
    if not (1 <= y and 1 <= mo <= 12 and 1 <= d <= _month_len(y, mo)
            and h <= 23 and mi <= 59 and s <= 59):
        return None
    return _days_from_civil(y, mo, d), h * 3600 + mi * 60 + s


def _make_date(days, secs):
    y, m, d = _civil_from_days(days)
    if not 1 <= y <= 9999:
        raise OracleError("ORA-01841: (full) year must be between -4713 and +9999, and not be 0")
    if secs == 0:
        return f"{y:04d}-{m:02d}-{d:02d}"
    h, r = divmod(secs, 3600)
    return f"{y:04d}-{m:02d}-{d:02d} {h:02d}:{r // 60:02d}:{r % 60:02d}"


def _parts(dt):
    days, secs = dt
    y, m, d = _civil_from_days(days)
    return y, m, d, secs // 3600, secs % 3600 // 60, secs % 60


def _require_date(v):
    dt = _as_date(v)
    if dt is None:
        raise OracleError("ORA-00932: inconsistent datatypes: expected DATE got NUMBER")
    return dt


def _num(v):
    if isinstance(v, bool):
        return int(v)
    if isinstance(v, (int, float)):
        return v
    if isinstance(v, str):
        s = v.strip()
        if _NUM_RE.match(s):
            return int(s) if _INT_RE.match(s) else float(s)
    raise OracleError("ORA-01722: invalid number")


def _clean(r):
    """Entier si le résultat est entier (même convention que JS : un seul type nombre)."""
    if isinstance(r, float) and r.is_integer() and abs(r) < 2 ** 53:
        return int(r)
    return r


def _plain(x):
    """Développement décimal sans exposant du plus court affichage du nombre."""
    s = str(x) if isinstance(x, int) else repr(float(x))
    m = re.match(r"^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$", s)
    sign, ip, fp, exp = m.group(1), m.group(2), m.group(3) or "", int(m.group(4) or 0)
    digits, point = ip + fp, len(ip) + exp
    if point <= 0:
        digits, point = "0" * (1 - point) + digits, 1
    elif point > len(digits):
        digits += "0" * (point - len(digits))
    ip, fp = digits[:point].lstrip("0") or "0", digits[point:].rstrip("0")
    return sign, ip, fp


def _num_text(x):
    """Conversion implicite nombre → texte façon Oracle (0.5 → '.5')."""
    sign, ip, fp = _plain(_clean(x))
    if not fp:
        return ("-" if sign and ip != "0" else "") + ip
    return sign + ("" if ip == "0" else ip) + "." + fp


def _text(v):
    if isinstance(v, str):
        return ora_date_text(v)
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return _num_text(v)
    raise OracleError("ORA-00932: inconsistent datatypes")


def _int_arg(v):
    """Argument entier Oracle : nombre tronqué vers zéro."""
    return math.trunc(_num(v))


def _shift(dt, days):
    total = dt[0] * 86400 + dt[1] + math.floor(days * 86400 + 0.5)
    d = _idiv(total, 86400)
    return _make_date(d, total - d * 86400)


def ora_add(a, b):
    if a is None or b is None:
        return None
    da, db = _as_date(a), _as_date(b)
    if da and db:
        raise OracleError("ORA-00975: date + date not allowed")
    if da:
        return _shift(da, _num(b))
    if db:
        return _shift(db, _num(a))
    return _clean(_num(a) + _num(b))


def ora_sub(a, b):
    if a is None or b is None:
        return None
    da, db = _as_date(a), _as_date(b)
    if da and db:
        return _clean(((da[0] * 86400 + da[1]) - (db[0] * 86400 + db[1])) / 86400)
    if da:
        return _shift(da, -_num(b))
    if db:
        raise OracleError("ORA-00932: inconsistent datatypes: expected NUMBER got DATE")
    return _clean(_num(a) - _num(b))


def ora_div(a, b):
    if a is None or b is None:
        return None
    if _as_date(a) or _as_date(b):
        raise OracleError("ORA-00932: inconsistent datatypes: expected NUMBER got DATE")
    d = _num(b)
    if d == 0:
        raise OracleError("ORA-01476: divisor is equal to zero")
    return _clean(_num(a) / d)


def _nonempty(s):
    """Oracle : la chaîne vide est NULL."""
    return None if s == "" else s


def ora_concat(a, b):
    """Oracle ignore NULL dans une concaténation ('A' || NULL = 'A')."""
    if a is None and b is None:
        return None
    return _nonempty(("" if a is None else _text(a)) + ("" if b is None else _text(b)))


def ora_nvl(a, b):
    return b if a is None else a


def ora_nvl2(a, b, c):
    return c if a is None else b


def ora_mod(a, b):
    if a is None or b is None:
        return None
    m, n = _num(a), _num(b)
    if n == 0:
        return m
    if isinstance(m, int) and isinstance(n, int):
        r = abs(m) % abs(n)
        return -r if m < 0 else r
    return _clean(math.fmod(m, n))


def _pad(s, n, pad, left):
    if s is None or n is None or pad is None:
        return None
    s, n, pad = _text(s), _int_arg(n), _text(pad)
    if n < 1 or pad == "":
        return None
    if len(s) >= n:
        return s[:n]
    fill = (pad * (n // len(pad) + 1))[:n - len(s)]
    return fill + s if left else s + fill


def ora_lpad(s, n, pad):
    return _pad(s, n, pad, True)


def ora_rpad(s, n, pad):
    return _pad(s, n, pad, False)


_ALNUM_RE = re.compile(r"[A-Za-z0-9À-ɏ]")


def ora_initcap(s):
    if s is None:
        return None
    out, prev = [], False
    for ch in _text(s):
        cur = bool(_ALNUM_RE.match(ch))
        out.append((ch.lower() if prev else ch.upper()) if cur else ch)
        prev = cur
    return _nonempty("".join(out))


def ora_substr(s, p, length):
    if s is None or p is None:
        return None
    s = _text(s)
    p, n = _int_arg(p), len(s)
    start = p - 1 if p > 0 else (n + p if p < 0 else 0)
    if start < 0 or start >= n:
        return None
    if length is None:
        r = s[start:]
    else:
        ln = _int_arg(length)
        if ln < 1:
            return None
        r = s[start:start + ln]
    return r or None


# REGEXP_LIKE : le motif d'Oracle (POSIX étendu, plus \d \w \s) est réécrit dans le
# sous-ensemble commun aux moteurs de Python et de JavaScript.
_RX_LETTER = "A-Za-zÀ-ÖØ-öø-ɏ"
_RX_PUNCT = r"!-\/:-@\[-`{-~"
_RX_CLASSES = {
    "alpha": _RX_LETTER, "digit": "0-9", "alnum": "0-9" + _RX_LETTER,
    "upper": "A-ZÀ-ÖØ-Þ", "lower": "a-zß-öø-ÿ", "space": r" \t\n\r\f\v", "blank": r" \t",
    "punct": _RX_PUNCT, "xdigit": "0-9A-Fa-f",
}
_RX_PERL = {"d": "0-9", "w": "0-9_" + _RX_LETTER, "s": r" \t\n\r\f\v"}
_RX_ALNUM = re.compile(r"[A-Za-z0-9]")
_RX_CLASS = re.compile(r"\[:([^:\]]*):\]")
_RX_QUANT = re.compile(r"\{([0-9]+)(,([0-9]*))?\}")
_RX_SPECIAL = "!\"#$%&'()*+,-./:;<=>?@[\\]^`{|}~"


def _rx_literal(ch):
    return "\\" + ch if ch in _RX_SPECIAL else ch


def _rx_bracket(p, i):
    """Expression entre crochets ouverte en p[i] : (texte réécrit, indice suivant)."""
    out, i = "[", i + 1
    if p[i:i + 1] == "^":
        out, i = "[^", i + 1
    first = True
    while True:
        ch = p[i:i + 1]
        if not ch:
            raise OracleError("ORA-12726: unmatched bracket in regular expression")
        if ch == "]" and not first:
            return out + "]", i + 1
        first = False
        m = _RX_CLASS.match(p, i)
        if m:
            if m.group(1) not in _RX_CLASSES:
                raise OracleError("ORA-12729: invalid character class in regular expression")
            out += _RX_CLASSES[m.group(1)]
            i = m.end()
            continue
        hi = p[i + 2:i + 3]
        if p[i + 1:i + 2] == "-" and hi and hi != "]":
            if ord(hi) < ord(ch):
                raise OracleError("ORA-12728: invalid range in regular expression")
            out += _rx_literal(ch) + "-" + _rx_literal(hi)
            i += 3
            continue
        out += _rx_literal(ch)
        i += 1


def _rx_translate(p, dot_all, multiline, extended):
    out, i, opened, groups, atom = "", 0, 0, 0, False
    while i < len(p):
        ch = p[i]
        quant = None
        if ch in "*+?":
            quant, i = ch, i + 1
        elif ch == "{" and _RX_QUANT.match(p, i):
            m = _RX_QUANT.match(p, i)
            if m.group(3) and int(m.group(3)) < int(m.group(1)):
                raise OracleError("ORA-12728: invalid range in regular expression")
            quant, i = m.group(0), m.end()
        if quant:
            if not atom:
                raise OracleError("REGEXP_LIKE : "
                                  "quantificateur sans élément à répéter (non simulé)")
            if p[i:i + 1] == "?":
                quant, i = quant + "?", i + 1
            out, atom = out + quant, False
            continue
        i += 1
        atom = True
        if extended and ch in " \t\n\r":
            continue
        if ch == "[":
            text, i = _rx_bracket(p, i - 1)
            out += text
        elif ch == "\\":
            nxt = p[i:i + 1]
            i += 1
            if nxt and nxt in "123456789":
                if int(nxt) > groups:
                    raise OracleError("ORA-12727: invalid back reference in regular expression")
                out += f"(?:\\{nxt})"
            elif nxt and nxt.lower() in _RX_PERL:
                out += ("[" if nxt.islower() else "[^") + _RX_PERL[nxt.lower()] + "]"
            else:
                out += _rx_literal(nxt or ch)
        elif ch == ".":
            out += r"[\s\S]" if dot_all else r"[^\n]"
        elif ch == "^":
            out, atom = out + (r"(?<![^\n])" if multiline else r"(?<![\s\S])"), False
        elif ch == "$":
            out, atom = out + (r"(?![^\n])" if multiline else r"(?![\s\S])"), False
        elif ch == "(":
            out, opened, groups, atom = out + "(", opened + 1, groups + 1, False
        elif ch == ")":
            if not opened:
                raise OracleError("ORA-12725: unmatched parentheses in regular expression")
            out, opened = out + ")", opened - 1
        elif ch == "|":
            out, atom = out + "|", False
        else:
            out += _rx_literal(ch)
    if opened:
        raise OracleError("ORA-12725: unmatched parentheses in regular expression")
    return out


def ora_regexp_like(s, pattern, options):
    """1 si une partie de s correspond au motif, 0 sinon (NULL si s ou le motif est NULL)."""
    if s is None or pattern is None:
        return None
    ignore_case = dot_all = multiline = extended = False
    for opt in "" if options is None else _text(options):
        if opt in "ic":
            ignore_case = opt == "i"
        elif opt == "n":
            dot_all = True
        elif opt == "m":
            multiline = True
        elif opt == "x":
            extended = True
        else:
            raise OracleError("ORA-01760: illegal argument for function")
    source = _rx_translate(_text(pattern), dot_all, multiline, extended)
    return int(re.search(source, _text(s), re.IGNORECASE if ignore_case else 0) is not None)


def ora_instr(s, sub, pos, occ):
    if s is None or sub is None or pos is None or occ is None:
        return None
    s, sub, pos, occ = _text(s), _text(sub), _int_arg(pos), _int_arg(occ)
    if occ < 1:
        raise OracleError("ORA-01428: argument is out of range")
    if pos == 0:
        return 0
    if pos > 0:
        idx = pos - 1
        while True:
            f = s.find(sub, idx)
            if f < 0:
                return 0
            occ -= 1
            if occ == 0:
                return f + 1
            idx = f + 1
    start = len(s) + pos
    while start >= 0:
        f = s.rfind(sub, 0, start + len(sub))
        if f < 0:
            return 0
        occ -= 1
        if occ == 0:
            return f + 1
        start = f - 1
    return 0


def ora_to_number(v):
    return None if v is None else _clean(_num(v))


# Modèles de format de date (TO_CHAR / TO_DATE / TRUNC)
_FMT_RE = re.compile(
    r'"[^"]*"|FM|FX|YYYY|RRRR|YYY|YY|RR|Y|MONTH|MON|MM|RM|DDD|DD|DAY|DY|D|HH24|HH12|HH|MI|SS'
    r"|A\.M\.|P\.M\.|AM|PM|Q|J|[-/,.;: ]+", re.IGNORECASE)


def _fmt_tokens(fmt):
    toks, pos = [], 0
    while pos < len(fmt):
        m = _FMT_RE.match(fmt, pos)
        if not m:
            raise OracleError("ORA-01821: date format not recognized")
        toks.append(m.group())
        pos = m.end()
    return toks


def _is_digit(c):
    return "0" <= c <= "9"


def _is_alpha(c):
    return c.lower() != c.upper()


def _is_alnum(c):
    return _is_digit(c) or _is_alpha(c)


def _styled(word, model):
    """Casse Oracle, d'après les lettres du modèle : 'Mon' → Apr, 'MON' → APR, 'mon' → apr."""
    letters = [c for c in model if _is_alpha(c)]
    if letters[0] == letters[0].lower():
        return word.lower()
    if len(letters) > 1 and letters[1] == letters[1].upper():
        return word.upper()
    return word[:1].upper() + word[1:].lower()


def _now():
    n = datetime.datetime.now()
    return _days_from_civil(n.year, n.month, n.day), n.hour * 3600 + n.minute * 60 + n.second


def ora_sysdate():
    return _make_date(*_now())


def _format_date(dt, fmt):
    y, mo, d, h, mi, s = _parts(dt)
    wd = (dt[0] % 7 + 4) % 7
    fm, out = False, []
    for tok in _fmt_tokens(fmt):
        up = tok.upper()

        def num(v, w):
            return str(v) if fm else str(v).zfill(w)
        if tok.startswith('"'):
            out.append(tok[1:-1])
        elif up == "FM":
            fm = not fm
        elif up == "FX":
            pass
        elif up in ("YYYY", "RRRR"):
            out.append(num(y, 4))
        elif up == "YYY":
            out.append(num(y % 1000, 3))
        elif up in ("YY", "RR"):
            out.append(num(y % 100, 2))
        elif up == "Y":
            out.append(str(y % 10))
        elif up == "MONTH":
            name = _MONTHS[mo - 1]
            out.append(_styled(name if fm else name.ljust(9), tok))
        elif up == "MON":
            out.append(_styled(_MONTHS[mo - 1][:3], tok))
        elif up == "MM":
            out.append(num(mo, 2))
        elif up == "RM":
            r = _ROMAN[mo - 1]
            out.append(_styled(r if fm else r.ljust(4), tok))
        elif up == "DDD":
            out.append(num(dt[0] - _days_from_civil(y, 1, 1) + 1, 3))
        elif up == "DD":
            out.append(num(d, 2))
        elif up == "DAY":
            name = _DAYS[wd]
            out.append(_styled(name if fm else name.ljust(9), tok))
        elif up == "DY":
            out.append(_styled(_DAYS[wd][:3], tok))
        elif up == "D":
            out.append(str(wd + 1))
        elif up in ("HH", "HH12"):
            out.append(num((h + 11) % 12 + 1, 2))
        elif up == "HH24":
            out.append(num(h, 2))
        elif up == "MI":
            out.append(num(mi, 2))
        elif up == "SS":
            out.append(num(s, 2))
        elif up in ("AM", "PM"):
            out.append(_styled("AM" if h < 12 else "PM", tok))
        elif up in ("A.M.", "P.M."):
            out.append(_styled("A.M." if h < 12 else "P.M.", tok))
        elif up == "Q":
            out.append(str((mo - 1) // 3 + 1))
        elif up == "J":
            out.append(str(dt[0] + 2440588))
        else:
            out.append(tok)
    return "".join(out)


def _round_digits(ip, fp, n):
    """Arrondi décimal exact (demi vers l'infini) à n décimales sur les chiffres."""
    padded = fp + "0" * (n + 1)
    keep, carry = list(ip + padded[:n]), padded[n] >= "5"
    i = len(keep) - 1
    while carry and i >= 0:
        if keep[i] == "9":
            keep[i] = "0"
            i -= 1
        else:
            keep[i] = chr(ord(keep[i]) + 1)
            carry = False
    s = ("1" if carry else "") + "".join(keep)
    new_ip, new_fp = (s[:len(s) - n], s[len(s) - n:]) if n else (s, "")
    return new_ip.lstrip("0") or "0", new_fp


_NUMFMT_ERR = "ORA-01481: invalid number format model"


def _format_number(x, fmt):
    """TO_CHAR(nombre, format) : éléments 9 0 , . G D $ B S MI PR FM EEEE."""
    f = fmt.upper()
    fm = f.startswith("FM")
    f = f[2:] if fm else f
    blank_zero = dollar = lead_s = False
    while f[:1] in ("B", "$", "S") and f:
        blank_zero, dollar, lead_s = (blank_zero or f[0] == "B", dollar or f[0] == "$",
                                      lead_s or f[0] == "S")
        f = f[1:]
    eeee = f.endswith("EEEE")
    f = f[:-4] if eeee else f
    mi, pr = f.endswith("MI"), f.endswith("PR")
    f = f[:-2] if mi or pr else f
    trail_s = not lead_s and f.endswith("S")
    f = f[:-1] if trail_s else f
    body = f.replace("G", ",").replace("D", ".")
    if not body or any(c not in "90,." for c in body) or body.count(".") > 1:
        raise OracleError(_NUMFMT_ERR)
    int_fmt, frac_fmt = (body.split(".") + [None])[:2] if "." in body else (body, None)
    if frac_fmt is not None and "," in frac_fmt:
        raise OracleError(_NUMFMT_ERR)
    nfrac = len(frac_fmt) if frac_fmt is not None else 0
    width = len(body) + dollar + (2 if pr else 1) + (5 if eeee else 0)
    sign, ip, fp = _plain(_clean(x))
    neg = sign == "-"

    def trim(frac):
        """FM : supprime les zéros finaux des positions 9."""
        while fm and frac and frac[-1] == "0" and frac_fmt[len(frac) - 1] == "9":
            frac = frac[:-1]
        return frac

    if eeee:
        slots = int_fmt.replace(",", "")
        if len(slots) != 1:
            raise OracleError(_NUMFMT_ERR)
        sig = (ip + fp).lstrip("0")
        if not sig:
            mant, frac, exp = "0", "0" * nfrac, 0
        else:
            exp = len(ip) - 1 if ip != "0" else -(len(fp) - len(fp.lstrip("0")) + 1)
            r_ip, _ = _round_digits(sig[:1 + nfrac].ljust(1 + nfrac, "0"), sig[1 + nfrac:], 0)
            if len(r_ip) > 1 + nfrac:
                r_ip, exp = r_ip[:1 + nfrac], exp + 1
            r_ip = r_ip.rjust(1 + nfrac, "0")
            mant, frac = r_ip[0], r_ip[1:]
        frac = trim(frac)
        lead = mant if (mant != "0" or slots == "0" or fm) else " "
        out = (" " if not fm else "") + lead + ("." + frac if frac_fmt is not None else "")
        out += "E" + ("+" if exp >= 0 else "-") + str(abs(exp)).zfill(2)
    else:
        ip, fp = _round_digits(ip, fp, nfrac)
        if blank_zero and ip == "0" and set(fp) <= {"0"}:
            return "" if fm else " " * width
        digits = "" if ip == "0" else ip
        slot_pos = [i for i, c in enumerate(int_fmt) if c in "90"]
        if len(digits) > len(slot_pos):
            return "#" * width
        first_zero = int_fmt.find("0")
        chars = list(int_fmt)
        for n_from_right, pos in enumerate(reversed(slot_pos)):
            if n_from_right < len(digits):
                chars[pos] = digits[len(digits) - 1 - n_from_right]
            else:
                chars[pos] = "0" if 0 <= first_zero <= pos else " "
        frac = trim(fp) if frac_fmt is not None else ""
        shown = any(chars[p] != " " for p in slot_pos)
        if slot_pos and not shown and (nfrac == 0 or (fm and frac == "")):
            chars[slot_pos[-1]] = "0"
        for i, c in enumerate(int_fmt):
            if c == ",":
                chars[i] = "," if any(chars[p] != " " for p in slot_pos if p < i) else " "
        out = "".join(chars) + ("." + frac if frac_fmt is not None else "")

    def insert_first(s, ins):
        stripped = s.lstrip(" ")
        return s[:len(s) - len(stripped)] + ins + stripped

    if dollar:
        out = insert_first(out, "$")
    if lead_s:
        out = insert_first(out, "-" if neg else "+")
    elif trail_s:
        out += "-" if neg else "+"
    elif mi:
        out += "-" if neg else " "
    elif pr:
        out = insert_first(out, "<") + ">" if neg else " " + out + " "
    else:
        out = insert_first(out, "-" if neg else " ")
    return out.strip(" ") if fm else out


def ora_to_char(v, fmt):
    if v is None:
        return None
    dt = _as_date(v)
    if dt is not None:
        return _nonempty(_format_date(dt, "DD-MON-RR" if fmt is None else _text(fmt)))
    if fmt is None:
        return _nonempty(v) if isinstance(v, str) else _num_text(v)
    return _nonempty(_format_number(_num(v), _text(fmt)))


def ora_to_date(v, fmt):
    if v is None:
        return None
    s = v if isinstance(v, str) else _text(v)  # un texte se lit tel quel
    fmt = "DD-MON-RR" if fmt is None else _text(fmt)
    now_y, now_m, _, _, _, _ = _parts(_now())
    y = mo = None
    d, h, mi, sec, pm = 1, 0, 0, 0, None
    pos, n = 0, len(s)

    def read_num(width):
        nonlocal pos
        while pos < n and s[pos] == " ":
            pos += 1
        start = pos
        while pos < n and pos - start < width and _is_digit(s[pos]):
            pos += 1
        if pos == start:
            raise OracleError("ORA-01840: input value not long enough for date format" if pos >= n
                              else "ORA-01858: a non-numeric character was found where a numeric was expected")
        return int(s[start:pos]), pos - start

    def read_word():
        nonlocal pos
        while pos < n and s[pos] == " ":
            pos += 1
        start = pos
        while pos < n and _is_alpha(s[pos]):
            pos += 1
        return s[start:pos].upper()

    for tok in _fmt_tokens(fmt):
        up = tok.upper()
        if tok.startswith('"'):
            lit = tok[1:-1]
            if s[pos:pos + len(lit)].upper() != lit.upper():
                raise OracleError("ORA-01861: literal does not match format string")
            pos += len(lit)
        elif up in ("FM", "FX"):
            pass
        elif not _is_alpha(up[0]):
            while pos < n and not _is_alnum(s[pos]):
                pos += 1
        elif up in ("YYYY", "RRRR"):
            y, _ = read_num(4)
        elif up in ("YY", "RR"):
            v2, width = read_num(4 if up == "RR" else 2)
            if width > 2:
                y = v2
            elif up == "YY":
                y = now_y // 100 * 100 + v2
            else:
                century = now_y // 100 * 100
                if v2 < 50:
                    y = century + v2 + (100 if now_y % 100 >= 50 else 0)
                else:
                    y = century + v2 - (100 if now_y % 100 < 50 else 0)
        elif up in ("YYY", "Y"):
            v2, _ = read_num(len(up))
            y = now_y // 10 ** len(up) * 10 ** len(up) + v2
        elif up == "MM":
            mo, _ = read_num(2)
        elif up in ("MON", "MONTH"):
            w = read_word()
            names = [m if up == "MONTH" else m[:3] for m in _MONTHS]
            if w not in names and not (up == "MON" and w in _MONTHS):
                raise OracleError("ORA-01843: not a valid month")
            mo = (names.index(w) if w in names else _MONTHS.index(w)) + 1
        elif up == "DD":
            d, _ = read_num(2)
        elif up in ("DY", "DAY"):
            w = read_word()
            if w not in _DAYS and w not in [x[:3] for x in _DAYS]:
                raise OracleError("ORA-01846: not a valid day of the week")
        elif up in ("HH", "HH12"):
            h, _ = read_num(2)
            if not 1 <= h <= 12:
                raise OracleError("ORA-01849: hour must be between 1 and 12")
            pm = pm or False
        elif up == "HH24":
            h, _ = read_num(2)
            if h > 23:
                raise OracleError("ORA-01850: hour must be between 0 and 23")
        elif up == "MI":
            mi, _ = read_num(2)
            if mi > 59:
                raise OracleError("ORA-01851: minutes must be between 0 and 59")
        elif up == "SS":
            sec, _ = read_num(2)
            if sec > 59:
                raise OracleError("ORA-01852: seconds must be between 0 and 59")
        elif up in ("AM", "PM", "A.M.", "P.M."):
            while pos < n and s[pos] == " ":
                pos += 1
            w = s[pos:pos + len(up)].upper()
            if w not in ("AM", "PM", "A.M.", "P.M.") or len(w) != len(up):
                raise OracleError("ORA-01855: AM/A.M. or PM/P.M. required")
            pm = w[0] == "P"
            pos += len(up)
        else:
            raise OracleError(f"TO_DATE : l'élément de format {tok} n'est pas simulé")
    while pos < n and s[pos] == " ":
        pos += 1
    if pos < n:
        raise OracleError("ORA-01830: date format picture ends before converting entire input string")
    if pm is not None:
        h = h % 12 + (12 if pm else 0)
    y = now_y if y is None else y
    mo = now_m if mo is None else mo
    if not 1 <= y <= 9999:
        raise OracleError("ORA-01841: (full) year must be between -4713 and +9999, and not be 0")
    if not 1 <= mo <= 12:
        raise OracleError("ORA-01843: not a valid month")
    if not 1 <= d <= _month_len(y, mo):
        raise OracleError("ORA-01847: day of month must be between 1 and last day of month")
    return _make_date(_days_from_civil(y, mo, d), h * 3600 + mi * 60 + sec)


def ora_add_months(v, n):
    if v is None or n is None:
        return None
    dt = _require_date(v)
    y, mo, d, _, _, _ = _parts(dt)
    total = y * 12 + mo - 1 + _int_arg(n)
    ny, nm = _idiv(total, 12), total - _idiv(total, 12) * 12 + 1
    if not 1 <= ny <= 9999:
        raise OracleError("ORA-01841: (full) year must be between -4713 and +9999, and not be 0")
    last = _month_len(ny, nm)
    nd = last if d == _month_len(y, mo) else min(d, last)
    return _make_date(_days_from_civil(ny, nm, nd), dt[1])


def ora_months_between(a, b):
    if a is None or b is None:
        return None
    da, db = _require_date(a), _require_date(b)
    y1, m1, d1, _, _, _ = _parts(da)
    y2, m2, d2, _, _, _ = _parts(db)
    months = (y1 - y2) * 12 + (m1 - m2)
    if d1 == d2 or (d1 == _month_len(y1, m1) and d2 == _month_len(y2, m2)):
        return months
    return _clean(months + ((d1 - d2) * 86400 + (da[1] - db[1])) / 2678400)


def ora_last_day(v):
    if v is None:
        return None
    dt = _require_date(v)
    y, mo, _, _, _, _ = _parts(dt)
    return _make_date(_days_from_civil(y, mo, _month_len(y, mo)), dt[1])


def ora_trunc(v, fmt):
    if v is None:
        return None
    dt = _as_date(v)
    if dt is not None:
        up = "DD" if fmt is None else _text(fmt).upper()
        y, mo, _, h, mi, _ = _parts(dt)
        if up in ("DD", "DDD", "J"):
            return _make_date(dt[0], 0)
        if up in ("MM", "MON", "MONTH", "RM"):
            return _make_date(_days_from_civil(y, mo, 1), 0)
        if up in ("YYYY", "SYYYY", "YEAR", "SYEAR", "YYY", "YY", "Y"):
            return _make_date(_days_from_civil(y, 1, 1), 0)
        if up == "Q":
            return _make_date(_days_from_civil(y, (mo - 1) // 3 * 3 + 1, 1), 0)
        if up in ("DAY", "DY", "D"):
            return _make_date(dt[0] - (dt[0] % 7 + 4) % 7, 0)
        if up in ("HH", "HH12", "HH24"):
            return _make_date(dt[0], h * 3600)
        if up == "MI":
            return _make_date(dt[0], h * 3600 + mi * 60)
        raise OracleError("ORA-01821: date format not recognized")
    if fmt is None:
        digits = 0
    else:
        digits = _int_arg(fmt)
    sign, ip, fp = _plain(_clean(_num(v)))
    if digits >= 0:
        fp = fp[:digits]
    else:
        keep = len(ip) + digits
        ip, fp = (ip[:keep] + "0" * -digits) if keep > 0 else "0", ""
    text = sign + ip + ("." + fp if fp else "")
    return _clean(float(text)) if fp else _clean(int(text))


def ora_round(v, n):
    """ROUND Oracle : arrondi décimal exact, demi vers l'infini ; date → jour le plus proche."""
    if v is None:
        return None
    dt = _as_date(v)
    if dt is not None:
        up = "DD" if n is None else _text(n).upper()
        if up in ("DD", "DDD", "J"):
            return _make_date(dt[0] + (1 if dt[1] >= 43200 else 0), 0)
        raise OracleError("ROUND : seul l'arrondi d'une date au jour (DD) est simulé")
    digits = 0 if n is None else _int_arg(n)
    sign, ip, fp = _plain(_clean(_num(v)))
    if digits >= 0:
        ip, fp = _round_digits(ip, fp, digits)
        fp = fp.rstrip("0")
    else:
        k = -digits
        padded = ip.rjust(k + 1, "0")
        head, _ = _round_digits(padded[:-k], padded[-k:], 0)
        ip, fp = (head + "0" * k).lstrip("0") or "0", ""
    if ip == "0" and not fp:
        return 0
    text = sign + ip + ("." + fp if fp else "")
    return _clean(float(text)) if fp else int(text)


def ora_cast_date(v):
    """CAST(x AS DATE) : une date reste elle-même, un texte suit le format par défaut."""
    if v is None or _as_date(v) is not None:
        return v
    return ora_to_date(v, None)


def ora_as_date(v):
    """Opérande comparé à une date : Oracle convertit un texte en date avec le format par
    défaut, ce qui échoue pour une heure « HH:MM » (SQLite comparerait deux textes)."""
    if v is None or _as_date(v) is not None:
        return v
    if isinstance(v, (int, float)):
        raise OracleError("ORA-00932: inconsistent datatypes: expected NUMBER got DATE")
    try:
        return ora_to_date(v, None)
    except OracleError as e:
        raise OracleError(f"{e} - « {v} » est un texte, pas une date : comparez-le à un texte de même forme, "
                          "ou convertissez-le avec TO_DATE(colonne, format)") from e


def ora_as_num(v):
    """Opérande comparé à un nombre : Oracle convertit un texte en nombre, ce qui échoue pour
    une heure « HH:MM » (SQLite classerait tout texte après les nombres)."""
    if v is None or isinstance(v, (int, float)):
        return v
    if _as_date(v) is not None:
        raise OracleError("ORA-00932: inconsistent datatypes: expected DATE got NUMBER - une date ou une heure "
                          "ne se compare pas à un nombre : utilisez TO_DATE('18', 'HH24') par exemple")
    try:
        return _num(v)
    except OracleError as e:
        raise OracleError(f"{e} - « {v} » est un texte, pas un nombre : comparez-le à un texte, "
                          "entre apostrophes") from e


def ora_hour_text(literal, v):
    """Littéral texte qui ressemble à une heure, comparé à v : Oracle refuse si v est une date
    (type DATE), car le texte ne suit pas le format de date par défaut ; si v est un nombre,
    le texte est converti."""
    if _as_date(v) is not None:
        raise OracleError(f"ORA-01843: not a valid month - « {literal} » est un texte, alors que la colonne est de "
                          "type DATE : comparez-la à TO_DATE('18', 'HH24') ou TO_DATE('18:00', 'HH24:MI') par exemple")
    return _num(literal) if isinstance(v, (int, float)) and _NUM_RE.match(literal.strip()) else literal


def ora_date_text(v):
    """Conversion implicite en texte : une date avec heure suit le format par défaut d'Oracle
    (sans l'heure) ; une date seule reste en ISO, comme elle est affichée."""
    dt = _as_date(v)
    return _format_date(dt, "DD-MON-RR") if dt is not None and dt[1] != 0 else v


def ora_not_date(v, literal):
    """x IN ('18:00', …) : refusé si x est une date, comme x = '18:00'."""
    ora_hour_text(literal, v)
    return v


def hour_only(v):
    """Affichage d'une heure seule : TO_DATE sans jour donne le 1er du mois courant ; la page et
    les empreintes n'en gardent que « HH:MM », sinon le résultat attendu changerait chaque mois."""
    dt = _as_date(v)
    if dt is None or dt[1] == 0:
        return v
    y, m, d, _, _, _ = _parts(dt)
    now_y, now_m, _, _, _, _ = _parts(_now())
    return v[11:16 if v.endswith(":00") else 19] if (y, m, d) == (now_y, now_m, 1) else v


def ora_extract(field, v):
    if v is None:
        return None
    dt = _as_date(v)
    if dt is None or field not in ("YEAR", "MONTH", "DAY"):
        raise OracleError("ORA-30076: invalid extract field for extract source")
    y, mo, d, _, _, _ = _parts(dt)
    return {"YEAR": y, "MONTH": mo, "DAY": d}[field]


# ── Installation sur une base ────────────────────────────────────────────────

# Table DUAL d'Oracle (une ligne, colonne DUMMY = 'X').
ORACLE_SETUP_SQL = ("CREATE TABLE IF NOT EXISTS DUAL (DUMMY VARCHAR(1));\n"
                    "INSERT INTO DUAL (DUMMY) SELECT 'X' WHERE NOT EXISTS (SELECT * FROM DUAL);\n")

ORACLE_FUNCTIONS = {
    "ORA_ADD": ora_add, "ORA_SUB": ora_sub, "ORA_DIV": ora_div, "ORA_CONCAT": ora_concat,
    "ORA_NVL": ora_nvl, "ORA_NVL2": ora_nvl2, "ORA_MOD": ora_mod, "ORA_LPAD": ora_lpad,
    "ORA_RPAD": ora_rpad, "ORA_INITCAP": ora_initcap, "ORA_SUBSTR": ora_substr,
    "ORA_INSTR": ora_instr, "ORA_TO_NUMBER": ora_to_number, "ORA_TO_CHAR": ora_to_char,
    "ORA_TO_DATE": ora_to_date, "ORA_ADD_MONTHS": ora_add_months,
    "ORA_MONTHS_BETWEEN": ora_months_between, "ORA_LAST_DAY": ora_last_day,
    "ORA_TRUNC": ora_trunc, "ORA_EXTRACT": ora_extract, "ORA_ROUND": ora_round,
    "ORA_CAST_DATE": ora_cast_date, "ORA_AS_DATE": ora_as_date,
    "ORA_AS_NUM": ora_as_num, "ORA_HOUR_TEXT": ora_hour_text,
    "ORA_DATE_TEXT": ora_date_text, "ORA_NOT_DATE": ora_not_date,
    "ORA_REGEXP_LIKE": ora_regexp_like,
}


def register_oracle_functions(conn):
    """Enregistre les fonctions de compatibilité et le LIKE sensible à la casse."""
    for name, fn in ORACLE_FUNCTIONS.items():
        conn.create_function(name, fn.__code__.co_argcount, fn, deterministic=True)
    conn.create_function("ORA_SYSDATE", 0, ora_sysdate)
    conn.execute("PRAGMA case_sensitive_like = ON")


def setup_oracle(conn):
    """Fonctions + table DUAL : à appeler après le chargement des données."""
    register_oracle_functions(conn)
    conn.executescript(ORACLE_SETUP_SQL)
