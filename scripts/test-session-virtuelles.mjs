// test-session-virtuelles.mjs - colonnes virtuelles dans la session simulée (oracle-session.js),
// comme Oracle 23ai : b NUMBER AS (a * 2), d AS (a + 1) (type déduit de l'expression),
// GENERATED ALWAYS AS (…) VIRTUAL ; valeur recalculée à chaque écriture de la ligne ; INSERT et
// UPDATE refusés sur la colonne (ORA-54013, ORA-54017), sauf DEFAULT dans VALUES ; contraintes
// et index sur la colonne ; colonnes qu'elle lit protégées (ORA-54031, ORA-54033). Valeurs
// relevées sous Oracle (sonde « Colonnes virtuelles… » de oracle-session-probes.json).
//   node scripts/test-session-virtuelles.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));

let pass = 0, fail = 0;
const check = (label, ok, got) => {
  if (ok) pass++;
  else { fail++; console.log(`  ✗ ${label}\n      obtenu : ${JSON.stringify(got)}`); }
};

const session = new Session(SQL);
const run = (sql) => session.execute(sql);
const ok = (sql) => { const r = run(sql); check(sql, !r.error, r.error); };
const refused = (sql, code) => {
  const r = run(sql);
  check(`${sql} → ${code}`, (r.error ?? "").startsWith(code), r.error ?? [r.cols, r.rows]);
};
const rows = (sql, want) => {
  const r = run(sql);
  check(sql, !r.error && JSON.stringify(r.rows) === JSON.stringify(want), r.error ?? r.rows);
};
const columns = (table) => "SELECT column_name, data_type, data_length, nullable FROM user_tab_columns " +
  `WHERE table_name = '${table}' ORDER BY column_id`;

// Création, types déduits, valeur calculée.
ok("CREATE TABLE zv (a NUMBER, s VARCHAR2(5), b NUMBER AS (a * 2), c VARCHAR2(7) AS (s || 'xy'), " +
  "d AS (a + 1), e GENERATED ALWAYS AS (UPPER(s)) VIRTUAL)");
rows(columns("ZV"), [["A", "NUMBER", 22, "Y"], ["S", "VARCHAR2", 5, "Y"], ["B", "NUMBER", 22, "Y"],
  ["C", "VARCHAR2", 7, "Y"], ["D", "NUMBER", 22, "Y"], ["E", "VARCHAR2", 5, "Y"]]);
refused("INSERT INTO zv VALUES (1, 'ab')", "ORA-00947");
refused("INSERT INTO zv VALUES (1, 'ab', 2, 'abxy', 2, 'AB')", "ORA-54013");
ok("INSERT INTO zv VALUES (1, 'ab', DEFAULT, DEFAULT, DEFAULT, DEFAULT)");
ok("INSERT INTO zv (a, s) VALUES (1, 'a')");
ok("INSERT INTO zv (a, s) VALUES (2, 'abcd')");
refused("INSERT INTO zv (a, b) VALUES (3, 6)", "ORA-54013");
refused("UPDATE zv SET b = 4", "ORA-54017");
refused("UPDATE zv SET b = DEFAULT", "ORA-54017");
refused("UPDATE zv SET (a, b) = (SELECT 1, 2 FROM dual)", "ORA-54017");
refused("INSERT INTO zv (a, b) SELECT 1, 2 FROM dual", "ORA-54013");
refused("INSERT INTO zv SELECT 1, 'q', NULL, NULL, NULL, NULL FROM dual", "ORA-54013");
refused("INSERT ALL INTO zv (a, b) VALUES (1, 2) SELECT * FROM dual", "ORA-54013");
rows("SELECT * FROM zv ORDER BY a, s", [[1, "a", 2, "axy", 2, "A"], [1, "ab", 2, "abxy", 2, "AB"],
  [2, "abcd", 4, "abcdxy", 3, "ABCD"]]);
ok("UPDATE zv SET a = 10 WHERE s = 'a'");
rows("SELECT a, b, d FROM zv WHERE s = 'a'", [[10, 20, 11]]);

