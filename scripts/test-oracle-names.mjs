// test-oracle-names.mjs - noms de colonnes d'une table dérivée ou d'un WITH (colonne en double :
// ORA-00904, ORA-00918), ORDER BY d'une opération ensembliste (noms de la 1re requête seulement :
// ORA-00904, ORA-01785) et liste comparée à une sous-requête de plusieurs lignes (ORA-01427),
// par le chemin des pages (runOracle). Résultat ou début du message d'erreur, relevés sous
// Oracle 23ai sur les tables ci-dessous ; de bout en bout sous Oracle : sonde « Noms de colonnes ».
//   node scripts/test-oracle-names.mjs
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

const SETUP = `CREATE TABLE fa (k NUMBER PRIMARY KEY, g VARCHAR2(5), v NUMBER);
INSERT INTO fa VALUES (1, 'a', 10);
INSERT INTO fa VALUES (2, 'a', 20);
INSERT INTO fa VALUES (3, 'b', 5);
CREATE TABLE fb (k NUMBER, w NUMBER, g VARCHAR2(5));
INSERT INTO fb VALUES (1, 7, 'x');
INSERT INTO fb VALUES (2, 8, 'y')`;
const col = (...values) => values.map((v) => [v]);
const N = (name) => `ORA-00904: ${name}: invalid identifier`;
const A = (name) => `ORA-00918: ${name}: column ambiguously specified`;
const O = "ORA-01785: ORDER BY item must be the number of a SELECT-list expression";
const S = "ORA-01427: single-row subquery returns more than one row";

