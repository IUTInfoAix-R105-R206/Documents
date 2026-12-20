// test-alias-apostrophes.mjs - texte entre apostrophes à la place d'un alias (SELECT n 'Nom', n AS 'Nom',
// FROM Pilote 'P') : SQLite le lit comme un alias, Oracle 23ai le refuse. Codes relevés sous Oracle ; de
// bout en bout : sonde « Alias entre apostrophes » d'oracle-session-probes.json.
//   node scripts/test-alias-apostrophes.mjs
import { checkOracle } from "../templates/web-td/js/oracle-checks.js";
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { setupOracle } from "../templates/web-td/js/oracle-install.js";
import { Session } from "../templates/web-td/js/oracle-session.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });

let n = 0, failed = 0;
function check(label, got, want) {
  n++;
  if (got === want) return;
  failed++;
  console.log(`✗ ${label}\n  obtenu : ${got}\n  attendu : ${want}`);
}
const code = (error) => (error ? /^ORA-\d+/.exec(error)?.[0] ?? error : "OK");

// [requête, code d'Oracle ou « OK »]
const CASES = [
  ["SELECT n 'Nom' FROM px", "ORA-00923"],
  ["SELECT n AS 'Nom' FROM px", "ORA-00923"],
  ["SELECT n AS'Nom' FROM px", "ORA-00923"],
  ["SELECT n, v 'Ville' FROM px", "ORA-00923"],
  ["SELECT n 'a', v FROM px", "ORA-00923"],
  ["SELECT n AS 'a', v AS 'b' FROM px", "ORA-00923"],
  ["SELECT DISTINCT v 'Ville' FROM px", "ORA-00923"],
  ["SELECT COUNT(*) 'Nb' FROM px", "ORA-00923"],
  ["SELECT COUNT(*) AS 'Nb' FROM px", "ORA-00923"],
  ["SELECT n + 1 'x' FROM px", "ORA-00923"],
  ["SELECT n + 1 AS 'x' FROM px", "ORA-00923"],
  ["SELECT 5 'x' FROM px", "ORA-00923"],
  ["SELECT 5 AS 'x' FROM px", "ORA-00923"],
  ["SELECT 'a' 'x' FROM px", "ORA-00923"],
  ["SELECT 'a' AS 'x' FROM px", "ORA-00923"],
  ["SELECT px.n 'x' FROM px", "ORA-00923"],
  ["SELECT \"N\" 'x' FROM px", "ORA-00923"],
  ["SELECT px.* 'x' FROM px", "ORA-00923"],
  ["SELECT * 'x' FROM px", "ORA-00923"],
  ["SELECT * AS 'x' FROM px", "ORA-00923"],
  ["SELECT NULL 'x' FROM px", "ORA-00923"],
  ["SELECT NULL AS 'x' FROM px", "ORA-00923"],
  ["SELECT SYSDATE 'x' FROM px", "ORA-00923"],
  ["SELECT SYSDATE AS 'x' FROM px", "ORA-00923"],
  ["SELECT DATE '2026-01-01' 'x' FROM px", "ORA-00923"],
  ["SELECT DATE '2026-01-01' AS 'x' FROM px", "ORA-00923"],
  ["SELECT INTERVAL '1' DAY 'x' FROM px", "ORA-00923"],
  ["SELECT CASE WHEN n = 1 THEN 'a' END 'x' FROM px", "ORA-00923"],
  ["SELECT CASE WHEN n = 1 THEN 'a' END AS 'x' FROM px", "ORA-00923"],
  ["SELECT (n + 1) 'x' FROM px", "ORA-00923"],
  ["SELECT (SELECT 1 FROM dual) 'x' FROM px", "ORA-00923"],
  ["SELECT (SELECT 1 FROM dual) AS 'x' FROM px", "ORA-00923"],
  ["SELECT (SELECT n 'x' FROM px) FROM dual", "ORA-00923"],
  ["SELECT x FROM (SELECT n 'x' FROM px)", "ORA-00923"],
  ["SELECT n FROM px WHERE n IN (SELECT n 'x' FROM px)", "ORA-00923"],
  ["SELECT n FROM px WHERE EXISTS (SELECT n AS 'x' FROM px)", "ORA-00923"],
  ["WITH c AS (SELECT n 'x' FROM px) SELECT * FROM c", "ORA-00923"],
  ["SELECT n FROM px UNION SELECT n 'x' FROM px", "ORA-00923"],
  ["SELECT n 'x' FROM px UNION SELECT n FROM px", "ORA-00923"],
  ["SELECT n q'[x]' FROM px", "ORA-00923"],
  ["SELECT n AS q'[x]' FROM px", "ORA-00923"],
  ["SELECT n N'x' FROM px", "ORA-00923"],
  ["SELECT n AS N'x' FROM px", "ORA-00923"],
  ["SELECT n '' FROM px", "ORA-00923"],
  ["SELECT n AS '' FROM px", "ORA-00923"],
  ["SELECT n 'Nom'", "ORA-00923"],
  ["SELECT n AS 'Nom'", "ORA-00923"],
  ["SELECT n 'x' , FROM px", "ORA-00923"],
  ["SELECT n 'x' y FROM px", "ORA-00923"],
  ["SELECT n AS x 'y' FROM px", "ORA-00923"],
  ["SELECT n x 'y' FROM px", "ORA-00923"],
  ["SELECT zz 'x' FROM px", "ORA-00923"],
  ["SELECT n 'x' FROM pxx", "ORA-00923"],
  ["SELECT RANK() OVER (ORDER BY n) 'x' FROM px", "ORA-00923"],
  ["SELECT RANK() OVER (ORDER BY n) AS 'x' FROM px", "ORA-00923"],
  ["SELECT MAX(n) 'x', v FROM px", "ORA-00923"],
  ["SELECT n 'x' FROM px ORDER BY 'x'", "ORA-00923"],
  ["SELECT n FROM px ORDER BY 'x'", "OK"],
  ["SELECT n FROM px 'p'", "ORA-03046"],
  ["SELECT n FROM px AS 'p'", "ORA-03048"],
  ["SELECT n FROM px JOIN px 'p' ON 1 = 1", "ORA-02000"],
  ["SELECT n FROM (SELECT n FROM px) 'p'", "ORA-03046"],
  ["SELECT n FROM px, dual 'd'", "ORA-03046"],
  ["SELECT n FROM px GROUP BY n 'x'", "ORA-03046"],
  ["SELECT n FROM px WHERE n 'x'", "ORA-03046"],
  ["SELECT n FROM px WHERE n = 1 'x'", "ORA-03046"],
  ["SELECT n FROM px ORDER BY n 'x'", "ORA-03046"],
  ["SELECT n || 'x' 'y' FROM px", "ORA-00923"],
  ["SELECT n 'x' || 'y' FROM px", "ORA-00923"],
  ["SELECT n 'x' 'y' FROM px", "ORA-00923"],
  ["SELECT n IS NULL 'x' FROM px", "ORA-00923"],
  ["SELECT n = 1 'x' FROM px", "ORA-00923"],
  ["SELECT n 'x' + 1 FROM px", "ORA-00923"],
  ["SELECT v LIKE 'a' 'x' FROM px", "ORA-00923"],
  ["SELECT LEVEL 'x' FROM dual CONNECT BY LEVEL <= 2", "ORA-00923"],
  ["SELECT PRIOR n 'x' FROM px CONNECT BY PRIOR n = p", "ORA-00923"],
  ["SELECT USER 'x' FROM dual", "ORA-00923"],
  ["SELECT n timestamp 'x' FROM px", "ORA-00923"],
  ["SELECT n date '2026-01-01' FROM px", "ORA-00923"],
  ["SELECT n AS date '2026-01-01' FROM px", "ORA-00923"],
  ["SELECT n 'l''eau' FROM px", "ORA-00923"],
  ["SELECT 'x' 'y', 'z' FROM px", "ORA-00923"],
  ["SELECT n FROM px WHERE n = 1 'x' AND n = 2", "ORA-03046"],
  ["SELECT n FROM (SELECT n FROM px) 'p' WHERE n = 1", "ORA-03046"],
  ["SELECT n FROM px a JOIN px 'p' USING (n)", "ORA-02000"],
  ["SELECT n FROM px a JOIN px b ON a.n = b.n 'x'", "ORA-03046"],
  ["SELECT n FROM px CROSS JOIN px 'p'", "ORA-03046"],
  ["SELECT n FROM px a, px 'b' WHERE 1 = 1", "ORA-03046"],
  ["SELECT n FROM px p 'q'", "ORA-03046"],
  ["SELECT COUNT(*) FROM px GROUP BY n HAVING COUNT(*) > 1 'x'", "ORA-03046"],
  ["SELECT n FROM px WHERE n IN (SELECT n FROM px 'p')", "ORA-00907"],
  ["SELECT n FROM px WHERE v = 'a' 'b'", "ORA-03046"],
  ["SELECT n FROM px WHERE v = 'a'q'[b]'", "ORA-03046"],
  ["SELECT n FROM px ORDER BY n DESC 'x'", "ORA-03046"],
  ["SELECT CASE n WHEN 1 THEN 'a' 'b' END FROM px", "ORA-02000"],
  ["SELECT CASE WHEN n = 1 THEN n 'b' END FROM px", "ORA-02000"],
  ["SELECT n FROM px LEFT JOIN px 'p' ON 1 = 1", "ORA-02000"],
  ["SELECT n FROM px NATURAL JOIN px 'p'", "ORA-03046"],
  ["SELECT n FROM px 'l''eau'", "ORA-03046"],
  ["SELECT n FROM px N'p'", "ORA-03046"],
  ["SELECT n FROM px q'[p]'", "ORA-03046"],
  ["SELECT n FROM px WHERE n IN (1) 'x'", "ORA-03046"],
  ["SELECT n FROM px WHERE n IS NULL 'x'", "ORA-03046"],
  ["SELECT SYSTIMESTAMP AT TIME ZONE 'UTC' 'x' FROM px", "ORA-00923"],
  ["SELECT n FROM px 'p' WHERE n = 1 'x'", "ORA-03046"],
  ["SELECT n FROM px FETCH FIRST 1 ROWS ONLY 'x'", "ORA-03046"],
  ["SELECT n FROM \"PX\" 'p'", "ORA-03046"],
  ["SELECT n 'x' FROM px WHERE (n = 1", "ORA-00923"],
  ["SELECT n 'x', + FROM px", "ORA-00923"],
  ["SELECT n 'x' FROM px WHERE n =", "ORA-00923"],
  // Un mot inconnu avant la chaîne : c'est lui qu'Oracle refuse.
  ["SELECT n FROM px WHERE v ILIKE 'a'", "ORA-03049"],
  ["SELECT n FROM px WHERE v NOT ILIKE 'a'", "ORA-00920"],
  ["SELECT n FROM px WHERE v RLIKE 'a' AND n = 1", "ORA-03049"],
  ["SELECT n FROM px WHERE v CONTAINS 'a'", "ORA-03049"],
  ["SELECT n FROM px WHERE n = 1 AND v EQUALS 'a'", "ORA-03049"],
  ["SELECT n FROM px WHERE UPPER(v) ILIKE 'a'", "ORA-03049"],
  ["SELECT n FROM px WHERE px.v ILIKE 'a'", "ORA-03049"],
  ["SELECT v FROM px GROUP BY v HAVING v ILIKE 'a'", "ORA-03049"],
  ["SELECT px.n FROM px JOIN px b ON px.v ILIKE 'a'", "ORA-03049"],
  ["SELECT n FROM px WHERE n IN (SELECT n FROM px WHERE v ILIKE 'a')", "ORA-00907"],
  ["SELECT n FROM px ORDER BY n FOO 'x'", "ORA-03049"],
  ["SELECT n FROM px ORDER BY n ASC 'x'", "ORA-03046"],
  ["SELECT n FROM px ORDER BY n NULLS LAST 'x'", "ORA-03046"],
  ["SELECT n FROM px WHERE d > SYSDATE - INTERVAL '1' DAY 'x'", "ORA-03046"],
  ["SELECT n FROM px WHERE v IS NOT NULL 'x'", "ORA-03046"],
  ["SELECT n FROM px WHERE v SIMILAR TO 'a'", "ORA-03049"],
  ["SELECT n FROM px WHERE v STARTS WITH 'a'", "ORA-03049"],
  ["SELECT n FROM px WHERE v IS 'a'", "ORA-00908"],
  ["SELECT n FROM px WHERE v EGAL 'a'", "ORA-03049"],
  ["SELECT n FROM px p q 'x'", "ORA-03049"],
  ["SELECT n FROM px FETCH FIRST 1 ROWS WITH TIES 'x'", "ORA-03046"],
];
// Une chaîne à sa place n'est jamais prise pour un alias.
const ACCEPTED = [
  "SELECT 'a', 'b' FROM px", "SELECT DISTINCT 'a' x FROM px", "SELECT ALL 'a' FROM px", "SELECT n \"Nom\", n AS \"Nom\" FROM px",
  "SELECT DATE '2026-01-01' x, TIMESTAMP '2026-01-01 10:00:00' y FROM px", "SELECT d + INTERVAL '1' DAY FROM px",
  "SELECT n || 'a' || 'b' FROM px", "SELECT CASE v WHEN 'a' THEN 'b' ELSE 'c' END x FROM px",
  "SELECT CASE WHEN v = 'a' OR 'b' = v THEN 'c' END FROM px WHERE 'a' = v",
  "SELECT n FROM px WHERE v LIKE 'a!%' ESCAPE '!' AND v NOT LIKE 'b' AND v BETWEEN 'a' AND 'z'",
  "SELECT n FROM px WHERE v IN ('a', 'b') AND NOT 'a' = v", "SELECT n FROM px WHERE v > ALL ('a', 'b')",
  "SELECT v FROM px GROUP BY v HAVING 'a' < v ORDER BY 'x', v", "SELECT n FROM px a JOIN px b ON 'a' = a.v AND a.n = b.n",
  "SELECT n FROM px START WITH 'a' = v CONNECT BY 'a' = PRIOR v", "SELECT 'a' FROM px UNION SELECT 'b' FROM px",
  "SELECT TRIM(LEADING 'a' FROM v), EXTRACT(YEAR FROM d) FROM px", "SELECT SYSTIMESTAMP AT TIME ZONE 'UTC' FROM px",
  "SELECT PRIOR 'a' FROM px CONNECT BY PRIOR n = p",
];