// CREATE TABLE … AS SELECT : colonnes ordinaires.
ok("CREATE TABLE zv2 AS SELECT * FROM zv");
ok("INSERT INTO zv2 (a, b) VALUES (5, 99)");
ok("DROP TABLE zv2 PURGE");

// Colonnes lues par une colonne virtuelle.
refused("ALTER TABLE zv DROP COLUMN a", "ORA-54031");
refused("ALTER TABLE zv MODIFY (a VARCHAR2(10))", "ORA-54033");
ok("ALTER TABLE zv DROP COLUMN b");
refused("ALTER TABLE zv ADD f NUMBER AS (a + SYSDATE - SYSDATE)", "ORA-54002");
refused("ALTER TABLE zv ADD g NUMBER AS ((SELECT 1 FROM dual))", "ORA-54016");
refused("ALTER TABLE zv ADD h NUMBER AS (d + 1)", "ORA-54012");
refused("ALTER TABLE zv ADD i NUMBER AS (zz + 1)", "ORA-00904");
refused("ALTER TABLE zv ADD k NUMBER AS (a + 1)", "ORA-54015");
ok("ALTER TABLE zv ADD m NUMBER AS (a * 3)");
rows("SELECT a, m FROM zv ORDER BY a, s", [[1, 3], [2, 6], [10, 30]]);
ok("DROP TABLE zv PURGE");

// Erreurs de création.
refused("CREATE TABLE zw (a NUMBER, b NUMBER DEFAULT 1 AS (a + 1))", "ORA-03099");
refused("CREATE TABLE zw (a NUMBER, b AS (a + 1) DEFAULT 1)", "ORA-02254");
refused("CREATE TABLE zw (a NUMBER, b AS (a + 1), c AS (b + 1))", "ORA-54012");
refused("CREATE TABLE zw (a NUMBER, b AS (SUM(a)))", "ORA-00934");
refused("CREATE TABLE zw (a NUMBER, b AS (a+1), c AS (A + 1))", "ORA-54015");
refused("CREATE TABLE zw (a NUMBER, b AS (a+1), c AS ((a + 1)))", "ORA-54015");
refused("CREATE TABLE zw (a NUMBER, s VARCHAR2(5), u VARCHAR2(3) AS (UPPER(s)))", "ORA-12899");
refused("CREATE TABLE zw (a NUMBER, b AS (1))", "non simulé");
refused("CREATE TABLE zw (a NUMBER, b NUMBER AS (1))", "non simulé");

// Contraintes et index sur une colonne virtuelle.
ok("CREATE TABLE zw (a NUMBER, s VARCHAR2(5), b NUMBER(2) AS (a * 100), u VARCHAR2(5) AS (UPPER(s)) NOT NULL, " +
  "k AS (a + 7) CONSTRAINT zw_k CHECK (k > 0), CONSTRAINT zw_u UNIQUE (b))");
refused("INSERT INTO zw (a, s) VALUES (5, 'x')", "ORA-01438");
refused("INSERT INTO zw (a, s) VALUES (0, NULL)", "ORA-01400");
refused("INSERT INTO zw (a, s) VALUES (-9, 'y')", "ORA-02290");
ok("INSERT INTO zw (a, s) VALUES (0, 'y')");
refused("INSERT INTO zw (a, s) VALUES (0, 'z')", "ORA-00001");
refused("INSERT INTO zw (a, b) VALUES (3, DEFAULT)", "ORA-01400");
refused("UPDATE zw SET s = NULL", "ORA-01407");
ok("CREATE VIEW zvw AS SELECT a, s, b FROM zw");
refused("INSERT INTO zvw VALUES (0, 'v', 2)", "ORA-54013");
refused("UPDATE zvw SET b = 1", "ORA-54017");
rows(columns("ZW"), [["A", "NUMBER", 22, "Y"], ["S", "VARCHAR2", 5, "Y"], ["B", "NUMBER", 22, "Y"],
  ["U", "VARCHAR2", 5, "N"], ["K", "NUMBER", 22, "Y"]]);
