// test-oracle-types.mjs - types comparés ou réunis et jointures sans ON (oracle-types.js) par le
// chemin des pages (runOracle) : ORA-01790, ORA-01789, ORA-00932, ORA-01797, ORA-01722 (nombre
// comparé à un texte qui n'en est pas un), ORA-02000 (JOIN sans ON ni USING), virgule avant une
// jointure. Résultat ou début du message d'erreur, relevés sous Oracle 23ai sur les tables
// ci-dessous ; de bout en bout sous Oracle : sonde « types et jointures ».
//   node scripts/test-oracle-types.mjs
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { setupOracle, translateOracle } from "../templates/web-td/js/oracle-compat.js";
import { rewriteTextLiterals } from "../templates/web-td/js/oracle-types.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const initSqlJs = createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"));
const SQL = await initSqlJs({ locateFile: (f) => join(VENDOR, f) });

const SETUP = `CREATE TABLE tn (k NUMBER PRIMARY KEY, s VARCHAR2(10), d DATE, c CHAR(3));
INSERT INTO tn VALUES (1, 'un', DATE '2024-01-01', 'abc');
INSERT INTO tn VALUES (2, '2', DATE '2024-02-01', 'xyz');
CREATE TABLE te (k NUMBER, s VARCHAR2(10));
CREATE TABLE tj (k NUMBER);
INSERT INTO tj VALUES (1);
INSERT INTO tj VALUES (3)`;
const col = (...values) => values.map((v) => [v]);
const T = "ORA-01790: expression must have same datatype as corresponding expression";
const C = "ORA-01789: query block has incorrect number of result columns";
const I = (e, got, want) => `ORA-00932: expression (${e}) is of data type ${got}, which is incompatible with expected data type ${want}`;
const L = "ORA-01797: this operator must be followed by ANY or ALL";
const J = "ORA-02000: missing ON or USING keyword";

