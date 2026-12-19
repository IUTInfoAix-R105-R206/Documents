// test-session-calculs-decimaux.mjs - Calculs décimaux (0.1 + 0.2 = .3), priorité de || (au même
// niveau que + et -, après * et /) et nombres calculés comparés ou convertis en texte. Valeurs
// relevées sous Oracle 23ai (comparées à Oracle par verify-oracle-session, sonde « Calculs
// décimaux » d'oracle-session-probes.json).
//   node scripts/test-session-calculs-decimaux.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));

const SETUP = [
  "CREATE TABLE pa (id NUMBER, p NUMBER(8,3), q NUMBER, t NUMBER(5,3), s VARCHAR2(40), d DATE)",
  "INSERT INTO pa VALUES (1, 0.1, 3, 0.2, '12', DATE '2026-01-10')",
  "INSERT INTO pa VALUES (2, 19.99, 3, 0.055, '7', DATE '2026-01-20')",
  "INSERT INTO pa VALUES (3, 1.1, 7, 0.196, '13', NULL)",
  "CREATE TABLE pb (s VARCHAR2(5))",
  "INSERT INTO pb VALUES ('a')",
];

// [instruction, lignes rendues, code d'erreur, ou null (réussit sans lignes)]
const CASES = [
  ["SELECT p * 2 || ' euros' AS x FROM pa WHERE id = 1", [[".2 euros"]]],
  ["SELECT 'prix ' || q * 2 || ' euros' AS x FROM pa WHERE id = 1", [["prix 6 euros"]]],
  ["SELECT 'n' || q + 1 AS x FROM pa", "ORA-01722"],
  ["SELECT '1' || q + 1 AS x FROM pa WHERE id = 1", [[14]]],
  ["SELECT q - 1 || '5' AS x FROM pa WHERE id = 1", [["25"]]],
  ["SELECT '1' || '2' * 3 AS x FROM dual", [["16"]]],
  ["SELECT 1 || 2 + 3 AS x FROM dual", [[15]]],
  ["SELECT 2 * -q || 'a' AS x FROM pa WHERE id = 1", [["-6a"]]],
  ["SELECT id FROM pa WHERE q * 2 || 'a' = '6a' ORDER BY id", [[1], [2]]],
  ["SELECT 0.1 + 0.2 AS x, -0.1 - 0.2 || '' AS y, 1.1 - 1 AS z, 1000.1 - 1000 AS w FROM dual", [[0.3, "-.3", 0.1, 0.1]]],
  ["SELECT 0.1 * 3 AS x, 4.35 * 100 AS y, 0.3 / 0.1 AS z, 1/3*3 AS w FROM dual", [[0.3, 435, 3, 1]]],
  ["SELECT MOD(0.3, 0.1) AS x, MOD(1.1, 0.1) AS y, POWER(1.1, 2) AS z, SQRT(2) * SQRT(2) AS w FROM dual", [[0, 0, 1.21, 2]]],
  ["SELECT TRUNC(19.99 * 100) AS x, FLOOR((0.1 + 0.7) * 10) AS y, CEIL(1.1 * 10) AS z, TRUNC(0.1 * 3 * 10) AS w FROM dual", [[1999, 8, 11, 3]]],
  ["SELECT id, p * t AS x, p + t AS y, p - t AS z, p * (1 + t) AS w FROM pa ORDER BY id", [[1, 0.02, 0.3, -0.1, 0.12], [2, 1.09945, 20.045, 19.935, 21.08945], [3, 0.2156, 1.296, 0.904, 1.3156]]],
  ["SELECT SUM(p) AS x, SUM(p * q) AS y, SUM(p) || ' euros' AS z FROM pa", [[21.19, 67.97, "21.19 euros"]]],
  ["SELECT id, SUM(p) OVER (ORDER BY id) AS x FROM pa ORDER BY id", [[1, 0.1], [2, 20.09], [3, 21.19]]],
  ["SELECT id FROM pa WHERE p + t = 0.3", [[1]]],
  ["SELECT id FROM pa WHERE p * q = 0.3", [[1]]],
  ["SELECT id FROM pa WHERE p + t IN (0.3, 1.296) ORDER BY id", [[1], [3]]],
  ["SELECT COUNT(DISTINCT x) AS n FROM (SELECT 0.1 + 0.2 AS x FROM dual UNION ALL SELECT 0.3 FROM dual)", [[1]]],
  ["SELECT id FROM pa GROUP BY id HAVING SUM(p + t) = 0.3", [[1]]],
  ["SELECT LENGTH(q * 4) AS x, LENGTH(SUM(q)) AS y, REPLACE(q * 4, '2', 'x') AS z FROM pa GROUP BY q ORDER BY q", [[2, 1, "1x"], [2, 1, "x8"]]],
  ["SELECT id FROM pa WHERE q * 4 = s ORDER BY id", [[1]]],
  ["SELECT id FROM pa WHERE s = q * 4 ORDER BY id", [[1]]],
  ["SELECT id FROM pa WHERE s < q * 5 ORDER BY id", [[1], [2], [3]]],
  ["SELECT id FROM pa WHERE s BETWEEN q * 1 AND q * 4 ORDER BY id", [[1], [2], [3]]],
  ["SELECT id FROM pa WHERE q * 4 IN ('12', '28') ORDER BY id", [[1], [2], [3]]],
  ["SELECT id FROM pa WHERE p * t > '0.1' ORDER BY id", [[2], [3]]],
  ["SELECT id FROM pa WHERE s IN (SELECT q * 4 FROM pa)", [[1]]],
  ["SELECT id FROM pa WHERE q LIKE '3' ORDER BY id", [[1], [2]]],
  ["SELECT id FROM pa WHERE q * 4 LIKE '12' ORDER BY id", [[1], [2]]],
  ["SELECT DECODE(q * 4, '12', 'oui', 'non') AS x FROM pa ORDER BY id", [["oui"], ["oui"], ["non"]]],
  ["SELECT s * 2 AS x FROM pb", "ORA-01722"],
  ["SELECT d * 2 AS x FROM pa", "ORA-00932"],
  ["SELECT d + 2 * 3 AS x FROM pa WHERE id = 1", [["2026-01-16"]]],
  ["SELECT POWER(10, 400) AS x FROM dual", "ORA-01426"],
  ["SELECT 1e100 * 1e100 AS x FROM dual", "ORA-01426"],
  ["SELECT POWER(0, -1) AS x FROM dual", "ORA-01426"],
  ["SELECT 1e15 + 0.1 || '' AS x, 1e15 - 0.1 || '' AS y FROM dual", [["1000000000000000.1", "999999999999999.9"]]],
  ["SELECT SUM(x) || '' AS x FROM (SELECT 1e15 AS x FROM dual UNION ALL SELECT 0.1 FROM dual)", [["1000000000000000.1"]]],
  ["SELECT ROUND(POWER(2, 0.5), 14) AS x, ROUND(1 / 27, 16) AS y FROM dual", [[1.4142135623731, 0.037037037037037]]],
  ["SELECT id, SUM(q) OVER (ORDER BY id ROWS BETWEEN 2 * 1 PRECEDING AND CURRENT ROW) AS x FROM pa ORDER BY id", [[1, 3], [2, 6], [3, 13]]],
  ["SELECT id, SUM(q) OVER (ORDER BY id RANGE BETWEEN 0.5 * 2 PRECEDING AND 1 + 1 FOLLOWING) AS x FROM pa ORDER BY id", [[1, 13], [2, 13], [3, 10]]],
  ["SELECT SUM(q * 1e18) / 1e18 AS x FROM pa", [[13]]],
  ["SELECT TO_CHAR(d + 2 * INTERVAL '1' MONTH, 'YYYY-MM-DD') AS x, TO_CHAR(d + INTERVAL '1' YEAR * q, 'YYYY-MM-DD') AS y FROM pa WHERE id = 1", [["2026-03-10", "2029-01-10"]]],
  ["SELECT 1234.5 * 9876.54321 AS x, 99999999.99 * 1.2 AS y, 0.07 * 100 AS z FROM dual", [[12192592.592745, 119999999.988, 7]]],
  ["UPDATE pa SET s = p + t", null],
  ["SELECT s FROM pa ORDER BY id", [[".3"], ["20.045"], ["1.296"]]],
  ["CREATE TABLE pv (a NUMBER, b NUMBER, c AS (a + b), d AS (a * b), CHECK (a + b <> 0.3))", null],
  ["INSERT INTO pv (a, b) VALUES (0.1, 0.7)", null],
  ["SELECT c, d FROM pv", [[0.8, 0.07]]],
  ["INSERT INTO pv (a, b) VALUES (0.1, 0.2)", "ORA-02290"],
];

let pass = 0, fail = 0;
const session = new Session(SQL);
const run = (sql) => {
  const r = session.execute(sql);
  return r.error ? r.error.slice(0, 9) : r.rows ?? null;
};
for (const [sql, expected] of [...SETUP.map((x) => [x, null]), ...CASES]) {
  const got = JSON.stringify(run(sql)), want = JSON.stringify(expected);
  if (got === want) pass++;
  else { fail++; console.log(`  ✗ ${sql}\n      obtenu : ${got}\n      attendu : ${want}`); }
}

console.log(`${pass} réussis, ${fail} échoués`);
process.exit(fail ? 1 : 0);
