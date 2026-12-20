// test-oracle-arguments.mjs - arguments des fonctions et conditions lus comme Oracle 23ai
// (oracle-arguments.js, oracle-syntax.js, joinOperators). Attendu : lignes, ou début du message.
// De bout en bout sous Oracle : sonde « Arguments et conditions ».
//   node scripts/test-oracle-arguments.mjs
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { translateOracle } from "../templates/web-td/js/oracle-translate.js";
import { joinOperators } from "../templates/web-td/js/sql-tokens.js";
import { setupOracle } from "../templates/web-td/js/oracle-install.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });

const SETUP = `CREATE TABLE px (n NUMBER, v VARCHAR2(20), d DATE, p NUMBER(6,2));
INSERT INTO px VALUES (1, 'LYON', DATE '2026-01-10', NULL);
INSERT INTO px VALUES (2, '5', DATE '2026-01-20', 3)`;
const col = (...v) => v.map((x) => [x]);
const BOOL = "ORA-61800: invalid boolean literal: ", RANGE = "ORA-30081", TYPE = "ORA-00932", NUM = "ORA-01722", MISSING = "ORA-00936";
const IS = (t) => `ORA-00908: Unexpected token ${t} after IS or IS NOT`;
const W = (c) => `SELECT n FROM px WHERE ${c} ORDER BY n`;

