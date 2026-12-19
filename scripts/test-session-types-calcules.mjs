// test-session-types-calcules.mjs - Type des colonnes calculées d'un CREATE TABLE … AS SELECT et d'une
// vue : fonctions numériques, de date et de texte, TO_CHAR avec un format, NVL2, GREATEST, fonctions
// analytiques, constantes calculées à la compilation. Types relevés sous Oracle 23ai (comparés à Oracle
// par verify-oracle-session, sonde « Types des colonnes calculées » d'oracle-session-probes.json).
//   node scripts/test-session-types-calcules.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));
const { Checker } = await import(join(ROOT, "templates/web-td/js/oracle-checks.js"));
const { checkTypes, TYPES: TYPE_KEY } = await import(join(ROOT, "templates/web-td/js/oracle-types.js"));

let pass = 0, fail = 0;
const check = (label, got, expected) => {
  if (got === expected) pass++;
  else { fail++; console.log(`  ✗ ${label}\n      obtenu : ${got}\n      attendu : ${expected}`); }
};

const SETUP = [
  "CREATE TABLE ea (id NUMBER PRIMARY KEY, s VARCHAR2(10), c CHAR(4), n NUMBER(5,2), i NUMBER(4), d DATE, nn NUMBER(3) NOT NULL, big VARCHAR2(3000), bd BINARY_DOUBLE, f FLOAT, bf BINARY_FLOAT)",
  "INSERT INTO ea VALUES (1, '7', 'ab', 12.34, 7, DATE '2026-01-15', 3, 'x', 1.5, 2.5, 0.5)",
];

