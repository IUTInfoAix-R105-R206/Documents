// test-oracle-recursive.mjs - WITH récursif (oracle-recursive.js) par le chemin des pages
// (runOracle) : forme exigée par Oracle (liste de colonnes, UNION ALL de deux branches, une
// seule référence directe dans la branche récursive, ni DISTINCT ni agrégat), WITH RECURSIVE
// refusé, branche récursive écrite avant l'initialisation. Résultat ou début du message
// d'erreur, relevés sous Oracle 23ai sur la table WT ci-dessous ; de bout en bout sous Oracle :
// sonde « WITH récursif ».
//   node scripts/test-oracle-recursive.mjs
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
  (5, 'b', 5, NULL), (6, 'b', 5, 0), (7, 'c', 0, 4), (8, 'c', 0, 4)`;
const col = (...values) => values.map((v) => [v]);

// [requête, attendu : lignes (ordre comparé si ordered), ou début du message d'erreur, ordered]
const R = (body) => `WITH r (n) AS (${body}) SELECT n FROM r`;
const CASES = [
  // Formes admises
  [R("SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3"), col(1, 2, 3)],
  [R("(SELECT 1 FROM dual) UNION ALL (SELECT n + 1 FROM r WHERE n < 3)"), col(1, 2, 3)],
  [R("SELECT n + 1 FROM r WHERE n < 3 UNION ALL SELECT 1 FROM dual"), col(1, 2, 3)],
  [R("SELECT 1 FROM dual UNION ALL SELECT r.n + 1 FROM r LEFT JOIN wt ON wt.k = r.n WHERE r.n < 3"), col(1, 2, 3)],
  // Admis par Oracle, non simulé (SQLite refuse une fonction analytique dans la récursion).
  [R("SELECT 1 FROM dual UNION ALL SELECT n + COUNT(*) OVER () FROM r WHERE n < 3"), "Une fonction analytique (… OVER (…)) dans l'étape récursive"],
  ["WITH r (n) AS (SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT (SELECT COUNT(*) FROM r) c FROM dual", col(3)],
  ["WITH r (n) AS (SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3), s AS (SELECT n FROM r) SELECT n FROM s", col(1, 2, 3)],
  ["WITH a (x) AS (SELECT 1 FROM dual) SELECT x FROM a", col(1)],
  // Relecture : WITH interne (de même nom, ou en tête du corps), nom RECURSIVE, corps entre
  // parenthèses, ORDER BY final avec la branche récursive en tête.
  ["WITH a (n) AS (SELECT n FROM (WITH a (n) AS (SELECT 1 FROM dual) SELECT n FROM a)) SELECT n FROM a", col(1)],
  ["WITH a (x) AS (WITH b AS (SELECT 1 p, 2 q FROM dual) SELECT p FROM b) SELECT x FROM a", col(1)],
  ["WITH a AS (SELECT 1 x FROM dual), recursive AS (SELECT x FROM a) SELECT x FROM recursive", col(1)],
  [R("(SELECT 1 FROM dual UNION ALL SELECT n+1 FROM r WHERE n<3)"), col(1, 2, 3)],
  [R("SELECT n+1 FROM r WHERE n<3 UNION ALL SELECT 1 FROM dual ORDER BY 1"), col(1, 2, 3)],
  [R("SELECT 1 FROM dual UNION ALL SELECT n+1 FROM r WHERE n<3 ORDER BY 1"), col(1, 2, 3)],
  [R("WITH b AS (SELECT 1 p, 2 q FROM dual) SELECT p FROM b UNION ALL SELECT n+1 FROM r WHERE n<3"),
    "ORA-32034: unsupported use of WITH clause"],
  // WITH RECURSIVE (PostgreSQL, SQLite) : ORA-02000
  ["WITH RECURSIVE r (n) AS (SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r", "ORA-02000: missing AS keyword"],
  ["WITH RECURSIVE r AS (SELECT 1 n FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r", "ORA-02000: missing AS keyword"],
  ["with recursive r(n) as (select 1 from dual union all select n+1 from r where n<3) select n from r", "ORA-02000: missing AS keyword"],
  ["WITH a AS (SELECT 1 x FROM dual), RECURSIVE r (n) AS (SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r", "ORA-02000: missing AS keyword"],
  // Sans liste de colonnes : ORA-32039, avant toute autre erreur
  ["WITH r AS (SELECT 1 n FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r",
    "ORA-32039: missing column alias list in recursive WITH clause element R"],
  ["WITH r AS (SELECT 1 n FROM dual UNION SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r", "ORA-32039: missing column alias list in recursive WITH clause element R"],
  ["WITH r AS (SELECT k FROM wt WHERE k = 1 UNION ALL SELECT w.k FROM wt w JOIN r ON w.k = r.k + 1) SELECT niv FROM r", "ORA-32039: missing column alias list in recursive WITH clause element R"],
  ["WITH a AS (SELECT 1 x FROM dual), r AS (SELECT x n FROM a UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r", "ORA-32039: missing column alias list in recursive WITH clause element R"],
  ["WITH r AS (SELECT n FROM r) SELECT n FROM r", "ORA-32039: missing column alias list in recursive WITH clause element R"],
  ["WITH r AS (SELECT 1 n FROM dual UNION ALL SELECT 2 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r", "ORA-32039: missing column alias list in recursive WITH clause element R"],
  ["WITH wt AS (SELECT k FROM wt WHERE k < 3) SELECT k FROM wt", "ORA-32039: missing column alias list in recursive WITH clause element WT"],
  ['WITH "r" AS (SELECT 1 n FROM dual UNION ALL SELECT n + 1 FROM "r" WHERE n < 3) SELECT n FROM "r"', "ORA-32039: missing column alias list in recursive WITH clause element r"],
  // UNION ALL de deux branches : ORA-32040, ORA-32041
  [R("SELECT 1 FROM dual UNION SELECT n + 1 FROM r WHERE n < 3"), "ORA-32040: missing UNION ALL in recursive WITH clause element R"],
  [R("SELECT 1 FROM dual INTERSECT SELECT n + 1 FROM r WHERE n < 3"), "ORA-32040: missing UNION ALL in recursive WITH clause element R"],
  [R("SELECT 1 FROM dual MINUS SELECT n + 1 FROM r WHERE n < 3"), "ORA-32040: missing UNION ALL in recursive WITH clause element R"],
  [R("SELECT n FROM r"), "ORA-32040: missing UNION ALL in recursive WITH clause element R"],
  [R("SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3 UNION SELECT 9 FROM dual"), "ORA-32040: missing UNION ALL in recursive WITH clause element R"],
  ["WITH r (n, m) AS (SELECT 1 FROM dual UNION SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r", "ORA-32040: missing UNION ALL in recursive WITH clause element R"],
  [R("SELECT 1 FROM dual UNION ALL SELECT 2 FROM dual UNION ALL SELECT n + 2 FROM r WHERE n < 5"),
    "ORA-32041: UNION ALL operation in recursive WITH clause element R must have only two branches."],
  [R("SELECT 1 FROM dual UNION SELECT 2 FROM dual UNION ALL SELECT n + 2 FROM r WHERE n < 5"),
    "ORA-32041: UNION ALL operation in recursive WITH clause element R must have only two branches."],
  // Références : ORA-32042, ORA-32043, ORA-32490
  [R("SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3 AND n IN (SELECT n FROM r)"),
    "ORA-32042: recursive WITH clause element R must reference itself directly in one of the UNION ALL branches"],
  [R("SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM wt, r WHERE n < 3 AND wt.k = r.n AND NOT EXISTS (SELECT 1 FROM r r2 WHERE r2.n = 9)"),
    "ORA-32042: recursive WITH clause element R must reference itself directly in one of the UNION ALL branches"],
  [R("SELECT 1 FROM dual WHERE 1 IN (SELECT n FROM r) UNION ALL SELECT n + 1 FROM r WHERE n < 3"),
    "ORA-32042: recursive WITH clause element R must reference itself directly in one of the UNION ALL branches"],
  [R("SELECT n FROM r UNION ALL SELECT n + 1 FROM r"), "ORA-32043: missing initialization branch in recursive WITH clause element R"],
  [R("SELECT 1 FROM dual UNION ALL SELECT a.n + 1 FROM r a JOIN r b ON a.n = b.n WHERE a.n < 3"),
    "ORA-32490: recursive query name referenced more than once in recursive branch of recursive WITH clause element R"],
  [R("SELECT 1 FROM dual UNION ALL SELECT DISTINCT a.n + 1 FROM r a, r b WHERE a.n < 3"),
    "ORA-32490: recursive query name referenced more than once in recursive branch of recursive WITH clause element R"],
  // Nombre de colonnes : ORA-32038
  ["WITH r (n, m) AS (SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r",
    "ORA-32038: number of WITH clause column names does not match number of elements in select list"],
  ["WITH r (n, m) AS (SELECT 1 FROM dual UNION ALL SELECT DISTINCT n + 1 FROM r WHERE n < 3) SELECT n FROM r",
    "ORA-32038: number of WITH clause column names does not match number of elements in select list"],
  ["WITH a (x, y) AS (SELECT 1 FROM dual) SELECT x FROM a",
    "ORA-32038: number of WITH clause column names does not match number of elements in select list"],
  // Branche récursive : ni DISTINCT, ni GROUP BY, ni HAVING, ni agrégat (ORA-32486)
  [R("SELECT 1 FROM dual UNION ALL SELECT DISTINCT n + 1 FROM r WHERE n < 3"), "ORA-32486: unsupported operation in recursive branch of recursive WITH clause"],
  [R("SELECT 1 FROM dual UNION ALL SELECT MAX(n) + 1 FROM r WHERE n < 3"), "ORA-32486: unsupported operation in recursive branch of recursive WITH clause"],
  [R("SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3 GROUP BY n"), "ORA-32486: unsupported operation in recursive branch of recursive WITH clause"],
  [R("SELECT 1 FROM dual UNION ALL SELECT n + 1 FROM r WHERE n < 3 HAVING n > 0"), "ORA-32486: unsupported operation in recursive branch of recursive WITH clause"],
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
console.log(`${ok}/${CASES.length} OK - WITH récursif`);
process.exit(ko ? 1 : 0);
