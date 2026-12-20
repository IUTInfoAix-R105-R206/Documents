// test-session-ldd-expressions.mjs - expressions d'une définition de table dans la session simulée : DEFAULT,
// colonne virtuelle et CHECK y sont contrôlés comme dans une requête (noms, fonctions, signes, types), et un
// DEFAULT constant est comparé au type et à la taille de sa colonne. Valeurs relevées sous Oracle 23ai (sonde
// « DEFAULT, colonnes virtuelles et CHECK : expressions refusées… » de oracle-session-probes.json).
//   node scripts/test-session-ldd-expressions.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));

const TYPE = "ORA-00932", NAME = "ORA-00904", SIGN = "ORA-00936", BOUND = "ORA-01401", COPY = "ORA-54016", RANGE = "ORA-30081";
const modify = (code) => `ORA-02262: ORA-${code} occurs while type-checking column default value expression`;

// Type de la colonne, expression du DEFAULT, début de l'erreur ou null.
const DEFAULTS = [
  ["DATE", "SYSDATE - INTERVAL '1' DAY", null], ["DATE", "SYSDATE + INTERVAL '1' MONTH NOT NULL", null],
  ["DATE", "TRUNC(SYSDATE) + INTERVAL '2 03:00:00' DAY TO SECOND", null], ["DATE", "SYSDATE + INTERVAL '1' DAY * 2", null],
  ["DATE", "CURRENT_DATE - INTERVAL '1-2' YEAR TO MONTH", null], ["DATE", "DATE '2026-01-01' + INTERVAL '1' DAY(2) CHECK (c IS NOT NULL)", null],
  ["DATE", "SYSDATE - 1", null], ["DATE", "SYSDATE + NUMTODSINTERVAL(1, 'DAY')", null], ["DATE", "TRUNC(SYSDATE)", null],
  ["DATE", "TO_DATE('01/01/2026', 'DD/MM/YYYY')", null], ["DATE", "SYSTIMESTAMP", null], ["TIMESTAMP", "SYSDATE", null], ["TIMESTAMP", "SYSTIMESTAMP", null],
  // Horodatage : la page ne sait pas l'afficher, mais la définition est valide.
  ["TIMESTAMP", "TO_TIMESTAMP('2020-01-01 10:00:00', 'YYYY-MM-DD HH24:MI:SS')", null], ["DATE", "TO_TIMESTAMP('2020-01-01', 'YYYY-MM-DD')", null],
  ["NUMBER", "-1", null], ["NUMBER", "-(-1)", null], ["NUMBER", "SYSDATE - SYSDATE", null], ["NUMBER", "'5'", null], ["NUMBER", "''", null],
  ["NUMBER", "NULL", null], ["NUMBER", "NULL NOT NULL", null], ["NUMBER", "TO_CHAR(SYSDATE, 'YYYY')", null], ["NUMBER", "EXTRACT(YEAR FROM SYSDATE)", null],
  ["NUMBER", "ROUND(12.5)", null], ["NUMBER(3,1)", "12.345", null], ["NUMBER", "1 = 1", null], ["NUMBER", "TRUE", null],
  ["VARCHAR2(20)", "SYSDATE", null], ["VARCHAR2(20)", "5", null], ["VARCHAR2(9)", "'a' || 'b'", null], ["VARCHAR2(9)", "''", null],
  ["VARCHAR2(20)", "INTERVAL '1' DAY", null], ["CHAR(1)", "'X' CHECK (c IN ('O', 'N'))", null],   // la valeur n'est pas confrontée au CHECK
  // Types.
  ["DATE", "-SYSDATE", TYPE], ["NUMBER", "-SYSDATE", TYPE], ["NUMBER", "-TO_DATE('2026-01-01', 'YYYY-MM-DD')", TYPE], ["NUMBER", "-DATE '2026-01-01'", TYPE],
  ["DATE", "SYSDATE + -INTERVAL '1' DAY", TYPE], ["DATE", "SYSDATE + (-INTERVAL '1' DAY)", TYPE], ["DATE", "SYSDATE + -NUMTODSINTERVAL(1, 'DAY')", TYPE],
  ["DATE", "INTERVAL '1' DAY", TYPE], ["DATE", "INTERVAL '1' MONTH", TYPE], ["NUMBER", "INTERVAL '1' DAY", TYPE], ["NUMBER", "SYSDATE", TYPE], ["DATE", "1", TYPE],
  ["TIMESTAMP", "1", TYPE], ["NUMBER", "ABS(SYSDATE)", TYPE], ["NUMBER", "COALESCE(1, 'x')", TYPE], ["NUMBER", "CASE WHEN 1 = 1 THEN SYSDATE END", TYPE],
  ["NUMBER", "1 + INTERVAL '1' DAY", "ORA-30081"],
  ["NUMBER", "TO_TIMESTAMP('2020-01-01', 'YYYY-MM-DD')", TYPE], ["NUMBER", "(TO_TIMESTAMP('2020-01-01', 'YYYY-MM-DD'))", TYPE], ["NUMBER", "TO_TIMESTAMP('2020-01-01', 'YYYY-MM-DD') + 1", TYPE],
  ["NUMBER", "NVL(TO_TIMESTAMP('2020-01-01', 'YYYY-MM-DD'), SYSTIMESTAMP)", TYPE], ["NUMBER", "SYSTIMESTAMP", TYPE], ["NUMBER", "CURRENT_TIMESTAMP", TYPE], ["NUMBER", "TIMESTAMP '2020-01-01 10:00:00'", TYPE],
  ["VARCHAR2(50)", "TO_TIMESTAMP('2020-01-01', 'YYYY-MM-DD')", null],
  // Noms, fonctions et signes.
  ["NUMBER", "- -1", SIGN], ["NUMBER", "*", SIGN], ["DATE", "inconnu", NAME], ["DATE", "c", NAME], ["VARCHAR2(9)", '"abc"', NAME], ["VARCHAR2(9)", "dummy", NAME],
  ["NUMBER", "ABS()", "ORA-00909"], ["NUMBER", "ABS(1, 2)", "ORA-00909"], ["NUMBER", "SUM(1)", "ORA-00934"], ["NUMBER", "(SELECT 1 FROM dual)", "ORA-22818"],
  ["NUMBER", "LEVEL", "ORA-00976"], ["NUMBER", "ROWNUM", "ORA-00976"], ["VARCHAR2(20)", "USER", "non simulé"],
  // Valeurs : calculées dès la définition.
  ["NUMBER", "'abc'", "ORA-01722"], ["NUMBER", "TO_CHAR(SYSDATE, 'MON')", "ORA-01722"], ["NUMBER", "1 + 'a'", "ORA-01722"], ["NUMBER", "1 / 0", "ORA-01476"],
  ["NUMBER(2)", "500", "ORA-01438"], ["NUMBER(3,2)", "9.999", "ORA-01438"], ["NUMBER(3,2)", "9.99", null],
  ["NUMBER", "'1,5'", "ORA-01722"], ["NUMBER", "'0x10'", "ORA-01722"], ["NUMBER", "' '", "ORA-01722"], ["NUMBER", "' 12 '", null], ["NUMBER", "'1e3'", null],
  ["VARCHAR2(3)", "'abcdef'", BOUND], ["VARCHAR2(2)", "12345", BOUND], ["CHAR(1)", "'é'", BOUND],
];

