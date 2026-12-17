// test-session-char.mjs - CHAR dans la session simulée (oracle-session.js), comme Oracle 23ai :
// une valeur CHAR(n) est rangée complétée par des blancs ; deux valeurs CHAR (colonne CHAR ou NCHAR,
// littéral, UPPER/LOWER d'un CHAR) se comparent en complétant la plus courte (« blank-padded ») ;
// dès qu'un côté est VARCHAR2 (colonne, TRIM, SUBSTR…), la comparaison est stricte. LIKE ne
// complète pas. Valeurs attendues : celles d'Oracle (sonde « CHAR : comparaison complétée… » de
// oracle-session-probes.json, comparée à Oracle par verify-oracle-session).
//   node scripts/test-session-char.mjs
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
const rows = (sql) => {
  const r = run(sql);
  return r.error ?? r.rows;
};
const same = (label, sql, want) => {
  const got = rows(sql);
  check(label, JSON.stringify(got) === JSON.stringify(want), got);
};
const refused = (label, sql, code) => {
  const r = run(sql);
  check(label, (r.error ?? "").startsWith(code), r.error ?? r.rows);
};

for (const sql of [
  "CREATE TABLE T (c CHAR(3) CHECK (c IN ('ab', 'x')), d CHAR(5), v VARCHAR2(3))",
  "INSERT INTO T VALUES ('x', 'x', 'x')",
  "INSERT INTO T VALUES ('ab', 'zz', 'ab')",
]) {
  const r = run(sql);
  check(`préparation : ${sql}`, !r.error, r.error);
}
refused("CHECK refuse toujours une autre valeur", "INSERT INTO T VALUES ('y', 'y', 'y')", "ORA-02290");

// Rangée complétée : LENGTH et la concaténation voient les blancs.
same("LENGTH(c) = 3", "SELECT LENGTH(c), c || '|' FROM T WHERE v = 'x'", [[3, "x  |"]]);

// CHAR et littéral : complétés.
same("c = 'x'", "SELECT v FROM T WHERE c = 'x'", [["x"]]);
same("'x' = c", "SELECT v FROM T WHERE 'x' = c", [["x"]]);
same("c = 'x  '", "SELECT v FROM T WHERE c = 'x  '", [["x"]]);
same("c IN ('x', 'zz')", "SELECT v FROM T WHERE c IN ('x', 'zz')", [["x"]]);
same("c < 'b'", "SELECT v FROM T WHERE c < 'b' ORDER BY v", [["ab"]]);
same("c BETWEEN 'a' AND 'ab'", "SELECT v FROM T WHERE c BETWEEN 'a' AND 'ab'", [["ab"]]);
same("deux littéraux", "SELECT COUNT(*) FROM DUAL WHERE 'a ' = 'a'", [[1]]);
// CHAR et CHAR de longueurs différentes : complétés.
same("CHAR(3) = CHAR(5)", "SELECT v FROM T WHERE c = d", [["x"]]);
// UPPER d'un CHAR reste un CHAR.
same("UPPER(c) = 'AB'", "SELECT v FROM T WHERE UPPER(c) = 'AB'", [["ab"]]);

// Un côté VARCHAR2 : comparaison stricte.
same("CHAR = colonne VARCHAR2", "SELECT COUNT(*) FROM T WHERE c = v", [[0]]);
same("CHAR = TRIM(CHAR)", "SELECT COUNT(*) FROM T WHERE c = TRIM(c)", [[0]]);
same("TRIM(c) = 'x'", "SELECT v FROM T WHERE TRIM(c) = 'x'", [["x"]]);
// UNION d'un CHAR et d'un VARCHAR2 : 'x  ' et 'x' restent deux valeurs.
same("UNION CHAR et VARCHAR2", "SELECT c || '|' FROM (SELECT c FROM T WHERE v = 'x' UNION SELECT v FROM T WHERE v = 'x') ORDER BY 1",
  [["x  |"], ["x|"]]);

