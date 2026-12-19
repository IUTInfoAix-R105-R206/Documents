// test-session-types-recopies.mjs - Deux types qu'une vue ou un CREATE TABLE … AS SELECT recopie (Oracle 23ai) :
//   - NOT NULL d'une colonne écrite +k ou (k) : gardé, celui d'une clé primaire seulement par une vue ;
//   - TIMESTAMP(n) : 6 par défaut, 9 pour un littéral TIMESTAMP '…'.
// Comparé à Oracle par la sonde « Types recopiés : … » d'oracle-session-probes.json.
//   node scripts/test-session-types-recopies.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));

let pass = 0, fail = 0;
const check = (label, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) pass++;
  else { fail++; console.log(`  ✗ ${label}\n      obtenu : ${JSON.stringify(got)}\n      attendu : ${JSON.stringify(expected)}`); }
};
const session = new Session(SQL);
const run = (sql) => { const r = session.execute(sql); return r.error ?? r.rows ?? null; };
const ok = (sql) => check(sql, run(sql), null);
const refused = (sql, start) => check(sql, String(run(sql)).slice(0, start.length), start);

ok("CREATE TABLE ek (k NUMBER PRIMARY KEY, n NUMBER, q NUMBER(5) NOT NULL, s VARCHAR2(5) NOT NULL, d DATE NOT NULL, i NUMBER(4,1) NOT NULL)");
ok("INSERT INTO ek VALUES (1, 1, 1, 'a', DATE '2026-01-10', 1)");

// [expression, type, NOT NULL dans une vue, NOT NULL dans un CREATE TABLE … AS]
const COLUMNS = [
  ["+k", "NUMBER", "N", "Y"], ["(k)", "NUMBER", "N", "Y"], ["+(k)", "NUMBER", "N", "Y"], ["(+k)", "NUMBER", "N", "Y"], ["+ek.k", "NUMBER", "N", "Y"],
  ["+(+k)", "NUMBER", "N", "Y"], ["+q", "NUMBER", "N", "N"], ["(q)", "NUMBER", "N", "N"], ["+s", "VARCHAR2", "N", "N"], ["+d", "DATE", "N", "N"], ["+i", "NUMBER", "N", "N"],
  ["+n", "NUMBER", "Y", "Y"], ["-k", "NUMBER", "Y", "Y"], ["-(-k)", "NUMBER", "Y", "Y"], ["k + 0", "NUMBER", "Y", "Y"], ["+(k + 1)", "NUMBER", "Y", "Y"], ["+1", "NUMBER", "Y", "Y"],
];
const nullable = (name) => run(`SELECT data_type, nullable FROM user_tab_columns WHERE table_name = '${name}'`)[0];
for (const [expression, type, view, table] of COLUMNS) {
  run(`CREATE OR REPLACE VIEW ev AS SELECT ${expression} AS c FROM ek`);
  check(`vue, ${expression}`, nullable("EV"), [type, view]);
  run(`CREATE TABLE ec AS SELECT ${expression} AS c FROM ek`);
  check(`table, ${expression}`, nullable("EC"), [type, table]);
  run("DROP TABLE ec");
}
run("CREATE OR REPLACE VIEW ev AS SELECT +k c1, +q c7, +n c8, +s c10 FROM ek");
for (const [select, want] of [
  ["+c1 AS c FROM ev", "N"], ["+c7 AS c FROM ev", "N"], ["+c8 AS c FROM ev", "Y"], ["+c10 AS c FROM ev", "N"],   // vue d'une vue
  ["+b.k AS c FROM ek a LEFT JOIN ek b ON a.k = b.k", "Y"], ["+a.k AS c FROM ek a LEFT JOIN ek b ON a.k = b.k", "N"],
  ["+k AS c FROM ek UNION SELECT k FROM ek", "Y"], ["+k AS c FROM ek GROUP BY +k", "N"], ["DISTINCT +k AS c FROM ek", "N"],
  ["+k AS c FROM ek GROUP BY ROLLUP(+k)", "Y"], ["+k AS c FROM ek GROUP BY CUBE(k, q)", "Y"], ["+k AS c FROM ek GROUP BY GROUPING SETS ((k), ())", "Y"],
]) {
  run(`CREATE OR REPLACE VIEW ew AS SELECT ${select}`);
  check(`vue, ${select}`, nullable("EW")?.[1], want);
}

