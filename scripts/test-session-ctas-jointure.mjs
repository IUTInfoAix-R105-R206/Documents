// test-session-ctas-jointure.mjs - CREATE TABLE … AS SELECT sur une jointure USING ou NATURAL : types et
// NOT NULL des colonnes, comme Oracle 23ai (valeurs relevées sous Oracle) ; LIMIT, FETCH et OFFSET,
// alias de table devant USING.
//   node scripts/test-session-ctas-jointure.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));

let pass = 0, fail = 0;
const session = new Session(SQL);
const same = (label, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else { fail++; console.log(`  ✗ ${label}\n      attendu : ${JSON.stringify(want)}\n      obtenu  : ${JSON.stringify(got)}`); }
};
const done = (sql) => same(sql, session.execute(sql).error ?? null, null);

for (const sql of [
  "CREATE TABLE c1 (k NUMBER(4) NOT NULL, s CHAR(3) NOT NULL, v VARCHAR2(5) NOT NULL, d DATE NOT NULL)",
  "CREATE TABLE c2 (k NUMBER(6) NOT NULL, s CHAR(3), y NUMBER(5,1) NOT NULL, v VARCHAR2(9) NOT NULL)",
  "CREATE TABLE c3 (k NUMBER(8) NOT NULL, z CHAR(5) NOT NULL)",
  "INSERT INTO c1 VALUES (1, 'x', 'x', DATE '2024-01-01')",
  "INSERT INTO c2 VALUES (1, 'x', 3, 'x')",
  "INSERT INTO c3 VALUES (1, 'x')",
]) done(sql);

// want : « COLONNE TYPE taille[ précision échelle] N|Y » de chaque colonne de la table créée.
const typed = (query, want, names = "") => {
  done(`CREATE TABLE nt ${names} AS ${query}`);
  const r = session.execute("SELECT column_name || ' ' || data_type || ' ' || data_length || NVL2(data_precision, ' ' || data_precision || ' ' || data_scale, '') || ' ' || nullable FROM user_tab_columns WHERE table_name = 'NT' ORDER BY column_id");
  same(query, r.error ?? r.rows.map(([x]) => x), want);
  session.execute("DROP TABLE nt");
};
typed("SELECT * FROM c1 JOIN c2 USING (k, s, v)", ["K NUMBER 22 6 0 N", "S CHAR 3 Y", "V VARCHAR2 9 N", "D DATE 7 N", "Y NUMBER 22 5 1 N"]);
typed("SELECT * FROM c1 LEFT JOIN c2 USING (k, s, v)", ["K NUMBER 22 4 0 N", "S CHAR 3 N", "V VARCHAR2 5 N", "D DATE 7 N", "Y NUMBER 22 5 1 Y"]);
typed("SELECT * FROM c1 RIGHT JOIN c2 USING (k, s, v)", ["K NUMBER 22 6 0 N", "S CHAR 3 Y", "V VARCHAR2 9 N", "D DATE 7 Y", "Y NUMBER 22 5 1 N"]);
typed("SELECT * FROM c1 FULL JOIN c2 USING (k, s, v)", ["K NUMBER 22 Y", "S CHAR 3 Y", "V VARCHAR2 9 Y", "D DATE 7 Y", "Y NUMBER 22 5 1 Y"]);
typed("SELECT * FROM c1 FULL JOIN c3 USING (k)", ["K NUMBER 22 Y", "S CHAR 3 Y", "V VARCHAR2 5 Y", "D DATE 7 Y", "Z CHAR 5 Y"]);
typed("SELECT * FROM c1 NATURAL JOIN c2 NATURAL JOIN c3",
  ["K NUMBER 22 8 0 N", "S CHAR 3 Y", "V VARCHAR2 9 N", "D DATE 7 N", "Y NUMBER 22 5 1 N", "Z CHAR 5 N"]);
typed("SELECT k + 1 p, MAX(s) m, UPPER(v) u, y FROM c1 JOIN c2 USING (k, s, v) GROUP BY k, v, y",
  ["P NUMBER 22 Y", "M CHAR 3 Y", "U VARCHAR2 9 Y", "Y NUMBER 22 5 1 N"]);
