// test-oracle-intervalles.mjs - littéraux INTERVAL (précision du premier champ, bornes des autres) et
// fenêtres RANGE bornées par un nombre de jours sur une date (oracle-frames.js), dans la session des
// pages : résultat ou début du message d'erreur, relevés sous Oracle 23ai (issue #197).
//   node scripts/test-oracle-intervalles.mjs
import { Session } from "../templates/web-td/js/oracle-session.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const VENDOR = join(dirname(fileURLToPath(import.meta.url)), "../templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const session = new Session(SQL);

let ok = 0, fail = 0;
const same = (label, got, expected) => {
  if (got === expected) ok++;
  else { fail++; console.error(`  ✗ ${label}\n      attendu : ${expected}\n      obtenu  : ${got}`); }
};
const text = (r) => r.error ?? (r.rows ?? []).map((row) => row.map((v) => v ?? "").join("|")).join(" / ");
const check = (sql, expected) => {
  const got = text(session.execute(sql));
  same(sql, /^(ORA-|non simulé)/.test(expected) ? got.slice(0, expected.length) : got, expected);
};

for (const sql of [
  "CREATE TABLE f (k NUMBER, g VARCHAR2(5), d DATE, n NUMBER, ts TIMESTAMP)",
  "INSERT INTO f VALUES (1, 'a', DATE '2024-01-10', 10, TIMESTAMP '2024-01-10 00:00:00')",
  "INSERT INTO f VALUES (2, 'a', DATE '2024-01-11', 20, TIMESTAMP '2024-01-11 00:00:00')",
  "INSERT INTO f VALUES (3, 'b', TO_DATE('2024-01-11 12:00', 'YYYY-MM-DD HH24:MI'), 30, NULL)",
  "INSERT INTO f VALUES (4, 'b', DATE '2024-01-13', 40, NULL)",
  "INSERT INTO f VALUES (5, 'a', DATE '2024-03-01', 50, NULL)",
  "INSERT INTO f VALUES (6, 'b', NULL, 60, NULL)",
  "INSERT INTO f VALUES (7, 'a', NULL, 70, NULL)",
  "INSERT INTO f VALUES (8, 'a', DATE '2024-01-11', 80, NULL)",
]) check(sql, "");

