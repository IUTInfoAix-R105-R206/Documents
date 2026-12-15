// test-sql-quantifiers.mjs - teste la réécriture ALL/ANY/SOME des pages
// (templates/web-td/js/sql-quantifiers.js) : sortie attendue pour chaque cas. Valeurs relevées
// avec l'ancien jumeau Python (sql_quantifiers.py) ; la conformité à Oracle est vérifiée par
// verify-oracle-parity.py (sondes oracle-compat-probes.json).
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
];

let ok = 0, ko = 0;
for (const [input, want] of CASES) {
  const got = rewriteQuantifiers(input);
  if (got === want) ok++;
  else { ko++; console.log(`✗ ${input}\n  obtenu  : ${got}\n  attendu : ${want}`); }
}
console.log(`${ok}/${CASES.length} OK - réécriture des quantificateurs`);
process.exit(ko === 0 ? 0 : 1);
