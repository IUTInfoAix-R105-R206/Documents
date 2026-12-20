// test-oracle-syntax.mjs - fautes de syntaxe et de regroupement : code d'erreur d'Oracle 23ai
// (relevé sous Oracle, sondes F13 et F17 de l'audit R2.06), et résultat de GROUP BY 1 et d'un
// HAVING sans GROUP BY. Attendu : code ORA, ou « ok » (requête acceptée).
// De bout en bout sous Oracle : sonde « Syntaxe et regroupement ».
//   node scripts/test-oracle-syntax.mjs
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { translateOracle } from "../templates/web-td/js/oracle-translate.js";
import { checkOracle } from "../templates/web-td/js/oracle-checks.js";
import { setupOracle } from "../templates/web-td/js/oracle-install.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const initSqlJs = createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"));
const SQL = await initSqlJs({ locateFile: (f) => join(VENDOR, f) });

export const SETUP = `CREATE TABLE ft (k NUMBER PRIMARY KEY, g VARCHAR2(5), v NUMBER);
INSERT INTO ft VALUES (1, 'a', 10);
INSERT INTO ft VALUES (2, 'b', 20);
INSERT INTO ft VALUES (3, 'b', 30);
CREATE TABLE fu (k NUMBER, w NUMBER);
INSERT INTO fu VALUES (1, 5)`;

