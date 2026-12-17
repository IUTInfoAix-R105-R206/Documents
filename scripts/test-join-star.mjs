// test-join-star.mjs - SELECT * sur une jointure USING ou NATURAL, colonnes dans l'ordre d'Oracle
// 23ai : chaque jointure donne d'abord ses colonnes fusionnées (ordre de la liste USING, ou de
// l'opérande gauche pour NATURAL), puis le reste de la gauche, puis le reste de la droite. SQLite
// laisse la colonne fusionnée à sa place dans la table de gauche. Valeurs attendues : celles
// d'Oracle (sonde « USING et NATURAL : ordre des colonnes de * » de oracle-session-probes.json).
//   node scripts/test-join-star.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));

let pass = 0, fail = 0;
const session = new Session(SQL);
const run = (sql) => session.execute(sql);
const done = (sql) => {
  const r = run(sql);
  if (!r.error) pass++;
  else { fail++; console.log(`  ✗ ${sql}\n      ${r.error}`); }
};
// want : en-têtes, puis lignes (null : lignes non comparées).
const star = (sql, cols, rows = null) => {
  const r = run(sql);
  const got = r.error ?? [r.cols.join(" "), rows && r.rows];
  if (JSON.stringify(got) === JSON.stringify([cols, rows])) pass++;
  else { fail++; console.log(`  ✗ ${sql}\n      attendu : ${JSON.stringify([cols, rows])}\n      obtenu  : ${JSON.stringify(got)}`); }
};

for (const sql of [
  "CREATE TABLE ua (x NUMBER, k NUMBER, n VARCHAR2(5))",
  "CREATE TABLE ub (n VARCHAR2(5), y NUMBER, k NUMBER)",
  "CREATE TABLE uc (z NUMBER, k NUMBER, x NUMBER)",
  "CREATE TABLE ud (w NUMBER)",
  "INSERT INTO ua VALUES (1, 10, 'p')",
  "INSERT INTO ua VALUES (2, 20, 'q')",
  "INSERT INTO ub VALUES ('p', 2, 10)",
  "INSERT INTO ub VALUES ('r', 3, 30)",
  "INSERT INTO uc VALUES (3, 10, 1)",
  "INSERT INTO ud VALUES (7)",
]) done(sql);

// Une jointure.
star("SELECT * FROM ua JOIN ub USING (k)", "K X N N Y", [[10, 1, "p", "p", 2]]);
star("SELECT * FROM ua a JOIN ub b USING (k)", "K X N N Y", [[10, 1, "p", "p", 2]]);
star("SELECT * FROM ua JOIN ub USING (n, k)", "N K X Y", [["p", 10, 1, 2]]);
star("SELECT * FROM ua JOIN ub USING (k, n)", "K N X Y", [[10, "p", 1, 2]]);
star("SELECT * FROM ua NATURAL JOIN ub", "K N X Y", [[10, "p", 1, 2]]);
star("SELECT * FROM ub NATURAL JOIN ua", "N K Y X", [["p", 10, 2, 1]]);
star("SELECT * FROM ua NATURAL JOIN ud", "X K N W", [[1, 10, "p", 7], [2, 20, "q", 7]]);
// Jointures externes : la valeur fusionnée vient du côté qui a la ligne.
star("SELECT * FROM ua LEFT OUTER JOIN ub USING (k) ORDER BY k", "K X N N Y", [[10, 1, "p", "p", 2], [20, 2, "q", null, null]]);
star("SELECT * FROM ua RIGHT OUTER JOIN ub USING (k) ORDER BY k", "K X N N Y", [[10, 1, "p", "p", 2], [30, null, null, "r", 3]]);
star("SELECT * FROM ua FULL OUTER JOIN ub USING (k) ORDER BY k", "K X N N Y",
  [[10, 1, "p", "p", 2], [20, 2, "q", null, null], [30, null, null, "r", 3]]);