const CASES = [
  // Valeur seule à la place d'une condition.
  [W("v = 'LYON' OR 'PARIS'"), BOOL + "PARIS"],
  [W("n = 9 AND 'PARIS'"), BOOL + "PARIS"],
  [W("'PARIS'"), BOOL + "PARIS"],
  [W("NOT 'PARIS'"), BOOL + "PARIS"],
  [W("(v = 'LYON' OR ('PARIS'))"), BOOL + "PARIS"],
  [W("n > 0 OR 'PARIS'"), col(1, 2)],
  [W("n BETWEEN 1 AND 2 AND 'PARIS'"), BOOL + "PARIS"],
  [W("v BETWEEN 'A' AND 'Z'"), col(1)],
  [W("n = 1 OR v"), BOOL + "5"],
  [W("n = 1 AND 'true'"), col(1)],
  [W("n = 1 AND '2'"), BOOL + "2"],
  [W("n = 1 OR 'non'"), BOOL + "non"],
  [W("n = 1 OR 'no'"), col(1)],
  [W("n = 1 OR ''"), col(1)],
  [W("n = 1 OR 2"), col(1, 2)],
  [W("d"), "ORA-61801"],
  [W("n = 1 OR d + 1"), "ORA-00920"],
  [W("n = 1 OR DATE '2026-01-01'"), "ORA-00920"],
  ["SELECT CASE WHEN v = 'LYON' OR 'PARIS' THEN 1 ELSE 0 END FROM px", BOOL + "PARIS"],
  ["SELECT CASE v WHEN 'LYON' THEN 1 ELSE 0 END FROM px ORDER BY n", col(1, 0)],
  ["SELECT n FROM px WHERE (v) = ('LYON') AND (n) IN (1, 2)", col(1)],
  ["SELECT n FROM px WHERE zz = 1 AND 'PARIS'", "ORA-00904"],
  ["UPDATE px SET n = n WHERE v = 'LYON' OR 'PARIS'", BOOL + "PARIS"],
  // Texte IS [NOT] TRUE | FALSE : lu comme un booléen ; une date est refusée.
  [W("v IS TRUE"), BOOL + "LYON"], [W("v IS NOT TRUE"), BOOL + "LYON"], [W("v IS FALSE"), BOOL + "LYON"], [W("(v) IS TRUE"), BOOL + "LYON"],
  [W("NOT v IS TRUE"), BOOL + "LYON"], [W("UPPER(v) IS TRUE"), BOOL + "LYON"], [W("v || 'x' IS TRUE"), BOOL + "LYONx"],
  [W("n = 2 AND v IS TRUE"), BOOL + "5"], [W("v IS TRUE AND n = 9"), []], [W("v AND n = 9"), []], [W("n > 5 AND v IS TRUE"), []],
  [W("'abc' IS TRUE"), BOOL + "abc"], [W("n > 5 AND 'abc' IS NOT TRUE"), BOOL + "abc"], [W("n = 1 OR 'abc' IS TRUE"), BOOL + "abc"],
  [W("'true' IS TRUE"), col(1, 2)], [W("' Yes ' IS TRUE"), col(1, 2)], [W("'off' IS FALSE"), col(1, 2)], [W("'' IS TRUE"), []], [W("NULL IS NOT TRUE"), col(1, 2)],
  [W("(SELECT 'x' FROM dual) IS TRUE"), BOOL + "x"], [W("EXISTS (SELECT 1 FROM dual WHERE v IS TRUE)"), BOOL + "LYON"],
  ["SELECT v IS TRUE FROM px", BOOL + "LYON"], ["SELECT 'T' IS TRUE, 'n' IS TRUE FROM dual", [["TRUE", "FALSE"]]],
  ["SELECT CASE WHEN n = 1 AND v IS TRUE THEN 1 ELSE 0 END FROM px WHERE n = 2", col(0)], ["SELECT x FROM (SELECT v AS x FROM px) WHERE x IS TRUE", BOOL + "LYON"],
  ["UPDATE px SET n = n WHERE v IS TRUE", BOOL + "LYON"], [W("zz IS TRUE"), "ORA-00904"],
  [W("n IS TRUE"), col(1, 2)], [W("(n = 1) IS TRUE"), col(1)], [W("(v = 'LYON') IS NOT TRUE"), col(2)],
  [W("v = 'LYON' IS TRUE"), col(1)], [W("v LIKE 'L%' IS TRUE"), col(1)], [W("v IN ('LYON', 'x') IS TRUE"), col(1)], [W("'abc' = 'x' IS FALSE"), col(1, 2)],
  ...["d IS TRUE", "d + 1 IS TRUE", "d IS FALSE", "n > 5 AND d IS TRUE", "DATE '2026-01-01' IS TRUE"].map((c) => [W(c), "ORA-00932: expression ("]),
  [W("d IS NOT TRUE"), "ORA-61803: argument of IS NOT TRUE"], [W("NOT d IS TRUE"), "ORA-61803: argument of IS NOT TRUE"],
  // La clause de la date se lit hors des sous-requêtes et des CASE déjà fermés.
  ...["n = (SELECT 1 FROM dual) AND d IS TRUE", "EXISTS (SELECT 1 FROM dual) AND d IS TRUE", "CASE WHEN n = 1 THEN 1 END = 1 AND d IS TRUE",
    "NVL(d IS TRUE, FALSE)"].map((c) => [W(c), "ORA-00932: expression ("]),
  ["SELECT n FROM px WHERE n = 1 ORDER BY d IS TRUE", "ORA-61803: argument of IS TRUE"],
  ["SELECT COUNT(*) FROM px WHERE n = 1 GROUP BY d IS TRUE", "ORA-61803: argument of IS TRUE"],
  ["SELECT d IS TRUE FROM px", "ORA-61803: argument of IS TRUE"], ["SELECT CASE WHEN d IS TRUE THEN 1 END FROM px", "ORA-61803: argument of IS TRUE"],
  // x BETWEEN a AND b IS TRUE : x >= a, et x lu comme un booléen comparé à (b IS TRUE) (issue #198).
  [W("n BETWEEN 1 AND 1 IS TRUE"), col(1, 2)], [W("n BETWEEN 2 AND 1 IS TRUE"), col(2)], [W("n BETWEEN 5 AND 6 IS TRUE"), []],
  [W("n BETWEEN 1 AND 1 IS FALSE"), []], [W("n BETWEEN 1 AND 0 IS FALSE"), col(1, 2)], [W("n BETWEEN 1 AND 1 IS NOT TRUE"), []],
  [W("n BETWEEN 1 AND 1 IS NOT FALSE"), col(1, 2)], [W("n BETWEEN 1 AND p IS TRUE"), col(2)], [W("n BETWEEN 1 AND n - 1 IS TRUE"), col(2)],
  [W("n BETWEEN 1 AND NULL IS TRUE"), []], [W("n NOT BETWEEN 1 AND 1 IS TRUE"), []], [W("n NOT BETWEEN 1 AND 0 IS TRUE"), col(1, 2)],
  [W("NOT n BETWEEN 1 AND 1 IS TRUE"), []], [W("n - 2 BETWEEN -5 AND 2 IS FALSE"), col(2)], [W("n - 2 BETWEEN -5 AND 1 + 1 IS TRUE"), col(1, 2)],
  [W("NOT (p - 3 BETWEEN -5 AND 2 IS FALSE)"), []], [W("n - 2 BETWEEN -5 AND -1 IS FALSE"), col(2)],
  [W("n BETWEEN 1 AND 1 IS TRUE IS TRUE"), col(1, 2)], [W("n BETWEEN 1 AND 1 IS TRUE AND n = 2"), col(2)], [W("n = 1 AND n BETWEEN 1 AND 2 IS TRUE"), col(1)],
  [W("n BETWEEN 1 AND 1 IS NOT NULL"), col(1, 2)], [W("n - 2 BETWEEN -5 AND n IS NULL"), col(2)],
  [W("(n BETWEEN 1 AND 1) IS TRUE"), col(1)], [W("(n BETWEEN 1 AND 1) IS FALSE"), col(2)],
  ["SELECT n, n BETWEEN 1 AND 1 IS TRUE FROM px ORDER BY n", [[1, "TRUE"], [2, "TRUE"]]],
  ["SELECT CASE WHEN n BETWEEN 1 AND 1 IS TRUE THEN 'o' ELSE 'n' END FROM px", col("o", "o")],
  ["SELECT n FROM px GROUP BY n HAVING n BETWEEN 1 AND 1 IS TRUE ORDER BY n", col(1, 2)],
  ...["v BETWEEN 'A' AND 'M' IS TRUE", "v BETWEEN 'A' AND 'true' IS TRUE", "v BETWEEN 'A' AND v IS TRUE"].map((c) => [W(c), BOOL]),
  [W("TRIM('yes') BETWEEN 'a' AND 'yes' IS TRUE"), col(1, 2)], [W("TRIM('no') BETWEEN 'o' AND 'no' IS FALSE"), []],
  [W("d BETWEEN d AND d IS TRUE"), "ORA-61803: argument of IS TRUE"], [W("d BETWEEN d AND d IS FALSE"), "ORA-61803: argument of IS FALSE"],
  [W("d BETWEEN d AND DATE '2026-02-01' IS TRUE"), "ORA-61803"], [W("d BETWEEN d AND d IS NOT TRUE"), "ORA-61803: argument of IS NOT TRUE"],
  [W("d BETWEEN d AND d IS NULL"), TYPE], [W("d BETWEEN d AND SYSDATE IS NOT NULL"), TYPE], [W("d BETWEEN d AND 1 IS TRUE"), TYPE],
  // IS, ISNULL, NOT NULL.
  [W("v IS ''"), IS("")],
  [W("v IS NOT 'LYON'"), IS("LYON")],
  [W("n IS 1"), IS("1")],
  [W("v IS NULLE"), IS("NULLE")],
  ["SELECT n FROM px WHERE v IS NOT", IS("NOT")],
  [W("p IS NOT NULL"), col(2)],
  [W("(n = 1) IS NOT FALSE"), col(1)],
  ["COMMENT ON TABLE px IS 'prix'", ""],
  [W("v ISNULL"), "ORA-03049: SQL keyword 'ISNULL'"],
  [W("v NOTNULL"), "ORA-03049: SQL keyword 'NOTNULL'"],
  [W("v NOT NULL"), "ORA-00920"],
  ["SELECT CASE WHEN v ISNULL THEN 1 END FROM px", "ORA-02000: missing THEN"],
  // Opérande gauche absent.
  ...["v = 'LYON' OR < 3", "NOT IN (SELECT n FROM px)", "n = 1 AND IN (1, 2)", "= 1", "n = 1 AND LIKE 'a'", "BETWEEN 1 AND 2",
    "n = 1 OR IS NULL", "(n > 1 AND < 5)", "AND n = 1", "n = 1 OR AND n = 2"].map((c) => [W(c), MISSING]),
  ["SELECT v, COUNT(*) FROM px GROUP BY v HAVING > 1", MISSING],
  // SUM et fonctions numériques.
  ["SELECT SUM(d) FROM px", TYPE], ["SELECT AVG(DISTINCT d) FROM px", TYPE], ["SELECT SUM(d + 1) FROM px", TYPE],
  ["SELECT SUM(MAX(d)) FROM px GROUP BY n", TYPE], ["SELECT SUM(x) FROM (SELECT d AS x FROM px)", TYPE],
  ["SELECT SUM(d) OVER (PARTITION BY n) FROM px", TYPE], ["SELECT ABS(d) FROM px", TYPE],
  ["SELECT SUM(d - DATE '2026-01-01') FROM px", col(28)], ["SELECT SUM(v) FROM px", NUM], ["SELECT SUM(v) FROM px WHERE n = 2", col(5)],
  ["SELECT SUM(d) FROM pz", "ORA-00942"], ["SELECT SUM(d), zz FROM px GROUP BY zz", "ORA-00904"],
  // COALESCE, NULLIF : même type ; NVL, NVL2, DECODE : conversion.
  ["SELECT COALESCE(p, 'gratuit') FROM px", TYPE], ["SELECT COALESCE(p * 2, '0') FROM px", TYPE], ["SELECT COALESCE(NULL, p, 'x') FROM px", TYPE],
  ["SELECT COALESCE(v, d) FROM px", TYPE], ["SELECT COALESCE(p, NULL, 0) FROM px ORDER BY n", col(0, 3)],
  ["SELECT COALESCE(TO_CHAR(p), 'gratuit') FROM px ORDER BY n", col("gratuit", "3")],
  ["SELECT NULLIF(p, '3') FROM px", TYPE], ["SELECT NULLIF(v, '5') FROM px ORDER BY n", col("LYON", null)],
  ["SELECT NVL(p, 'gratuit') FROM px WHERE n = 2", NUM], ["SELECT NVL(p, 'gratuit') FROM px WHERE n = 9", []],
  ["SELECT NVL(p, '7') FROM px ORDER BY n", col(7, 3)], ["SELECT NVL(TO_CHAR(p), 'gratuit') FROM px ORDER BY n", col("gratuit", "3")],
  ["SELECT NVL(d, 'x') FROM px", "ORA-01858"], ["SELECT NVL(d, 0) FROM px", TYPE], ["SELECT NVL(COUNT(*), 'x') FROM px", NUM],
  ["SELECT NVL2(p, 1, 'non') FROM px", NUM], ["SELECT NVL2(n, 1, 'non') FROM px", NUM],
  ["SELECT GREATEST(n, 'x') FROM px", NUM], ["SELECT GREATEST(n, '9') FROM px", col(9, 9)], ["SELECT LEAST(d, SYSDATE) - d FROM px", col(0, 0)],
  ["SELECT POWER(2, d) FROM px", TYPE], ["SELECT NVL2(p, 'oui', 0) FROM px WHERE n = 2", col("oui")],
  ["SELECT DECODE(p, NULL, 0, 'payant') FROM px", NUM], ["SELECT DECODE(p, NULL, 'gratuit', p) FROM px WHERE n = 1", col("gratuit")],
  ["SELECT DECODE(n, 1, 10, 'x') FROM px WHERE n = 1", col(10)], ["SELECT DECODE(n, 1, d, 5) FROM px", TYPE],
  // Opérateurs d'Oracle.
  [W("n ^= 1"), col(2)], [W("n ^= ALL (SELECT 1 FROM dual)"), col(2)], [W("n > = 1"), col(1, 2)], [W("n < > 1"), col(2)],
  [W("n ! = 1"), col(2)], ["SELECT '^= > =' FROM dual", col("^= > =")], [W("n ^ 1"), "ORA-00927"], [W("n ~= 1"), "ORA-00911"],
  // Horodatages et intervalles.
  [W("d > TO_TIMESTAMP('15/01/2026 18:00', 'DD/MM/YYYY HH24:MI')"), col(2)],
  [W("d > TO_TIMESTAMP('abc', 'DD/MM/YYYY')"), "ORA-01858"],
  ["SELECT TO_TIMESTAMP('18:00', 'HH24:MI') FROM dual", "non simulé"],
  [W("TO_TIMESTAMP('15/01/2026', 'DD/MM/YYYY') - d > 1"), "non simulé"],
  [W("d > TO_TIMESTAMP('10-JAN-26')"), "non simulé"],
  ["SELECT TO_CHAR(d + NUMTODSINTERVAL(90, 'minute'), 'DD HH24:MI') FROM px ORDER BY n", col("10 01:30", "20 01:30")],
  ["SELECT TO_CHAR(d - NUMTOYMINTERVAL(1, 'YEAR'), 'YYYY-MM-DD') FROM px ORDER BY n", col("2025-01-10", "2025-01-20")],
  ["SELECT d + NUMTODSINTERVAL(1, 'MONTH') FROM px", "ORA-01760"],
  ...["NUMTODSINTERVAL(1, 'DAY')", "NUMTODSINTERVAL(1, 'DAY') * 2", "TO_CHAR(NUMTODSINTERVAL(1, 'DAY'))", "NUMTOYMINTERVAL(1, 'YEAR') * 2",
    "TO_TIMESTAMP('2024-01-01', 'YYYY-MM-DD') + NUMTODSINTERVAL(1, 'DAY')", "TO_CHAR(TO_TIMESTAMP('10:30:15.1', 'HH24:MI:SS.FF'), 'SS')",
    "EXTRACT(HOUR FROM TO_TIMESTAMP('10:00', 'HH24:MI'))"].map((e) => [`SELECT ${e} FROM dual`, "non simulé"]),
  ["SELECT 1 + NUMTODSINTERVAL(1, 'DAY') FROM dual", "ORA-30081"],
  [W("d - DATE '2026-01-01' > NUMTODSINTERVAL(1, 'DAY')"), "non simulé"],
  ["SELECT TO_CHAR(d + NUMTODSINTERVAL(1, 'DAY') * n, 'DD') FROM px ORDER BY n", col("11", "22")],
  // Signe - devant un intervalle ou une date : refusé, jamais calculé (issue #197).
  ...["d + -INTERVAL '1' MONTH", "d - -INTERVAL '1' MONTH", "d + (-INTERVAL '1' MONTH)", "d + -(INTERVAL '1' MONTH)", "-INTERVAL '1' MONTH + d",
    "-INTERVAL '1' YEAR", "d + -INTERVAL '1-2' YEAR TO MONTH", "d + -INTERVAL '1' MONTH * 2", "d + -NUMTOYMINTERVAL(1, 'MONTH')"]
    .map((e) => [`SELECT ${e} FROM px`, "ORA-00932: expression is of data type INTERVAL YEAR TO MONTH, which is incompatible with expected data type NUMBER"]),
  ...["d + -INTERVAL '1' DAY", "d - -INTERVAL '1' DAY", "-INTERVAL '1' DAY", "d + 2 * -INTERVAL '1' DAY", "d + -INTERVAL '2 03:00:00' DAY TO SECOND", "d + -NUMTODSINTERVAL(1, 'DAY')"]
    .map((e) => [`SELECT ${e} FROM px`, "ORA-00932: expression is of data type INTERVAL DAY TO SECOND, which is incompatible with expected data type NUMBER"]),
  [W("d > SYSDATE + -INTERVAL '1' MONTH"), TYPE], [W("-INTERVAL '1' DAY < INTERVAL '1' DAY"), TYPE],
  ["UPDATE px SET d = d + -INTERVAL '1' MONTH", TYPE], ["INSERT INTO px (d) VALUES (SYSDATE + -INTERVAL '1' DAY)", TYPE],
  ["SELECT d + +INTERVAL '1' MONTH FROM px WHERE n = 1", col("2026-02-10")], ["SELECT d + +INTERVAL '1' DAY FROM px WHERE n = 1", col("2026-01-11")],
  ["SELECT d + -1 * INTERVAL '1' MONTH FROM px WHERE n = 1", col("2025-12-10")], ["SELECT d + INTERVAL '-1' DAY FROM px WHERE n = 1", col("2026-01-09")],
  ["SELECT d - INTERVAL '1' MONTH FROM px WHERE n = 1", col("2025-12-10")], ["SELECT (d) - INTERVAL '1' DAY FROM px WHERE n = 1", col("2026-01-09")],
  ...["-d", "-(d)", "-SYSDATE", "-(d - 1)", "-d - 1", "-MAX(d)", "-DATE '2026-01-01'", "-ADD_MONTHS(d, 1)", "-px.d", "COALESCE(-d, 1)", "SUM(-d)",
    "CASE WHEN n = 1 THEN -d END", "d + -d"].map((e) => [`SELECT ${e} FROM px`, TYPE]),
  ["SELECT n FROM px ORDER BY -d", TYPE], [W("-d < 0"), TYPE], ["SELECT -d, zz FROM px", "ORA-00904"],
  ["SELECT -(d - d) FROM px", col(0, 0)], ["SELECT -TO_CHAR(d, 'YYYY') FROM px", col(-2026, -2026)], ["SELECT d - d FROM px", col(0, 0)],
  ["SELECT n FROM px ORDER BY -n", col(2, 1)], ["SELECT +d FROM px WHERE n = 1", col("2026-01-10")],
  // Nombre ou texte + intervalle : refusé, quelle que soit l'écriture du nombre (issue #197).
  ...["n + INTERVAL '1' DAY", "n - INTERVAL '1' MONTH", "INTERVAL '1' DAY + n", "px.n + INTERVAL '1' DAY", "(n) + INTERVAL '1' DAY", "n * 2 + INTERVAL '1' DAY",
    "ABS(n) + INTERVAL '1' DAY", "n + (INTERVAL '1' DAY)", "n + NUMTODSINTERVAL(1, 'DAY')", "n + INTERVAL '1' DAY * 2", "v + INTERVAL '1' DAY", "'a' + INTERVAL '1' DAY",
    "d - d + INTERVAL '1' DAY", "NULL + INTERVAL '1' DAY", "MAX(n) + INTERVAL '1' DAY", "NVL(n, 0) + INTERVAL '1' DAY"].map((e) => [`SELECT ${e} FROM px`, RANGE]),
  // Cadre d'une fenêtre borné par un intervalle : valide sous Oracle, non simulé.
  ...["BETWEEN INTERVAL '1' DAY PRECEDING AND CURRENT ROW", "INTERVAL '1' MONTH PRECEDING", "BETWEEN CURRENT ROW AND INTERVAL '2 03:00' DAY TO MINUTE FOLLOWING"]
    .map((c) => [`SELECT COUNT(*) OVER (ORDER BY d RANGE ${c}) FROM px`, "non simulé"]),
  ["SELECT x + INTERVAL '1' DAY FROM (SELECT n + 1 AS x FROM px)", RANGE], ["SELECT n FROM px ORDER BY n + INTERVAL '1' DAY", RANGE], [W("n + INTERVAL '1' DAY > 2"), RANGE],
  ["UPDATE px SET d = n + INTERVAL '1' DAY", RANGE], ["SELECT n + INTERVAL '1' DAY + zz FROM px", "ORA-00904"], ["SELECT zz + INTERVAL '1' DAY FROM px", "ORA-00904"],
  ...[["d + n + INTERVAL '1' DAY", "12"], ["n + d + INTERVAL '1' DAY", "12"], ["d + INTERVAL '1' DAY + n", "12"], ["d + n * INTERVAL '1' DAY", "11"],
    ["d + INTERVAL '1' DAY * n", "11"], ["INTERVAL '1' DAY + d + n", "12"], ["d + INTERVAL '1' DAY / n + n - 1", "11"], ["NVL(d, SYSDATE) + INTERVAL '1' DAY * n", "11"],
    ["CASE WHEN n > 0 THEN d END + n * INTERVAL '1' DAY", "11"]].map(([e, day]) => [`SELECT TO_CHAR(${e}, 'DD') FROM px WHERE n = 1`, col(day)]),
  ["SELECT TO_CHAR(x + INTERVAL '1' DAY, 'DD') FROM (SELECT d + 1 AS x FROM px WHERE n = 1)", col("12")],
  ["SELECT TO_CHAR((SELECT MIN(d) FROM px) + INTERVAL '1' DAY, 'DD') FROM dual", col("11")],
  // Deux signes de suite.
  ...["- -1", "- - n", "1 - - -1", "+ -1", "- +1", "- - d"].map((e) => [`SELECT ${e} FROM px`, MISSING]),
  ["SELECT 1 - -1, -(-1), 2 * -3 FROM dual", [[2, 1, -6]]],
];