// [requête, attendu : lignes (ordre comparé si ordered), ou début du message d'erreur, ordered]
const CASES = [
  // Opérations ensemblistes : même famille de types (nombre, texte, date), même nombre de colonnes.
  ["SELECT k FROM tn UNION SELECT s FROM tn", T],
  ["SELECT s FROM tn INTERSECT SELECT k FROM tn", T],
  ["SELECT d FROM tn UNION SELECT k FROM tn", T],
  ["SELECT 1 FROM dual UNION SELECT 'a' FROM dual", T],
  ["SELECT k, s FROM tn MINUS SELECT k, k FROM tn", T],
  ["SELECT k FROM te UNION SELECT s FROM te", T],
  ["SELECT k, s, d FROM tn UNION SELECT k, s, k FROM tn", T],
  ["SELECT COUNT(*) FROM tn UNION SELECT s FROM tn", T],
  ["SELECT SYSDATE FROM dual UNION SELECT 'x' FROM dual", T],
  ["SELECT k, s FROM tn UNION ALL SELECT k FROM tn", C],
  // * et t.* développés dans l'ordre des colonnes (TD3 Q15 : Etudiant UNION Professeur).
  ["SELECT * FROM te UNION SELECT s, k FROM te", T],
  ["SELECT t.* FROM te t UNION SELECT k, k FROM tj", T],
  ["SELECT * FROM te UNION SELECT k, s FROM tn", [[1, "un"], [2, "2"]]],
  ["SELECT * FROM tj UNION SELECT * FROM te", C],
  ["SELECT * FROM tn UNION SELECT * FROM te", C],
  ["SELECT k FROM tn UNION SELECT k FROM tn UNION SELECT k, s FROM tn", C],
  ["SELECT c FROM tn UNION SELECT s FROM tn", col("2", "abc", "un", "xyz")],
  ["SELECT NULL FROM dual UNION SELECT k FROM tn", col(null, 1, 2)],
  ["SELECT '' FROM dual UNION SELECT k FROM tn", T],
  ["SELECT CASE WHEN k = 1 THEN 1 ELSE '' END FROM tn", I("''", "CHAR", "NUMBER")],
  ["SELECT COUNT(*) FROM (SELECT d FROM tn UNION ALL SELECT SYSDATE FROM dual)", col(3)],
  ["SELECT COUNT(*) FROM (SELECT CASE WHEN k = 1 THEN d ELSE SYSDATE END FROM tn)", col(2)],
  // Nombre et date : ORA-00932, l'expression citée est l'autre membre.
  ["SELECT k FROM tn WHERE k NOT IN (SELECT d FROM tn)", I('"TN"."D"', "DATE", "NUMBER")],
  ["SELECT k FROM te WHERE k IN (SELECT d FROM tn)", I('"TN"."D"', "DATE", "NUMBER")],
  ["SELECT k FROM tn WHERE d > (SELECT COUNT(*) FROM tn)", I("(SELECT …)", "NUMBER", "DATE")],
  ["SELECT k FROM tn WHERE k > (SELECT MAX(d) FROM tn)", I("(SELECT …)", "DATE", "NUMBER")],
  ["SELECT k FROM tn WHERE (SELECT MAX(d) FROM tn) > k", I('"TN"."K"', "NUMBER", "DATE")],
  ["SELECT k FROM tn WHERE d = (SELECT MAX(d) FROM tn)", [[2]]],
  ["SELECT k FROM tn WHERE k > (SELECT MAX(d) FROM tn) - (SELECT MIN(d) FROM tn)", []],
  ["SELECT k FROM tn WHERE k = d", I('"TN"."D"', "DATE", "NUMBER")],
  ["SELECT k FROM tn WHERE d = k", I('"TN"."K"', "NUMBER", "DATE")],
  ["SELECT x.k FROM tn x WHERE x.k = x.d", I('"X"."D"', "DATE", "NUMBER")],
  ["SELECT k FROM tn WHERE k > d", I('"TN"."D"', "DATE", "NUMBER")],
  ["SELECT k FROM tn WHERE k = DATE '2024-01-01'", I("TO_DATE(' 2024-01-01 00:00:00', 'syyyy-mm-dd hh24:mi:ss')", "DATE", "NUMBER")],
  ["SELECT k FROM tn WHERE d = 5", I("5", "NUMBER", "DATE")],
  ["SELECT k FROM tn WHERE k IN (1, d)", I('"TN"."D"', "DATE", "NUMBER")],
  ["SELECT k FROM tn WHERE k < SYSDATE", I("SYSDATE", "DATE", "NUMBER")],
  ["SELECT k FROM tn WHERE d IN (SELECT k FROM te)", I('"TE"."K"', "NUMBER", "DATE")],
  ["SELECT k FROM tn WHERE d IN (SELECT COUNT(*) FROM te)", I("COUNT(*)", "NUMBER", "DATE")],
  // CASE : chaque branche a le type de la première.
  ["SELECT CASE WHEN k = 1 THEN d ELSE 0 END FROM tn", I("0", "NUMBER", "DATE")],
  ["SELECT CASE WHEN k = 1 THEN 'a' ELSE 1 END FROM tn", I("1", "NUMBER", "CHAR")],
  ["SELECT CASE WHEN k = 1 THEN s ELSE k END FROM tn", I('"TN"."K"', "NUMBER", "CHAR")],
  // Liste après un opérateur de comparaison : ORA-01797.
  ["SELECT k FROM tn WHERE s = ('un', 'deux')", L],
  ["SELECT k FROM tn START WITH s = ('un', 'deux') CONNECT BY PRIOR k = k - 1", L],
  ["SELECT k FROM tn WHERE k = (1, 2)", L],
  ["SELECT k FROM tn WHERE k <> (1, 2)", L],
  // Nombre comparé à un texte qui n'est pas un nombre : ORA-01722 dès qu'une ligne est lue.
  ["SELECT k FROM tn WHERE k = 'SECONDE'", "ORA-01722"],
  ["SELECT k FROM tn WHERE k IN ('a', 'b')", "ORA-01722"],
  ["SELECT k FROM tn WHERE k BETWEEN 'a' AND 'b'", "ORA-01722"],
  ["SELECT k FROM te WHERE k = 'SECONDE'", []],
  ["SELECT k FROM tn WHERE 1 = 0 AND k = 'x'", []],
  ["SELECT k FROM tn WHERE k = '2'", col(2)],
  ["SELECT k FROM tn WHERE k = ' 1 '", col(1)],
  // JOIN sans ON ni USING : ORA-02000.
  ["SELECT tn.k FROM tn LEFT OUTER JOIN te", J],
  ["SELECT tn.k FROM tn LEFT OUTER JOIN te WHERE tn.k = te.k", J],
  ["SELECT tn.k FROM tn JOIN te WHERE tn.k = te.k", J],
  ["SELECT tn.k FROM tn INNER JOIN te", J],
  ["SELECT tn.k FROM tn JOIN te, tn t2", J],
  // Virgule avant une jointure : a, (b JOIN c ON …) ; a n'est pas visible dans le ON.
  ["SELECT COUNT(*) FROM tn a, tn b LEFT JOIN te ON a.k = te.k", 'ORA-00904: "A"."K": invalid identifier'],
  ["SELECT COUNT(*) FROM tn a, tn b RIGHT JOIN te ON b.k = te.k", col(0)],
  ["SELECT COUNT(*) FROM tn a, tn b JOIN te ON te.k = b.k", col(0)],
  ["SELECT COUNT(*) FROM tn a, tn b RIGHT JOIN tj ON b.k = tj.k", col(4)],
  ["SELECT a.k, b.k, tj.k FROM tn a, tn b RIGHT OUTER JOIN tj ON b.k = tj.k", [[1, 1, 1], [2, 1, 1], [1, null, 3], [2, null, 3]]],
  ["SELECT COUNT(*) FROM tn a, tj LEFT JOIN tn b ON b.k = tj.k", col(4)],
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
  db.run(translateOracle(SETUP));
  const got = runOracle(db, sql);
  db.close();
  const pass = typeof want === "string" ? (got.error ?? "").startsWith(want)
    : !got.error && sameRows(got.rows, want, ordered);
  if (pass) { ok++; continue; }
  ko++;
  console.log(`✗ ${sql.replace(/\s+/g, " ")}\n  obtenu : ${got.error ?? JSON.stringify(got.rows)}\n  attendu : ${JSON.stringify(want)}`);
}

// Traduction idempotente (avec la réécriture des textes comparés aux colonnes numériques).
const NUMERIC = new Set(["K"]);
for (const [sql] of CASES) {
  const once = rewriteTextLiterals(translateOracle(sql), NUMERIC);
  if (rewriteTextLiterals(translateOracle(once), NUMERIC) !== once) { ko++; console.log(`✗ traduction non idempotente : ${sql}`); }
}
console.log(`${ok}/${CASES.length} OK - types et jointures`);
process.exit(ko ? 1 : 0);