// [type d'Oracle, expressions qui le rendent]
const TYPES = [
  // NULL calculé : NULL + 1 est un nombre, NULL || NULL n'a pas de type, et le premier résultat fixe celui des autres.
  ["NUMBER", ["NVL(NULL + 1, 2)", "NVL(NULL || NULL, 2)", "NVL(LENGTH(NULL), 0)", "(NULL + 1) + n", "CASE WHEN id = 1 THEN NULL || NULL ELSE 2 END",
    "CASE WHEN id = 1 THEN n ELSE NULL + 1 END", "DECODE(id, 1, NULL + 1, 2)", "NVL((SELECT NULL FROM dual), 2)", "LAG(NULL + 1, 1, 0) OVER (ORDER BY id)"]],
  ["DATE", ["NVL(NULL || NULL, d)", "CASE WHEN id = 1 THEN d ELSE NULL + 1 END", "COALESCE(NULL || NULL, d)", "NVL(d, NULL + 1)"]],
  ["CHAR(3)", ["COALESCE(NULL || NULL, 'abc')"]],
  ["CHAR(1)", ["CASE WHEN id = 1 THEN (NULL) ELSE 'a' END", "CASE WHEN id = 1 THEN 'a' ELSE NULL + 1 END"]],
  ["VARCHAR2(1)", ["DECODE(id, 1, NULL, 2)", "DECODE(id, 1, NULL || NULL, 'a')", "LAG(NULL, 1, 2) OVER (ORDER BY id)"]],
  ["VARCHAR2(10)", ["(NULL + 1) || s", "NVL(NULL || NULL, s)", "CASE WHEN id = 1 THEN s ELSE NULL + 1 END"]],
  ["VARCHAR2(18)", ["DECODE(id, 1, NULL, d)", "DECODE(id, 1, NULL || NULL, d)", "NVL('', d)", "GREATEST(NULL, d)"]],
  ["VARCHAR2(40)", ["DECODE(id, 1, NULL, n)"]],
  // CASE dont la condition ou un résultat contient un calcul ou une concaténation.
  ["NUMBER", ["CASE WHEN n + 1 > 2 THEN 1 ELSE 0 END", "CASE WHEN id = 1 THEN n + 1 ELSE 2 END", "CASE WHEN id = 1 THEN -n END",
    "CASE WHEN id = 1 THEN n * 2 ELSE n END", "CASE WHEN id = 1 THEN d - d ELSE 1 END", "CASE WHEN id = 1 THEN n END + 1"]],
  ["NUMBER(5,2)", ["CASE WHEN id = 1 THEN +n ELSE n END"]],
  ["DATE", ["CASE WHEN id = 1 THEN d + 1 ELSE d END", "CASE WHEN id = 1 THEN d ELSE d + 1 END"]],
  ["CHAR(8)", ["CASE WHEN id = 1 THEN c || c ELSE 'abcdefgh' END"]],
  ["VARCHAR2(2)", ["CASE WHEN id = 1 THEN 'a' || 'b' ELSE 'c' END", "CASE id + 1 WHEN 2 THEN 'ab' ELSE 'c' END",
    "UPPER(CASE WHEN id + 1 = 1 THEN 'ab' ELSE 'c' END)", "TRIM(' ' FROM CASE WHEN id = 1 THEN 'a' || 'b' ELSE 'c' END)"]],
  ["VARCHAR2(8)", ["CASE WHEN id = 1 THEN c || c ELSE 'abc' END"]],
  ["VARCHAR2(10)", ["NVL(CASE WHEN n + 1 > 1 THEN s END, 'x')"]],
  ["VARCHAR2(11)", ["CASE WHEN id = 1 THEN s || 'z' ELSE s END"]],
  ["VARCHAR2(14)", ["CASE WHEN id = 1 THEN s || c END"]],
  ["VARCHAR2(41)", ["CASE WHEN id = 1 THEN 'a' || n ELSE 'b' END"]],
  ["VARCHAR2(10)", [
    "+s", "NVL2(s, s, c)", "REPLACE(s, NULL, NULL)", "TRIM('x' FROM s)", "TRIM(LEADING 'x' FROM s)",
    "TRIM(BOTH FROM s)", "TO_CHAR(d, 'DD/MM/YYYY')", "TO_CHAR(d, 'YYYY-MM-DD')", "TO_CHAR(s)", "GREATEST(s, 1)",
    "GREATEST(s)", "GREATEST(s, NULL)", "GREATEST(NULL, s)", "MIN(s) OVER ()", "LAG(s) OVER (ORDER BY id)",
    "FIRST_VALUE(s) OVER (ORDER BY id)", "NVL(s, 1)", "COALESCE(s, 'x')",
    "TO_CHAR(d, 'DD/MM/YYYY', 'NLS_DATE_LANGUAGE=FRENCH')", "LAG(s, 1, NULL) OVER (ORDER BY id)",
    "LAG(s) IGNORE NULLS OVER (ORDER BY id)", "FIRST_VALUE(s IGNORE NULLS) OVER (ORDER BY id)",
    "LAG(s, 1, 2) OVER (ORDER BY id)", "NVL2(s, c, s)", "NULLIF(s, NULL)", "NVL(NULL, s)", "+TRIM(s)",
    "LTRIM(s, NULL)", "TRIM(NULL FROM s)", "TO_CHAR(n, '$9,999.99')", "LEAD(s, 2, 'x') OVER (ORDER BY id)",
    "NVL(LAG(s) OVER (ORDER BY id), 'x')",
  ]],
  ["CHAR(4)", [
    "+c", "TO_CHAR(c)", "LAST_VALUE(c) OVER (ORDER BY id)", "MAX(c) OVER ()", "MAX(c)", "COALESCE(c, c)",
    "COALESCE(NULL, c)",
  ]],
  ["VARCHAR2(3)", [
    "NVL2(s, 'a', 'bcd')", "INITCAP('abc')", "SUBSTR('abcdef', 2, 3)", "LPAD('a', 3)", "RPAD('a', 3, 'x')",
    "TO_CHAR(d, 'DDD')", "TO_CHAR(n, '09')", "GREATEST('a', 'bcd')", "CAST('abcdef' AS VARCHAR2(3))",
    "TO_CHAR(d, 'YYY')", "TO_CHAR(-12)", "NVL2('a', 'abc', 'b')", "NVL('', 'abc')", "TO_CHAR(12) || 'a'",
    "LPAD(UPPER('a'), 3)", "12 || 'a'", "TO_CHAR(d, 'D/Q')", "TO_CHAR(n, 'FM99')", "UPPER(CAST(s AS VARCHAR2(3)))",
  ]],
  ["VARCHAR2(1)", [
    "NVL2(s, 'a', 'b')", "TRIM(' a ')", "TO_CHAR(d, 'Q')", "TO_CHAR(d, 'D')", "GREATEST('a', 'b')",
    "TO_CHAR(d, 'Y')", "TO_CHAR(d, 'W')", "TO_CHAR(n, '')", "TO_CHAR(1+1)", "NVL2(s, 'a', 1)",
    "TRIM('x' FROM 'xax')", "TRIM(UPPER(' a '))", "CASE WHEN id = 1 THEN TRIM(' a ') ELSE 'b' END",
    "NVL(TRIM(' a '), 'zz')", "COALESCE('a', 'bc')",
  ]],
  ["NUMBER", [
    "NVL2(s, n, i)", "NVL2(s, n, n)", "NVL2(s, 1, 2)", "ROUND(s)", "ABS(s)", "MOD(s, 2)", "TRUNC(s)", "CEIL(s)",
    "SIGN(bd)", "ROUND(f)", "ABS(f)", "ROUND(bd, 1)", "NULLIF(f, 1)", "GREATEST(f, 1)", "GREATEST(1, s)",
    "GREATEST(n, NULL)", "LEAST(1, 2)", "GREATEST(n)", "NULLIF(1, 2)", "NULLIF(SUM(i), 0)", "NULLIF(nn, 0)",
    "ROW_NUMBER() OVER (ORDER BY id)", "RANK() OVER (ORDER BY id)", "DENSE_RANK() OVER (ORDER BY id)",
    "COUNT(*) OVER ()", "SUM(n) OVER ()", "AVG(n) OVER (PARTITION BY s)", "MAX(n) OVER ()",
    "LAG(i) OVER (ORDER BY id)", "LEAD(n, 1, 0) OVER (ORDER BY id)", "FIRST_VALUE(i) OVER (ORDER BY id)",
    "NTILE(2) OVER (ORDER BY id)", "RATIO_TO_REPORT(n) OVER ()", "PERCENT_RANK() OVER (ORDER BY id)",
    "CUME_DIST() OVER (ORDER BY id)", "NTH_VALUE(i, 1) OVER (ORDER BY id)", "LAG(nn) OVER (ORDER BY id)",
    "ROW_NUMBER() OVER (ORDER BY id) + 1", "MEDIAN(n)", "MEDIAN(n) OVER ()", "LAG(i, 1, 0) OVER (ORDER BY id)",
    "CAST(bd AS NUMBER)", "CAST('12' AS NUMBER)", "EXTRACT(MONTH FROM SYSDATE)", "SUM(LENGTH(s))",
    "COUNT(DISTINCT s)", "SIN(1)", "LENGTH(bd)", "NVL(SUM(n), 0)", "NVL(n, '0')", "ROUND(12.5)", "MEDIAN(i)",
    "ROUND('12')", "MOD(5, 2)", "GREATEST(n, s)", "TO_NUMBER(bd)", "TO_NUMBER(bf)", "LAG(f) OVER (ORDER BY id)",
    "FIRST_VALUE(f) OVER (ORDER BY id)", "FIRST_VALUE(nn) OVER (ORDER BY id)", "LAG(n, 1, '2') OVER (ORDER BY id)",
    "NVL2(s, 1, '2')", "NVL2(s, NULL, 1)", "NVL2(s, i, i)", "NULLIF(f, f)", "NVL(n, s)", "+(n + 1)", "+5", "-s",
    "-5", "COALESCE(n, n)", "COALESCE(i, i)", "COALESCE(f, f)", "COALESCE(i, nn)", "COALESCE(NULL, i)", "NVL(i, i)",
    "NVL(f, f)", "NVL(i, NULL)", "s + 1", "s * 2", "s - s", "n + NULL", "f + 1", "1 + 1", "SQRT(s)", "POWER(s, 2)",
    "INSTR(s, NULL)", "SUM(NULL)", "COUNT(NULL)", "ROUND(n, NULL)", "MONTHS_BETWEEN(d, NULL)",
    "EXTRACT(YEAR FROM NULL)", "DECODE(s, 'a', LENGTH(s), 0)", "SUM(LENGTH(s)) / COUNT(*)",
    "ROUND(AVG(LENGTH(s)), 1)", "ROUND((SYSDATE - d) / 365)", "TRUNC(MONTHS_BETWEEN(SYSDATE, d) / 12)",
    "EXTRACT(YEAR FROM d) + 1", "(SELECT MAX(ROUND(n)) FROM ea)", "ROUND(n, i)", "TRUNC(i / 2)", "MOD(i, nn)",
    "RANK() OVER (PARTITION BY s ORDER BY n DESC)", "SUM(i) OVER (ORDER BY id ROWS UNBOUNDED PRECEDING)",
    "ROUND(RATIO_TO_REPORT(n) OVER (), 2)", "COUNT(*) OVER (PARTITION BY s) * 2", "n - LAG(n) OVER (ORDER BY id)",
    "GREATEST(i, LENGTH(s))",
  ]],
  ["DATE", [
    "NVL2(s, d, d)", "GREATEST(d, SYSDATE)", "GREATEST(d, '01-JAN-26')", "MAX(d) OVER ()",
    "LAG(d) OVER (ORDER BY id)", "MEDIAN(d)", "CURRENT_DATE", "NVL(d, SYSDATE)", "TRUNC(d, NULL)",
    "GREATEST(d, NULL)", "TO_DATE(NULL)", "LAST_DAY('01-JAN-26')", "ROUND(SYSDATE)",
    "LAG(d, 1, SYSDATE) OVER (ORDER BY id)", "NVL2(s, d, NULL)", "NVL2(s, NULL, d)", "NVL2(s, d, '01-JAN-26')",
    "NULLIF(d, SYSDATE)", "NVL(d, '01-JAN-26')", "COALESCE(d, SYSDATE)", "d + NULL", "d + '1'", "d - s",
    "ADD_MONTHS(NULL, 1)", "LAST_DAY(NULL)", "DATE '2026-01-15'", "DATE '2026-01-15' + 1",
    "TRUNC(DATE '2026-01-15')", "CAST(d AS DATE)",
  ]],
  ["VARCHAR2(4)", [
    "NVL2(s, c, c)", "REPLACE(UPPER('abc'), 'A', 'bb')", "TO_CHAR(d, 'YYYY')", "TO_CHAR(n, '999')",
    "TO_CHAR(d, 'DDTH')", "GREATEST(c, c)", "LEAST(c, 'ab')", "LAG(c) OVER (ORDER BY id)",
    "LAG(c, 1, 'ab') OVER (ORDER BY id)", "TO_CHAR(d, 'RRRR')", "TO_CHAR(d, 'RM')", "TO_CHAR(d, 'A.M.')",
    "TO_CHAR(d, 'DD\"é\"')", "TO_CHAR(s, '999')", "TO_CHAR(n, '999MI')", "TO_CHAR(n, 'S999')", "TO_CHAR(n, 'B999')",
    "TO_CHAR(12, '999')", "TO_CHAR(bd, '999')", "NVL(c, 'ab')", "NVL(c, 1)", "INITCAP(c)", "RTRIM(c, 'a')",
    "TRIM(c)", "SUBSTR('abc', i, 1)", "RPAD(' ', 4, '-')", "LPAD('é', 3)", "COALESCE(c, 'ab')", "NVL(c, c)",
    "NVL(NULL, c)", "TO_CHAR(NULL, '999')", "TO_CHAR(d, ' DD ')", "TO_CHAR(d, 'P.M.')", "TO_CHAR(d, 'HH24MI')",
    "TO_CHAR(SYSDATE, 'YYYY')", "TO_CHAR(SUM(n), '999')", "CAST(s AS VARCHAR2(3)) || 'a'",
    "CASE WHEN id = 1 THEN SUBSTR(s, 1, 1) END", "MAX(TO_CHAR(d, 'YYYY'))",
  ]],
  ["VARCHAR2(2)", [
    "NVL2(s, NULL, 'ab')", "NVL2(s, 'ab', NULL)", "LTRIM('  ab')", "TO_CHAR(12)", "TO_CHAR(d, 'WW')",
    "TO_CHAR(d, 'YY')", "TO_CHAR(d, 'AM')", "TO_CHAR(d, 'IW')", "TO_CHAR(d, 'PM')", "TO_CHAR(d, 'HH')",
    "TO_CHAR(d, 'HH12')", "TO_CHAR(d, 'FXDD')", "TO_CHAR(n, '0')", "LAG('ab') OVER (ORDER BY id)",
    "NVL2(s, 'ab', 'cd')", "LPAD('abc', 2)", "SUBSTR(UPPER('abc'), 2)", "INITCAP('a' || 'b')",
    "REPLACE('abc', 'a', NULL)", "1 || 2", "UPPER(12)", "TO_CHAR(d + 1, 'DD')", "TO_CHAR(MAX(d), 'DD')",
    "TO_CHAR(DATE '2026-01-15', 'DD')", "CAST(c AS VARCHAR2(2))",
  ]],
  ["VARCHAR2(20)", [
    "REPLACE(s, '', 'xx')", "REPLACE(s, NULL, 'xx')", "REPLACE(s, UPPER('a'), 'bb')", "REPLACE(s, 1, 22)",
    "LPAD(n, 5)", "RPAD(i, 5, '*')", "LPAD(d, 5)", "REPLACE(s, 'a', 12)", "LPAD(s, 5, NULL)", "LPAD(s, 5, '')",
    "LPAD(TO_CHAR(i), 5, '0')",
  ]],
  ["VARCHAR2(12)", [
    "REPLACE('abcdef', s, 'xx')", "SUBSTR(s, -3)", "TO_CHAR(d, 'DY')", "TO_CHAR(d, 'MON')", "TO_CHAR(d, 'DDSP')",
    "TO_CHAR(TO_DATE('2026','YYYY'), 'MON')", "LEAST(c, s, 'abcdefghijkl')", "SUBSTR(d, 1, 3)",
    "SUBSTR(s, 1, 2 + 1)", "SUBSTR('abc', i)", "SUBSTR(s, -3, i)", "LPAD(s, 2 + 1)", "12 || s",
    "CAST(s AS VARCHAR2(3 CHAR))", "MAX(SUBSTR(s, 1, 3))",
  ]],
  ["VARCHAR2(60)", [
    "REPLACE('abcdef', 'a', s)", "SUBSTR(d, 4)", "REPLACE(REPLACE(s, 'a', 'bb'), 'c', 'ddd')",
  ]],
  ["VARCHAR2(5)", [
    "REPLACE('abcdef', 'a')", "REPLACE('abcdef', 'a', '')", "SUBSTR('abcdef', 2)", "TO_CHAR(d, 'HH24:MI')",
    "TO_CHAR(d, 'FMDD/MM')", "TO_CHAR(d, 'YYYY\"a\"')", "TO_CHAR(d, 'Y,YYY')", "TO_CHAR(d, 'HH24\"h\"MI')",
    "TO_CHAR(d, 'DD' || '/MM')", "TO_CHAR(n, '$999')", "TO_CHAR(n, '999PR')", "TO_CHAR(n, '999')||'x'",
    "REPLACE(LOWER('ABC') || 'd', 'a', 'bb')", "TO_CHAR(i, '9999')", "TO_CHAR(i, '0000')", "TO_CHAR(n, '99D9')",
    "TO_CHAR(n, '999.')", "SUBSTR(s, 1, 1) || '.'", "NVL(TO_CHAR(d, 'DD/MM'), 'rien')",
  ]],
  ["VARCHAR2(6)", [
    "REPLACE('abcdef', 'z', 'yy')", "TO_CHAR(d, 'MMSP')", "TO_CHAR(d, 'YYYYTH')", "TO_CHAR(n, 'FM990D0')",
    "TO_CHAR(12.5, 'FM999.0')", "TO_CHAR(n, 'fm9G999')",
  ]],
  ["VARCHAR2(4000)", [
    "REPLACE(big, 'a', 'bb')", "LPAD(s, i)", "LPAD(s, 2000)", "LPAD('a', i)", "LPAD(s, LENGTH(s) + 1, '*')",
    "LPAD(s, NULL)",
  ]],
  ["VARCHAR2(400)", [
    "REPLACE(s, 'a', TO_CHAR(n))", "REPLACE(s, 'a', n)",
  ]],
  ["VARCHAR2(40)", [
    "REPLACE(s, 'é', 'éé')", "SUBSTR(s, i)", "SUBSTR(s, 1, i)", "SUBSTR(s, 1, LENGTH(s) - 1)",
    "SUBSTR(s, INSTR(s, 'a') + 1)", "UPPER(n)", "TRIM(n)", "TO_CHAR(bd)", "TO_CHAR(f)", "TO_CHAR(1/3)",
    "TO_CHAR(i + 1)", "UPPER(bd)", "LOWER(i)", "INITCAP(n)", "LTRIM(n)", "SUBSTR(s, 0)", "SUBSTR(s, LENGTH(s))",
    "LENGTH(s) || ''", "REPLACE(bd, 1, 2)", "CONCAT(n, NULL)", "i || NULL", "SUBSTR(s, 1, NULL)", "SUBSTR(s, NULL)",
    "CASE WHEN id = 1 THEN UPPER(s) ELSE TO_CHAR(n) END", "DECODE(id, 1, s, n)",
    "UPPER(SUBSTR(s, 1, 1)) || LOWER(SUBSTR(s, 2))", "NVL(TO_CHAR(n), 'rien')",
  ]],
  ["CHAR(3)", [
    "UPPER('abc')", "TO_CHAR('abc')",
  ]],
  ["CHAR(2)", [
    "CONCAT('a', 'b')", "FIRST_VALUE('ab') OVER (ORDER BY id)", "UPPER('é')",
  ]],
  ["VARCHAR2(8)", [
    "SUBSTR(s, -3, 2)", "SUBSTR(s, 0, 2)", "SUBSTR(n, 1, 2)", "TO_CHAR(d, 'DD \"de\" MM')",
    "TO_CHAR(d, 'HH24:MI:SS')", "SUBSTR(s, i, 2)", "LEAST(SUBSTR(s, 1, 2), 'abc')",
  ]],
  ["VARCHAR2(36)", [
    "TO_CHAR(d, 'MONTH')", "TO_CHAR(d, 'DAY')", "TO_CHAR(d, 'fmMonth')", "TO_CHAR(SYSDATE, 'MONTH')",
    "SUBSTR(s, 2, i)", "SUBSTR(s, 1 + 1)", "SUBSTR(s, 2.5)", "TO_CHAR(d, 'MONTH', 'NLS_DATE_LANGUAGE=FRENCH')",
    "CASE id WHEN 1 THEN 'a' ELSE SUBSTR(s, 2) END",
  ]],
  ["VARCHAR2(41)", [
    "TO_CHAR(d, 'Month YYYY')", "CONCAT(n, 'a')", "TO_CHAR(d, 'DDTH MONTH')",
  ]],
  ["VARCHAR2(18)", [
    "TO_CHAR(d, 'DD-MON-RR')", "TO_CHAR(d)", "TO_CHAR(d, '')", "TO_CHAR(d, NULL)", "NVL(s, d)", "UPPER(d)",
    "TRIM(d)",
  ]],
  ["VARCHAR2(44)", [
    "TO_CHAR(d, 'DD MONTH YYYY')",
  ]],
  ["VARCHAR2(7)", [
    "TO_CHAR(n, '999.99')", "TO_CHAR(n, 'FM999.00')", "TO_CHAR(d, 'J')", "TO_CHAR(ADD_MONTHS(d, 1), 'MM/YYYY')",
  ]],
  ["VARCHAR2(9)", [
    "TO_CHAR(n, '9G999D99')", "TO_CHAR(DATE '2026-01-15', 'MONTH')", "TO_CHAR(DATE '2026-01-15')",
    "TO_CHAR(n, '9,999.00')", "TO_CHAR(n, '9.9EEEE')", "TO_CHAR(d, 'DD.MM;YY:')",
  ]],
  ["VARCHAR2(42)", [
    "TO_CHAR(d, 'YEAR')", "TO_CHAR(d, 'YYYYSP')",
  ]],
  ["BINARY_DOUBLE", [
    "ROUND(bd)", "ABS(bd)", "TRUNC(bd)", "MOD(bd, 2)", "POWER(bd, 2)", "SQRT(bd)", "FLOOR(bd)", "POWER(2, bd)",
    "LN(bd)", "GREATEST(bd, n)", "GREATEST(n, bd)", "NULLIF(bd, 1)", "+bd", "SUM(bd)", "AVG(bd)", "MEDIAN(bd)",
    "MOD(2, bd)", "POWER(bf, 2)", "GREATEST(bf, bd)", "EXP(bd)", "LOG(bd, 2)", "LAG(bd) OVER (ORDER BY id)",
    "SUM(bd) OVER ()", "RATIO_TO_REPORT(bd) OVER ()", "MAX(bd) OVER ()", "NVL2(s, bd, n)", "NVL(bd, 0)",
    "COALESCE(bd, n)", "COALESCE(n, bd)", "-bd", "bd + 1", "bf + bd", "bd / 2", "EXP(bf)", "LN(bf)", "POWER(bf, bd)",
    "POWER(bf, bf)", "LOG(bf, 2)",
  ]],
  ["FLOAT", [
    "+f", "CAST(s AS FLOAT)",
  ]],
  ["CHAR(1)", [
    "NULLIF('a', 'b')", "+'5'", "COALESCE('a', 'b')", "CAST(s AS CHAR)",
  ]],
  ["VARCHAR2(16)", [
    "LAG(s, 1, 'abcdefghijklmnop') OVER (ORDER BY id)",
  ]],
  ["VARCHAR2(14)", [
    "TO_CHAR(d, 'DDSPTH')", "TO_CHAR(d, 'YYYYMMDDHH24MISS')",
  ]],
  ["VARCHAR2(27)", [
    "TO_CHAR(d, 'DDDSP')",
  ]],
  ["CHAR(5)", [
    "TO_CHAR(c || 'a')", "NULLIF(c || 'a', 'b')",
  ]],
  ["BINARY_FLOAT", [
    "ROUND(bf)", "ABS(bf)", "SQRT(bf)", "SUM(bf)", "AVG(bf)", "GREATEST(bf, n)", "MOD(bf, 2)", "AVG(bf) OVER ()",
    "NULLIF(bf, 1)", "bf + 1", "MEDIAN(bf)",
  ]],
  ["VARCHAR2(32)", [
    "SUBSTR(s, 3, 20)",
  ]],
  ["VARCHAR2(156)", [
    "SUBSTR(n, 2)",
  ]],
  ["VARCHAR2(11)", [
    "INITCAP(s || 'a')", "MAX(s) OVER (PARTITION BY i) || 'a'",
  ]],
  ["VARCHAR2(50)", [
    "CONCAT(s, n)", "s || bd",
  ]],
  ["VARCHAR2(28)", [
    "s || d",
  ]],
  ["VARCHAR2(81)", [
    "TO_CHAR(d, 'Day DD Month YYYY')",
  ]],
  ["VARCHAR2(77)", [
    "TO_CHAR(d, 'FMDay, DD Month')",
  ]],
  ["VARCHAR2(30)", [
    "CAST(s AS VARCHAR2(30))",
  ]],
  ["NVARCHAR2(6)", [
    "CAST(s AS NVARCHAR2(3))",
  ]],
  ["NCHAR(6)", [
    "CAST(s AS NCHAR(3))",
  ]],
  ["CHAR(12)", [
    "CAST(s AS CHAR(3 CHAR))",
  ]],
  ["NUMBER(5,2)", [
    "CAST(s AS NUMBER(5,2))",
  ]],
  ["VARCHAR2(15)", [
    "INITCAP(s) || ' ' || UPPER(c)",
  ]],
  ["VARCHAR2(80)", [
    "RPAD(s, 20, '.')",
  ]],
];

