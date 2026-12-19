// test-oracle-clauses.mjs - ordre des clauses (oracle-clauses.js) par le chemin des pages
// (runOracle) : HAVING avant GROUP BY, clause en double, ORDER BY ou FETCH avant une opération
// ensembliste, ORDER BY entre parenthèses. Résultat ou début du message d'erreur, relevés sous
// Oracle 23ai sur la table WT ci-dessous ; de bout en bout sous Oracle : sonde « ordre des clauses ».
//   node scripts/test-oracle-clauses.mjs
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { translateOracle } from "../templates/web-td/js/oracle-translate.js";
import { setupOracle } from "../templates/web-td/js/oracle-install.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const initSqlJs = createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"));
const SQL = await initSqlJs({ locateFile: (f) => join(VENDOR, f) });

const SETUP = `CREATE TABLE wt (k NUMBER PRIMARY KEY, g VARCHAR2(5), v NUMBER, w NUMBER);
INSERT INTO wt VALUES (1, 'a', 10, 1), (2, 'a', 20, 2), (3, 'a', 20, 2), (4, 'b', NULL, 3),
  (5, 'b', 5, NULL), (6, 'b', 5, 0), (7, 'c', 0, 4), (8, 'c', 0, 4)`;
const col = (...values) => values.map((v) => [v]);