// [nom, requête, code d'Oracle ou « ok »]
const CASES = [
  // SELECT DISTINCT … ORDER BY : ORA-01791 (sonde « À reprendre »).
  ["do1", "SELECT DISTINCT g FROM ft ORDER BY v", "ORA-01791"],
  ["do2", "SELECT DISTINCT UPPER(g) FROM ft ORDER BY g", "ORA-01791"],
  ["do3", "SELECT DISTINCT g FROM ft ORDER BY k DESC", "ORA-01791"],
  // Colonne qui n'existe pas : ORA-00904 avant ORA-01791 (corpus R2.06 TD3 q4).
  ["do3b", "SELECT DISTINCT g FROM ft ORDER BY nom", "ORA-00904"],
  ["do3c", "SELECT DISTINCT g FROM ft ORDER BY ft.nom", "ORA-00904"],
  // START et CONNECT comme alias : Oracle y lit les clauses START WITH et CONNECT BY.
  ["al1", "SELECT g start FROM ft", "ORA-00970"],
  ["al2", "SELECT g AS start FROM ft", "ORA-00970"],
  ["al3", "SELECT g connect FROM ft", "ORA-00924"],
  ["al4", "SELECT g AS connect FROM ft", "ORA-00924"],
  ["al5", "SELECT g FROM ft start", "ORA-00970"],
  ["al6", "SELECT g FROM ft x WHERE x.k IN (SELECT k FROM ft connect)", "ORA-00924"],
  ["al7", "SELECT g \"START\" FROM ft", "ok"],
  ["do4", "SELECT DISTINCT g, v FROM ft ORDER BY v + 1", "ok"],
  ["do5", "SELECT DISTINCT g AS x FROM ft ORDER BY g", "ok"],
  ["do6", "SELECT DISTINCT f.g FROM ft f ORDER BY g", "ok"],
  ["do7", "SELECT DISTINCT UPPER(g) FROM ft ORDER BY UPPER(g)", "ok"],
  ["do8", "SELECT DISTINCT * FROM ft ORDER BY v", "ok"],
  ["do9", "SELECT DISTINCT g, COUNT(*) FROM ft GROUP BY g ORDER BY COUNT(*)", "ok"],
  ["do10", "SELECT DISTINCT g FROM ft ORDER BY 1", "ok"],
  ["do11", "SELECT DISTINCT g FROM ft UNION SELECT g FROM ft ORDER BY g", "ok"],
  ["do12", "SELECT DISTINCT v+1 FROM ft ORDER BY v + 1", "ok"],
  ["do13", "SELECT DISTINCT g||'x' FROM ft ORDER BY g||'x'", "ok"],
  ["do14", "SELECT DISTINCT CASE WHEN v > 10 THEN 'a' ELSE 'b' END FROM ft ORDER BY CASE WHEN v > 10 THEN 'a' ELSE 'b' END", "ok"],
  // Texte constant comparé à un nombre, sous-requête à gauche d'une liste, branches entre parenthèses.
  ["ct1", "SELECT k FROM ft WHERE k = 'a' || 'b'", "ORA-01722"],
  ["ct2", "SELECT k FROM ft WHERE k IN ('a' || 'b', 2)", "ORA-01722"],
  ["ct3", "SELECT k FROM ft WHERE k = '1' || '2'", "ok"],
  ["ct4", "SELECT k FROM ft WHERE (SELECT k, v FROM ft WHERE k = 1) = (k, v)", "ORA-00936"],
  ["ct5", "SELECT k FROM ft WHERE (k, v) = (SELECT k, v FROM ft WHERE k = 1)", "ok"],
  ["ct6", "(SELECT k FROM ft) UNION (SELECT g FROM ft)", "ORA-01790"],
  ["ct7", "SELECT k FROM ft UNION ALL (SELECT g FROM ft)", "ORA-01790"],
  ["ct8", "(SELECT k FROM ft) UNION (SELECT v FROM ft)", "ok"],
  ["ct9", "SELECT g FROM ft WHERE k IN (SELECT k FROM ft) UNION SELECT g FROM ft", "ok"],
  ["ct10", "SELECT g FROM ft WHERE k = (SELECT MAX(k) FROM ft) UNION ALL (SELECT g FROM ft)", "ok"],
  ["ct11", "SELECT g FROM ft WHERE EXISTS (SELECT 1 FROM ft) MINUS SELECT g FROM ft", "ok"],
  ["ct12", "SELECT * FROM ((SELECT k FROM ft) UNION (SELECT g FROM ft))", "ORA-01790"],
  // Mots-clés de SQLite qu'Oracle admet comme noms ; ROWS, CURRENT réservés.
  ["kw1", "SELECT k AS limit FROM ft", "ok"],
  ["kw2", "SELECT k AS window FROM ft ORDER BY window DESC", "ok"],
  ["kw3", "WITH limit AS (SELECT k FROM ft) SELECT * FROM limit", "ok"],
  ["kw4", "SELECT range.k FROM ft range", "ok"],
  ["kw5", "SELECT k AS returning, g escape FROM ft", "ok"],
  ["kw6", "SELECT k AS rows FROM ft", "ORA-00923"],
  ["kw7", "SELECT k current FROM ft", "ORA-00923"],
  ["kw8", "SELECT k FROM ft LIMIT 2", "ORA-03047"],
  ["h1", "SELECT g FROM ft HAVING COUNT(*) > 0", "ORA-00937"],
  ["h2", "SELECT g FROM ft HAVING v = MAX(v)", "ORA-00979"],
  ["h3", "SELECT COUNT(*) FROM ft HAVING COUNT(*) > 0", "ok"],
  ["h4", "SELECT 1 FROM ft HAVING 1 = 1", "ok"],
  ["h5", "SELECT COUNT(*) FROM ft HAVING v > 1", "ORA-00979"],
  ["h6", "SELECT * FROM ft HAVING COUNT(*) > 0", "ORA-00937"],
  ["h7", "SELECT COUNT(*) FROM ft HAVING COUNT(*) > 5", "ok"],
  ["h8", "SELECT g FROM ft HAVING 1 = 1", "ok"],
  ["a1", "SELECT g FROM ft GROUP BY COUNT(*)", "ORA-00934"],
  ["a2", "SELECT g, COUNT(*) AS n FROM ft GROUP BY g, n", "ORA-00934"],
  ["a3", "SELECT k, SUM(v) AS t FROM ft GROUP BY t", "ORA-00934"],
  ["a4", "SELECT g AS gg, COUNT(*) FROM ft GROUP BY gg", "ok"],
  ["i1", "SELECT k FROM ft WHERE (k, g) IN (SELECT k FROM fu)", "ORA-00947"],
  ["i2", "SELECT k FROM ft WHERE k IN (SELECT k, w FROM fu)", "ORA-00913"],
  ["i3", "SELECT k FROM ft WHERE (k, g) IN (SELECT k, w, w FROM fu)", "ORA-00913"],
  ["i4", "SELECT k FROM ft WHERE (k, v) = (SELECT k FROM fu)", "ORA-00947"],
  ["i5", "SELECT k FROM ft WHERE (k, g) IN ((1), (2))", "ORA-00906"],
  ["j1", "SELECT * FROM ft INNER JION fu ON ft.k = fu.k", "ORA-03049"],
  ["j2", "SELECT * FROM ft LEFT JION fu ON ft.k = fu.k", "ORA-03049"],
  ["j3", "SELECT * FROM ft LEFT OUTER JION fu ON ft.k = fu.k", "ORA-02000"],
  ["j4", "SELECT * FROM ft FULL fu ON ft.k = fu.k", "ORA-03049"],
  ["j5", "SELECT * FROM ft NATURAL fu", "ORA-03049"],
  ["j6", "SELECT * FROM ft CROSS fu", "ORA-03049"],
  ["j7", "SELECT * FROM ft LEFT fu ON ft.k = fu.k", "ORA-03049"],
  ["j8", "SELECT * FROM ft INNER fu ON ft.k = fu.k", "ORA-03049"],
  ["j9", "SELECT * FROM ft RIGHT OUTER fu ON ft.k = fu.k", "ORA-02000"],
  ["s1", "SELECT k FROM ft INTERSECT fu", "ORA-00928"],
  ["s2", "SELECT k FROM ft UNION ALL fu", "ORA-00928"],
  ["s3", "SELECT k FROM ft MINUS WHERE k = 1", "ORA-00928"],
  ["s4", "SELECT k FROM ft UNION (SELECT k FROM fu)", "ok"],
  ["s5", "SELECT k FROM ft UNION", "ORA-00928"],
  ["g1", "SELECT g, COUNT(*) FROM ft GROUP BY 1", "ORA-03162"],
  ["g2", "SELECT 1, COUNT(*) FROM ft GROUP BY 1", "ok"],
  ["g3", "SELECT g AS gg, v, COUNT(*) FROM ft GROUP BY gg", "ORA-00979"],
  ["g4", "SELECT g, v FROM ft GROUP BY g, 2", "ORA-03162"],
  ["g5", "SELECT COUNT(*) FROM ft GROUP BY 1 HAVING v > 0", "ORA-03162"],
  ["f1", "SELECT SUM(*) FROM ft", "ORA-00936"],
  ["f2", "SELECT NB(*) FROM ft", "ORA-00936"],
  ["f3", "SELECT MAX(*) FROM ft", "ORA-00936"],
  ["f4", "SELECT UPPER(*) FROM ft", "ORA-00936"],
  ["f5", "SELECT COUNT DISTINCT k FROM ft", "ORA-00923"],
  ["f6", "SELECT k, DISTINCT g FROM ft", "ORA-03045"],
  ["f7", "SELECT k DISTINCT g FROM ft", "ORA-00923"],
  ["f8", "SELECT COUNT(DISTINCT *) FROM ft", "ORA-00936"],
  ["q1", "SELECT g, COUNT(*) FROM ft GROUP BY g HAVING COUNT(*) > \"5\"", "ORA-00904"],
  ["q2", "SELECT g FROM ft WHERE v > \"5\"", "ORA-00904"],
  ["q3", "SELECT g, \"X\" FROM ft GROUP BY g", "ORA-00904"],
  ["e1", "SELECT k FROM ft WHERE k = 1 AND", "ORA-00936"],
  ["e2", "SELECT k FROM ft START WITH k = 1 CONNECT BY PRIOR k = v AND", "ORA-00936"],
  ["e3", "SELECT k FROM ft WHERE k = 1 OR", "ORA-00936"],
  ["e4", "SELECT k + FROM ft", "ORA-00936"],
  ["e5", "SELECT k FROM ft WHERE k =", "ORA-00936"],
  ["p1", "SELECT k FROM ft WHERE k IN (SELECT k FROM fu", "ORA-00907"],
  ["p2", "SELECT k FROM ft WHERE k NOT IN (1, 2 START WITH k = 1 CONNECT BY PRIOR k = v", "ORA-00907"],
  ["p3", "SELECT (k FROM ft", "ORA-00907"],
  ["p4", "SELECT k FROM ft WHERE k = ABS(1", "ORA-00907"],
  ["p5", "SELECT k FROM ft WHERE k IN (1, 2 GROUP BY k", "ORA-00907"],
  ["p6", "SELECT g FROM ft GROUP BY g HAVING COUNT(*) > (SELECT COUNT(*) FROM fu WHERE k = 1", "ORA-00921"],
  ["r1", "SELECT * FROM Option", "ORA-00903"],
  ["r2", "SELECT * FROM ft O JOIN Option P ON 1 = 1", "ORA-00903"],
  ["r3", "SELECT k FROM ft WHERE k = 1 LEFT OUTER JOIN fu ON 1 = 1", "ORA-03049"],
  ["r4", "SELECT k FROM ft WHERE k = 1 RIGHT JOIN fu ON 1 = 1", "ORA-03049"],
  ["r5", "SELECT k FROM ft WHERE k = 1 JOIN fu ON 1 = 1", "ORA-03049"],
  ["r6", "SELECT k FROM ft WHERE k = 1 INNER JOIN fu ON 1 = 1", "ORA-03049"],
  ["r7", "SELECT k FROM ft WHERE k = 1 FULL JOIN fu ON 1 = 1", "ORA-03049"],
  ["r8", "SELECT k FROM ft WHERE k = 1 NATURAL JOIN fu", "ORA-03049"],
  ["r9", "SELECT k FROM ft WHERE k = 1 CROSS JOIN fu", "ORA-03049"],
  ["h9", "SELECT g FROM ft HAVING v > 15", "ORA-00979"],
  ["h10", "SELECT k FROM ft WHERE k > 1 HAVING v < 30", "ORA-00979"],
  ["h11", "SELECT k FROM ft HAVING k IN (SELECT k FROM fu)", "ORA-00979"],
  ["h12", "SELECT k FROM ft HAVING k = (SELECT MAX(k) FROM fu)", "ORA-00979"],
  ["h13", "SELECT DISTINCT g FROM ft HAVING v > 15", "ORA-00979"],
  ["h14", "SELECT k FROM ft HAVING v > 15 ORDER BY k DESC", "ORA-00979"],
  ["g6", "SELECT MAX(v) FROM ft GROUP BY 1", "ok"],
  ["g7", "SELECT g, COUNT(*) FROM ft GROUP BY 1, g ORDER BY g", "ok"],
  ["g8", "SELECT COUNT(*) FROM ft GROUP BY 2", "ok"],
  ["g9", "SELECT g, COUNT(*) FROM ft GROUP BY 'x'", "ORA-00979"],
  ["u1", "SELECT g, zz FROM ft GROUP BY g", "ORA-00904"],
  ["u2", "SELECT g FROM ft GROUP BY g HAVING zz > 1", "ORA-00904"],
  ["p7", "SELECT k FROM ft WHERE k IN (SELECT k FROM fu WHERE k = 1", "ORA-00907"],
  ["p8", "SELECT g FROM ft GROUP BY g HAVING COUNT(*) > (SELECT COUNT(*) FROM fu", "ORA-00921"],
  ["p9", "SELECT k FROM ft WHERE (k = 1", "ORA-00907"],
  ["p10", "SELECT k FROM ft WHERE (k = 1 AND v = 2", "ORA-00907"],
  ["p11", "SELECT (k", "ORA-00907"],
  ["p12", "SELECT k FROM ft WHERE k IN (1, 2", "ORA-00907"],
  ["p13", "SELECT k FROM ft WHERE EXISTS (SELECT 1 FROM fu WHERE fu.k = ft.k", "ORA-00907"],
  ["p14", "SELECT k FROM ft WHERE k IN (SELECT k FROM fu GROUP BY k", "ORA-00907"],
  ["p15", "SELECT k FROM ft WHERE k IN (SELECT k FROM fu ORDER BY k", "ORA-00907"],
  ["p16", "SELECT k FROM ft WHERE k IN (SELECT k FROM fu WHERE k IN (SELECT k FROM fu WHERE k = 1", "ORA-00907"],
  ["p17", "SELECT k FROM ft WHERE k IN (SELECT k FROM fu WHERE w LIKE 'a'", "ORA-00907"],
  ["p18", "SELECT k FROM ft WHERE k = (SELECT k FROM fu WHERE w = 5", "ORA-00921"],
  ["p19", "SELECT * FROM (SELECT k FROM fu WHERE w = 5", "ORA-00907"],
  ["j10", "SELECT * FROM ft a LEFT JION fu ON a.k = fu.k", "ORA-02000"],
  ["j11", "SELECT * FROM ft a FULL fu ON a.k = fu.k", "ORA-02000"],
  ["j12", "SELECT * FROM ft a CROSS fu", "ORA-02000"],
  ["j13", "SELECT * FROM ft a NATURAL fu", "ORA-00905"],
  ["j14", "SELECT * FROM ft a INNER", "ORA-02000"],
  ["d1", "SELECT k; FROM ft", "ORA-03405"],
  ["c1", "SELECT COUNT(DISTINCT k) FROM ft", "ok"],
  // Texte ou nombre à la place du nom d'une table ou d'une requête WITH (issue #202).
  ["nt0", "WITH 'c' AS (SELECT 1 x FROM dual) SELECT * FROM c", "ORA-00903"],
  ["nt1", "WITH 'c' AS (SELECT 1 x FROM dual) SELECT * FROM 'c'", "ORA-00903"],
  ["nt2", "WITH 'c' (x) AS (SELECT 1 FROM dual) SELECT * FROM c", "ORA-00903"],
  ["nt3", "WITH a AS (SELECT 1 x FROM dual), 'c' AS (SELECT 1 x FROM dual) SELECT * FROM a", "ORA-00903"],
  ["nt4", "WITH N'c' AS (SELECT 1 x FROM dual) SELECT * FROM c", "ORA-00903"],
  ["nt5", "WITH q'[c]' AS (SELECT 1 x FROM dual) SELECT * FROM c", "ORA-00903"],
  ["nt6", "WITH '' AS (SELECT 1 x FROM dual) SELECT * FROM c", "ORA-00903"],
  ["nt7", "WITH 1 AS (SELECT 1 x FROM dual) SELECT * FROM c", "ORA-00903"],
  ["nt8", "WITH 'c' SELECT * FROM c", "ORA-00903"],
  ["nt9", "WITH 'c' AS (SELECT 1 'x' FROM inconnue) SELECT k 'z' FROM c", "ORA-00903"],
  ["nt10", "SELECT * FROM (WITH 'c' AS (SELECT 1 x FROM dual) SELECT * FROM c)", "ORA-00903"],
  ["nt11", "SELECT k FROM ft WHERE k IN (WITH 'c' AS (SELECT 1 x FROM dual) SELECT x FROM c)", "ORA-00903"],
  ["nt12", "CREATE VIEW vw AS WITH 'c' AS (SELECT 1 x FROM dual) SELECT * FROM c", "ORA-00903"],
  ["nt13", "INSERT INTO fu (k) WITH 'c' AS (SELECT 7 x FROM dual) SELECT * FROM c", "ORA-00903"],
  ["nt14", "WITH c ('x') AS (SELECT 1 FROM dual) SELECT * FROM c", "ORA-03050"],
  ["nt15", "WITH c (x, 'y') AS (SELECT 1, 2 FROM dual) SELECT * FROM c", "ORA-03050"],
  ["nt16", "WITH c (1) AS (SELECT 1 x FROM dual) SELECT * FROM c", "ORA-03054"],
  ["nt17", "SELECT * FROM 'ft'", "ORA-00903"],
  ["nt18", "SELECT * FROM 'ft' 'x'", "ORA-00903"],
  ["nt19", "SELECT * FROM 'ft' p WHERE k = 1 'x'", "ORA-00903"],
  ["nt20", "SELECT * FROM 'inconnue'", "ORA-00903"],
  ["nt21", "SELECT zz FROM 'ma table'", "ORA-00903"],
  ["nt22", "SELECT ft.k FROM ft, 'fu'", "ORA-00903"],
  ["nt23", "SELECT ft.k FROM ft LEFT JOIN 'fu' p ON p.k = ft.k", "ORA-00903"],
  ["nt24", "SELECT k FROM ft CROSS JOIN 'fu'", "ORA-00903"],
  ["nt25", "SELECT ft.k FROM (ft JOIN 'fu' ON 1 = 1)", "ORA-00903"],
  ["nt26", "SELECT * FROM N'ft'", "ORA-00903"],
  ["nt27", "SELECT * FROM ''", "ORA-00903"],
  ["nt28", "SELECT * FROM 1", "ORA-00903"],
  ["nt29", "SELECT k FROM ft WHERE k IN (SELECT k FROM 'fu')", "ORA-00903"],
  ["nt30", "SELECT k 'z' FROM 'ft'", "ORA-00923"],
  ["nt31", "SELECT TRIM('a' FROM 'aba'), EXTRACT(YEAR FROM DATE '2026-01-01') FROM dual", "ok"],
  ["nt32", "SELECT k FROM ft START WITH 'a' = g CONNECT BY PRIOR k = v", "ok"],
  ["nt34", "SELECT ft.k FROM ft JOIN fu ON ft.g IN ('a', 'b') AND ft.k IN (1, 2), dual", "ok"],
  ["nt35", "WITH \"c\" AS (SELECT 1 x FROM dual) SELECT * FROM \"c\"", "ok"],
  ["nt36", "SELECT k FROM ft ORDER BY 1 FETCH FIRST 1 ROWS ONLY", "ok"],
];

