// Dates comme Oracle 23ai : conversions implicites d'une colonne DATE (format par défaut
// DD-MON-RR : comparaison, LIKE, ||, CONCAT, fonctions de texte, TO_DATE d'une date, DECODE, colonne
// de texte comparée à une date ; alias de table dérivée ou de CTE qui n'est pas une date), lecture de TO_DATE (séparateur absent, MM nommé, J), éléments de TO_CHAR (WW, IW, W,
// YEAR, TH, SP, SPTH) et NLS_DATE_LANGUAGE=FRENCH. Chaque valeur attendue est celle d'Oracle
// (sonde « Dates : conversions implicites… » de scripts/oracle-session-probes.json).
// node scripts/test-oracle-dates.mjs
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { translateOracle } from "../templates/web-td/js/oracle-translate.js";
import { setupOracle } from "../templates/web-td/js/oracle-install.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });

export const SETUP = `CREATE TABLE fd (k NUMBER PRIMARY KEY, v NUMBER, d DATE, h DATE, t VARCHAR2(20));
INSERT INTO fd VALUES (1, 10, TO_DATE('2024-01-01 09:05:00', 'YYYY-MM-DD HH24:MI:SS'), TO_DATE('18:30', 'HH24:MI'), 'abc');
INSERT INTO fd VALUES (2, 20240115, TO_DATE('1985-06-30', 'YYYY-MM-DD'), TO_DATE('07:00', 'HH24:MI'), '30-JUN-85');
CREATE TABLE ev (k NUMBER, d DATE, ts TIMESTAMP);
INSERT INTO ev VALUES (1, DATE '2024-01-01', TIMESTAMP '2024-01-01 10:30:00');
INSERT INTO ev VALUES (2, DATE '2024-03-15', TIMESTAMP '2024-03-15 23:59:59')`;

