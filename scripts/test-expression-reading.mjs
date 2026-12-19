// test-expression-reading.mjs - Lecture d'une expression (expression-reading.js) : l'arbre attendu
// pour chaque forme, y compris celles que la Lecture ne connaît pas (unknown, jamais une erreur).
//   node scripts/test-expression-reading.mjs
import { SqlTokens } from "../templates/web-td/js/sql-tokens.js";
import { readExpression } from "../templates/web-td/js/expression-reading.js";

// Arbre écrit en une ligne : (+ a b), [CASE x y], NVL(a b), texte source pour une feuille.
function show(node, text) {
  const list = (nodes) => nodes.map((n) => show(n, text)).join(" ");
  const source = text.src.slice(text.t[node.start]?.start, text.t[node.end - 1]?.end);
  switch (node.kind) {
    case "concat": return `(|| ${list(node.operands)})`;
    case "arithmetic": return `(${node.operators.join("")} ${list(node.operands)})`;
    case "sign": return `(${node.sign} ${show(node.operand, text)})`;
    case "case": return `[CASE ${list(node.results)}]`;
    case "cast": return `CAST(${show(node.operand, text)} : ${text.src.slice(text.t[node.type[0]].start, text.t[node.type[1] - 1].end)})`;
    case "call": return `${node.name}(${list(node.args)})${node.windowed ? " OVER" : ""}`;
    case "modified": return `${node.word}:${show(node.operand, text)}`;
    case "string": return `${node.national ? "N" : ""}<${node.value}>`;
    case "name": case "number": return source;
    default: return node.kind;
  }
}

let pass = 0, fail = 0;
const check = (sql, expected) => {
  const text = new SqlTokens(sql);
  let got;
  try { got = show(readExpression(text, 0, text.t.length), text); } catch (e) { got = `erreur : ${e.message}`; }
  if (got === expected) pass++;
  else { fail++; console.log(`  ✗ ${sql}\n      obtenu : ${got}\n      attendu : ${expected}`); }
};

// Feuilles
check("n", "n");
check("Pilote.nom", "Pilote.nom");
check('"Nom"', '"Nom"');
check("12.5", "12.5");
check("'l''été'", "<l'été>");
check("N'abc'", "N<abc>");
check("NULL", "null");
check("sysdate", "clock");
check("DATE '2026-01-15'", "date");
check("((n))", "n");

// Opérateurs : || englobe + - * / ; un signe en tête d'opérande n'est pas un opérateur
check("a || b || 'c'", "(|| a b <c>)");
check("a + 1 || 'x'", "(|| (+ a 1) <x>)");
check("a + b * -c", "(+* a b (- c))");
check("-x", "(- x)");
check("+x", "(+ x)");
check("(a + b) * 2", "(* (+ a b) 2)");
check("a - (b || c)", "(- a (|| b c))");

// CASE : seuls les résultats comptent, pas les opérateurs de ses conditions
check("CASE WHEN n + 1 > 2 THEN 1 ELSE 0 END", "[CASE 1 0]");
check("CASE WHEN s || 'b' = 'ab' THEN 'abc' ELSE 'def' END", "[CASE <abc> <def>]");
check("CASE n * 2 WHEN 4 THEN a WHEN 5 THEN b + 1 END", "[CASE a (+ b 1)]");
check("CASE WHEN a = 1 THEN CASE WHEN b - 1 > 0 THEN x ELSE y END ELSE z END", "[CASE [CASE x y] z]");
check("CASE WHEN a = 1 THEN b END + 1", "(+ [CASE b] 1)");
check("1 + CASE WHEN a || b = 'c' THEN 2 END", "(+ 1 [CASE 2])");

// Appels
check("NVL(a, b + 1)", "NVL(a (+ b 1))");
check("count(*)", "COUNT(unknown)");
check("SUM(DISTINCT n)", "SUM(DISTINCT:n)");
check("LAG(s IGNORE NULLS) OVER (ORDER BY id)", "LAG(NULLS:s) OVER");
check("LAG(s) IGNORE NULLS OVER (ORDER BY id)", "LAG(s) OVER");
check("SUM(n) OVER ()", "SUM(n) OVER");
check("TRIM(LEADING 'x' FROM s)", "TRIM(s)");
check("CAST(a + 1 AS NUMBER(5, 2))", "CAST((+ a 1) : NUMBER(5, 2))");
check("CAST(CAST(a AS DATE) AS VARCHAR2(10))", "CAST(CAST(a : DATE) : VARCHAR2(10))");
check("SYSDATE - d", "(- clock d)");
check("(SELECT MAX(n) FROM t)", "subquery");
// Sous-requête : ses opérateurs ne coupent pas l'expression qui la contient
check("(SELECT MAX(n) FROM t WHERE k = -1)", "subquery");
check("(SELECT n FROM t WHERE s = 'a' || 'b' ORDER BY k - 1)", "subquery");
check("(WITH w AS (SELECT 1 n FROM t) SELECT n + 1 FROM w)", "subquery");
check("(SELECT n - 1 FROM t) + 1", "(+ subquery 1)");
check("MIN((SELECT n - 1 FROM t))", "MIN(subquery)");

// Formes inconnues ou incomplètes : jamais une erreur
for (const sql of ["", "()", "a b", "a = 1", "*", "CASE WHEN a THEN b", "CASE a WHEN 2 END", "CASE WHEN a THEN 1 THEN 2 END",
  "CASE WHEN a THEN 1 ELSE 2 ELSE 3 END", "CASE WHEN a THEN 1 ELSE 2 WHEN b THEN 3 END", "CASE WHEN a THEN 1 WHEN b ELSE 2 END", "CASE ELSE 1 END", "f(a", "f(a) b", "CAST(a)", "INTERVAL '1' DAY", "x.y.z.t"]) {
  check(sql, "unknown");
}
check("a +", "(+ a unknown)");
check("|| a", "unknown");

// Une portion d'un même texte n'est lue qu'une fois.
const same = new SqlTokens("CASE WHEN a THEN b + 1 END");
if (readExpression(same, 0, same.t.length) === readExpression(same, 0, same.t.length)) pass++;
else { fail++; console.log("  ✗ une portion déjà lue est relue"); }

console.log(`${fail ? "✗" : "✓"} ${pass}/${pass + fail} - lecture d'une expression`);
process.exit(fail ? 1 : 0);