let ok = 0, ko = 0;
for (const [sql, want] of CASES) {
  const db = new SQL.Database();
  setupOracle(db);
  db.run(translateOracle(SETUP));
  const got = runOracle(db, sql);
  db.close();
  if (want === "") { if (!/ORA-00908/.test(got.error ?? "")) ok++; else { ko++; console.log(`✗ ${sql}`); } continue; }
  const pass = typeof want === "string" ? (got.error ?? "").startsWith(want) : JSON.stringify(got.rows) === JSON.stringify(want);
  if (pass) { ok++; continue; }
  ko++;
  console.log(`✗ ${sql}\n  obtenu : ${got.error ?? JSON.stringify(got.rows)}\n  attendu : ${JSON.stringify(want)}`);
}
// Les opérateurs sont récrits sans déplacer les jetons, et une seule fois.
for (const sql of ["SELECT 1 FROM t WHERE a ^= 1 AND b >  = 2", "SELECT a > /* x */ = 1", "SELECT '^=' FROM t"]) {
  const once = joinOperators(sql);
  if (once.length !== sql.length || joinOperators(once) !== once) { ko++; console.log(`✗ joinOperators : ${sql} → ${once}`); }
}
console.log(`${ok}/${CASES.length} OK - arguments et conditions`);
process.exit(ko ? 1 : 0);