// [requête, lignes attendues ou code d'Oracle]
export const CASES = [
  ["SELECT k FROM fd WHERE d = '01-JAN-24'", []],
  ["SELECT k FROM fd WHERE d = '2024-01-01'", "ORA-01861"],
  ["SELECT k FROM fd WHERE d = '01/01/2024'", "ORA-01843"],
  ["SELECT k FROM fd WHERE d > '01-JAN-90' ORDER BY k", [[1]]],
  ["SELECT k FROM fd WHERE d BETWEEN '01-JAN-24' AND '31-DEC-24'", [[1]]],
  ["SELECT k FROM fd WHERE d BETWEEN '2024-01-01' AND '2024-12-31'", "ORA-01861"],
  ["SELECT k FROM fd WHERE d IN ('01-JAN-24', '30-JUN-85') ORDER BY k", [[2]]],
  ["SELECT k FROM fd WHERE d IN ('2024-01-01')", "ORA-01861"],
  ["SELECT k FROM fd WHERE '01-JAN-24' = d", []],
  ["SELECT k FROM fd WHERE d LIKE '%JUN%'", [[2]]],
  ["SELECT k FROM fd WHERE d LIKE '2024%'", []],
  ["SELECT k FROM fd WHERE d NOT LIKE '%JUN%'", [[1]]],
  ["SELECT d || '!' FROM fd ORDER BY k", [["01-JAN-24!"],["30-JUN-85!"]]],
  ["SELECT SUBSTR(d, 4, 3), LENGTH(d), UPPER(d), INSTR(d, 'J') FROM fd ORDER BY k", [["JAN",9,"01-JAN-24",4],["JUN",9,"30-JUN-85",4]]],
  ["SELECT TO_CHAR(TO_DATE(d), 'YYYY-MM-DD HH24:MI:SS') FROM fd ORDER BY k", [["2024-01-01 00:00:00"],["1985-06-30 00:00:00"]]],
  ["SELECT TO_CHAR(TO_DATE(d, 'DD/MM/YYYY'), 'YYYY-MM-DD') FROM fd ORDER BY k", [["0024-01-01"],["0085-06-30"]]],
  ["SELECT TO_CHAR(TO_DATE(d, 'DD/MM/YY'), 'YYYY-MM-DD') FROM fd ORDER BY k", [["2024-01-01"],["2085-06-30"]]],
  ["SELECT TO_DATE(d, 'YYYY-MM-DD') FROM fd", "ORA-01858"],
  ["SELECT TO_DATE(h, 'HH24:MI') FROM fd", "ORA-01858"],
  ["SELECT k FROM fd WHERE d = TO_DATE(d) ORDER BY k", [[2]]],
  ["SELECT TO_CHAR(TO_DATE(v, 'YYYYMMDD'), 'YYYY-MM-DD') FROM fd WHERE k = 2", [["2024-01-15"]]],
  ["SELECT TO_DATE(v) FROM fd WHERE k = 1", "ORA-01840"],
  ["SELECT TO_DATE('2024-01-15') FROM DUAL", "ORA-01861"],
  ["SELECT TO_DATE('2024/01/15') FROM DUAL", "ORA-01861"],
  ["SELECT TO_DATE('123-JAN-24') FROM DUAL", "ORA-01861"],
  ["SELECT TO_DATE('01-01-24') FROM DUAL", "ORA-01843"],
  ["SELECT TO_DATE('JAN-01-24') FROM DUAL", "ORA-01858"],
  ["SELECT TO_DATE('01-JAN-24 10:30') FROM DUAL", "ORA-01830"],
  ["SELECT TO_CHAR(TO_DATE('15JAN24'), 'YYYY-MM-DD') FROM DUAL", [["2024-01-15"]]],
  ["SELECT TO_CHAR(TO_DATE('1501-24', 'DD-MM-YY'), 'YYYY-MM-DD') FROM DUAL", [["2024-01-15"]]],
  ["SELECT TO_CHAR(TO_DATE('01-JANUARY-24'), 'YYYY-MM-DD') FROM DUAL", [["2024-01-01"]]],
  ["SELECT TO_CHAR(TO_DATE('01/JAN/2024', 'DD/MM/YYYY'), 'YYYY-MM-DD') FROM DUAL", [["2024-01-01"]]],
  ["SELECT TO_DATE('01/xx/2024', 'DD/MM/YYYY') FROM DUAL", "ORA-01858"],
  ["SELECT TO_CHAR(TO_DATE('2460311', 'J'), 'YYYY-MM-DD') FROM DUAL", [["2024-01-01"]]],
  ["SELECT TO_CHAR(d, 'J') FROM fd ORDER BY k", [["2460311"],["2446247"]]],
  ["SELECT TO_CHAR(d, 'DDD WW IW Q W') FROM fd ORDER BY k", [["001 01 01 1 1"],["181 26 26 2 5"]]],
  ["SELECT TO_CHAR(DATE '2024-12-31', 'WW IW W') || ' ' || TO_CHAR(DATE '2021-01-03', 'WW IW W') FROM DUAL", [["53 01 5 01 53 1"]]],
  ["SELECT TO_CHAR(d, 'DDth Ddth ddth') FROM fd ORDER BY k", [["01ST 01st 01st"],["30TH 30th 30th"]]],
  ["SELECT TO_CHAR(d, 'DDsp Ddsp ddsp') FROM fd ORDER BY k", [["ONE One one"],["THIRTY Thirty thirty"]]],
  ["SELECT TO_CHAR(d, 'Ddspth DDDsp') FROM fd ORDER BY k", [["First ONE"],["Thirtieth ONE HUNDRED EIGHTY-ONE"]]],
  ["SELECT TO_CHAR(d, 'Year YEAR year') FROM fd ORDER BY k", [["Twenty Twenty-Four TWENTY TWENTY-FOUR twenty twenty-four"],["Nineteen Eighty-Five NINETEEN EIGHTY-FIVE nineteen eighty-five"]]],
  ["SELECT TO_CHAR(DATE '2005-06-30', 'Year') || '/' || TO_CHAR(DATE '1900-06-30', 'Year') || '/' || TO_CHAR(DATE '2010-01-01', 'Year') FROM DUAL", [["Two Thousand Five/One Thousand Nine Hundred/Twenty Ten"]]],
  ["SELECT TO_CHAR(DATE '2024-03-21', 'DDth') || TO_CHAR(DATE '2024-03-12', 'DDth') || TO_CHAR(DATE '2024-03-23', 'fmDdth') FROM DUAL", [["21ST12TH23rd"]]],
  ["SELECT '[' || TO_CHAR(d, 'Day DD Month YYYY', 'NLS_DATE_LANGUAGE=FRENCH') || ']' FROM fd ORDER BY k", [["[Lundi    01 Janvier   2024]"],["[Dimanche 30 Juin      1985]"]]],
  ["SELECT '[' || TO_CHAR(d, 'fmDay DD Month YYYY', 'nls_date_language = french') || ']' FROM fd ORDER BY k", [["[Lundi 1 Janvier 2024]"],["[Dimanche 30 Juin 1985]"]]],
  ["SELECT '[' || TO_CHAR(d, 'MON Mon DY Dy', 'NLS_DATE_LANGUAGE=FRENCH') || ']' FROM fd ORDER BY k", [["[JANV. Janv. LUN. Lun.]"],["[JUIN  Juin  DIM. Dim.]"]]],
  ["SELECT '[' || TO_CHAR(d, 'Day', 'NLS_DATE_LANGUAGE=AMERICAN') || ']' FROM fd ORDER BY k", [["[Monday   ]"],["[Sunday   ]"]]],
  ["SELECT TO_CHAR(d, 'Day', 'FRENCH') FROM fd", "ORA-12702"],
  ["SELECT TO_CHAR(TO_DATE('15 février 2024', 'DD MONTH YYYY', 'NLS_DATE_LANGUAGE=FRENCH'), 'YYYY-MM-DD') FROM DUAL", [["2024-02-15"]]],
  ["SELECT TO_CHAR(TO_DATE('15 févr. 2024', 'DD MON YYYY', 'NLS_DATE_LANGUAGE=FRENCH'), 'YYYY-MM-DD') FROM DUAL", [["2024-02-15"]]],
  ["SELECT TO_CHAR(TO_DATE('mardi 5 mars 2024', 'DAY DD MONTH YYYY', 'NLS_DATE_LANGUAGE=FRENCH'), 'YYYY-MM-DD') FROM DUAL", [["2024-03-05"]]],
  ["SELECT TO_DATE('15 february 2024', 'DD MONTH YYYY', 'NLS_DATE_LANGUAGE=FRENCH') FROM DUAL", "ORA-01843"],
  ["SELECT TO_DATE('15 FEVRIER 2024', 'DD MONTH YYYY', 'NLS_DATE_LANGUAGE=FRENCH') FROM DUAL", "ORA-01843"],
  ["SELECT '[' || TO_CHAR(d, 'DD|MM!YY(DD)') || ']' FROM fd ORDER BY k", [["[0101!24(01)]"],["[3006!85(30)]"]]],
  ["SELECT TO_CHAR(d, 'DDéMM') FROM fd", "ORA-01821"],
  ["SELECT * FROM (SELECT t AS d FROM fd) WHERE d = 'abc'", [["abc"]]],
  ["SELECT x.d FROM (SELECT t d FROM fd) x WHERE x.d = 'abc'", [["abc"]]],
  ["WITH c AS (SELECT t AS d FROM fd) SELECT d FROM c WHERE d = 'abc'", [["abc"]]],
  ["SELECT TO_CHAR(TO_DATE(d, 'YYYY-MM-DD'), 'YYYY-MM-DD') FROM (SELECT '2024-01-01' d FROM dual)", [["2024-01-01"]]],
  ["SELECT k FROM fd WHERE TRUNC(d) = '30-JUN-85'", [[2]]],
  ["SELECT k FROM fd WHERE d + 1 = '01-JUL-85'", [[2]]],
  ["SELECT k FROM fd WHERE d - 1 = '29-JUN-85'", [[2]]],
  ["SELECT k FROM fd WHERE TO_DATE(d) BETWEEN '01-JAN-80' AND '01-JAN-90'", [[2]]],
  ["SELECT COUNT(*) FROM fd HAVING MIN(d) = '30-JUN-85'", [[2]]],
  ["SELECT k FROM fd WHERE NVL(d, SYSDATE) = '30-JUN-85'", [[2]]],
  ["SELECT k FROM fd WHERE ADD_MONTHS(d, 1) = '30-JUL-85'", []],
  ["SELECT k, CASE d WHEN '30-JUN-85' THEN 'a' ELSE 'b' END FROM fd ORDER BY k", "ORA-00932"],
  ["SELECT k, DECODE(d, '30-JUN-85', 'a', 'b') FROM fd ORDER BY k", [[1,"b"],[2,"a"]]],
  ["SELECT k FROM fd WHERE d = t", "ORA-01858"],
  ["SELECT k FROM fd WHERE t = d", "ORA-01858"],
  ["SELECT CONCAT(d, 'x') FROM fd WHERE k = 2", [["30-JUN-85x"]]],
  ["SELECT NVL(d, SYSDATE) || 'x' FROM fd WHERE k = 2", [["30-JUN-85x"]]],
  ["SELECT UPPER(d), LOWER(d) FROM fd WHERE k = 2", [["30-JUN-85","30-jun-85"]]],
  ["SELECT TO_CHAR(TO_DATE(TRUNC(d)), 'YYYY-MM-DD') FROM fd WHERE k = 2", [["1985-06-30"]]],
  ["SELECT TO_CHAR(TO_DATE(d + 1), 'YYYY-MM-DD') FROM fd WHERE k = 2", [["1985-07-01"]]],
  ["SELECT TO_CHAR(TO_DATE((d)), 'YYYY-MM-DD') FROM fd WHERE k = 2", [["1985-06-30"]]],
  ["SELECT TO_CHAR(TO_DATE(DATE '2024-01-15'), 'YYYY-MM-DD') FROM dual", [["2024-01-15"]]],
  ["SELECT k FROM fd WHERE d IN (DATE '1985-06-30')", [[2]]],
  ["SELECT k FROM fd WHERE d = DATE '1985-06-30'", [[2]]],
  ["SELECT k FROM fd WHERE d BETWEEN DATE '1985-01-01' AND DATE '1985-12-31'", [[2]]],
  ["SELECT k FROM fd WHERE \"D\" = '30-JUN-85'", [[2]]],
  ["SELECT k FROM fd WHERE d IN ('30-JUN-85', '2024-01-01')", "ORA-01861"],
  ["SELECT COUNT(*) FROM fd WHERE d > SYSDATE - 100000", [[2]]],
  ["SELECT k FROM fd WHERE d - d = 0 ORDER BY k", [[1],[2]]],
  ["SELECT k FROM fd f WHERE EXISTS (SELECT 1 FROM dual WHERE f.d = '30-JUN-85')", [[2]]],
  ["SELECT k FROM fd WHERE k IN (SELECT k FROM fd WHERE d = '30-JUN-85')", [[2]]],
  ["SELECT k FROM fd WHERE TO_CHAR(d, 'YYYY') = '1985'", [[2]]],
  ["SELECT k FROM fd WHERE d = '30-JUN-85' AND t = '30-JUN-85'", [[2]]],
  ["SELECT k FROM fd WHERE MONTHS_BETWEEN(d, '01-JAN-85') > 5 ORDER BY k", [[1],[2]]],
  ["SELECT TO_CHAR(ADD_MONTHS('01-JAN-85', 1), 'YYYY-MM-DD'), TO_CHAR(LAST_DAY('01-FEB-24'), 'YYYY-MM-DD') FROM dual", [["1985-02-01","2024-02-29"]]],
  ["SELECT k, CASE d WHEN DATE '1985-06-30' THEN 'a' ELSE 'b' END FROM fd ORDER BY k", [[1,"b"],[2,"a"]]],
  ["SELECT CASE k WHEN 'x' THEN 'a' END FROM fd", "ORA-00932"],
  ["SELECT k, DECODE(d, DATE '1985-06-30', 'a', 'b') FROM fd ORDER BY k", [[1,"b"],[2,"a"]]],
  ["SELECT k FROM fd WHERE DECODE(t, 'abc', d) = '01-JAN-24'", []],
  ["SELECT x.d2 FROM (SELECT k AS d2 FROM fd WHERE d = '30-JUN-85') x", [[2]]],
  ["SELECT x.k FROM (SELECT k, d FROM fd) x WHERE x.d = '30-JUN-85'", [[2]]],
  ["SELECT k FROM (SELECT k, d FROM fd) WHERE d = '30-JUN-85'", [[2]]],
  ["SELECT k FROM (SELECT k, d dd FROM fd) WHERE dd = '30-JUN-85'", [[2]]],
  ["SELECT k FROM (SELECT * FROM fd) WHERE d = '30-JUN-85'", [[2]]],
  ["SELECT k FROM (SELECT f.* FROM fd f) WHERE d = '30-JUN-85'", [[2]]],
  ["WITH w AS (SELECT k, d FROM fd) SELECT k FROM w WHERE d = '30-JUN-85'", [[2]]],
  ["WITH w (a, b) AS (SELECT k, d FROM fd) SELECT a FROM w WHERE b = '30-JUN-85'", [[2]]],
  ["WITH w AS (SELECT k, d FROM fd), v AS (SELECT * FROM w) SELECT k FROM v WHERE d = '30-JUN-85'", [[2]]],
  ["SELECT k FROM fd WHERE EXISTS (SELECT 1 FROM DUAL WHERE d = '30-JUN-85')", [[2]]],
  ["SELECT k, (SELECT 'x' FROM DUAL WHERE d = '30-JUN-85') FROM fd ORDER BY k", [[1,null],[2,"x"]]],
  ["SELECT k FROM (SELECT k, d FROM fd UNION ALL SELECT k, d FROM fd) WHERE d = '30-JUN-85'", [[2],[2]]],
  ["SELECT SUBSTR(d, 1, 6) FROM (SELECT d FROM fd WHERE k = 2)", [["30-JUN"]]],
  ["SELECT k FROM (SELECT t AS d, k FROM fd) WHERE d = 'abc'", [[1]]],
  ["SELECT k FROM ev WHERE d > TIMESTAMP '2024-02-01 00:00:00'", [[2]]],
  ["SELECT TO_CHAR(TIMESTAMP '2024-01-01 10:30:00', 'YYYY-MM-DD HH24:MI:SS') FROM dual", [["2024-01-01 10:30:00"]]],
  ["SELECT TO_CHAR(d + INTERVAL '2' DAY, 'YYYY-MM-DD') FROM ev ORDER BY k", [["2024-01-03"],["2024-03-17"]]],
  ["SELECT TO_CHAR(d - INTERVAL '1' MONTH, 'YYYY-MM-DD') FROM ev ORDER BY k", [["2023-12-01"],["2024-02-15"]]],
  ["SELECT TO_CHAR(d + INTERVAL '3' HOUR, 'YYYY-MM-DD HH24:MI') FROM ev ORDER BY k", [["2024-01-01 03:00"],["2024-03-15 03:00"]]],
  ["SELECT TO_CHAR(d + INTERVAL '1' YEAR, 'YYYY-MM-DD') FROM ev ORDER BY k", [["2025-01-01"],["2025-03-15"]]],
  ["SELECT TO_CHAR(d + INTERVAL '90' MINUTE, 'YYYY-MM-DD HH24:MI') FROM ev ORDER BY k", [["2024-01-01 01:30"],["2024-03-15 01:30"]]],
  ["SELECT k FROM ev WHERE d BETWEEN DATE '2024-03-01' - INTERVAL '10' DAY AND DATE '2024-03-31'", [[2]]],
  ["SELECT TO_CHAR(DATE '2024-01-31' + INTERVAL '1' MONTH, 'YYYY-MM-DD') FROM dual", "ORA-01839"],
  ["SELECT TO_CHAR(ts + INTERVAL '1' DAY, 'YYYY-MM-DD HH24:MI:SS') FROM ev ORDER BY k", [["2024-01-02 10:30:00"],["2024-03-16 23:59:59"]]],
  ["SELECT k FROM ev WHERE ts < TIMESTAMP '2024-03-15 23:00:00'", [[1]]],
  ["SELECT TO_CHAR(d + INTERVAL '1-2' YEAR TO MONTH, 'YYYY-MM-DD') FROM ev ORDER BY k", [["2025-03-01"],["2025-05-15"]]],
  ["SELECT TO_CHAR(d + INTERVAL '1 12:00:00' DAY TO SECOND, 'YYYY-MM-DD HH24:MI') FROM ev ORDER BY k", [["2024-01-02 12:00"],["2024-03-16 12:00"]]],
  ["SELECT k FROM ev WHERE d = TIMESTAMP '2024-01-01 00:00:00'", [[1]]],
];

let ok = 0;
for (const [sql, want] of CASES) {
  const db = new SQL.Database();
  setupOracle(db);
  for (const s of SETUP.split(";\n")) db.run(translateOracle(s));
  const r = runOracle(db, sql);
  db.close();
  const got = r.error ? (/^ORA-\d+/.exec(r.error)?.[0] ?? r.error) : r.rows;
  if (JSON.stringify(got) === JSON.stringify(want)) { ok++; continue; }
  console.log(`✗ ${sql}\n  obtenu : ${JSON.stringify(r.error ?? r.rows)}\n  attendu : ${JSON.stringify(want)}`);
}
console.log(`${ok}/${CASES.length} OK - dates comme Oracle`);
if (ok !== CASES.length) process.exit(1);