// Suites de jointures.
star("SELECT * FROM ua JOIN ub USING (k) JOIN uc USING (k)", "K X N N Y Z X", [[10, 1, "p", "p", 2, 3, 1]]);
star("SELECT * FROM ua JOIN ub USING (k) JOIN uc USING (x)", "X K N N Y Z K", [[1, 10, "p", "p", 2, 3, 10]]);
star("SELECT * FROM ua JOIN ub USING (n) JOIN uc USING (x)", "X N K Y K Z K", [[1, "p", 10, 2, 10, 3, 10]]);
star("SELECT * FROM ua JOIN ub ON ua.k = ub.k JOIN uc USING (x)", "X K N N Y K Z K", [[1, 10, "p", "p", 2, 10, 3, 10]]);
star("SELECT * FROM ua JOIN ub USING (k) JOIN uc ON uc.z = 3", "K X N N Y Z K X", [[10, 1, "p", "p", 2, 3, 10, 1]]);
star("SELECT * FROM ua NATURAL JOIN ub NATURAL JOIN uc", "K X N Y Z", [[10, 1, "p", 2, 3]]);
star("SELECT * FROM ud CROSS JOIN ua JOIN ub USING (k)", "K W X N N Y", [[10, 7, 1, "p", "p", 2]]);
star("SELECT * FROM uc, ua JOIN ub USING (k)", "Z K X K X N N Y", [[3, 10, 1, 10, 1, "p", "p", 2]]);
star("SELECT * FROM uc JOIN (ua JOIN ub USING (n)) USING (x)", "X Z K N K Y K", [[1, 3, 10, "p", 10, 2, 10]]);
// Table dérivée, WITH, sous-requêtes, opération ensembliste.
star("SELECT * FROM ua a JOIN (SELECT k, y FROM ub) b USING (k)", "K X N Y", [[10, 1, "p", 2]]);
star("SELECT * FROM ua JOIN (SELECT k, y FROM ub) USING (k)", "K X N Y", [[10, 1, "p", 2]]);
star("WITH q AS (SELECT y, k FROM ub) SELECT * FROM ua JOIN q USING (k)", "K X N Y", [[10, 1, "p", 2]]);
star("SELECT * FROM (SELECT * FROM ua NATURAL JOIN ub)", "K N X Y", [[10, "p", 1, 2]]);
star("SELECT * FROM ua NATURAL JOIN ub UNION SELECT 1, 'a', 2, 3 FROM dual ORDER BY 1", "K N X Y", [[1, "a", 2, 3], [10, "p", 1, 2]]);
star("SELECT DISTINCT * FROM ua NATURAL JOIN ub ORDER BY k", "K N X Y", [[10, "p", 1, 2]]);
star("SELECT COUNT(*) FROM ua JOIN ub USING (k)", "COUNT(*)", [[1]]);
star("SELECT x FROM ua WHERE EXISTS (SELECT * FROM ub JOIN uc USING (k) WHERE ub.n = ua.n)", "X", [[1]]);
// Table dérivée sans alias, noms en double : titres et valeurs dans le même ordre.
star("SELECT * FROM (SELECT n, k FROM ua) JOIN ub USING (k)", "K N N Y", [[10, "p", "p", 2]]);
star("SELECT * FROM (SELECT n, x, k FROM ua) JOIN (SELECT y, n, k FROM ub) USING (k)", "K N X Y N", [[10, "p", 1, 2, "p"]]);
star("SELECT * FROM (SELECT * FROM ua NATURAL JOIN ub) JOIN uc USING (k)", "K N X Y Z X", [[10, "p", 1, 2, 3, 1]]);
// Jointure entre parenthèses : son NATURAL ou RIGHT n'est pas celui de la jointure extérieure.
star("SELECT * FROM uc CROSS JOIN (ua NATURAL JOIN ub)", "Z K X K N X Y", [[3, 10, 1, 10, "p", 1, 2]]);
star("SELECT * FROM uc CROSS JOIN (ub NATURAL LEFT JOIN ua) ORDER BY y", "Z K X N K Y X", [[3, 10, 1, "p", 10, 2, 1], [3, 10, 1, "r", 30, 3, null]]);
star("SELECT * FROM uc JOIN (ua NATURAL JOIN ub) ON uc.z = 3", "Z K X K N X Y", [[3, 10, 1, 10, "p", 1, 2]]);
star("SELECT * FROM uc JOIN (ua RIGHT JOIN ub USING (n)) USING (x)", "X Z K N K Y K", [[1, 3, 10, "p", 10, 2, 10]]);
star("SELECT * FROM ua JOIN ub USING (k, k)", "K K X N N Y", [[10, 10, 1, "p", "p", 2]]);
// Vue et INSERT … SELECT * : colonnes dans cet ordre.
done("CREATE VIEW uv AS SELECT * FROM ua NATURAL JOIN ub");
star("SELECT * FROM uv", "K N X Y", [[10, "p", 1, 2]]);
star("SELECT column_name FROM user_tab_columns WHERE table_name = 'UV' ORDER BY column_id", "COLUMN_NAME", [["K"], ["N"], ["X"], ["Y"]]);
done("CREATE TABLE ue (k NUMBER, n VARCHAR2(5), x NUMBER, y NUMBER)");
done("INSERT INTO ue SELECT * FROM ua NATURAL JOIN ub");
star("SELECT * FROM ue", "K N X Y", [[10, "p", 1, 2]]);
// Nom entre guillemets gardé.
done('CREATE TABLE um ("MiXeD" NUMBER, k NUMBER)');
done("INSERT INTO um VALUES (5, 10)");
star("SELECT * FROM um JOIN ua USING (k)", "K MiXeD X N", [[10, 5, 1, "p"]]);
// Type d'une colonne commune dans une vue : celui de la dernière table, de la gauche après LEFT JOIN.
done("CREATE TABLE va (k NUMBER(4) NOT NULL, n VARCHAR2(5), x NUMBER)");
done("CREATE TABLE vb (n VARCHAR2(7) NOT NULL, y NUMBER, k NUMBER(6) NOT NULL)");
const typed = (from, want) => {
  for (const list of ["*", "k, n, x, y"]) {
    done(`CREATE OR REPLACE VIEW vt AS SELECT ${list} FROM ${from}`);
    star("SELECT column_name || data_precision || ' ' || data_length || nullable c FROM user_tab_columns WHERE table_name = 'VT' ORDER BY column_id",
      "C", want.map((x) => [x]));
  }
};
typed("va JOIN vb USING (k, n)", ["K6 22N", "N 7N", "X 22Y", "Y 22Y"]);
typed("va LEFT JOIN vb USING (k, n)", ["K4 22N", "N 5Y", "X 22Y", "Y 22Y"]);
typed("va RIGHT JOIN vb USING (k, n)", ["K6 22N", "N 7N", "X 22Y", "Y 22Y"]);
typed("va FULL JOIN vb USING (k, n)", ["K 22Y", "N 7Y", "X 22Y", "Y 22Y"]);
session.close();

console.log(`${fail ? "\x1b[31m" : "\x1b[32m"}${pass}/${pass + fail} OK\x1b[0m - SELECT * sur USING et NATURAL`);
process.exit(fail ? 1 : 0);
