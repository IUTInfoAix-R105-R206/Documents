// test-oracle-conditions.mjs - conditions évaluées et affichées comme Oracle (oracle-conditions.js), par
// le chemin des pages (runOracle) : TRUE et FALSE dans le SELECT, ordre des conditions d'un WHERE
// (conversions et divisions après les conditions simples), opposé d'un texte. Valeurs relevées sous
// Oracle 23ai ; de bout en bout : sondes « Conditions … » et « Ordre d'évaluation … ».
//   node scripts/test-oracle-conditions.mjs
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { translateOracle } from "../templates/web-td/js/oracle-translate.js";
import { setupOracle } from "../templates/web-td/js/oracle-install.js";
import { deferConversions } from "../templates/web-td/js/oracle-conditions.js";
import { TYPES } from "../templates/web-td/js/oracle-types.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const VENDOR = join(dirname(fileURLToPath(import.meta.url)), "../templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const db = new SQL.Database();
setupOracle(db);
db.run(translateOracle(`CREATE TABLE tn (k NUMBER, s VARCHAR2(10));
INSERT INTO tn VALUES (1, 'un'); INSERT INTO tn VALUES (2, '2'); INSERT INTO tn VALUES (3, NULL)`));

const T = "TRUE", F = "FALSE";
const CASES = [
  ["SELECT k = 1 FROM tn ORDER BY k", [[T], [F], [F]]],
  ["SELECT s = 'un' FROM tn ORDER BY k", [[T], [F], [null]]],
  ["SELECT t.*, k > 2 FROM (SELECT k, k = 1 AS x FROM tn) t ORDER BY k", [[1, T, F], [2, F, F], [3, F, T]]],
  ["WITH w (a, ok) AS (SELECT k, k < 2 FROM tn) SELECT * FROM w WHERE ok", [[1, T]]],
  ["SELECT EXISTS (SELECT 1 FROM tn), TRUE, (SELECT 1 = 2 FROM dual) FROM dual", [[T, T, F]]],
  ["SELECT CASE WHEN k = 1 THEN TRUE ELSE FALSE END FROM tn ORDER BY k", [[T], [F], [F]]],
  // Nombres : 0 et 1 restent des nombres.
  ["SELECT k - 1, CASE WHEN k = 1 THEN 1 ELSE 0 END, DECODE(k, 1, 1, 0) FROM tn WHERE k < 3 ORDER BY k", [[0, 1, 1], [1, 0, 0]]],
  ["SELECT SUM(CASE WHEN k = 1 THEN 1 ELSE 0 END) FROM tn", [[1]]],
  // Ordre d'évaluation : la conversion ou la division ne voit que les lignes gardées par le reste.
  ["SELECT k FROM tn WHERE s = k AND k = 2", [[2]]],
  ["SELECT k FROM tn WHERE (s = k AND k = 2) OR k = 3 ORDER BY k", [[2], [3]]],
  ["SELECT k FROM tn WHERE s BETWEEN 1 AND 2 AND k BETWEEN 2 AND 3", [[2]]],
  ["SELECT k FROM tn WHERE 10 / (k - 1) > 1 AND k > 1 ORDER BY k", [[2], [3]]],
  ["SELECT k FROM tn WHERE 10 / (k - 1) > 1 OR k = 1 ORDER BY k", [[1], [2], [3]]],
  ["SELECT k FROM tn WHERE s + 1 > 2 AND k = 2", [[2]]],
  ["SELECT k FROM tn WHERE ROUND(s) * 2 = 4 AND k = 2", [[2]]],
  ["SELECT k FROM tn WHERE k = (SELECT 2 FROM dual) AND s = k", "ORA-01722"],
  ["SELECT k FROM tn WHERE s = k", "ORA-01722"],
  ["SELECT k FROM tn WHERE 10 / (k - 1) > 1", "ORA-01476"],
  ["SELECT k FROM tn WHERE CASE WHEN s = k AND k = 5 THEN 1 ELSE 2 END = 1", "ORA-01722"],
  // Opposé d'un texte.
  ["SELECT -s FROM tn WHERE k = 2", [[-2]]],
  ["SELECT k FROM tn WHERE -s = -9", "ORA-01722"],
];
let ok = 0, ko = 0;
for (const [sql, want] of CASES) {
  const got = runOracle(db, sql);
  if (typeof want === "string" ? (got.error ?? "").startsWith(want) : JSON.stringify(got.rows) === JSON.stringify(want)) { ok++; continue; }
  ko++;
  console.log(`✗ ${sql}\n  obtenu : ${got.error ?? JSON.stringify(got.rows)}\n  attendu : ${JSON.stringify(want)}`);
}

// Texte réordonné : commentaires et parenthèses gardés ; rien ne change sans conversion ni division.
const SCHEMA = { tn: ["k", "s"], [TYPES]: { tn: ["NUMBER", "VARCHAR2(10)"] } };
const TEXTS = [
  ["SELECT k FROM tn WHERE ORA_TEXT_NUM(s) = k -- x\n AND k = 2 ORDER BY k", "SELECT k FROM tn WHERE k = 2 -- x\n AND ORA_TEXT_NUM(s) = k ORDER BY k"],
  ["SELECT k FROM tn WHERE (ORA_TEXT_NUM(s) = k AND k = 2) ;", "SELECT k FROM tn WHERE (k = 2 AND ORA_TEXT_NUM(s) = k) ;"],
  ["SELECT k FROM tn WHERE ORA_AS_NUM(k) = 1 AND s = 'a'", null],
  ["SELECT k FROM tn WHERE k IN (SELECT k FROM tn) AND k = 1", null],
  ["SELECT k FROM tn WHERE ORA_DIV(k, 2) = 1 AND k = 1", null],
];
for (const [sql, want] of TEXTS) {
  const got = deferConversions(sql, SCHEMA);
  if (got === (want ?? sql) && deferConversions(got, SCHEMA) === got) { ok++; continue; }
  ko++;
  console.log(`✗ ${sql}\n  obtenu : ${got}`);
}
console.log(`${ok}/${CASES.length + TEXTS.length} OK - conditions évaluées et affichées comme Oracle`);
process.exit(ko ? 1 : 0);