// ── Littéraux ── [littéral ajouté à DATE '2024-01-10', date obtenue ou début de l'erreur]
const TOO_LONG = "ORA-01873: the leading precision of the interval is too small";
const INVALID = "ORA-01867: the interval is invalid";
for (const [literal, expected] of [
  ["'99' YEAR", "2123-01-10"], ["'099' YEAR", "2123-01-10"], ["'100' YEAR(3)", "2124-01-10"], ["'1' YEAR(9)", "2025-01-10"],
  ["'100' YEAR", TOO_LONG], ["'-100' YEAR", TOO_LONG], ["'1' YEAR(0)", TOO_LONG], ["'0' YEAR(0)", "2024-01-10"],
  ["'100' DAY(3)", "2024-04-19"], ["'5' DAY(1)", "2024-01-15"], ["'10000' DAY(5)", "2051-05-28"],
  ["'100' DAY", TOO_LONG], ["'+100' DAY", TOO_LONG], ["' 100 ' DAY", TOO_LONG], ["'15' DAY(1)", TOO_LONG],
  // Mois : comptés en années entières ; heures, minutes, secondes : en jours entiers.
  ["'100' MONTH", "2032-05-10"], ["'1199' MONTH", "2123-12-10"], ["'1200' MONTH", TOO_LONG], ["'1200' MONTH(3)", "2124-01-10"],
  ["'12' MONTH(1)", "2025-01-10"], ["'120' MONTH(1)", TOO_LONG],
  ["'48' HOUR", "2024-01-12"], ["'48' HOUR(1)", "2024-01-12"], ["'240' HOUR(1)", TOO_LONG],
  ["'2399' HOUR", "2024-04-18 23:00:00"], ["'2400' HOUR", TOO_LONG], ["'2400' HOUR(3)", "2024-04-19"],
  ["'90' MINUTE", "2024-01-10 01:30:00"], ["'143999' MINUTE", "2024-04-18 23:59:00"], ["'144000' MINUTE", TOO_LONG],
  ["'86400' SECOND", "2024-01-11"], ["'8639999' SECOND", "2024-04-18 23:59:59"], ["'8640000' SECOND", TOO_LONG],
  // Plusieurs champs : chacun dans ses bornes, avant la précision du premier.
  ["'100-2' YEAR(3) TO MONTH", "2124-03-10"], ["'100-2' YEAR TO MONTH", TOO_LONG], ["'1-11' YEAR TO MONTH", "2025-12-10"],
  ["'1-12' YEAR TO MONTH", "ORA-01843: An invalid month was specified."], ["'100-13' YEAR TO MONTH", "ORA-01843"],
  ["'1 23' DAY TO HOUR", "2024-01-11 23:00:00"], ["'1 24' DAY TO HOUR", "ORA-01850: hour must be between 0 and 23"],
  ["'100 25' DAY TO HOUR", "ORA-01850"], ["'100 10' DAY TO HOUR", TOO_LONG],
  ["'1 10:60' DAY TO MINUTE", "ORA-01851: minutes must be between 0 and 59"], ["'1 25:61' DAY TO MINUTE", "ORA-01850"],
  ["'1 10:10:60' DAY TO SECOND", "ORA-01852: seconds must be between 0 and 59"],
  ["'100:10' HOUR TO MINUTE", "2024-01-14 04:10:00"], ["'2400:10' HOUR TO MINUTE", TOO_LONG],
  ["'10:60' HOUR TO MINUTE", "ORA-01851"], ["'10:60' MINUTE TO SECOND", "ORA-01852"], ["'100:10' MINUTE TO SECOND", "2024-01-10 01:40:10"],
  // Décimales hors des secondes, texte illisible, précision hors de 0 à 9.
  ["'1.5' DAY", INVALID], ["'1.5' HOUR", INVALID], ["'1.5' MINUTE", INVALID], ["'1.5' MONTH", INVALID], ["'1.5' YEAR", INVALID],
  ["'x' DAY", INVALID], ["'' DAY", INVALID], ["'1 2' DAY", INVALID], ["'1' DAY(2) TO SECOND", INVALID],
  // Signe détaché, séparateurs des champs (espace après les jours, deux-points ensuite), SECOND(p, s).
  ["'- 5' YEAR", "2019-01-10"], ["'+ 5' DAY", "2024-01-15"], ["'-1 12:30' DAY TO MINUTE", "2024-01-08 11:30:00"],
  ["'1  2' DAY TO HOUR", "2024-01-11 02:00:00"], ["'1 2' HOUR TO MINUTE", INVALID], ["'1 2' MINUTE TO SECOND", INVALID],
  ["'1:59' DAY TO HOUR", INVALID], ["'100:1' DAY TO HOUR", INVALID], ["'1 100' MINUTE TO SECOND", INVALID],
  ["'30' SECOND(2, 1)", "2024-01-10 00:00:30"], ["'1 2:3:4' DAY(2) TO SECOND(1)", "2024-01-11 02:03:04"],
  ["'1' DAY(10)", "ORA-30088: datetime/interval precision is out of range"], ["'1' MONTH(10)", "ORA-30088"],
]) check(`SELECT d + INTERVAL ${literal} FROM f WHERE k = 1`, expected);

