// test-sql-quantifiers.mjs - teste la réécriture ALL/ANY/SOME des pages
// (templates/web-td/js/sql-quantifiers.js) : sortie attendue pour chaque cas. Les douze premières
// valeurs ont été relevées avec l'ancien jumeau Python (sql_quantifiers.py) ; la conformité à
// Oracle est vérifiée par verify-oracle-parity.py (sondes oracle-compat-probes.json, dont
// all-comment-paren, all-alias-without-as… pour les cas commentaire, chaîne et guillemets).
//   node scripts/test-sql-quantifiers.mjs
import { rewriteQuantifiers } from "../templates/web-td/js/sql-quantifiers.js";

// [requête, réécriture attendue]
const CASES = [
  ["SELECT cat FROM t WHERE n >= ALL(SELECT n FROM t)",
   "SELECT cat FROM t WHERE n >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(n) < COUNT(*) THEN NULL ELSE MAX(n) END FROM (SELECT n FROM t))"],
  ["SELECT cat FROM t WHERE n > ALL (SELECT n FROM t)",
   "SELECT cat FROM t WHERE n > (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(n) < COUNT(*) THEN NULL ELSE MAX(n) END FROM (SELECT n FROM t))"],
  ["SELECT cat FROM t WHERE n <= ALL (SELECT n FROM t)",
   "SELECT cat FROM t WHERE n <= (SELECT CASE WHEN COUNT(*) = 0 THEN x'FF' WHEN COUNT(n) < COUNT(*) THEN NULL ELSE MIN(n) END FROM (SELECT n FROM t))"],
  ["SELECT cat FROM t WHERE n < ANY (SELECT n FROM t)",
   "SELECT cat FROM t WHERE n < (SELECT MAX(n) FROM (SELECT n FROM t))"],
  ["SELECT cat FROM t WHERE n >= any (select n from t)",
   "SELECT cat FROM t WHERE n >= (SELECT MIN(n) FROM (select n from t))"],
  ["SELECT x FROM t WHERE v = ANY (SELECT v FROM u WHERE k > 3)",
   "SELECT x FROM t WHERE v IN (SELECT v FROM u WHERE k > 3)"],
  ["SELECT x FROM t WHERE v <> ALL (SELECT v FROM u)",
   "SELECT x FROM t WHERE v NOT IN (SELECT v FROM u)"],
  ["SELECT sal FROM emp WHERE sal >= ALL (SELECT e.sal FROM emp e WHERE e.dept = 3)",
   "SELECT sal FROM emp WHERE sal >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(sal) < COUNT(*) THEN NULL ELSE MAX(sal) END FROM (SELECT e.sal FROM emp e WHERE e.dept = 3))"],
  ["SELECT p FROM r WHERE nb >= ALL (SELECT COUNT(*) AS nb FROM r GROUP BY p)",
   "SELECT p FROM r WHERE nb >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(nb) < COUNT(*) THEN NULL ELSE MAX(nb) END FROM (SELECT COUNT(*) AS nb FROM r GROUP BY p))"],
  ["SELECT a FROM t WHERE a > (SELECT 1)",
   "SELECT a FROM t WHERE a > (SELECT 1)"],
  ["SELECT a FROM t WHERE lbl = 'ALL ANY' AND a >= ALL (SELECT a FROM t)",
   "SELECT a FROM t WHERE lbl = 'ALL ANY' AND a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(a) < COUNT(*) THEN NULL ELSE MAX(a) END FROM (SELECT a FROM t))"],
  ["SELECT a FROM t WHERE x >= ALL (SELECT y FROM u WHERE z IN (SELECT w FROM v))",
   "SELECT a FROM t WHERE x >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(y) < COUNT(*) THEN NULL ELSE MAX(y) END FROM (SELECT y FROM u WHERE z IN (SELECT w FROM v)))"],
  // Bornes et noms lus sur les jetons d'oracle-compat.js : commentaires, chaînes et noms
  // entre guillemets ne trompent ni le comptage des parenthèses ni la recherche du FROM.
  ["SELECT a FROM T WHERE a >= ALL (SELECT a FROM T /* ) */)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(a) < COUNT(*) THEN NULL ELSE MAX(a) END FROM (SELECT a FROM T /* ) */))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT a FROM T WHERE b <> ')' -- )\n)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(a) < COUNT(*) THEN NULL ELSE MAX(a) END FROM (SELECT a FROM T WHERE b <> ')' -- )\n))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT a \")\" FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(\")\") < COUNT(*) THEN NULL ELSE MAX(\")\") END FROM (SELECT a \")\" FROM T))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT a nb FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(nb) < COUNT(*) THEN NULL ELSE MAX(nb) END FROM (SELECT a nb FROM T))"],
  ["SELECT b FROM T GROUP BY b HAVING COUNT(*) >= ALL (SELECT COUNT(*) nb FROM T GROUP BY b)",
   "SELECT b FROM T GROUP BY b HAVING COUNT(*) >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(nb) < COUNT(*) THEN NULL ELSE MAX(nb) END FROM (SELECT COUNT(*) nb FROM T GROUP BY b))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT a AS \"Nb\" FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(\"Nb\") < COUNT(*) THEN NULL ELSE MAX(\"Nb\") END FROM (SELECT a AS \"Nb\" FROM T))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT a + 1 -- c\n FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(q_) < COUNT(*) THEN NULL ELSE MAX(q_) END FROM (SELECT a + 1 AS q_ -- c\n FROM T))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT a + 1 /* FROM */ FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(q_) < COUNT(*) THEN NULL ELSE MAX(q_) END FROM (SELECT a + 1 AS q_ /* FROM */ FROM T))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT a \"FROM\" FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(\"FROM\") < COUNT(*) THEN NULL ELSE MAX(\"FROM\") END FROM (SELECT a \"FROM\" FROM T))"],
  ["SELECT a FROM T WHERE a >= /* c */ ALL (SELECT a FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(a) < COUNT(*) THEN NULL ELSE MAX(a) END FROM (SELECT a FROM T))"],
  ["SELECT a FROM T WHERE a >= ALL -- c\n (SELECT a FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(a) < COUNT(*) THEN NULL ELSE MAX(a) END FROM (SELECT a FROM T))"],
  ["SELECT b FROM T WHERE b <> '>= ALL (SELECT a FROM T)'",
   "SELECT b FROM T WHERE b <> '>= ALL (SELECT a FROM T)'"],
  ["SELECT a FROM T WHERE \"x >= ALL (SELECT a FROM T)\" = 1",
   "SELECT a FROM T WHERE \"x >= ALL (SELECT a FROM T)\" = 1"],
  ["SELECT côte FROM U WHERE côte >= ALL (SELECT u.\"Côté\" FROM U u)",
   "SELECT côte FROM U WHERE côte >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(\"Côté\") < COUNT(*) THEN NULL ELSE MAX(\"Côté\") END FROM (SELECT u.\"Côté\" FROM U u))"],
  ["SELECT côte FROM U WHERE côte < ANY (SELECT DISTINCT côte FROM U /* ( */)",
   "SELECT côte FROM U WHERE côte < (SELECT MAX(côte) FROM (SELECT DISTINCT côte FROM U /* ( */))"],
  ["SELECT a FROM T WHERE a > ALL (SELECT x FROM V WHERE x <= ALL (SELECT y \")\" FROM W -- )\n))",
   "SELECT a FROM T WHERE a > (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(x) < COUNT(*) THEN NULL ELSE MAX(x) END FROM (SELECT x FROM V WHERE x <= (SELECT CASE WHEN COUNT(*) = 0 THEN x'FF' WHEN COUNT(\")\") < COUNT(*) THEN NULL ELSE MIN(\")\") END FROM (SELECT y \")\" FROM W -- )\n))))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT CASE WHEN a > 1 THEN a END FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(q_) < COUNT(*) THEN NULL ELSE MAX(q_) END FROM (SELECT CASE WHEN a > 1 THEN a END AS q_ FROM T))"],
  // Alias qui est un mot-clé non réservé d'Oracle (FIRST, NEXT, KEY…), avec ou sans AS.
  ["SELECT a FROM T WHERE a >= ALL (SELECT a AS key FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(key) < COUNT(*) THEN NULL ELSE MAX(key) END FROM (SELECT a AS key FROM T))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT COUNT(*) AS first FROM T GROUP BY b)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(first) < COUNT(*) THEN NULL ELSE MAX(first) END FROM (SELECT COUNT(*) AS first FROM T GROUP BY b))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT a next FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(next) < COUNT(*) THEN NULL ELSE MAX(next) END FROM (SELECT a next FROM T))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT COUNT(*) key FROM T GROUP BY b)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(key) < COUNT(*) THEN NULL ELSE MAX(key) END FROM (SELECT COUNT(*) key FROM T GROUP BY b))"],
  ["SELECT a FROM T WHERE a >= ALL (SELECT CASE WHEN a > 1 THEN a ELSE NULL END FROM T)",
   "SELECT a FROM T WHERE a >= (SELECT CASE WHEN COUNT(*) = 0 THEN -9e999 WHEN COUNT(q_) < COUNT(*) THEN NULL ELSE MAX(q_) END FROM (SELECT CASE WHEN a > 1 THEN a ELSE NULL END AS q_ FROM T))"],
];

let ok = 0, ko = 0;
for (const [input, want] of CASES) {
  const got = rewriteQuantifiers(input);
  if (got === want) ok++;
  else { ko++; console.log(`✗ ${input}\n  obtenu  : ${got}\n  attendu : ${want}`); }
}
console.log(`${ok}/${CASES.length} OK - réécriture des quantificateurs`);
process.exit(ko === 0 ? 0 : 1);