ok("CREATE INDEX zw_ix ON zw (k)");
rows("SELECT * FROM zw", [[0, "y", 0, "Y", 7]]);
ok("DROP VIEW zvw");
ok("DROP TABLE zw PURGE");

// Plus aucune colonne ordinaire : ORA-54037 ; colonne lue par une colonne virtuelle : ORA-54031.
refused("CREATE TABLE zq (a NUMBER AS (1))", "ORA-54037");
refused("CREATE TABLE zq (a AS (1), b AS (2))", "ORA-54037");
ok("CREATE TABLE zx (a NUMBER, b AS (a + 1))");
refused("ALTER TABLE zx DROP (a) CASCADE CONSTRAINTS", "ORA-54031");
ok("ALTER TABLE zx DROP (b)");
refused("ALTER TABLE zx DROP (a)", "ORA-12983");
ok("DROP TABLE zx PURGE");

// Types déduits : CHAR, DATE, NVL.
ok("CREATE TABLE zc (s CHAR(3), d DATE, c AS (s || 'x'), e AS (d + 1), n AS (NVL(s, 'ab')))");
rows("SELECT column_name, data_type, data_length FROM user_tab_columns WHERE table_name = 'ZC' ORDER BY column_id",
  [["S", "CHAR", 3], ["D", "DATE", 7], ["C", "CHAR", 4], ["E", "DATE", 7], ["N", "VARCHAR2", 3]]);
ok("DROP TABLE zc PURGE");

// Relevé sous Oracle (relecture) : TRIM, préfixe de table, casse, clé étrangère vers une colonne
// virtuelle (ORA-02292 en modifiant le parent), arrondi, colonne NOT NULL ajoutée à une table non vide.
ok("CREATE TABLE zt (s VARCHAR2(10), c VARCHAR2(10) AS (TRIM(s)), d VARCHAR2(10) AS (TRIM(BOTH 'x' FROM s)))");
ok("INSERT INTO zt (s) VALUES (' xa ')");
rows("SELECT * FROM zt", [[" xa ", "xa", " xa "]]);
ok("DROP TABLE zt PURGE");
ok("CREATE TABLE zt (a NUMBER, z NUMBER AS (zt.a + 1))");
ok("INSERT INTO zt (a) VALUES (1)");
rows("SELECT * FROM zt", [[1, 2]]);
ok("DROP TABLE zt PURGE");
refused('CREATE TABLE "Mix" ("Aa" NUMBER, c NUMBER AS (aa + 1))', "ORA-00904");
ok("CREATE TABLE zt (a NUMBER, c NUMBER AS (a * 2) PRIMARY KEY)");
ok("INSERT INTO zt (a) VALUES (1)");
ok("CREATE TABLE zu (id NUMBER REFERENCES zt (c))");
ok("INSERT INTO zu VALUES (2)");
refused("UPDATE zt SET a = 5", "ORA-02292");
ok("DROP TABLE zu PURGE");
ok("DROP TABLE zt PURGE");
ok("CREATE TABLE zt (a NUMBER, n NUMBER(5,1) AS (a * 1))");
ok("INSERT INTO zt (a) VALUES (1.25)");
rows("SELECT * FROM zt", [[1.25, 1.3]]);
ok("ALTER TABLE zt ADD e NUMBER AS (a + 1) NOT NULL");
refused("INSERT INTO zt (a) VALUES (NULL)", "ORA-01400");
rows("SELECT column_name, nullable FROM user_tab_columns WHERE table_name = 'ZT' ORDER BY column_id",
  [["A", "Y"], ["N", "Y"], ["E", "N"]]);
ok("DROP TABLE zt PURGE");
session.close();

console.log(`${fail ? "\x1b[31m" : "\x1b[32m"}${pass}/${pass + fail} OK\x1b[0m - colonnes virtuelles dans la session`);
process.exit(fail ? 1 : 0);
