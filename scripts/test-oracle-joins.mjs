// test-oracle-joins.mjs - colonnes de jointure USING et NATURAL qualifiées (oracle-joins.js) par
// le chemin des pages (runOracle) : ORA-25154 (USING), ORA-25155 (NATURAL), ORA-00904 quand la
// table qualifiée est dans une jointure à gauche. Résultat ou début du message d'erreur, relevés
// sous Oracle 23ai sur les tables ci-dessous ; de bout en bout sous Oracle : sonde « USING et NATURAL ».
//   node scripts/test-oracle-joins.mjs
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { setupOracle, translateOracle } from "../templates/web-td/js/oracle-compat.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const initSqlJs = createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"));
const SQL = await initSqlJs({ locateFile: (f) => join(VENDOR, f) });

const SETUP = `CREATE TABLE wt (k NUMBER PRIMARY KEY, g VARCHAR2(5), v NUMBER, w NUMBER);
INSERT INTO wt VALUES (1, 'a', 10, 1), (2, 'a', 20, 2), (3, 'a', 20, 2), (4, 'b', NULL, 3),
  (5, 'b', 5, NULL), (6, 'b', 5, 0), (7, 'c', 0, 4), (8, 'c', 0, 4);
CREATE TABLE wt2 (k NUMBER PRIMARY KEY, g VARCHAR2(5), x NUMBER);
INSERT INTO wt2 VALUES (1, 'a', 100), (2, 'b', 200), (4, 'b', 400);
CREATE TABLE wt3 (k NUMBER PRIMARY KEY, y NUMBER);
INSERT INTO wt3 VALUES (1, 7), (2, 8)`;
const col = (...values) => values.map((v) => [v]);
const U = "ORA-25154: column part of USING clause cannot have qualifier";
const N = "ORA-25155: column used in NATURAL join cannot have qualifier";

// [requête, attendu : lignes (ordre comparé si ordered), ou début du message d'erreur, ordered]
const CASES = [
  // USING : la colonne listée n'a de qualificatif nulle part dans le bloc.
  ["SELECT wt.k FROM wt JOIN wt2 USING (k)", U],
  ["SELECT k FROM wt JOIN wt2 USING (k) WHERE wt.k > 1", U],
  ["SELECT k FROM wt JOIN wt2 USING (k) ORDER BY wt.k", U],
  ["SELECT a.k FROM wt a JOIN wt2 b USING (k)", U],
  ["SELECT k FROM wt a JOIN wt2 b USING (k) GROUP BY b.k", U],
  ["SELECT COUNT(wt.k) FROM wt JOIN wt2 USING (k)", U],
  ["SELECT wt2.k FROM wt JOIN wt2 USING (k)", U],
  ["SELECT wt.* FROM wt JOIN wt2 USING (k)", U],
  ["SELECT k FROM wt JOIN wt2 USING (k) JOIN wt3 ON wt3.k = wt.k", U],
  ["SELECT k FROM wt JOIN wt2 USING (k) WHERE EXISTS (SELECT 1 FROM wt3 WHERE wt3.k = wt.k)", U],
  ["SELECT k FROM wt JOIN wt2 USING (k, g) WHERE wt.g = 'a'", U],
  ["SELECT wt.k FROM wt LEFT JOIN wt2 USING (k)", U],
  ["SELECT y FROM wt JOIN wt2 USING (k) JOIN wt3 USING (k) WHERE wt3.k = 1", U],
  // NATURAL : les colonnes communes aux deux tables.
  ["SELECT wt.k FROM wt NATURAL JOIN wt2", N],
  ["SELECT wt.g FROM wt NATURAL JOIN wt2", N],
  ["SELECT k FROM wt NATURAL JOIN wt2 ORDER BY wt2.k", N],
  ["SELECT a.k FROM wt a NATURAL JOIN wt2 b", N],
  ["SELECT x.* FROM wt NATURAL JOIN wt2 x", N],
  ["SELECT wt.g FROM wt NATURAL JOIN wt2 NATURAL JOIN wt3", N],
  // Table qualifiée prise dans une jointure à gauche : ORA-00904.
  ["SELECT wt.k FROM wt NATURAL JOIN wt3 NATURAL JOIN wt2", 'ORA-00904: "WT"."K": invalid identifier'],
  ["SELECT wt.k FROM wt NATURAL JOIN wt2 NATURAL JOIN wt3", 'ORA-00904: "WT"."K": invalid identifier'],
  ["SELECT wt.k FROM wt JOIN wt2 USING (k) JOIN wt3 USING (k)", 'ORA-00904: "WT"."K": invalid identifier'],
  ["SELECT wt.g FROM wt JOIN wt3 ON wt.k = wt3.k JOIN wt2 USING (g)", 'ORA-00904: "WT"."G": invalid identifier'],
  ["SELECT wt2.g FROM wt3 NATURAL JOIN wt2 NATURAL JOIN wt", 'ORA-00904: "WT2"."G": invalid identifier'],
  // Relecture : t.* dans une chaîne, jointure entre parenthèses.
  ["SELECT wt.* FROM wt JOIN wt2 USING (k) JOIN wt3 USING (k)", 'ORA-00904: "WT"."K": invalid identifier'],
  ["SELECT wt.* FROM wt NATURAL JOIN wt3 NATURAL JOIN wt2", 'ORA-00904: "WT"."K": invalid identifier'],
  ["SELECT wt3.* FROM wt JOIN wt2 USING (k) JOIN wt3 USING (k)", U],
  // Admis
  // Une CTE masque la table de même nom.
  ["WITH wt3 AS (SELECT 'a' g FROM dual) SELECT wt.k FROM wt NATURAL JOIN wt3 ORDER BY wt.k", col(1, 2, 3), true],
  ["SELECT k, wt.g FROM wt JOIN wt2 USING (k) ORDER BY k", [[1, "a"], [2, "a"], [4, "b"]], true],
  ["SELECT k, wt.v FROM wt NATURAL JOIN wt2 ORDER BY k", [[1, 10], [4, null]], true],
  ["SELECT wt3.k FROM wt JOIN wt2 USING (k) JOIN wt3 ON wt3.y = wt.v", []],
  ["SELECT x FROM (SELECT wt.k, x FROM wt JOIN wt2 ON wt.k = wt2.k) t JOIN wt3 USING (k)", col(100, 200)],
  ["SELECT k FROM wt JOIN wt2 USING (k) WHERE wt.v > 1 AND wt2.x > 1", col(1, 2)],
  ["SELECT k FROM wt JOIN wt2 USING (k) WHERE EXISTS (SELECT 1 FROM wt WHERE wt.k = 1)", col(1, 2, 4)],
  ["SELECT wt.g FROM wt JOIN wt2 USING (k) JOIN wt3 USING (k)", col("a", "a")],
  ["SELECT wt3.y FROM wt3 NATURAL JOIN wt2 NATURAL JOIN wt", col(7)],
  ["SELECT wt3.y FROM wt NATURAL JOIN wt2 NATURAL JOIN wt3", col(7)],
  ["SELECT wt2.x FROM wt NATURAL JOIN wt2 NATURAL JOIN wt3", col(100)],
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
console.log(`${ok}/${CASES.length} OK - colonnes de jointure USING et NATURAL`);
process.exit(ko ? 1 : 0);