// [requête, attendu : lignes (ordre comparé si ordered), ou début du message d'erreur, ordered]
const CASES = [
  // HAVING avant GROUP BY : accepté par Oracle.
  ["SELECT g, COUNT(*) FROM wt HAVING COUNT(*) > 2 GROUP BY g ORDER BY g", [["a", 3], ["b", 3]], true],
  ["SELECT g, COUNT(*) FROM wt WHERE k > 1 HAVING COUNT(*) > 1 GROUP BY g ORDER BY g", [["a", 2], ["b", 3], ["c", 2]], true],
  ["SELECT COUNT(*) FROM (SELECT g FROM wt HAVING COUNT(*) > 2 GROUP BY g)", col(2)],
  ["SELECT g FROM wt HAVING COUNT(*) > 2 GROUP BY g UNION SELECT 'z' FROM dual", col("a", "b", "z")],
  ["SELECT g FROM wt HAVING COUNT(*) > 2 GROUP BY g ORDER BY g FETCH FIRST 1 ROWS ONLY", col("a")],
  ["SELECT g\nFROM wt\nHAVING COUNT(*) > 2\nGROUP BY g", col("a", "b")],
  ["SELECT COUNT(*) FROM wt HAVING COUNT(*) > 2", col(8)],
  ["SELECT g FROM wt HAVING v > 2 GROUP BY g", "ORA-00979"],
  ["SELECT g FROM wt HAVING COUNT(*) > 2 WHERE k > 1 GROUP BY g", "ORA-03048: SQL reserved word 'WHERE'"],
  ["SELECT g FROM wt GROUP BY g HAVING COUNT(*) > 2 WHERE k > 1", "ORA-03048: SQL reserved word 'WHERE'"],
  // Clause en double
  ["SELECT g FROM wt HAVING COUNT(*) > 2 GROUP BY g HAVING COUNT(*) < 5", "ORA-01787"],
  ["SELECT g FROM wt GROUP BY g GROUP BY g", "ORA-01787"],
  // ORDER BY, FETCH avant une opération ensembliste
  ["SELECT g FROM wt ORDER BY g UNION SELECT g FROM wt WHERE k = 1",
    "ORA-03048: SQL reserved word 'UNION' is not syntactically valid following 'SELECT g FROM wt ORDER BY g '"],
  ["SELECT g\nFROM wt ORDER BY g\nUNION SELECT g FROM wt",
    "ORA-03048: SQL reserved word 'UNION' is not syntactically valid following 'SELECT g\nFROM wt ORDER BY g\n'"],
  ["SELECT g FROM wt ORDER BY 1 MINUS SELECT g FROM wt", "ORA-03048: SQL reserved word 'MINUS'"],
  ["SELECT g FROM wt FETCH FIRST 1 ROWS ONLY UNION SELECT g FROM wt",
    "ORA-03048: SQL reserved word 'UNION' is not syntactically valid following '...wt FETCH FIRST 1 ROWS ONLY '"],
  ["SELECT g FROM wt ORDER BY g DESC UNION ALL SELECT g FROM wt", "ORA-03048: SQL reserved word 'UNION'"],
  ["SELECT COUNT(*) FROM (SELECT g FROM wt ORDER BY g UNION SELECT g FROM wt)", "ORA-00907"],
  ["SELECT COUNT(*) FROM (SELECT g FROM wt FETCH FIRST 1 ROWS ONLY UNION SELECT g FROM wt)", "ORA-00907"],
  ["WITH c AS (SELECT g FROM wt ORDER BY g UNION SELECT g FROM wt) SELECT * FROM c", "ORA-00907"],
  // ORDER BY entre parenthèses
  ["(SELECT g FROM wt ORDER BY g) UNION SELECT g FROM wt", "ORA-00907"],
  ["SELECT 'z' FROM dual UNION (SELECT g FROM wt ORDER BY g)", "ORA-00907"],
  ["SELECT k FROM wt WHERE g IN (SELECT g FROM wt ORDER BY g)", "ORA-00907"],
  ["(SELECT g FROM wt ORDER BY g)", "ORA-00907"],
  ["SELECT COUNT(*) FROM ((SELECT g FROM wt ORDER BY g) UNION SELECT g FROM wt)", "ORA-00907"],
  ["SELECT (SELECT MAX(g) FROM wt ORDER BY 1) FROM dual", "ORA-00907"],
  ["SELECT COUNT(*) FROM wt WHERE EXISTS (SELECT 1 FROM wt ORDER BY 1)", "ORA-00907"],
  ["SELECT k FROM wt WHERE v = (SELECT MAX(v) FROM wt ORDER BY 1)", "ORA-00907"],
  ["CREATE VIEW vo AS (SELECT g FROM wt ORDER BY g)", "ORA-00907"],
  ["CREATE TABLE to1 AS (SELECT g FROM wt ORDER BY g)", "ORA-00907"],
  // … et ce qu'Oracle admet
  ["(SELECT g FROM wt ORDER BY g FETCH FIRST 1 ROWS ONLY) UNION SELECT 'z' FROM dual", col("a", "z")],
  ["(SELECT g FROM wt FETCH FIRST 1 ROWS ONLY) UNION SELECT 'z' FROM dual", col("a", "z")],
  ["SELECT 'z' FROM dual UNION (SELECT g FROM wt ORDER BY g FETCH FIRST 1 ROWS ONLY)", col("a", "z")],
  ["(SELECT g FROM wt ORDER BY g OFFSET 1 ROWS) UNION SELECT 'z' FROM dual", col("a", "b", "c", "z")],
  ["SELECT COUNT(*) FROM (SELECT g FROM wt ORDER BY g)", col(8)],
  ["WITH c AS (SELECT g FROM wt ORDER BY g) SELECT COUNT(*) FROM c", col(8)],
  ["SELECT COUNT(*) FROM (SELECT g FROM wt UNION SELECT g FROM wt ORDER BY 1)", col(3)],
  ["SELECT (SELECT g FROM wt ORDER BY g FETCH FIRST 1 ROW ONLY) FROM dual", col("a")],
  ["CREATE VIEW vo2 AS SELECT g FROM wt ORDER BY g; SELECT COUNT(*) FROM vo2", col(8)],
  ["SELECT k FROM wt WHERE k IN (WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c ORDER BY k)", "ORA-00907"],
  // Parenthèses en trop, WITH entre parenthèses
  ["SELECT k FROM wt WHERE k = (((SELECT k FROM wt)))", "ORA-01427"],
  ["SELECT k FROM wt WHERE k = ((SELECT k FROM wt))", "ORA-01427"],
  ["SELECT k FROM wt WHERE k >= ALL (((SELECT k FROM wt)))", col(8)],
  ["SELECT k FROM wt WHERE k IN (((SELECT MAX(k) FROM wt)))", col(8)],
  ["SELECT (((SELECT MAX(k) FROM wt) + 1) * 2) FROM dual", col(18)],
  ["SELECT ABS(((SELECT MAX(k) FROM wt))) FROM dual", col(8)],
  ["SELECT k FROM wt WHERE k = (WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)", col(1)],
  ["SELECT k FROM wt WHERE k IN ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c), 2)", col(1, 2)],
  ["SELECT k FROM wt WHERE k = ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c) + 1)", col(2)],
  ["SELECT (WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c) FROM dual", col(1)],
  ["SELECT ABS((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)) FROM dual", col(1)],
  ["SELECT * FROM (((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)))", col(1)],
  ["SELECT k FROM wt WHERE k = ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c))", "ORA-32034"],
  ["SELECT k FROM wt WHERE k BETWEEN 1 AND ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c))", "ORA-32034"],
  ["SELECT k FROM wt WHERE v = 1 AND ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)) = k", "ORA-00936"],
  ["SELECT ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)) FROM dual", "ORA-00936"],
  ["SELECT 1 + ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)) FROM dual", "ORA-32034"],
  ["SELECT ABS(((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c))) FROM dual", "ORA-00936"],
  ["SELECT CASE ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)) WHEN 1 THEN 1 END FROM dual", "ORA-00923"],
  ["UPDATE wt SET v = 1, w = ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c))", "ORA-00936"],
  ["UPDATE wt SET w = 1 WHERE k = ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c))", "ORA-32034"],
  ["(WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)", "ORA-32034"],
  ["SELECT k FROM wt UNION (WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)", "ORA-32034"],
  ["SELECT k FROM wt UNION ALL WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c", "ORA-32034"],
  ["SELECT (SELECT 1 FROM dual UNION (WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)) FROM dual", "ORA-00936"],
  ["SELECT * FROM ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c) UNION SELECT 2 FROM dual)", "ORA-32034"],
  ["INSERT INTO wt (k) (WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)", "ORA-32034"],
  ["INSERT INTO wt (k) VALUES ((WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c))", "ORA-32034"],
  ["CREATE VIEW vw AS (WITH c AS (SELECT 1 k FROM dual) SELECT k FROM c)", "ORA-32034"],
  // LIMIT (MySQL, PostgreSQL, SQLite) : ORA-03049 ; juste après une table, LIMIT est lu comme son
  // alias et c'est le nombre qui est refusé (ORA-03047).
  ["SELECT k FROM wt ORDER BY k LIMIT 2",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following 'SELECT k FROM wt ORDER BY k '"],
  ["SELECT g, COUNT(*) FROM wt GROUP BY g HAVING COUNT(*) > 1 LIMIT 5",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following '...BY g HAVING COUNT(*) > 1 '"],
  ["SELECT k FROM wt LIMIT 2", "ORA-03047: number '2' is not syntactically valid following 'SELECT k FROM wt LIMIT '"],
  ["SELECT k FROM wt LIMIT 1 UNION SELECT k FROM wt",
    "ORA-03047: number '1' is not syntactically valid following 'SELECT k FROM wt LIMIT '"],
  ["SELECT k FROM wt ORDER BY k LIMIT 2 OFFSET 1", "ORA-03049: SQL keyword 'LIMIT'"],
  ["SELECT k FROM wt ORDER BY k LIMIT 1, 2", "ORA-03049: SQL keyword 'LIMIT'"],
  ["SELECT k FROM wt ORDER BY k LIMIT ALL", "ORA-03049: SQL keyword 'LIMIT'"],
  ["SELECT k FROM wt ORDER BY k LIMIT (5)", "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following 'SELECT k FROM wt ORDER BY k '"],
  ["SELECT k FROM wt ORDER BY k LIMIT -1", "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following 'SELECT k FROM wt ORDER BY k '"],
  ["SELECT k FROM wt LIMIT (5)", "ORA-03048: SQL reserved word '(' is not syntactically valid following 'SELECT k FROM wt LIMIT '"],
  ["SELECT TOP (5) k FROM wt", "ORA-00904: \"TOP\": invalid identifier"],
  ["SELECT k FROM wt WHERE k > 1 LIMIT 2",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following 'SELECT k FROM wt WHERE k > 1 '"],
  ["SELECT k FROM wt w LIMIT 2", "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following 'SELECT k FROM wt w '"],
  ["SELECT k FROM wt JOIN wt x USING (k) LIMIT 2",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following '...k FROM wt JOIN wt x USING (k) '"],
  ["SELECT k FROM wt ORDER BY k FETCH FIRST 2 ROWS ONLY LIMIT 1",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following '...BY k FETCH FIRST 2 ROWS ONLY '"],
  ["SELECT g, COUNT(*) FROM wt WHERE g IS NOT NULL GROUP BY g ORDER BY COUNT(*) DESC LIMIT 1",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following '...BY g ORDER BY COUNT(*) DESC '"],
  ["SELECT k FROM wt START WITH k = 1 CONNECT BY PRIOR k = k - 1 LIMIT 3",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following '...START'"],
  ["SELECT k FROM wt CONNECT BY PRIOR k = k - 1 START WITH k = 1 LIMIT 3",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following '...CONNECT'"],
  ["SELECT k FROM wt WHERE k < 5 START WITH k = 1 CONNECT BY PRIOR k = k - 1 LIMIT 3",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following '...START'"],
  ["SELECT g, COUNT(*) FROM wt START WITH k = 1 CONNECT BY PRIOR k = k - 1 GROUP BY g LIMIT 3",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following '...START'"],
  ["SELECT k FROM wt START WITH k = 1 CONNECT BY PRIOR k = k - 1 ORDER BY k DESC LIMIT 3",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following '...ORDER BY k DESC '"],
  ["SELECT k FROM wt CONNECT BY PRIOR k = k - 1 AND k < 4 LIMIT 3",
    "ORA-03049: SQL keyword 'LIMIT' is not syntactically valid following '...BY PRIOR k = k - 1 AND k < 4 '"],
  ["SELECT k FROM wt WHERE k IN (SELECT k FROM wt ORDER BY k LIMIT 2)", "ORA-00907"],
  ["SELECT * FROM (SELECT k FROM wt ORDER BY k LIMIT 2)", "ORA-00907"],
  ["WITH a AS (SELECT k FROM wt ORDER BY k LIMIT 2) SELECT k FROM a", "ORA-00907"],
  // TOP n (SQL Server) : ORA-00923.
  ["SELECT TOP 1 g FROM wt ORDER BY k", "ORA-00923: FROM keyword not found where expected"],
  ["SELECT TOP 1 COUNT(*) FROM wt GROUP BY g", "ORA-00923: FROM keyword not found where expected"],
  ["SELECT DISTINCT TOP 1 g FROM wt", "ORA-00923: FROM keyword not found where expected"],
  ["SELECT TOP 50 PERCENT k FROM wt", "ORA-00923: FROM keyword not found where expected"],
  ["SELECT TOP 1 * FROM wt", "ORA-00923: FROM keyword not found where expected"],
  ["SELECT TOP 1 g, k FROM wt", "ORA-00923: FROM keyword not found where expected"],
  ["SELECT k FROM wt WHERE k IN (SELECT TOP 2 k FROM wt)", "ORA-00923: FROM keyword not found where expected"],
  ["SELECT TOP(1) g FROM wt", "ORA-00904: \"TOP\": invalid identifier"],
  // … mais TOP et LIMIT restent des noms pour Oracle.
  ["SELECT top FROM (SELECT 1 top FROM dual)", col(1)],
];


const near = (a, b) => (a === null || b === null ? a === b : typeof a === "number" && typeof b === "number"
  ? Math.abs(a - b) < 1e-9 : a === b);
const sameRows = (a, b, ordered) => {
  if (a.length !== b.length) return false;
  const key = (r) => JSON.stringify(r.map((v) => (typeof v === "number" ? Math.round(v * 1e9) / 1e9 : v)));
  const [x, y] = ordered ? [a, b] : [a.map(key).sort(), b.map(key).sort()];
  return ordered ? x.every((r, i) => r.length === y[i].length && r.every((v, j) => near(v, y[i][j]))) : x.every((r, i) => r === y[i]);
};

let ok = 0, ko = 0;
for (const [sql, want, ordered = false] of CASES) {
  const db = new SQL.Database();
  setupOracle(db);
  db.run(SETUP);
  const got = runOracle(db, sql);
  db.close();
  const pass = typeof want === "string" ? (got.error ?? "").startsWith(want)
    : !got.error && sameRows(got.rows, want, ordered);
  if (pass) { ok++; continue; }
  ko++;
  console.log(`✗ ${sql.replace(/\s+/g, " ")}\n  obtenu : ${got.error ?? JSON.stringify(got.rows)}\n  attendu : ${JSON.stringify(want)}`);
}

// Traduction idempotente.
for (const [sql] of CASES) {
  const once = translateOracle(sql);
  if (translateOracle(once) !== once) { ko++; console.log(`✗ traduction non idempotente : ${sql}`); }
}
console.log(`${ok}/${CASES.length} OK - ordre des clauses`);
process.exit(ko ? 1 : 0);