// Expressions toujours NULL : refusées dans une table (ORA-01723), admises dans une vue.
const EMPTY = [
  "REPLACE(NULL, 'a', 'b')", "REPLACE('aaa', 'a')", "LENGTH(NULL)", "ROUND(NULL)", "ABS(NULL)", "UPPER(NULL)",
  "TRIM(NULL)", "SUBSTR(NULL, 1)", "GREATEST(NULL, NULL)", "TO_NUMBER(NULL)", "NVL2(s, NULL, NULL)", "SUBSTR(s, 20)",
  "SUBSTR(s, -20)", "SUBSTR(s, 1, 0)", "SUBSTR(s, 1, -1)", "SUBSTR('abc', 5)", "SUBSTR(s, -15, 2)", "LPAD('', 3)",
  "REPLACE(NULL, s, 'b')", "NVL(NULL, NULL)", "NULL + 1", "LENGTH('')", "SIGN(NULL)", "INSTR(NULL, 'a')",
  "MOD(NULL, 2)", "MOD(2, NULL)", "MAX(NULL)", "POWER(2, NULL)", "TRUNC(NULL)", "LPAD(s, 0)", "TRIM('a' FROM 'aaa')",
  "TO_CHAR(NULL)", "GREATEST(NULL + 1, 2)", "CASE WHEN id = 1 THEN NULL END", "CASE WHEN id = 1 THEN NULL + 1 ELSE (NULL) END",
  "DATE '2024-01-01' + NULL", "MAX(NULL + 1)", "(SELECT NULL + 1 FROM dual)",
];