// LIKE ne complète pas.
same("c LIKE 'x'", "SELECT COUNT(*) FROM T WHERE c LIKE 'x'", [[0]]);
same("c LIKE 'x%'", "SELECT COUNT(*) FROM T WHERE c LIKE 'x%'", [[1]]);

// CHECK : comparaison selon les types, comme dans une requête.
check("CHECK (c = TRIM(c))", !run("CREATE TABLE T2 (c CHAR(3) CHECK (c = TRIM(c)))").error);
refused("CHECK (c = TRIM(c)) refuse 'x'", "INSERT INTO T2 VALUES ('x')", "ORA-02290");
check("CHECK (c = TRIM(c)) accepte 'abc'", !run("INSERT INTO T2 VALUES ('abc')").error);

// Vue : la colonne reste un CHAR.
check("vue sur un CHAR", !run("CREATE VIEW W AS SELECT c, v FROM T").error);
same("vue : c = 'ab'", "SELECT v FROM W WHERE c = 'ab'", [["ab"]]);
// Vue dont la condition compare un CHAR.
check("vue filtrée", !run("CREATE VIEW W2 AS SELECT v FROM T WHERE c = 'x'").error);
same("vue filtrée : lignes", "SELECT v FROM W2", [["x"]]);

// UPDATE : la contrainte reste vérifiée sur la valeur complétée.
check("UPDATE vers 'ab'", !run("UPDATE T SET c = 'ab' WHERE v = 'x'").error);
same("après UPDATE", "SELECT COUNT(*) FROM T WHERE c = 'ab'", [[2]]);

// Colonne résolue par sa table : un VARCHAR2 du même nom dans une autre table n'y change rien.
for (const sql of [
  "CREATE TABLE A (id NUMBER, s CHAR(3))",
  "INSERT INTO A VALUES (1, 'x')",
  "CREATE TABLE B (id NUMBER, s VARCHAR2(3))",
  "INSERT INTO B VALUES (1, 'x')",
]) {
  const r = run(sql);
  check(`préparation : ${sql}`, !r.error, r.error);
}
same("homonyme VARCHAR2 ailleurs : s = 'x'", "SELECT id FROM A WHERE s = 'x'", [[1]]);
same("homonyme : VARCHAR2 strict", "SELECT id FROM B WHERE s = 'x '", []);
same("qualifiée : a.s = 'x '", "SELECT a.id FROM A a, B b WHERE a.id = b.id AND a.s = 'x '", [[1]]);
same("qualifiée : b.s = 'x ' strict", "SELECT a.id FROM A a, B b WHERE a.id = b.id AND b.s = 'x '", []);
same("qualifiée par la table", "SELECT A.id FROM A WHERE A.s = 'x '", [[1]]);
same("sous-requête corrélée", "SELECT id FROM B WHERE EXISTS (SELECT 1 FROM A WHERE A.id = B.id AND s = 'x ')", [[1]]);
same("colonne de l'englobante", "SELECT id FROM A WHERE EXISTS (SELECT 1 FROM B WHERE B.id = A.id AND A.s = 'x ')", [[1]]);
// Table dérivée ou WITH : TRIM(s) est un VARCHAR2, la comparaison reste stricte.
same("table dérivée : TRIM(s) s", "SELECT id FROM (SELECT id, TRIM(s) s FROM A) WHERE s = 'x '", []);
same("WITH : TRIM(s) s", "WITH q AS (SELECT id, TRIM(s) s FROM A) SELECT id FROM q WHERE s = 'x '", []);
check("UPDATE : WHERE sur un CHAR", !run("UPDATE A SET id = 2 WHERE s = 'x '").error);
same("UPDATE : ligne modifiée", "SELECT id FROM A", [[2]]);
session.close();

console.log(`${fail ? "\x1b[31m" : "\x1b[32m"}${pass}/${pass + fail} OK\x1b[0m - CHAR dans la session`);
process.exit(fail ? 1 : 0);
