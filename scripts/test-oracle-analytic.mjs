// test-oracle-analytic.mjs - FETCH … WITH TIES et fonctions analytiques (oracle-analytic.js,
// refus expliqués par error-explain.js), par le chemin des pages (runOracle) : résultat ou début
// du message d'erreur, relevés sous Oracle 23ai sur la table WT ci-dessous. La conformité de bout
// en bout est vérifiée sous Oracle par les sondes de oracle-session-probes.json (scénario
// « analytiques et WITH TIES »).
//   node scripts/test-oracle-analytic.mjs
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
const NOT_SIMULATED = "n'est pas simulé";
const col = (...values) => values.map((v) => [v]);
const byK = (values) => values.map((v, i) => [i + 1, v]);

// [requête, attendu : lignes (ordre comparé si ordered), ou début du message d'erreur, ordered]
const CASES = [
  // FETCH … WITH TIES
  ["SELECT k FROM wt ORDER BY v DESC FETCH FIRST 1 ROWS WITH TIES", col(4)],
  ["SELECT k FROM wt ORDER BY v FETCH FIRST 4 ROWS WITH TIES", col(7, 8, 5, 6)],
  ["SELECT k FROM wt ORDER BY v DESC NULLS LAST OFFSET 1 ROWS FETCH NEXT 1 ROWS WITH TIES", col(3)],
  ["SELECT k FROM wt ORDER BY v OFFSET 7 ROWS FETCH NEXT 3 ROWS WITH TIES", col(4)],
  ["SELECT g FROM wt GROUP BY g ORDER BY COUNT(*) DESC FETCH FIRST 1 ROWS WITH TIES", col("a", "b")],
  ["SELECT g, COUNT(*) AS n FROM wt GROUP BY g ORDER BY n FETCH FIRST 1 ROWS WITH TIES", [["c", 2]]],
  ["SELECT g, SUM(w) FROM wt GROUP BY g ORDER BY 2 DESC FETCH FIRST 1 ROWS WITH TIES", [["c", 8]]],
  ["SELECT DISTINCT v FROM wt ORDER BY v DESC NULLS LAST FETCH FIRST 1 ROWS WITH TIES", col(20)],
  ["SELECT COUNT(*) FROM (SELECT k FROM wt ORDER BY v FETCH FIRST 1 ROWS WITH TIES)", col(2)],
  ["SELECT k FROM wt WHERE k IN (SELECT k FROM wt ORDER BY w DESC NULLS LAST FETCH FIRST 1 ROWS WITH TIES)", col(7, 8)],
  ["SELECT k FROM wt ORDER BY g, v DESC FETCH FIRST 2 ROWS WITH TIES", col(2, 3)],
  ["SELECT k FROM wt ORDER BY v FETCH FIRST 0 ROWS WITH TIES", []],
  ["SELECT k FROM wt ORDER BY v FETCH FIRST 1+1 ROWS WITH TIES", col(7, 8)],
  ["SELECT * FROM wt ORDER BY w DESC NULLS LAST FETCH FIRST 1 ROWS WITH TIES", [[7, "c", 0, 4], [8, "c", 0, 4]]],
  ["SELECT k, w AS v FROM wt ORDER BY v DESC NULLS LAST FETCH FIRST 1 ROWS WITH TIES", [[7, 4], [8, 4]]],
  ["SELECT k FROM wt ORDER BY v FETCH FIRST 1.5 ROWS WITH TIES", col(7, 8)],
  ["SELECT k FROM wt ORDER BY v FETCH FIRST -1 ROWS WITH TIES", []],
  ["SELECT k FROM wt ORDER BY v FETCH FIRST NULL ROWS WITH TIES", []],
  ["SELECT k FROM wt ORDER BY SUM(v) OVER (PARTITION BY g) DESC NULLS LAST FETCH FIRST 1 ROWS WITH TIES", col(1, 2, 3)],
  ["WITH c AS (SELECT g, COUNT(*) AS n FROM wt GROUP BY g) SELECT DISTINCT n FROM c ORDER BY n DESC FETCH FIRST 1 ROWS WITH TIES", col(3)],
  ["SELECT x.k FROM wt x ORDER BY x.v FETCH FIRST 2 ROW WITH TIES", col(7, 8)],
  ["SELECT k FROM wt ORDER BY v DESC FETCH FIRST ROW WITH TIES", col(4)],
  ["SELECT COUNT(*) FROM (SELECT k FROM wt FETCH FIRST 2 ROWS WITH TIES)", col(2)],
  // Après une opération ensembliste, dans une sous-requête corrélée (valeurs d'Oracle 23ai).
  ["SELECT v FROM wt UNION ALL SELECT w FROM wt ORDER BY 1 DESC NULLS LAST FETCH FIRST 1 ROWS WITH TIES", [[20],[20]], true],
  ["SELECT k FROM wt o WHERE k IN (SELECT i.k FROM wt i WHERE i.g = o.g ORDER BY i.v FETCH FIRST 1 ROWS WITH TIES) ORDER BY k", [[1],[5],[6],[7],[8]], true],
  ["SELECT k, (SELECT x.k FROM wt x ORDER BY ABS(x.v - wt.v) FETCH FIRST 1 ROW WITH TIES) FROM wt WHERE k = 1", [[1,1]], true],
  ["SELECT g FROM wt UNION SELECT 'z' FROM dual ORDER BY g DESC FETCH FIRST 2 ROWS WITH TIES", [["z"],["c"]], true],
  ["SELECT k FROM wt o WHERE EXISTS (SELECT 1 FROM wt i WHERE i.g = o.g ORDER BY i.v DESC NULLS LAST OFFSET 1 ROW FETCH NEXT 1 ROW WITH TIES) ORDER BY k", [[1],[2],[3],[4],[5],[6],[7],[8]], true],
  ["SELECT k FROM wt ORDER BY v DESC NULLS LAST OFFSET 1 ROW FETCH FIRST 0 ROWS WITH TIES", col(3)],
  // Non simulés : * avec ORDER BY n, après une opération ensembliste une clé qui n'est ni une
  // position ni une colonne de la 1re branche, ORDER SIBLINGS BY.
  ["SELECT * FROM wt UNION ALL SELECT * FROM wt ORDER BY 1 FETCH FIRST 1 ROWS WITH TIES", NOT_SIMULATED],
  ["SELECT * FROM wt ORDER BY 3 FETCH FIRST 1 ROWS WITH TIES", NOT_SIMULATED],
  ["SELECT g, t.* FROM wt t ORDER BY 4 FETCH FIRST 1 ROW WITH TIES", NOT_SIMULATED],
  ["SELECT * FROM wt ORDER BY v DESC NULLS LAST, 1 FETCH FIRST 1 ROWS WITH TIES", NOT_SIMULATED],
  ["SELECT k, LEVEL FROM wt START WITH k = 1 CONNECT BY PRIOR k + 1 = k ORDER SIBLINGS BY k FETCH FIRST 2 ROWS WITH TIES", NOT_SIMULATED],
  // Tables et CTE nommées comme une fonction de fenêtrage (non réservées par Oracle)
  ["CREATE TABLE lead (a NUMBER, b NUMBER); INSERT INTO lead (a, b) VALUES (1, 2); SELECT * FROM lead", [[1, 2]]],
  ["CREATE VIEW lag (a) AS SELECT k FROM wt WHERE k < 3; SELECT a FROM lag", col(1, 2)],
  ["WITH rank (a) AS (SELECT k FROM wt WHERE k = 1) SELECT a FROM rank", col(1)],
  // RATIO_TO_REPORT
  ["SELECT k, RATIO_TO_REPORT(v) OVER (PARTITION BY g) r FROM wt", byK([0.2, 0.4, 0.4, null, 0.5, 0.5, null, null])],
  ["SELECT k, RATIO_TO_REPORT(w) OVER () r FROM wt", byK([0.0625, 0.125, 0.125, 0.1875, null, 0, 0.25, 0.25])],
  ["SELECT k, RATIO_TO_REPORT(w) OVER (PARTITION BY g) * 100 FROM wt", byK([20, 40, 40, 100, null, 0, 50, 50])],
  ["SELECT k, RATIO_TO_REPORT(v) OVER (ORDER BY k) FROM wt", "ORA-30487"],
  ["SELECT k, RATIO_TO_REPORT() OVER () FROM wt", "ORA-00909"],
  ["SELECT RATIO_TO_REPORT(v) FROM wt", "ORA-30484"],
  // Agrégats DISTINCT en fenêtre
  ["SELECT k, COUNT(DISTINCT v) OVER (PARTITION BY g) c FROM wt", byK([2, 2, 2, 1, 1, 1, 1, 1])],
  ["SELECT k, COUNT(DISTINCT g) OVER () c FROM wt", byK([3, 3, 3, 3, 3, 3, 3, 3])],
  ["SELECT k, COUNT(DISTINCT w) OVER (PARTITION BY g) FROM wt", byK([2, 2, 2, 2, 2, 2, 1, 1])],
  ["SELECT k, COUNT(DISTINCT v * 2) OVER () c, COUNT(UNIQUE v) OVER () u FROM wt",
    [1, 2, 3, 4, 5, 6, 7, 8].map((k) => [k, 4, 4])],
  ["SELECT k, MIN(DISTINCT v) OVER (PARTITION BY g), MAX(DISTINCT v) OVER () FROM wt",
    byK([10, 10, 10, 5, 5, 5, 0, 0]).map((r) => [...r, 20])],
  ["SELECT g, COUNT(DISTINCT v) OVER (PARTITION BY g) FROM wt GROUP BY g, v",
    [["a", 2], ["a", 2], ["b", 1], ["b", 1], ["c", 1]]],
  ["SELECT k, COUNT(DISTINCT v) OVER (PARTITION BY g ORDER BY k) c FROM wt", "ORA-30487"],
  ["SELECT COUNT(DISTINCT v) OVER (PARTITION BY g ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) FROM wt", "ORA-30485"],
  // SUM/AVG(DISTINCT) OVER et MEDIAN OVER : valeurs relevées sous Oracle 23ai.
  ["SELECT k, SUM(DISTINCT v) OVER (PARTITION BY g) FROM wt ORDER BY k", [[1,30],[2,30],[3,30],[4,5],[5,5],[6,5],[7,0],[8,0]], true],
  ["SELECT k, AVG(DISTINCT v) OVER (PARTITION BY g), SUM(UNIQUE w) OVER () FROM wt ORDER BY k", [[1,15,10],[2,15,10],[3,15,10],[4,5,10],[5,5,10],[6,5,10],[7,0,10],[8,0,10]], true],
  ["SELECT k, MEDIAN(v) OVER (PARTITION BY g), MEDIAN(w) OVER () FROM wt ORDER BY k", [[1,20,2],[2,20,2],[3,20,2],[4,5,2],[5,5,2],[6,5,2],[7,0,2],[8,0,2]], true],
  ["SELECT g, SUM(DISTINCT SUM(v)) OVER () FROM wt GROUP BY g ORDER BY g", [["a",60],["b",60],["c",60]], true],
  ["SELECT k, SUM(DISTINCT v) OVER (PARTITION BY g ORDER BY k) FROM wt", "ORA-30487"],
  ["SELECT k, MEDIAN(v) OVER (ORDER BY k) FROM wt", "ORA-30487"],
  ["SELECT k, MEDIAN(DISTINCT v) OVER () FROM wt", "ORA-30482"],
  ["SELECT k, MEDIAN(g) OVER () FROM wt", "ORA-30495"],
  ["SELECT k, AVG(DISTINCT v) OVER (PARTITION BY w) FROM wt WHERE g = 'b' ORDER BY k", [[4,null],[5,5],[6,5]], true],
  // Fonction analytique hors du SELECT et de l'ORDER BY
  ["SELECT k FROM wt WHERE MIN(v) OVER () < 10", "ORA-00934"],
  ["SELECT k FROM wt WHERE COUNT(*) OVER () > 1", "ORA-00934"],
  ["SELECT k FROM wt WHERE RANK() OVER (ORDER BY v) = 1", "ORA-30483"],
  ["SELECT k FROM wt WHERE LAG(v) OVER (ORDER BY k) > 1", "ORA-30483"],
  ["SELECT k FROM wt WHERE RATIO_TO_REPORT(v) OVER () > 0.1", "ORA-30483"],
  ["SELECT k FROM wt WHERE MIN(v) OVER () < 10 AND RANK() OVER (ORDER BY v) = 1", "ORA-00934"],
  ["SELECT k\nFROM wt\nWHERE k > 1 AND SUM(v) OVER (PARTITION BY g) > 0", "ORA-00934"],
  ["SELECT g FROM wt GROUP BY g HAVING MIN(v) OVER () < 10", "ORA-30483"],
  ["SELECT g FROM wt GROUP BY g HAVING COUNT(*) OVER () > 1", "ORA-30483"],
  ["SELECT COUNT(*) FROM wt GROUP BY RANK() OVER (ORDER BY k)", "ORA-30483"],
  ["SELECT COUNT(*) FROM wt GROUP BY SUM(v) OVER ()", "ORA-00934"],
  ["SELECT a.k FROM wt a JOIN wt b ON a.k = ROW_NUMBER() OVER (ORDER BY b.k)", "ORA-30483"],
  ["SELECT a.k FROM wt a JOIN wt b ON a.k = SUM(b.k) OVER ()", "ORA-00934"],
  ["SELECT SUM(RANK() OVER (ORDER BY k)) OVER () FROM wt", "ORA-30483"],
  ["SELECT SUM(RANK() OVER (ORDER BY k)) FROM wt", "ORA-30483"],
  ["SELECT g, MAX(ROW_NUMBER() OVER (ORDER BY k)) FROM wt GROUP BY g", "ORA-30483"],
  ["SELECT k FROM wt WHERE MAX(LEVEL) OVER () > 1 START WITH k = 1 CONNECT BY k = PRIOR k + 1", "ORA-00934"],
  ["SELECT k FROM wt START WITH RANK() OVER (ORDER BY k) = 1 CONNECT BY k = PRIOR k + 1", "ORA-30483"],
  ["UPDATE wt SET v = SUM(v) OVER ()", "ORA-00934"],
  // Restent acceptées
  ["SELECT k FROM wt WHERE k IN (SELECT MAX(k) OVER () FROM wt)", col(8)],
  ["SELECT k FROM wt ORDER BY RANK() OVER (ORDER BY v), k", col(7, 8, 5, 6, 1, 2, 3, 4), true],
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
  const pass = typeof want === "string" ? (got.error ?? "").includes(want) && (want === NOT_SIMULATED || got.error.startsWith(want))
    : !got.error && sameRows(got.rows, want, ordered);
  if (pass) { ok++; continue; }
  ko++;
  console.log(`✗ ${sql.replace(/\s+/g, " ")}\n  obtenu : ${got.error ?? JSON.stringify(got.rows)}\n  attendu : ${JSON.stringify(want)}`);
}

// Traduction idempotente (formes simulées : une forme non simulée finit en refus).
for (const [sql] of CASES.filter(([, want]) => want !== NOT_SIMULATED)) {
  const once = translateOracle(sql);
  if (translateOracle(once) !== once) { ko++; console.log(`✗ traduction non idempotente : ${sql}`); }
}
console.log(`${ok}/${CASES.length} OK - WITH TIES et fonctions analytiques`);
process.exit(ko ? 1 : 0);