const session = new Session(SQL);
for (const sql of SETUP) {
  const r = session.execute(sql);
  if (r.error) throw new Error(`${sql} : ${r.error}`);
}
const COLUMN = (table) => "SELECT data_type, data_length, data_precision, data_scale, nullable FROM user_tab_columns " +
  `WHERE table_name = '${table}'`;
const typeOf = (table) => {
  const [type, length, precision, scale, nullable] = session.execute(COLUMN(table)).rows[0];
  const size = ["NUMBER", "FLOAT"].includes(type) ? (type === "NUMBER" && precision !== null ? `(${precision},${scale})` : "")
    : ["DATE", "BINARY_FLOAT", "BINARY_DOUBLE"].includes(type) ? "" : `(${length})`;
  return `${type}${size}${nullable === "N" ? " NOT NULL" : ""}`;
};
for (const [type, expressions] of TYPES) {
  for (const e of expressions) {
    let r = session.execute(`CREATE TABLE zt AS SELECT ${e} AS x FROM ea`);
    check(`table : ${e}`, r.error ?? typeOf("ZT"), type);
    if (!r.error) session.execute("DROP TABLE zt PURGE");
    if (type.endsWith("NOT NULL")) continue;   // +colonne : le NOT NULL n'est pas repris dans une vue
    r = session.execute(`CREATE VIEW zv AS SELECT ${e} AS x FROM ea`);
    check(`vue : ${e}`, r.error ?? typeOf("ZV"), type);
    if (!r.error) session.execute("DROP VIEW zv");
  }
}
for (const e of EMPTY) {
  check(`table : ${e}`, session.execute(`CREATE TABLE zt AS SELECT ${e} AS x FROM ea`).error?.slice(0, 9), "ORA-01723");
}