// À l'analyse : même sans aucune ligne lue, avant les noms, dans toute instruction.
for (const sql of [
  "SELECT d + INTERVAL '100' DAY FROM f WHERE k = 99", "SELECT COUNT(*) FROM f WHERE d > SYSDATE - INTERVAL '365' DAY",
  "SELECT zz + INTERVAL '100' DAY FROM f", "SELECT d + INTERVAL '100' DAY FROM nexistepas", "SELECT k + INTERVAL '100' DAY FROM f",
  "SELECT INTERVAL '100' DAY FROM f", "UPDATE f SET d = d + INTERVAL '100' DAY", "CREATE VIEW vv AS SELECT d + INTERVAL '100' DAY AS e FROM f",
  "CREATE TABLE t1 (d DATE DEFAULT SYSDATE + INTERVAL '100' DAY)", "CREATE TABLE t3 (d DATE, e DATE AS (d + INTERVAL '100' DAY))",
  "CREATE TABLE t2 (d DATE, CHECK (d > DATE '2024-01-01' + INTERVAL '100' DAY))",
]) check(sql, TOO_LONG);
check("SELECT '100' \"INTERVAL\", 'INTERVAL ''100'' DAY' x FROM f WHERE k = 1", "100|INTERVAL '100' DAY");
check("SELECT d + INTERVAL '50' YEAR * 3 FROM f WHERE k = 1", "2174-01-10");
check("SELECT d + NUMTODSINTERVAL(100, 'DAY') FROM f WHERE k = 1", "2024-04-19");