const DATA = ["CREATE TABLE px (n NUMBER, v VARCHAR2(20), d DATE, p NUMBER)", "INSERT INTO px VALUES (1, 'LYON', DATE '2026-01-10', NULL)"];
const session = new Session(SQL);
for (const statement of DATA) check(statement, code(session.execute(statement).error), "OK");
const db = new SQL.Database();
setupOracle(db);
db.run("CREATE TABLE px (n NUMBER, v VARCHAR2(20), d DATE, p NUMBER); INSERT INTO px VALUES (1, 'LYON', '2026-01-10', NULL)");
for (const [sql, want] of CASES) {
  check(`page : ${sql}`, code(runOracle(db, sql).error), want);
  check(`session : ${sql}`, code(session.execute(sql).error), want);
}
for (const sql of ACCEPTED) check(sql, checkOracle(sql), null);

// LDD et LMD : la requête qu'ils contiennent.
for (const statement of [
  "CREATE VIEW vx AS SELECT n 'x' FROM px", "CREATE VIEW vx AS SELECT n AS 'x' FROM px",
  "CREATE TABLE tx AS SELECT n 'x' FROM px", "CREATE TABLE tx AS SELECT n AS 'x' FROM px",
  "INSERT INTO px (n) SELECT n 'x' FROM px", "INSERT INTO px (n) SELECT n AS 'x' FROM px",
  "UPDATE px SET n = (SELECT n 'x' FROM px)", "DELETE FROM px WHERE n IN (SELECT n 'x' FROM px)",
]) check(statement, code(session.execute(statement).error), "ORA-00923");
check("rien n'est écrit", session.execute("SELECT COUNT(*) FROM px").rows[0][0], 1);
check("DELETE FROM px 'p'", code(session.execute("DELETE FROM px 'p' WHERE n = 1").error), "ORA-03046");

// Message : l'alias demandé, entre guillemets.
const message = (sql) => runOracle(db, sql).error ?? "";
for (const sql of ["SELECT n 'Nom' FROM px", "SELECT n AS 'Nom' FROM px"]) {
  check(`conseil : ${sql}`, message(sql), "ORA-00923: FROM keyword not found where expected - 'Nom' entre apostrophes est un texte, " +
    "pas un nom : un alias s'écrit sans apostrophes (Nom) ou entre guillemets (\"Nom\").");
}
check("conseil : alias à guillemets obligatoires", message("SELECT n 'Nom du pilote' FROM px").endsWith("un alias s'écrit entre guillemets (\"Nom du pilote\")."), true);
check("conseil : deux chaînes", message("SELECT 'a' 'x' FROM px").includes("||"), true);
check("conseil : table", message("SELECT n FROM px 'p'"), "ORA-03046: string 'p' is not syntactically valid following 'SELECT n FROM px ' - " +
  "'p' entre apostrophes est un texte, pas un nom : l'alias d'une table s'écrit sans apostrophes (p).");

console.log(`${n - failed}/${n} OK - alias entre apostrophes`);
if (failed) process.exit(1);