// Colonne de vue toujours NULL : x sans type, y nombre ; relue, elle suit les règles de l'expression d'origine.
session.execute("CREATE VIEW zn AS SELECT id, d, NULL AS x, NULL + 1 AS y FROM ea");
for (const [e, expected] of [["x", "ORA-01723"], ["UPPER(x)", "ORA-01723"], ["y", "ORA-01723"], ["y + 1", "ORA-01723"],
  ["CASE WHEN id = 1 THEN x ELSE 1 END", "NUMBER"], ["COALESCE(x, d)", "DATE"], ["COALESCE(1, x)", "NUMBER"], ["NVL(y, 1)", "NUMBER"],
  ["CASE WHEN id = 1 THEN y ELSE d END", "ORA-00932"]]) {
  const r = session.execute(`CREATE TABLE zt AS SELECT ${e} AS x FROM zn`);
  check(`table lue dans une vue : ${e}`, r.error?.slice(0, 9) ?? typeOf("ZT"), expected);
  if (!r.error) session.execute("DROP TABLE zt PURGE");
}
session.execute("DROP VIEW zn");

// CAST(NULL AS …) a un type ; NULL * 2, comme NULL + 1, suit celui d'une valeur placée avant lui.
for (const [e, expected] of [["COALESCE(n, CAST(NULL AS VARCHAR2(5)))", "ORA-00932"], ["COALESCE(CAST(NULL AS CHAR(5)), d)", "ORA-00932"],
  ["COALESCE(d, NULL * 2)", undefined], ["CASE WHEN id = 1 THEN s ELSE 2 * NULL END", undefined], ["COALESCE(d, NULL / 2)", undefined],
  ["COALESCE(NULL * 2, d)", "ORA-00932"], ["COALESCE(d, NULL + n)", "ORA-00932"]]) {
  check(`requête : ${e}`, session.execute(`SELECT ${e} FROM ea`).error?.slice(0, 9), expected);
}