// ── Fenêtres ── [ORDER BY et cadre, SUM(n) des lignes k = 1 à 8 ou début de l'erreur]
const PREVIOUS = "BETWEEN 1 PRECEDING AND CURRENT ROW";
const DAY = [10, 110, 130, 40, 50, 130, 130, 110];
for (const [spec, expected] of [
  [`ORDER BY d RANGE ${PREVIOUS}`, DAY], ["ORDER BY d RANGE 1 PRECEDING", DAY],
  [`ORDER BY (d) RANGE ${PREVIOUS}`, DAY], [`ORDER BY d + 1 RANGE ${PREVIOUS}`, DAY],
  [`ORDER BY f.d ASC RANGE ${PREVIOUS}`, DAY], [`ORDER BY d NULLS FIRST RANGE ${PREVIOUS}`, DAY],
  ["ORDER BY d RANGE BETWEEN 24/24 PRECEDING AND CURRENT ROW", DAY], ["ORDER BY d RANGE BETWEEN (2 - 1) * 1 PRECEDING AND CURRENT ROW", DAY],
  ["ORDER BY d RANGE BETWEEN '1' PRECEDING AND CURRENT ROW", DAY],
  ["ORDER BY d RANGE BETWEEN 1 PRECEDING AND 1 FOLLOWING", [110, 140, 130, 40, 50, 130, 130, 140]],
  ["ORDER BY d RANGE BETWEEN 2 PRECEDING AND 1 PRECEDING", ["", 10, 10, 130, "", 130, 130, 10]],
  ["ORDER BY d RANGE BETWEEN 0.5 PRECEDING AND CURRENT ROW", [10, 100, 130, 40, 50, 130, 130, 100]],
  ["ORDER BY d RANGE BETWEEN 1/2 PRECEDING AND CURRENT ROW", [10, 100, 130, 40, 50, 130, 130, 100]],
  ["ORDER BY d RANGE BETWEEN 1 + 1 PRECEDING AND CURRENT ROW", [10, 110, 140, 170, 50, 130, 130, 110]],
  [`ORDER BY d DESC RANGE ${PREVIOUS}`, [110, 130, 30, 40, 50, 130, 130, 130]],
  ["PARTITION BY g ORDER BY d RANGE BETWEEN 2 PRECEDING AND CURRENT ROW", [10, 110, 30, 70, 50, 60, 70, 110]],
  ["ORDER BY d RANGE BETWEEN UNBOUNDED PRECEDING AND 1 FOLLOWING", [110, 140, 140, 180, 230, 360, 360, 140]],
  ["ORDER BY d RANGE BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING", [350, 220, 220, 180, 130, 130, 130, 220]],
  ["ORDER BY d RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW", [10, 110, 140, 180, 230, 360, 360, 110]],
  ["ORDER BY d RANGE BETWEEN CURRENT ROW AND 30 FOLLOWING", [180, 170, 70, 40, 50, 130, 130, 170]],
  [`ORDER BY TRUNC(d) RANGE ${PREVIOUS}`, [10, 140, 140, 40, 50, 130, 130, 140]],
  [`ORDER BY NVL(d, SYSDATE) RANGE ${PREVIOUS}`, DAY],
  ["ORDER BY n RANGE BETWEEN 10 PRECEDING AND CURRENT ROW", [10, 30, 50, 70, 90, 110, 130, 150]],
  // Refusés par Oracle, ou non simulés.
  [`ORDER BY d, k RANGE ${PREVIOUS}`, "ORA-30486: invalid window aggregation group in the window specification"],
  ["ORDER BY d, k RANGE BETWEEN CURRENT ROW AND 1 FOLLOWING", "ORA-30486"],
  ["ORDER BY d RANGE BETWEEN 1 FOLLOWING AND 1 PRECEDING", "ORA-30486"],
  [`ORDER BY g RANGE ${PREVIOUS}`, "ORA-00902: invalid datatype"], [`ORDER BY ts RANGE ${PREVIOUS}`, "ORA-00902"],
  [`ORDER BY TO_CHAR(d, 'YYYY') RANGE ${PREVIOUS}`, "ORA-00902"],
  ["ORDER BY d RANGE BETWEEN -1 PRECEDING AND CURRENT ROW", "ORA-01428"], ["ORDER BY d RANGE BETWEEN 1 - 2 PRECEDING AND CURRENT ROW", "ORA-01428"],
  ["ORDER BY d RANGE BETWEEN 1/0 PRECEDING AND CURRENT ROW", "ORA-01476: divisor is equal to zero"],
  ["ORDER BY d RANGE BETWEEN n PRECEDING AND CURRENT ROW", "non simulé"],
]) {
  check(`SELECT k, SUM(n) OVER (${spec}) FROM f ORDER BY k`,
    Array.isArray(expected) ? expected.map((v, i) => `${i + 1}|${v}`).join(" / ") : expected);
}
const COUNTS = "1|1 / 2|3 / 3|3 / 4|1 / 5|1 / 6|2 / 7|2 / 8|3";
check("SELECT k, COUNT(*) OVER w FROM f WINDOW w AS (ORDER BY d RANGE 1 PRECEDING) ORDER BY k", COUNTS);
check("WITH w AS (SELECT k, d FROM f) SELECT k, COUNT(*) OVER (ORDER BY d RANGE 1 PRECEDING) FROM w ORDER BY k", COUNTS);
check("SELECT k, c FROM (SELECT k, COUNT(*) OVER (ORDER BY j RANGE 1 PRECEDING) c FROM (SELECT k, d + 1 j FROM f)) ORDER BY k", COUNTS);
check("CREATE VIEW vw AS SELECT k, COUNT(*) OVER (ORDER BY d RANGE 1 PRECEDING) AS c FROM f", "");
check("SELECT k, c FROM vw ORDER BY k", COUNTS);
check("CREATE TABLE cw AS SELECT k, COUNT(*) OVER (ORDER BY d RANGE 1 PRECEDING) AS c FROM f", "");
check("SELECT k, c FROM cw ORDER BY k", COUNTS);
check("CREATE VIEW vx AS SELECT COUNT(*) OVER (ORDER BY g RANGE 1 PRECEDING) AS c FROM f", "ORA-00902");
check("SELECT d, SUM(COUNT(*)) OVER (ORDER BY d RANGE BETWEEN 1 PRECEDING AND CURRENT ROW) FROM f GROUP BY d ORDER BY d",
  "2024-01-10|1 / 2024-01-11|3 / 2024-01-11 12:00:00|3 / 2024-01-13|1 / 2024-03-01|1 / |2");

session.close();
console.log(`${fail ? "✗" : "✓"} Intervalles et fenêtres de dates : ${ok} réussis, ${fail} échec(s)`);
process.exit(fail ? 1 : 0);