// [instruction, début de l'erreur ou null]
const STEPS = [
  ...DEFAULTS.map(([type, text, want], i) => [`CREATE TABLE q${i} (c ${type} DEFAULT ${text})`, want]),
  ["CREATE TABLE t1 (n NUMBER, d DATE, v VARCHAR2(5), w NUMBER(2))", null],
  // ALTER TABLE … ADD : comme CREATE TABLE ; MODIFY : ORA-02262 pour un nom ou un type.
  ["ALTER TABLE t1 ADD (e DATE DEFAULT -SYSDATE)", TYPE], ["ALTER TABLE t1 ADD e NUMBER DEFAULT inconnu", NAME], ["ALTER TABLE t1 ADD e NUMBER DEFAULT 'abc'", "ORA-01722"],
  ["ALTER TABLE t1 ADD (e DATE DEFAULT SYSDATE - INTERVAL '2' DAY NOT NULL, f NUMBER DEFAULT 2)", null],
  ["ALTER TABLE t1 MODIFY (d DEFAULT -SYSDATE)", modify(932)], ["ALTER TABLE t1 MODIFY d DEFAULT SYSDATE + -INTERVAL '1' MONTH", modify(932)],
  ["ALTER TABLE t1 MODIFY n DEFAULT SYSDATE", modify(932)], ["ALTER TABLE t1 MODIFY n NUMBER DEFAULT SYSDATE", modify(932)], ["ALTER TABLE t1 MODIFY d DEFAULT 1", modify(932)],
  ["ALTER TABLE t1 MODIFY n DEFAULT inconnu", modify(904)], ["ALTER TABLE t1 MODIFY n DEFAULT inconnue(1)", modify(904)],
  ["ALTER TABLE t1 MODIFY n DEFAULT 1 + INTERVAL '1' DAY", modify(30081)],
  ["ALTER TABLE t1 MODIFY n DEFAULT - -1", SIGN], ["ALTER TABLE t1 MODIFY n DEFAULT SUM(1)", "ORA-00934"], ["ALTER TABLE t1 MODIFY n DEFAULT ABS()", "ORA-00909"],
  ["ALTER TABLE t1 MODIFY n DEFAULT 'abc'", "ORA-01722"], ["ALTER TABLE t1 MODIFY v DEFAULT 'abcdef'", BOUND], ["ALTER TABLE t1 MODIFY w DEFAULT 500", "ORA-01438"],
  ["ALTER TABLE t1 MODIFY n DEFAULT -1", null], ["ALTER TABLE t1 MODIFY d DEFAULT SYSDATE - INTERVAL '1' DAY", null],
  // Colonnes virtuelles.
  ["ALTER TABLE t1 ADD (g NUMBER AS (-d))", TYPE], ["ALTER TABLE t1 ADD g NUMBER AS (d)", COPY], ["ALTER TABLE t1 ADD g NUMBER AS (-n)", null],
  ["CREATE TABLE v1 (d DATE, e NUMBER AS (-d))", TYPE], ["CREATE TABLE v1 (d DATE, e AS (-d))", TYPE], ["CREATE TABLE v1 (d DATE, e NUMBER GENERATED ALWAYS AS (-d) VIRTUAL)", TYPE],
  ["CREATE TABLE v1 (d DATE, e DATE AS (d + -INTERVAL '1' DAY))", TYPE], ["CREATE TABLE v1 (d DATE, e DATE AS (d + -NUMTODSINTERVAL(1, 'DAY')))", TYPE],
  ["CREATE TABLE v1 (d DATE, e NUMBER AS (ABS(d)))", TYPE], ["CREATE TABLE v1 (n NUMBER, v VARCHAR2(5), e NUMBER AS (COALESCE(n, v)))", TYPE],
  ["CREATE TABLE v1 (d DATE, e NUMBER AS (CASE WHEN d > 5 THEN 1 END))", TYPE], ["CREATE TABLE v1 (n NUMBER, e DATE AS (n + 1))", TYPE], ["CREATE TABLE v1 (d DATE, e NUMBER AS (d + 1))", TYPE],
  ["CREATE TABLE v1 (n NUMBER, e NUMBER AS (- -n))", SIGN],
  ["CREATE TABLE v1 (d DATE, e NUMBER AS (-d + inconnu))", NAME], ["CREATE TABLE v1 (d DATE, e NUMBER AS (inconnue(d)))", NAME], ["CREATE TABLE v1 (n NUMBER, e NUMBER AS (ABS(n, 2)))", "ORA-00909"],
  ["CREATE TABLE v1 (d DATE, e DATE AS (d))", COPY], ["CREATE TABLE v1 (n NUMBER, e VARCHAR2(50) AS (n))", COPY], ["CREATE TABLE v1 (n NUMBER, e NUMBER AS ((n)))", COPY], ["CREATE TABLE v1 (n NUMBER, e NUMBER AS (+n))", COPY],
  ["CREATE TABLE v1 (d DATE, e NUMBER AS (-d), PRIMARY KEY (zz))", NAME], ["CREATE TABLE v1 (d DATE, e NUMBER AS (-d), f NUMBER REFERENCES nulle_part(x))", "ORA-00942"],
  ["CREATE TABLE v4 (v VARCHAR2(20), t TIMESTAMP AS (TO_TIMESTAMP(v, 'YYYY-MM-DD')))", null],
  ["CREATE TABLE v1 (d DATE, n NUMBER, v VARCHAR2(5), a DATE AS (d - INTERVAL '1' DAY), b NUMBER AS (-n), c VARCHAR2(30) AS (d + 1), e NUMBER AS (UPPER(v)), " +
    "f DATE AS (d + n), g NUMBER AS (d - DATE '2026-01-01'), h NUMBER AS (n / 0), i NUMBER AS (LENGTH(v)), j VARCHAR2(90) AS (NVL(n, 0)))", null],
  ['CREATE TABLE v2 ("Prix" NUMBER, "Le Jour" DATE, ttc NUMBER AS ("Prix" * 2), lendemain DATE AS ("Le Jour" + 1))', null],
  ['CREATE TABLE v3 ("Le Jour" DATE, e NUMBER AS (-"Le Jour"))', TYPE],
  // Même refus dans une requête ; un nombre qui continue un calcul de date est admis.
  ["SELECT 1 + INTERVAL '1' DAY FROM dual", "ORA-30081"], ["SELECT n FROM t1 WHERE d > 1 + INTERVAL '1' DAY", "ORA-30081"],
  ["SELECT d + 1 + INTERVAL '1' DAY FROM t1", null], ["SELECT d - 1 - INTERVAL '1' DAY * 2 FROM t1", null],
  ["ALTER TABLE t1 MODIFY n DEFAULT TO_TIMESTAMP('2020-01-01', 'YYYY-MM-DD')", modify(932)], ["CREATE TABLE v5 (v VARCHAR2(9), n NUMBER AS (TO_TIMESTAMP(v, 'YYYY-MM-DD')))", TYPE],
  // Nombre ou texte + intervalle, aussi en colonne virtuelle, dans un CHECK et une vue.
  ["CREATE TABLE v5 (n NUMBER, e NUMBER AS (n + INTERVAL '1' DAY))", RANGE], ["CREATE TABLE v5 (n NUMBER CHECK (n + INTERVAL '1' DAY > 2))", RANGE],
  ["CREATE VIEW w5 AS SELECT n + INTERVAL '1' DAY AS x FROM t1", RANGE], ["UPDATE t1 SET d = n + INTERVAL '1' DAY", RANGE], ["DELETE FROM t1 WHERE n + INTERVAL '1' DAY > 2", RANGE],
  ["CREATE TABLE v5 (n NUMBER, d DATE, e DATE AS (d + n + INTERVAL '1' DAY), CHECK (d + n + INTERVAL '1' DAY > d))", null],
  // Différence de deux horodatages : un intervalle, même multiplié ou divisé ; de deux dates : un nombre.
  ["CREATE TABLE tz (n NUMBER, a TIMESTAMP, b TIMESTAMP, d DATE)", null], ["SELECT COUNT(*) FROM tz WHERE (b - a) * 2 + INTERVAL '1' DAY > INTERVAL '1' DAY", null],
  ["SELECT COUNT(*) FROM tz WHERE INTERVAL '1' DAY + n * (b - a) > INTERVAL '1' DAY", null], ["SELECT COUNT(*) FROM tz WHERE (b - a) * 2 / n - INTERVAL '1' DAY > INTERVAL '1' DAY", null],
  ["SELECT COUNT(*) FROM tz WHERE (d - d) * 2 + INTERVAL '1' DAY > INTERVAL '1' DAY", RANGE],
  // CHECK.
  ["CREATE TABLE k1 (n NUMBER CHECK (n > - -1))", SIGN], ["ALTER TABLE t1 ADD CHECK (n > - -1)", SIGN],
  ["CREATE TABLE k1 (n NUMBER CHECK (n > -1), m NUMBER, CHECK (m - -1 > 0))", null],
  // CREATE TABLE … AS SELECT avec un DEFAULT ; colonne en double avant le type.
  ["CREATE TABLE a1 (x DEFAULT SYSDATE) AS SELECT n FROM t1", TYPE], ["CREATE TABLE a1 (x DEFAULT 3) AS SELECT n FROM t1", null],
  ["CREATE TABLE a2 (d DATE DEFAULT -SYSDATE, d NUMBER)", "ORA-00957"],
  // Un DEFAULT avec un intervalle sert à l'INSERT.
  ["CREATE TABLE z1 (n NUMBER, d DATE DEFAULT TRUNC(SYSDATE) - INTERVAL '1' DAY)", null], ["INSERT INTO z1 (n) VALUES (1)", null],
];
const session = new Session(SQL);
let pass = 0, fail = 0;
const check = (label, ok, got, want) => {
  if (ok) { pass++; return; }
  fail++;
  console.log(`  ✗ ${label}\n      obtenu : ${got}\n      attendu : ${want}`);
};
for (const [sql, want] of STEPS) {
  const { error } = session.execute(sql);
  check(sql, want === null ? !error : (error ?? "").startsWith(want), error ?? "accepté", want ?? "accepté");
}
const { rows, error } = session.execute("SELECT COUNT(*) FROM z1 WHERE d = TRUNC(SYSDATE) - 1");
check("valeur du DEFAULT avec INTERVAL", rows?.[0]?.[0] === 1, error ?? JSON.stringify(rows), "1");
console.log(`${pass}/${pass + fail} OK - expressions des définitions de tables`);
process.exit(fail ? 1 : 0);