// Valeurs : [requête, résultat ou code d'erreur], relevées sous Oracle 23ai.
const VALUES = [
  ["SELECT id, '[' || TO_CHAR(d, '') || ']' AS x FROM ev ORDER BY id", [[1, "[]"], [2, "[]"]]],
  ["SELECT id, '[' || TO_CHAR(d, NULL) || ']' AS x FROM ev ORDER BY id", [[1, "[]"], [2, "[]"]]],
  ["SELECT id, '[' || TO_CHAR(n, '') || ']' AS x FROM ev ORDER BY id", [[1, "[#]"], [2, "[#]"]]],
  ["SELECT id, '[' || TO_CHAR(n, NULL) || ']' AS x FROM ev ORDER BY id", [[1, "[]"], [2, "[]"]]],
  ["SELECT '[' || TO_DATE('15-JAN-26', '') || ']' AS x FROM dual", [["[]"]]],
  ["SELECT '[' || TO_DATE('15-JAN-26', NULL) || ']' AS x FROM dual", [["[]"]]],
  ["SELECT '[' || TO_CHAR('abc', '') || ']' AS x FROM dual", "ORA-01722"],
  ["SELECT '[' || TO_CHAR(12, '') || ']' AS x FROM dual", [["[#]"]]],
  ["SELECT '[' || TO_CHAR(d, SUBSTR('a', 5)) || ']' AS x FROM ev ORDER BY id", [["[]"], ["[]"]]],
  ["SELECT '[' || ROUND(12.5, NULL) || ']' AS x FROM dual", [["[]"]]],
  ["SELECT '[' || TRUNC(d, NULL) || ']' AS x FROM ev ORDER BY id", [["[]"], ["[]"]]],
  ["SELECT '[' || TRUNC(d, '') || ']' AS x FROM ev ORDER BY id", [["[]"], ["[]"]]],
  ["SELECT '[' || SUBSTR(s, 1, NULL) || ']' AS x FROM ev ORDER BY id", [["[]"], ["[]"]]],
  ["SELECT '[' || SUBSTR(s, NULL) || ']' AS x FROM ev ORDER BY id", [["[]"], ["[]"]]],
  ["SELECT '[' || INSTR(s, NULL) || ']' AS x FROM ev ORDER BY id", [["[]"], ["[]"]]],
  ["SELECT '[' || LPAD(s, NULL) || ']' AS x FROM ev ORDER BY id", [["[]"], ["[]"]]],
  ["SELECT '[' || LTRIM(s, NULL) || ']' AS x FROM ev ORDER BY id", [["[]"], ["[]"]]],
  ["SELECT '[' || LTRIM(s, '') || ']' AS x FROM ev ORDER BY id", [["[]"], ["[]"]]],
  ["SELECT '[' || RTRIM(s, '') || ']' AS x FROM ev ORDER BY id", [["[]"], ["[]"]]],
  ["SELECT '[' || RPAD(s, 8, NULL) || ']' AS x FROM ev ORDER BY id", [["[]"], ["[]"]]],
  ["SELECT '[' || TRUNC(12.5, NULL) || ']' AS x FROM dual", [["[]"]]],
  ["SELECT '[' || CAST(s AS VARCHAR2(3)) || ']' AS x FROM ev ORDER BY id", [["[abc]"], ["[b]"]]],
  ["SELECT '[' || CAST(s AS CHAR(3)) || ']' AS x FROM ev ORDER BY id", [["[abc]"], ["[b  ]"]]],
  ["SELECT '[' || CAST('é' AS VARCHAR2(1)) || ']' AS x FROM dual", [["[]"]]],
  ["SELECT '[' || CAST(12345 AS VARCHAR2(3)) || ']' AS x FROM dual", "ORA-25137"],
  ["SELECT '[' || CAST(d AS VARCHAR2(3)) || ']' AS x FROM ev WHERE id = 1", "ORA-01801"],
  ["SELECT id, LEVEL FROM ev CONNECT BY PRIOR id = p CONNECT BY LEVEL < 2 ORDER BY 1, 2", [[1, 1], [2, 1]]],
  ["SELECT id, LEVEL FROM ev START WITH p IS NULL CONNECT BY LEVEL < 2 CONNECT BY PRIOR id = p ORDER BY 1, 2", [[1, 1], [2, 2]]],
  ["SELECT id, LEVEL FROM ev CONNECT BY LEVEL < 2 START WITH p IS NULL CONNECT BY PRIOR id = p ORDER BY 1, 2", [[1, 1], [2, 2]]],
  ["SELECT id, LEVEL FROM ev CONNECT BY NOCYCLE PRIOR id = id CONNECT BY PRIOR id = p ORDER BY 1, 2", [[1, 1], [2, 1], [2, 2]]],
  ["SELECT id, LEVEL FROM ev CONNECT BY NOCYCLE PRIOR id = p CONNECT BY PRIOR id = id ORDER BY 1, 2", "ORA-01436"],
  ["SELECT id, LEVEL FROM ev CONNECT BY PRIOR id = p CONNECT BY NOCYCLE PRIOR id = id ORDER BY 1, 2", [[1, 1], [2, 1]]],
  ["SELECT COUNT(*) FROM ev CONNECT BY LEVEL < 2 GROUP BY p CONNECT BY PRIOR id = p ORDER BY 1", [[1], [2]]],
  ["SELECT id, LEVEL FROM ev CONNECT BY LEVEL < 2 CONNECT BY LEVEL < 3 CONNECT BY PRIOR id = p ORDER BY 1, 2", [[1, 1], [2, 1], [2, 2]]],
  ["SELECT id, LEVEL FROM ev CONNECT BY PRIOR nope = p CONNECT BY PRIOR id = p ORDER BY 1, 2", "ORA-00904"],
  ["SELECT id, LEVEL FROM ev CONNECT BY 1/0 = 1 CONNECT BY PRIOR id = p ORDER BY 1, 2", [[1, 1], [2, 1], [2, 2]]],
  ["SELECT id, LEVEL FROM ev CONNECT BY COUNT(*) = 1 CONNECT BY PRIOR id = p ORDER BY 1, 2", "ORA-00934"],
  ["SELECT id, LEVEL FROM ev CONNECT BY CONNECT BY PRIOR id = p ORDER BY 1, 2", "ORA-00936"],
  ["SELECT id, LEVEL FROM ev CONNECT BY id CONNECT BY PRIOR id = p ORDER BY 1, 2", [[1, 1], [2, 1], [2, 2]]],
  ["SELECT CAST('2020-01-15' AS VARCHAR2(4)) AS x, CAST(TO_CHAR(d, 'YYYY-MM-DD') AS VARCHAR2(7)) AS y FROM ev WHERE id = 1", [["2020", "2026-01"]]],
  ["SELECT CAST(TO_CHAR(d, 'YYYY-MM-DD') AS CHAR(5)) AS x, CAST(d AS VARCHAR2(9)) AS y, CAST(MAX(d) AS VARCHAR2(20)) AS z FROM ev WHERE id = 1 GROUP BY d", [["2026-", "15-JAN-26", "15-JAN-26"]]],
  ["SELECT CAST(d + 1 AS CHAR(5)) AS x FROM ev", "ORA-25137"],
  ["SELECT CAST(d AS VARCHAR2(5)) AS x FROM ev", "ORA-01801"],
];
for (const sql of ["CREATE TABLE ev (id NUMBER PRIMARY KEY, s VARCHAR2(10), p NUMBER, n NUMBER, d DATE)",
  "INSERT INTO ev VALUES (1, 'abcdef', NULL, 12.5, DATE '2026-01-15')",
  "INSERT INTO ev VALUES (2, 'b', 1, 3, DATE '2026-02-15')"]) session.execute(sql);