// [requête, lignes rendues par Oracle]
const ROWS = [
  ["SELECT k, w FROM ft NATURAL LEFT JOIN fu ORDER BY k", [[1, 5], [2, null], [3, null]]],
  ["SELECT k FROM ft a NATURAL INNER JOIN fu", [[1]]],
  ["SELECT k FROM ft NATURAL FULL OUTER JOIN fu ORDER BY k", [[1], [2], [3]]],
  ["SELECT MAX(v) FROM ft GROUP BY 1", [[30]]],
  ["SELECT g, COUNT(*) FROM ft GROUP BY 1, g ORDER BY g", [["a", 1], ["b", 2]]],
  ["SELECT COUNT(*) FROM ft GROUP BY 2", [[3]]],
  ["SELECT 1, COUNT(*) FROM ft GROUP BY 1", [[1, 3]]],
  ["SELECT COUNT(*) FROM ft HAVING COUNT(*) > 0", [[3]]],
  ["SELECT COUNT(*) FROM ft HAVING COUNT(*) > 5", []],
];

// Acceptées par Oracle : aucun refus du contrôle strict (relecture).
const ACCEPTED = [
  "SELECT * FROM per WHERE a < end", "SELECT a - offset FROM per", "SELECT a FROM per WHERE a = fetch",
  "SELECT k FROM ft\n/", "SELECT 1 FROM dual; CONNECT scott", "SELECT k FROM ft;\nWHERE k = 1", "SELECT * FROM TABLE(SYS.ODCINUMBERLIST(1, 2))",
  "SELECT g, LOCALTIMESTAMP FROM ft GROUP BY g", "SELECT * FROM ft a NATURAL LEFT OUTER JOIN fu",
  "SELECT k FROM ft WHERE (k, g) IN (SELECT k, g FROM ft)", "SELECT k FROM ft WHERE NVL(k, 0) IN (SELECT k FROM fu)",
  "SELECT k FROM ft UNION ALL (SELECT k FROM fu)", "SELECT COUNT(DISTINCT g), SUM(UNIQUE v) FROM ft",
  "SELECT k FROM ft WHERE v > (SELECT 2 FROM dual) - 1", "SELECT k FROM ft a LEFT JOIN fu b ON a.k = b.k",
];