// [requête, attendu : lignes (ordre comparé si ordered), ou début du message d'erreur, ordered]
const CASES = [
  // Table dérivée ou WITH dont deux colonnes portent le même nom : utilisable tant que ce nom
  // n'est pas cité ; cité, ORA-00904 si les colonnes viennent de *, ORA-00918 si elles sont écrites.
  ["SELECT T.k FROM (SELECT * FROM fa JOIN fb ON fa.k = fb.k) T", N('"T"."K"')],
  ["SELECT T.v FROM (SELECT * FROM fa JOIN fb ON fa.k = fb.k) T", col(10, 20)],
  ["SELECT * FROM (SELECT * FROM fa JOIN fb ON fa.k = fb.k) T", [[1, "a", 10, 1, 7, "x"], [2, "a", 20, 2, 8, "y"]]],
  ["SELECT k FROM (SELECT * FROM fa JOIN fb ON fa.k = fb.k)", N('"K"')],
  ["SELECT T.v FROM (SELECT * FROM fa JOIN fb ON fa.k = fb.k) T WHERE T.k = 1", N('"T"."K"')],
  ["SELECT T.v FROM (SELECT * FROM fa JOIN fb ON fa.k = fb.k) T ORDER BY T.g", N('"T"."G"')],
  ["SELECT COUNT(*) FROM (SELECT * FROM fa JOIN fb ON fa.k = fb.k) T GROUP BY T.g", N('"T"."G"')],
  ["SELECT T.\"K\" FROM (SELECT * FROM fa JOIN fb ON fa.k = fb.k) T", N('"T"."K"')],
  ["WITH T AS (SELECT * FROM fa JOIN fb ON fa.k = fb.k) SELECT T.v FROM T", col(10, 20)],
  ["WITH T AS (SELECT * FROM fa JOIN fb ON fa.k = fb.k) SELECT T.k FROM T", N('"T"."K"')],
  ["SELECT COUNT(*) FROM (SELECT * FROM fa JOIN fb ON fa.k = fb.k) T", col(2)],
  ["SELECT T.v FROM (SELECT * FROM fa JOIN fb ON fa.k = fb.k) T JOIN fa ON fa.k = T.v", []],
  ["SELECT T.k FROM (SELECT * FROM fa JOIN fb USING (k)) T", col(1, 2)],
  ["SELECT T.g FROM (SELECT * FROM fa JOIN fb USING (k)) T", N('"T"."G"')],
  ["SELECT T.k FROM (SELECT fa.k, fb.k FROM fa JOIN fb ON fa.k = fb.k) T", A("K")],
  ["SELECT T.k FROM (SELECT fa.k, fb.k k2 FROM fa JOIN fb ON fa.k = fb.k) T", col(1, 2)],
  ["SELECT T.k FROM (SELECT fa.*, fb.* FROM fa JOIN fb ON fa.k = fb.k) T", A("K")],
  ["SELECT T.x FROM (SELECT k x, v x FROM fa) T", A("X")],
  ["SELECT T.v FROM (SELECT fa.k, fb.k FROM fa JOIN fb ON fa.k = fb.k) T", N('"T"."V"')],
  ["SELECT v FROM fa WHERE k IN (SELECT T.k FROM (SELECT * FROM fa JOIN fb ON fa.k = fb.k) T)", N('"T"."K"')],
  // ORDER BY d'une opération ensembliste : noms (ou alias) de la première requête, ou numéros.
  ["SELECT k FROM fa UNION SELECT w FROM fb ORDER BY w", N('"W"')],
  ["SELECT k FROM fa UNION SELECT w FROM fb ORDER BY k", col(1, 2, 3, 7, 8), true],
  ["SELECT k a FROM fa UNION SELECT w b FROM fb ORDER BY b", N('"B"')],
  ["SELECT k FROM fa UNION SELECT k FROM fb ORDER BY k", col(1, 2, 3), true],
  ["SELECT k FROM fa MINUS SELECT w FROM fb ORDER BY w", N('"W"')],
  ["SELECT fa.k FROM fa UNION SELECT fb.w FROM fb ORDER BY fa.k", N('"FA"."K"')],
  ["SELECT k FROM fa UNION SELECT w FROM fb ORDER BY v", N('"V"')],
  ["SELECT k FROM fa UNION SELECT w FROM fb ORDER BY 1", col(1, 2, 3, 7, 8), true],
  ["SELECT g FROM fa UNION ALL SELECT g FROM fb ORDER BY g", col("a", "a", "b", "x", "y"), true],
  ["SELECT k FROM fa UNION SELECT w FROM fb ORDER BY w DESC", N('"W"')],
  ["SELECT k, g FROM fa UNION SELECT w, g FROM fb ORDER BY g, w", N('"W"')],
  ["SELECT k FROM fa UNION SELECT w FROM fb ORDER BY k + 1", O],
  ["SELECT * FROM fa UNION SELECT k, g, w FROM fb ORDER BY v", [[3, "b", 5], [1, "x", 7], [2, "y", 8], [1, "a", 10], [2, "a", 20]], true],
  ["SELECT * FROM fa UNION SELECT k, g, w FROM fb ORDER BY w", N('"W"')],
  ["SELECT * FROM (SELECT k FROM fa UNION SELECT w FROM fb ORDER BY w FETCH FIRST 2 ROWS ONLY)", N('"W"')],
  ["SELECT k FROM fa UNION SELECT w FROM fb UNION SELECT v FROM fa ORDER BY v", N('"V"')],
  ["SELECT k a FROM fa UNION SELECT w FROM fb ORDER BY a", col(1, 2, 3, 7, 8), true],
  ["SELECT k a FROM fa UNION SELECT w FROM fb ORDER BY k", N('"K"')],
  ["SELECT k + 1 FROM fa UNION SELECT w FROM fb ORDER BY w", N('"W"')],
  ["SELECT k FROM fa UNION SELECT w FROM fb ORDER BY \"K\"", col(1, 2, 3, 7, 8), true],
  ["SELECT k FROM fa UNION SELECT w FROM fb ORDER BY w NULLS FIRST", N('"W"')],
  ["SELECT k FROM fa UNION SELECT w FROM fb ORDER BY NULL", O],
  ["SELECT k FROM fa UNION SELECT w FROM fb ORDER BY SYSDATE", O],
  ["SELECT k FROM fa UNION SELECT w FROM fb ORDER BY (k)", col(1, 2, 3, 7, 8), true],
  // Chaque WITH a sa portée : T désigne celui du bloc le plus proche.
  ["WITH T AS (SELECT k FROM fa) SELECT T.k FROM T WHERE T.k IN (WITH T AS (SELECT * FROM fa JOIN fb ON fa.k = fb.k) SELECT T.v FROM T)", []],
  // Liste comparée à une sous-requête : une ligne au plus, sinon ORA-01427 (lignes lues).
  ["SELECT k FROM fa WHERE (k, v) = (SELECT k, w FROM fb)", S],
  ["SELECT k FROM fa WHERE (k, v) <> (SELECT k, w FROM fb)", S],
  ["SELECT k FROM fa WHERE (k, g) = (SELECT k, g FROM fb WHERE fb.k >= fa.k)", S],
  ["SELECT k FROM fa WHERE (k, v) = (SELECT k, w FROM fb WHERE k = 1)", []],
  ["SELECT k FROM fa WHERE (k, v) = (SELECT k, w FROM fb WHERE k = 9)", []],
  ["SELECT k FROM fa WHERE 1 = 0 AND (k, v) = (SELECT k, w FROM fb)", []],
  ["SELECT k FROM fa WHERE (k, v) = (SELECT k, v FROM fa WHERE k = 1)", col(1)],
  ["DELETE FROM fa WHERE (k, g) = (SELECT k, g FROM fb WHERE k = 9)", []],
  ["UPDATE fa SET v = 0 WHERE (k, g) = (SELECT k, g FROM fb)", S],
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

// Traduction idempotente.
for (const [sql] of CASES) {
  const once = translateOracle(sql);
  if (translateOracle(once) !== once) { ko++; console.log(`✗ traduction non idempotente : ${sql}`); }
}
console.log(`${ok}/${CASES.length} OK - noms de colonnes`);
process.exit(ko ? 1 : 0);