typed("SELECT k, d, z FROM c1 JOIN c3 USING (k)", ["A NUMBER 22 8 0 N", "B DATE 7 N", "C CHAR 5 N"], "(a, b, c)");
typed("SELECT c1.d, c2.y, k FROM c1 JOIN c2 USING (k)", ["D DATE 7 N", "Y NUMBER 22 5 1 N", "K NUMBER 22 6 0 N"]);
typed("SELECT k, z FROM c1 LEFT JOIN c2 USING (k) LEFT JOIN c3 USING (k)", ["K NUMBER 22 4 0 N", "Z CHAR 5 Y"]);
typed("SELECT NVL(k, 0) n, k FROM c1 FULL JOIN c2 USING (k)", ["N NUMBER 22 Y", "K NUMBER 22 Y"]);
// '' et NULL dans || ou CONCAT : ignorés (taille et CHAR des autres opérandes) ; seuls : ORA-01723 (relevé sous Oracle).
typed("SELECT v || '' a, '' || v b, v || NULL c, s || '' e, CONCAT(v, '') f, CONCAT('', s) g, v || '' || s h, ('' || v) i FROM c1",
  ["A VARCHAR2 5 Y", "B VARCHAR2 5 Y", "C VARCHAR2 5 Y", "E CHAR 3 Y", "F VARCHAR2 5 Y", "G CHAR 3 Y", "H VARCHAR2 8 Y", "I VARCHAR2 5 Y"]);
// NULL, lui, rend la concaténation VARCHAR2 (s || '' reste CHAR).
typed("SELECT s || NULL a, CONCAT(s, NULL) b, NULL || s c, s || '' || NULL d FROM c1",
  ["A VARCHAR2 3 Y", "B VARCHAR2 3 Y", "C VARCHAR2 3 Y", "D VARCHAR2 3 Y"]);
// '' : CHAR de taille 0 pour une fonction aussi (relevé sous Oracle).
typed("SELECT NVL('', 'x') a, s || UPPER('') b, '' || 'abc' c, CAST(NULL AS VARCHAR2(4)) || '' d FROM c1",
  ["A VARCHAR2 1 Y", "B CHAR 3 Y", "C CHAR 3 Y", "D VARCHAR2 4 Y"]);
for (const empty of ["CONCAT('', '')", "'' || NULL", "('') || ('')", "UPPER('')"]) {
  same(`CTAS ${empty}`, (session.execute(`CREATE TABLE nu AS SELECT ${empty} x FROM c1`).error ?? "").slice(0, 9), "ORA-01723");
}
// Nom en double : refusé comme Oracle ; valeurs recopiées dans l'ordre d'Oracle.
same("S en double", (session.execute("CREATE TABLE nt AS SELECT * FROM c2 JOIN c1 USING (v, k)").error ?? "").slice(0, 9), "ORA-00957");
done("CREATE TABLE nt AS SELECT * FROM c2 JOIN c1 USING (v, k, s)");
const copied = session.execute("SELECT * FROM nt");
same("valeurs", copied.error ?? [copied.cols.join(" "), copied.rows.map((r) => r.slice(0, 4))], ["V K S Y D", [["x", 1, "x  ", 3]]]);

// Alias LIMIT, FETCH, OFFSET.
const rows = (sql, want) => { const r = session.execute(sql); same(sql, r.error ?? r.rows, want); };
rows("SELECT COUNT(*) FROM c1 JOIN c3 limit USING (k)", [[1]]);
rows("SELECT COUNT(*) FROM c1 JOIN c3 fetch USING (k)", [[1]]);
rows("SELECT COUNT(*) FROM c1 JOIN c3 offset USING (k) WHERE offset.z = 'x'", [[1]]);
rows("SELECT limit.z FROM c1 LEFT JOIN c3 limit USING (k) FETCH FIRST 1 ROWS ONLY", [["x    "]]);
rows("SELECT * FROM c3 limit FETCH FIRST 1 ROWS ONLY", [[1, "x    "]]);
rows("SELECT * FROM c3 fetch FETCH FIRST 1 ROWS ONLY", [[1, "x    "]]);
rows("SELECT * FROM c3 offset OFFSET 1 ROWS", []);
rows("SELECT fetch.z FROM c3 fetch WHERE fetch.k = 1 ORDER BY fetch.k", [["x    "]]);
rows("SELECT * FROM c3 OFFSET 1 ROWS", []);
// USING sans JOIN : code d'Oracle.
for (const word of ["limit", "fetch", "x"]) {
  const { error } = session.execute(`SELECT * FROM c3 ${word} USING (k)`);
  same(`FROM c3 ${word} USING (k)`, (error ?? "").split(" following")[0], "ORA-03049: SQL keyword 'USING' is not syntactically valid");
}
session.close();

console.log(`${fail ? "\x1b[31m" : "\x1b[32m"}${pass}/${pass + fail} OK\x1b[0m - CREATE TABLE AS SELECT sur USING et NATURAL, alias LIMIT`);
process.exit(fail ? 1 : 0);