const run = (sql) => {
  const db = new SQL.Database();
  setupOracle(db);
  db.run(translateOracle(SETUP));
  try { return runOracle(db, sql); } finally { db.close(); }
};

let ok = 0, ko = 0;
for (const [name, sql, want] of CASES) {
  const r = run(sql);
  const got = r.error ? (/^((?:ORA|SP2)-\d+)/.exec(r.error)?.[1] ?? r.error) : "ok";
  if (got === want) { ok++; continue; }
  ko++;
  console.log(`✗ ${name} ${sql.replace(/\s+/g, " ")}\n  obtenu : ${r.error ?? "ok"}\n  attendu : ${want}`);
}
for (const [sql, want] of ROWS) {
  const r = run(sql);
  if (!r.error && JSON.stringify(r.rows) === JSON.stringify(want)) { ok++; continue; }
  ko++;
  console.log(`✗ ${sql}\n  obtenu : ${r.error ?? JSON.stringify(r.rows)}\n  attendu : ${JSON.stringify(want)}`);
}
// En-têtes (alias formés d'un mot-clé de SQLite, avec ou sans AS).
const HEADERS = [
  ["SELECT k limit FROM ft", ["LIMIT"]],
  ["SELECT k first, g AS fetch FROM ft", ["FIRST", "FETCH"]],
  ["SELECT k AS window FROM ft ORDER BY window", ["WINDOW"]],
];
for (const [sql, want] of HEADERS) {
  const r = run(sql);
  if (!r.error && JSON.stringify(r.cols) === JSON.stringify(want)) { ok++; continue; }
  ko++;
  console.log(`✗ ${sql}\n  obtenu : ${r.error ?? JSON.stringify(r.cols)}\n  attendu : ${JSON.stringify(want)}`);
}
for (const sql of ACCEPTED) {
  const refused = checkOracle(sql);
  if (refused === null) { ok++; continue; }
  ko++;
  console.log(`✗ refus à tort : ${sql.replace(/\s+/g, " ")}\n  ${refused}`);
}
console.log(`${ok}/${CASES.length + ROWS.length + HEADERS.length + ACCEPTED.length} OK - syntaxe et regroupement`);
process.exit(ko ? 1 : 0);