// * sur une vue d'expressions : recopié, sans lecture d'une colonne nommée.
ok("CREATE VIEW e1 AS SELECT 1 x, 'a' y, SYSDATE z FROM dual");
for (const [i, select] of ["* FROM e1", "e1.* FROM e1", "e1.*, ek.k FROM ek, e1"].entries()) {
  ok(`CREATE VIEW f${i} AS SELECT ${select}`);
  check(select, run(`SELECT data_type, nullable FROM user_tab_columns WHERE table_name = 'F${i}' ORDER BY column_id`).slice(0, 3), [["NUMBER", "Y"], ["CHAR", "Y"], ["DATE", "Y"]]);
}

// Colonne d'une vue toujours NULL : +c n'en fait pas une colonne ordinaire.
ok("CREATE VIEW n1 AS SELECT NULL + 1 c FROM ek");
ok("CREATE VIEW n2 AS SELECT +c d FROM n1");
refused("CREATE TABLE n3 AS SELECT d FROM n2", "ORA-01723");

// TIMESTAMP(n).
const types = (name) => run(`DESCRIBE ${name}`).map((row) => row[2]);
const T = "TIMESTAMP '2026-01-10 10:00:00'";
ok("CREATE TABLE t3 (a TIMESTAMP, b TIMESTAMP(3), c TIMESTAMP(9), d TIMESTAMP(0))");
check("colonnes déclarées", types("t3"), ["TIMESTAMP(6)", "TIMESTAMP(3)", "TIMESTAMP(9)", "TIMESTAMP(0)"]);
check("dictionnaire", run("SELECT data_type, data_length, data_precision, data_scale FROM user_tab_columns WHERE table_name = 'T3' AND column_name <> 'C' ORDER BY column_id"),
  [["TIMESTAMP(6)", 11, null, 6], ["TIMESTAMP(3)", 11, null, 3], ["TIMESTAMP(0)", 7, null, 0]]);
ok(`CREATE TABLE t1 AS SELECT ${T} a, (${T}) b, +n n, MAX(${T}) OVER () m, ${T} + 1 p FROM ek`);
check("CREATE TABLE … AS", types("t1"), ["TIMESTAMP(9)", "TIMESTAMP(9)", "NUMBER", "TIMESTAMP(9)", "DATE"]);
check("valeurs", run("SELECT TO_CHAR(a, 'YYYY-MM-DD HH24:MI:SS'), TO_CHAR(p, 'YYYY-MM-DD HH24:MI:SS') FROM t1"), [["2026-01-10 10:00:00", "2026-01-11 10:00:00"]]);
ok(`CREATE VIEW v1 AS SELECT ${T} a, n FROM ek`);
check("vue", types("v1"), ["TIMESTAMP(9)", "NUMBER"]);
ok("CREATE TABLE t2 AS SELECT a, CAST(d AS TIMESTAMP) b, CAST(d AS TIMESTAMP(3)) c FROM t1, ek");
check("recopie et CAST", types("t2"), ["TIMESTAMP(9)", "TIMESTAMP(6)", "TIMESTAMP(3)"]);
for (const [union, want] of [["b x FROM t3 UNION SELECT a", 6], ["a x FROM t3 UNION ALL SELECT b", 6], ["d x FROM t3 UNION ALL SELECT b", 3]]) {
  run(`CREATE OR REPLACE VIEW vu AS SELECT ${union} FROM t3`);
  check(`vue, ${union}`, types("vu"), [`TIMESTAMP(${want})`]);   // la plus grande précision
}
ok("INSERT INTO t1 (a) VALUES (DATE '2026-02-02')");
refused("ALTER TABLE t1 MODIFY a TIMESTAMP", "ORA-30082");
ok("ALTER TABLE t2 MODIFY b TIMESTAMP(9)");
check("après MODIFY", types("t2"), ["TIMESTAMP(9)", "TIMESTAMP(9)", "TIMESTAMP(3)"]);
refused("CREATE TABLE tz (a TIMESTAMP(10))", "ORA-30088");
refused(`CREATE TABLE tz AS SELECT ${T} FROM dual`, "ORA-00998");
refused("CREATE TABLE tz AS SELECT TIMESTAMP '2026-01-10 10:00:00.5' a FROM dual", "non simulé");   // fraction de seconde
refused("CREATE TABLE tz AS SELECT a - a AS x FROM t1", "non simulé");                                 // un intervalle

session.close();
console.log(fail ? `${fail} échec(s) sur ${pass + fail}` : `${pass}/${pass} OK - types recopiés`);
process.exit(fail ? 1 : 0);
