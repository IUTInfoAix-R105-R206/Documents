// test-session-check-booleen.mjs - condition CHECK typée comme une requête dans la session simulée
// (translateCheck) : un texte devant IS TRUE, ou seul, y est lu comme un booléen à chaque ligne
// écrite (ORA-61800) ; une date y est refusée à la création. Valeurs relevées sous Oracle 23ai
// (sonde « CHECK : texte lu comme un booléen… » de oracle-session-probes.json).
//   node scripts/test-session-check-booleen.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));

const VIOLATED = "ORA-02290", BOOL = (v) => `ORA-61800: invalid boolean literal: ${v}`;
// [instruction, début de l'erreur ou null]
const STEPS = [
  ["CREATE TABLE c1 (id NUMBER, v VARCHAR2(5) CHECK (v IS TRUE))", null],
  ["INSERT INTO c1 VALUES (1, 'true')", null], ["INSERT INTO c1 VALUES (5, 'Y')", null],
  ["INSERT INTO c1 VALUES (2, 'abc')", BOOL("abc")], ["INSERT INTO c1 VALUES (3, 'no')", VIOLATED], ["INSERT INTO c1 VALUES (4, NULL)", VIOLATED],
  ["UPDATE c1 SET v = 'x' WHERE id = 1", BOOL("x")], ["UPDATE c1 SET v = 'off' WHERE id = 1", VIOLATED],
  ["INSERT INTO c1 SELECT 6, 'abc' FROM dual", BOOL("abc")],
  ["CREATE TABLE c2 (id NUMBER, v VARCHAR2(5), CONSTRAINT ck2 CHECK (v IS NOT TRUE))", null],
  ["INSERT INTO c2 VALUES (1, 'true')", VIOLATED], ["INSERT INTO c2 VALUES (2, 'abc')", BOOL("abc")],
  ["INSERT INTO c2 VALUES (3, 'no')", null], ["INSERT INTO c2 VALUES (4, NULL)", null],
  ["CREATE TABLE k1 (a VARCHAR2(5), b VARCHAR2(5), CHECK (a IS TRUE OR b = 'x'))", null],
  ["INSERT INTO k1 VALUES ('zz', 'y')", BOOL("zz")], ["INSERT INTO k1 VALUES ('on', 'y')", null],
  ["CREATE TABLE k2 (a VARCHAR2(5) CHECK (UPPER(a) IS TRUE))", null],
  ["INSERT INTO k2 VALUES ('yes')", null], ["INSERT INTO k2 VALUES ('abc')", BOOL("ABC")],
  ["CREATE TABLE k7 (v VARCHAR2(5) CHECK (v))", null],
  ["INSERT INTO k7 VALUES ('yes')", null], ["INSERT INTO k7 VALUES ('no')", VIOLATED], ["INSERT INTO k7 VALUES ('abc')", BOOL("abc")],
  ["CREATE TABLE c3 (n NUMBER CHECK (n IS TRUE))", null], ["INSERT INTO c3 VALUES (5)", null], ["INSERT INTO c3 VALUES (0)", VIOLATED],
  ["CREATE TABLE c7 (n NUMBER CHECK (n BETWEEN 1 AND 2 IS TRUE))", null], ["INSERT INTO c7 VALUES (3)", null], ["INSERT INTO c7 VALUES (0)", VIOLATED],
  // Contrainte ajoutée à une table remplie.
  ["CREATE TABLE c9 (id NUMBER, v VARCHAR2(5))", null], ["INSERT INTO c9 VALUES (1, 'no')", null],
  ["ALTER TABLE c9 ADD CONSTRAINT ck9 CHECK (v IS TRUE)", "ORA-02293"], ["UPDATE c9 SET v = 'yes'", null],
  ["ALTER TABLE c9 ADD CONSTRAINT ck9 CHECK (v IS TRUE)", null], ["INSERT INTO c9 VALUES (2, 'abc')", BOOL("abc")],
  // Dates et intervalles : refusés à la création.
  ["CREATE TABLE e1 (d DATE CHECK (d IS TRUE))", "ORA-00932"], ["CREATE TABLE e1 (d DATE CHECK (d IS NOT TRUE))", "ORA-61803"],
  ["CREATE TABLE e1 (d DATE, CHECK (d BETWEEN d AND d IS TRUE))", "ORA-61803"], ["CREATE TABLE e1 (d DATE CHECK (d))", "ORA-61801"],
  ["CREATE TABLE e1 (d DATE CHECK (-d < 0))", "ORA-00932"],
  ["CREATE TABLE e1 (d DATE CHECK (d > DATE '2026-01-01' + -INTERVAL '1' DAY))", "ORA-00932"],
  ["CREATE TABLE e1 (d DATE, CHECK (inconnu > 1 AND -d < 0))", "ORA-00904"],   // le nom d'abord
  ["CREATE TABLE e1 (d DATE CHECK (d > DATE '2026-01-01'), n NUMBER CHECK (n BETWEEN 1 AND 5))", null],   // rien n'a été créé avant
  ["CREATE TABLE tw AS WITH 'c' AS (SELECT 1 x FROM dual) SELECT * FROM c", "ORA-00903"],
  ["CREATE VIEW vw AS SELECT * FROM 'c1'", "ORA-00903"],
  ["CREATE VIEW vw AS SELECT d + -INTERVAL '1' MONTH AS x FROM e1", "ORA-00932"], ["CREATE VIEW vw AS SELECT -d AS x FROM e1", "ORA-00932"],
];
const session = new Session(SQL);
let pass = 0, fail = 0;
for (const [sql, want] of STEPS) {
  const { error } = session.execute(sql);
  if (want === null ? !error : (error ?? "").startsWith(want)) { pass++; continue; }
  fail++;
  console.log(`  ✗ ${sql}\n      obtenu : ${error ?? "accepté"}\n      attendu : ${want ?? "accepté"}`);
}
console.log(`${pass}/${pass + fail} OK - CHECK typé comme une requête`);
process.exit(fail ? 1 : 0);