for (const [sql, expected] of VALUES) {
  const r = session.execute(sql);
  const got = r.error ? r.error.slice(0, 9) : JSON.stringify(r.rows);
  check(sql, got, typeof expected === "string" ? expected : JSON.stringify(expected));
}

// Imbrication profonde : chaque niveau est lu une fois (le coût doublait à chacun).
let nested = "s";
for (let i = 0; i < 24; i++) nested = `${["NVL", "COALESCE", "GREATEST"][i % 3]}(${nested}, 'a')`;
check("24 appels imbriqués", session.execute(`CREATE TABLE zn AS SELECT ${nested} AS x FROM ea`).error, undefined);

// 600 CASE imbriqués : chacun relisait tous ceux qu'il contient (16 s ; 0,2 s depuis).
let cases = "1";
for (let i = 0; i < 600; i++) cases = `CASE WHEN id = ${i} THEN ${cases} ELSE 0 END`;
const before = performance.now();
checkTypes(new Checker(`SELECT ${cases} FROM ea`), { EA: ["ID"], [TYPE_KEY]: { EA: ["NUMBER"] } });
check("600 CASE imbriqués : lus en moins de 4 s", performance.now() - before < 4000, true);

console.log(`${pass} réussis, ${fail} échoués`);
process.exit(fail ? 1 : 0);
