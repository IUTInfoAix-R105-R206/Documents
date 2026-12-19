// test-oracle-types.mjs - types comparés ou réunis et jointures sans ON (oracle-types.js) par le
// chemin des pages (runOracle) : ORA-01790, ORA-01789, ORA-00932, ORA-01797, ORA-01722 (nombre
// comparé à un texte qui n'en est pas un), ORA-02000 (JOIN sans ON ni USING), virgule avant une
// jointure. Résultat ou début du message d'erreur, relevés sous Oracle 23ai sur les tables
// ci-dessous ; de bout en bout sous Oracle : sonde « types et jointures ».
//   node scripts/test-oracle-types.mjs
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { checkOracle } from "../templates/web-td/js/oracle-checks.js";
import { translateOracle } from "../templates/web-td/js/oracle-translate.js";
import { setupOracle } from "../templates/web-td/js/oracle-install.js";
import { rewriteMixedOperands, rewriteTextLiterals, TYPES } from "../templates/web-td/js/oracle-types.js";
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
  // Sous-requête dont le corps contient un opérateur : typée comme les autres.
  ["SELECT k FROM tn WHERE k > (SELECT MAX(d) FROM tn WHERE k = -1)", I("(SELECT …)", "DATE", "NUMBER")],
  ["SELECT k FROM tn WHERE k > (SELECT MAX(d) FROM tn WHERE s = 'a' || 'b')", I("(SELECT …)", "DATE", "NUMBER")],
  ["SELECT k FROM tn WHERE k IN ((SELECT MAX(d) FROM tn WHERE k = -1))", I("(SELECT …)", "DATE", "NUMBER")],
  ["SELECT CASE WHEN k = 1 THEN 1 ELSE (SELECT MAX(d) FROM tn WHERE k + 1 = 2) END FROM tn", I("(SELECT …)", "DATE", "NUMBER")],
  ["SELECT (SELECT MAX(d) FROM tn WHERE k + 0 = 1) FROM tn UNION SELECT 1 FROM dual", T],
  ["SELECT MIN((SELECT MAX(d) FROM tn)) FROM tn UNION SELECT 1 FROM dual", T],
  ["SELECT k FROM tn WHERE k > (SELECT MAX(k) FROM tn WHERE k = 2 - 1)", col(2)],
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
  // Colonne, calcul ou sous-requête : le texte est converti (rewriteMixedOperands).
  ["SELECT k FROM tn WHERE s = k", "ORA-01722"],
  ["SELECT k FROM tn WHERE k = s", "ORA-01722"],
  ["SELECT k FROM tn WHERE k + 0 = LOWER(s)", "ORA-01722"],
  ["SELECT k FROM tn WHERE s = (SELECT MAX(k) FROM te)", "ORA-01722"],
  ["SELECT k FROM tn WHERE s IN (SELECT k FROM te)", "ORA-01722"],
  ["SELECT k FROM tn WHERE (k, s) IN ((1, 1), (2, 2))", "ORA-01722"],
  ["SELECT te.k FROM te WHERE te.s = te.k", []],
  ["SELECT k FROM tn WHERE k = 2 AND s || '.0' = k + 0", col(2)],
  ["SELECT k FROM tn WHERE k = 2 AND s || '.0' IN (SELECT k FROM tn)", col(2)],
  ["SELECT COUNT(*) FROM tn HAVING COUNT(*) = '2.0'", col(2)],
  ["SELECT k FROM (SELECT k, '0' || RANK() OVER (ORDER BY k) r FROM tn) WHERE r = k ORDER BY k", col(1, 2), true],
  ["SELECT k FROM tn WHERE d = (SELECT '01-JAN-24' FROM dual)", col(1)],
  ["SELECT k FROM tn WHERE d = (SELECT '2024-01-01' FROM dual)", "ORA-01861"],
  ["SELECT k FROM tn WHERE d > UPPER('01-jan-24')", col(2)],
  ["SELECT k FROM tn WHERE s = c", []],
  // ORDER BY de la sous-requête : il porte sur le texte ('10' avant '9'), pas sur le nombre converti.
  ["SELECT k + 8 FROM tn WHERE k + 8 IN (SELECT TO_CHAR(k + 8) x FROM tn ORDER BY x FETCH FIRST 1 ROWS ONLY)", col(10)],
  ["SELECT k + 8 FROM tn WHERE k + 8 = ANY (SELECT TO_CHAR(k + 8) FROM tn ORDER BY 1 FETCH FIRST 1 ROWS ONLY)", col(10)],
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
// Passe des comparaisons mixtes : rejouée sur son résultat, elle ne change plus rien ; types égaux
// ou inconnus, elle ne change rien du tout.
const SCHEMA = { tn: ["k", "s", "d", "c"], te: ["k", "s"], tj: ["k"], tx: ["u"] };
SCHEMA[TYPES] = { tn: ["NUMBER", "VARCHAR2(10)", "DATE", "CHAR(3)"], te: ["NUMBER", "VARCHAR2(10)"], tj: ["NUMBER"], tx: [null] };
for (const [sql] of CASES) {
  const once = rewriteMixedOperands(translateOracle(sql), SCHEMA);
  if (rewriteMixedOperands(once, SCHEMA) !== once) { ko++; console.log(`✗ comparaison mixte non idempotente : ${sql}`); }
}
for (const sql of ["SELECT k FROM tn WHERE s = c AND k = 1", "SELECT u FROM tx WHERE u = 1", "SELECT u FROM tx, tn WHERE u = s",
  "SELECT k FROM tn WHERE k IN (SELECT k FROM te)", "SELECT k FROM tn WHERE d = (SELECT MAX(d) FROM tn)"]) {
  if (rewriteMixedOperands(sql, SCHEMA) !== sql) { ko++; console.log(`✗ requête modifiée sans raison : ${sql}`); }
}
// Tables dérivées qui citent deux fois leur colonne : temps linéaire (types retenus par opérande).
{
  let from = "tn";
  for (let i = 0; i < 40; i++) from = `(SELECT COALESCE(k, k) AS k FROM ${from})`;
  const start = performance.now();
  rewriteMixedOperands(`SELECT k FROM ${from} WHERE k = 'a' || 'b'`, SCHEMA);
  if (performance.now() - start > 2000) { ko++; console.log("✗ comparaison mixte : temps exponentiel sur des tables dérivées imbriquées"); }
}
// CASE mal formé : Oracle rend toujours une erreur de syntaxe, qu'un refus de types ne doit pas masquer.
for (const body of ["CASE WHEN k = 1 THEN 'a' THEN 'b' ELSE 1 END", "(CASE WHEN k = 1 THEN 'a' ELSE 1)", "CASE WHEN k = 1 THEN 'a' ELSE 1 )",
  "CASE WHEN ) k = 1 THEN 'a' ELSE 1 END", "CASE d WHEN 2 END", "CASE WHEN k = 1 THEN 'a' ELSE 1 ELSE 2 END",
  "CASE WHEN k = 1 THEN 'a' ELSE 1 WHEN k = 2 THEN 3 END", "CASE WHEN k = 1 THEN 'a' WHEN k = 2 ELSE 1 END"]) {
  const refused = checkOracle(`SELECT ${body} FROM tn`, null, () => SCHEMA) ?? "";
  if (refused.startsWith("ORA-00932")) { ko++; console.log(`✗ CASE mal formé refusé pour ses types : ${body}`); }
}
console.log(`${ok}/${CASES.length} OK - types et jointures`);
process.exit(ko ? 1 : 0);
