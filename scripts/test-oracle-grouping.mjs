// test-oracle-grouping.mjs - GROUP BY ROLLUP, CUBE et GROUPING SETS, GROUPING et GROUPING_ID
// (oracle-grouping.js), par le chemin des pages (runOracle). Résultat ou début du message
// d'erreur, relevés sous Oracle 23ai sur les tables ci-dessous ; de bout en bout sous Oracle :
// sonde « ROLLUP, CUBE et GROUPING SETS ».
//   node scripts/test-oracle-grouping.mjs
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
const G = "ORA-00979";

// [requête, attendu : lignes (ordre comparé si ordered), ou début du message d'erreur, ordered]
const CASES = [
  ["SELECT g, SUM(v) FROM fa GROUP BY ROLLUP(g) ORDER BY g", [["a", 30], ["b", 5], [null, 35]], true],
  ["SELECT g, k, SUM(v) s FROM fa GROUP BY ROLLUP(g, k) ORDER BY g, k",
    [["a", 1, 10], ["a", 2, 20], ["a", null, 30], ["b", 3, 5], ["b", null, 5], [null, null, 35]], true],
  ["SELECT g, SUM(v) FROM fa GROUP BY ROLLUP(g) HAVING SUM(v) > 6 ORDER BY g", [["a", 30], [null, 35]], true],
  ["SELECT g, GROUPING(g), SUM(v) FROM fa GROUP BY ROLLUP(g) ORDER BY g", [["a", 0, 30], ["b", 0, 5], [null, 1, 35]], true],
  ["SELECT g, k, COUNT(*) FROM fa GROUP BY g, ROLLUP(k) ORDER BY g, k",
    [["a", 1, 1], ["a", 2, 1], ["a", null, 2], ["b", 3, 1], ["b", null, 1]], true],
  ["SELECT g, v, SUM(v) FROM fa GROUP BY ROLLUP(g)", G],
  ["SELECT COUNT(*) FROM (SELECT g, SUM(v) FROM fa GROUP BY ROLLUP(g))", col(3)],
  ["SELECT NVL(g, 'TOTAL') g, SUM(v) FROM fa GROUP BY ROLLUP(g) ORDER BY 1", [["TOTAL", 35], ["a", 30], ["b", 5]], true],
  ["SELECT UPPER(g), SUM(v) FROM fa GROUP BY ROLLUP(UPPER(g)) ORDER BY 1", [["A", 30], ["B", 5], [null, 35]], true],
  ["SELECT g, k, SUM(v) FROM fa GROUP BY ROLLUP((g, k)) ORDER BY g, k", [["a", 1, 10], ["a", 2, 20], ["b", 3, 5], [null, null, 35]], true],
  ["SELECT SUM(v) FROM fa GROUP BY GROUPING SETS (())", col(35)],
  ["SELECT g, SUM(v) FROM fa WHERE 1 = 0 GROUP BY ROLLUP(g)", []],
  ["SELECT g, SUM(v) FROM fa GROUP BY CUBE(g) ORDER BY g", [["a", 30], ["b", 5], [null, 35]], true],
  ["SELECT g, COUNT(DISTINCT v), AVG(v) FROM fa GROUP BY ROLLUP(g) ORDER BY g", [["a", 2, 15], ["b", 1, 5], [null, 3, 35 / 3]], true],
  ["SELECT g, GROUPING_ID(g), SUM(v) FROM fa GROUP BY ROLLUP(g) ORDER BY g", [["a", 0, 30], ["b", 0, 5], [null, 1, 35]], true],
  ["SELECT g, k, SUM(v) FROM fa GROUP BY CUBE(g, k) ORDER BY g, k",
    [["a", 1, 10], ["a", 2, 20], ["a", null, 30], ["b", 3, 5], ["b", null, 5], [null, 1, 10], [null, 2, 20], [null, 3, 5], [null, null, 35]], true],
  ["SELECT g, SUM(v) FROM fa GROUP BY GROUPING SETS ((g), ()) ORDER BY g", [["a", 30], ["b", 5], [null, 35]], true],
  ["SELECT NVL(g, 'T') g, SUM(v) FROM fa GROUP BY ROLLUP(g) ORDER BY g", [["T", 35], ["a", 30], ["b", 5]], true],
  ["SELECT g, SUM(v) FROM fa GROUP BY ROLLUP(fa.g) ORDER BY g", [["a", 30], ["b", 5], [null, 35]], true],
  ["SELECT fa.g, fb.g, COUNT(*) FROM fa JOIN fb ON fa.k = fb.k GROUP BY ROLLUP(fa.g, fb.g) ORDER BY 1, 2",
    [["a", "x", 1], ["a", "y", 1], ["a", null, 2], [null, null, 2]], true],
  ["SELECT g, SUM(v) FROM fa GROUP BY ROLLUP(g) ORDER BY SUM(v)", [["b", 5], ["a", 30], [null, 35]], true],
  ["SELECT g, SUM(v) FROM fa GROUP BY ROLLUP(g) HAVING GROUPING(g) = 1", [[null, 35]]],
  ["SELECT g, k, GROUPING_ID(g, k) FROM fa GROUP BY CUBE(g, k) ORDER BY 3, 1, 2",
    [["a", 1, 0], ["a", 2, 0], ["b", 3, 0], ["a", null, 1], ["b", null, 1], [null, 1, 2], [null, 2, 2], [null, 3, 2], [null, null, 3]], true],
  ["SELECT g, k, SUM(v) FROM fa GROUP BY GROUPING SETS ((g, k), (g), (k)) ORDER BY g, k",
    [["a", 1, 10], ["a", 2, 20], ["a", null, 30], ["b", 3, 5], ["b", null, 5], [null, 1, 10], [null, 2, 20], [null, 3, 5]], true],
  ["SELECT DISTINCT SUM(v) FROM fa GROUP BY ROLLUP(g) ORDER BY 1", col(5, 30, 35), true],
  ["SELECT SUM(v) FROM fa WHERE 1 = 0 GROUP BY GROUPING SETS (())", []],
  ["SELECT g, SUM(v) FROM fa GROUP BY GROUPING SETS (ROLLUP(g))", [["a", 30], ["b", 5], [null, 35]]],
  ["SELECT k + 1, SUM(v) FROM fa GROUP BY ROLLUP(k + 1) ORDER BY 1", [[2, 10], [3, 20], [4, 5], [null, 35]], true],
  ["SELECT * FROM (SELECT g, SUM(v) s FROM fa GROUP BY ROLLUP(g)) WHERE g IS NULL", [[null, 35]]],
  ["SELECT CASE WHEN GROUPING(g) = 1 THEN 'Total' ELSE g END lib, SUM(v) FROM fa GROUP BY ROLLUP(g) ORDER BY GROUPING(g), g",
    [["a", 30], ["b", 5], ["Total", 35]], true],
  ["SELECT g, SUM(v) FROM fa GROUP BY ROLLUP(g) ORDER BY g DESC", [[null, 35], ["b", 5], ["a", 30]], true],
  ["SELECT g, COUNT(*) FROM fa GROUP BY ROLLUP(g) UNION ALL SELECT 'z', 0 FROM dual ORDER BY 1", [["a", 2], ["b", 1], ["z", 0], [null, 3]], true],
  ["SELECT g, GROUPING(v) FROM fa GROUP BY ROLLUP(g)", G],
  ["SELECT g, SUM(v) FROM fa GROUP BY ROLLUP(g), ROLLUP(g) ORDER BY g",
    [["a", 30], ["a", 30], ["a", 30], ["b", 5], ["b", 5], ["b", 5], [null, 35]], true],
  ["SELECT COUNT(*) FROM (SELECT g, k, v FROM fa GROUP BY CUBE(g, k, v))", col(21)],
  ["SELECT g AS grp, SUM(v) FROM fa GROUP BY ROLLUP(g) ORDER BY grp", [["a", 30], ["b", 5], [null, 35]], true],
  ["select g, grouping(g) gg from fa group by rollup(g) order by g", [["a", 0], ["b", 0], [null, 1]], true],
  // Sous-requête corrélée : la colonne regroupée vaut NULL sur la ligne de total.
  ["SELECT g, (SELECT COUNT(*) FROM fa f2 WHERE f2.g = fa.g) c FROM fa GROUP BY ROLLUP(g) ORDER BY 1", [["a", 2], ["b", 1], [null, 0]], true],
  ["SELECT g, (SELECT COUNT(*) FROM fb WHERE fb.g = 'x' OR fa.g IS NULL) c FROM fa GROUP BY ROLLUP(g) ORDER BY 1", [["a", 1], ["b", 1], [null, 2]], true],
  // Élément vide : ORA-00936.
  ["SELECT g, SUM(v) FROM fa GROUP BY ROLLUP(g,)", "ORA-00936"],
  ["SELECT g, SUM(v) FROM fa GROUP BY ROLLUP(g),", "ORA-00936"],
  ["SELECT g, SUM(v) FROM fa GROUP BY GROUPING SETS ((g,), ())", "ORA-00936"],
  ["SELECT g, SUM(v) FROM fa GROUP BY ROLLUP(g, g) ORDER BY g", [["a", 30], ["a", 30], ["b", 5], ["b", 5], [null, 35]], true],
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
console.log(`${ok}/${CASES.length} OK - ROLLUP, CUBE et GROUPING SETS`);
process.exit(ko ? 1 : 0);
