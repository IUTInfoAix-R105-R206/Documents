// test-session-guillemets.mjs - noms entre guillemets dans la session simulée (oracle-session.js),
// comme Oracle : un nom entre guillemets garde sa casse ("MiXeD"), un nom sans guillemets est rangé
// en majuscules. Affichage (en-têtes, DESCRIBE, dictionnaire) et refus d'une référence écrite
// avec une autre casse. Limite : deux noms qui ne diffèrent que par la casse ("t3" et T3) ne
// coexistent pas sous SQLite, refusés « non simulé ». Valeurs d'Oracle 23ai (sonde « Noms entre
// guillemets » de oracle-session-probes.json, comparée par verify-oracle-session).
//   node scripts/test-session-guillemets.mjs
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
const same = (label, sql, cols, rows) => {
  const r = run(sql);
  check(label, !r.error && JSON.stringify(r.cols) === JSON.stringify(cols) &&
    (rows === undefined || JSON.stringify(r.rows) === JSON.stringify(rows)), r.error ?? [r.cols, r.rows]);
};
const refused = (label, sql, code) => {
  const r = run(sql);
  check(label, (r.error ?? "").startsWith(code), r.error ?? [r.cols, r.rows]);
};

for (const sql of [
  'CREATE TABLE "MiXeD" ("Col" NUMBER, b NUMBER, CONSTRAINT "Pk" PRIMARY KEY ("Col"))',
  'INSERT INTO "MiXeD" VALUES (1, 2)',
  'CREATE VIEW "Vue" AS SELECT "Col" AS "Xy", b FROM "MiXeD"',
  "CREATE TABLE T2 (col NUMBER)",
  "INSERT INTO T2 VALUES (7)",
]) check(`préparation : ${sql}`, !run(sql).error, run("SELECT 1 FROM DUAL"));

// Affichage : la casse d'origine des noms entre guillemets, les autres en majuscules.
same("SELECT *", 'SELECT * FROM "MiXeD"', ["Col", "B"], [[1, 2]]);
same("SELECT alias.*", 'SELECT m.* FROM "MiXeD" m', ["Col", "B"]);
same("colonnes citées", 'SELECT "Col", b FROM "MiXeD"', ["Col", "B"]);
same("vue : SELECT *", 'SELECT * FROM "Vue"', ["Xy", "B"], [[1, 2]]);
same("DESCRIBE", 'DESCRIBE "MiXeD"', ["Name", "Null?", "Type"]);
check("DESCRIBE : noms", JSON.stringify(run('DESCRIBE "MiXeD"').rows?.map((r) => r[0])) === '["Col","B"]',
  run('DESCRIBE "MiXeD"').rows);
same("User_Tab_Columns", "SELECT table_name, column_name FROM User_Tab_Columns WHERE table_name = 'MiXeD' ORDER BY column_id",
  ["TABLE_NAME", "COLUMN_NAME"], [["MiXeD", "Col"], ["MiXeD", "B"]]);
same("User_Tables", "SELECT table_name FROM User_Tables ORDER BY 1", ["TABLE_NAME"], [["MiXeD"], ["T2"]]);
same("User_Views", "SELECT view_name FROM User_Views", ["VIEW_NAME"], [["Vue"]]);
same("User_Constraints", "SELECT constraint_name, table_name FROM User_Constraints WHERE constraint_type = 'P'",
  ["CONSTRAINT_NAME", "TABLE_NAME"], [["Pk", "MiXeD"]]);
same("User_Cons_Columns", "SELECT column_name FROM User_Cons_Columns WHERE constraint_name = 'Pk'",
  ["COLUMN_NAME"], [["Col"]]);

// Une autre casse ne désigne pas le même nom : refus d'Oracle.
refused("colonne sans guillemets", 'SELECT col FROM "MiXeD"', "ORA-00904");
refused("colonne en majuscules entre guillemets", 'SELECT "COL" FROM "MiXeD"', "ORA-00904");
refused("table sans guillemets", 'SELECT "Col" FROM mixed', "ORA-00942");
refused("INSERT dans la table sans guillemets", "INSERT INTO mixed VALUES (3, 4)", "ORA-00942");
refused("UPDATE d'une colonne sans guillemets", 'UPDATE "MiXeD" SET col = 5', "ORA-00904");
refused("WHERE sur une colonne sans guillemets", 'SELECT b FROM "MiXeD" WHERE col = 1', "ORA-00904");
refused("DROP TABLE sans guillemets", "DROP TABLE mixed", "ORA-00942");
refused("ALTER TABLE sans guillemets", "ALTER TABLE mixed ADD (z NUMBER)", "ORA-00942");
refused("DROP COLUMN sans guillemets", 'ALTER TABLE "MiXeD" DROP COLUMN col', "ORA-00904");
refused("REFERENCES sans guillemets", "CREATE TABLE F (x NUMBER REFERENCES mixed)", "ORA-00942");
refused("DESCRIBE sans guillemets", "DESCRIBE mixed", "ORA-04043");
refused("vue sans guillemets", "SELECT * FROM vue", "ORA-00942");

// Une colonne sans guillemets d'une autre table reste lisible.
same("colonne COL d'une autre table", "SELECT col FROM T2", ["COL"], [[7]]);
same("alias de la requête", 'SELECT "Col" AS col FROM "MiXeD" ORDER BY col', ["COL"], [[1]]);

// Limite : deux noms qui ne diffèrent que par la casse (Oracle les accepte).
refused("table de même nom à la casse près", "CREATE TABLE Mixed (a NUMBER)", "non simulé");
refused("colonnes de même nom à la casse près", 'CREATE TABLE T4 ("Col" NUMBER, col NUMBER)', "non simulé");

// Qualificatif : la table s'écrit comme créée ; un alias, ou le nom exact, la désigne.
refused("qualificatif sans guillemets", 'SELECT mixed.b FROM "MiXeD"', 'ORA-00904: "MIXED"."B"');
same("qualificatif exact", 'SELECT "MiXeD".b FROM "MiXeD"', ["B"], [[2]]);
same("qualificatif par l'alias", 'SELECT mixed.b FROM "MiXeD" mixed', ["B"], [[2]]);

// Limite : SQLite confond deux colonnes de tables différentes qui ne diffèrent que par la casse.
run("CREATE TABLE T5 (b NUMBER, col NUMBER)");
refused("colonnes Col et COL dans une même requête", 'SELECT col FROM "MiXeD", T5', "non simulé");
same("colonnes Col et COL qualifiées", 'SELECT t5.col, m."Col" FROM T5, "MiXeD" m', ["COL", "Col"]);
refused("jointure naturelle sur Col et COL", 'SELECT * FROM "MiXeD" NATURAL JOIN T5', "non simulé");

// Portée de chaque requête : sous-requête, UNION, table dérivée, WITH ne croisent pas "Col" et COL.
same("sous-requête non corrélée", 'SELECT col FROM T5 WHERE b IN (SELECT b FROM "MiXeD")', ["COL"]);
same("UNION", 'SELECT col FROM T5 UNION SELECT "Col" FROM "MiXeD"', ["COL"]);
same("table dérivée qualifiée", 'SELECT x.col FROM (SELECT col FROM T5) x, "MiXeD"', ["COL"]);
same("WITH inutilisé", 'WITH w AS (SELECT * FROM "MiXeD") SELECT col FROM T5', ["COL"]);
same("sous-requête sur \"Col\"", 'SELECT col FROM T5 WHERE col IN (SELECT "Col" FROM "MiXeD")', ["COL"]);
refused("sous-requête corrélée sur COL", 'SELECT b FROM T5 WHERE EXISTS (SELECT 1 FROM "MiXeD" WHERE col = 1)', "non simulé");

// Alias de colonne ou de table : des noms de la requête, pas des colonnes.
same("alias \"Col\" et ORDER BY", 'SELECT t5.col AS "Col" FROM "MiXeD" m JOIN T5 ON m.b = t5.b ORDER BY "Col"', ["Col"]);
same("alias col et ORDER BY", 'SELECT m.b col FROM "MiXeD" m, T5 ORDER BY col', ["COL"]);
same("alias de table col", 'SELECT col.b FROM T5 col, "MiXeD" m', ["B"]);
// Sous-requête corrélée à une table dérivée : colonnes inconnues, SQLite pourrait mal lier col.
refused("corrélée à une table dérivée", 'SELECT t.b FROM (SELECT b, col FROM T5) t WHERE EXISTS ' +
  '(SELECT 1 FROM "MiXeD" m WHERE m.b = t.b AND col = 1)', "non simulé");

// Nom entre guillemets avec une espace, un tiret, un chiffre en tête (valeurs d'Oracle 23ai).
const rows = (label, sql, want) => {
  const r = run(sql);
  check(label, !r.error && JSON.stringify(r.rows) === JSON.stringify(want), r.error ?? r.rows);
};
const ok = (sql) => { const r = run(sql); check(sql, !r.error, r.error); };
ok('CREATE TABLE "d e" ("c d" NUMBER PRIMARY KEY, "X y" VARCHAR2(5) NOT NULL, "z-1" NUMBER CHECK ("z-1" > 0))');
ok(`INSERT INTO "d e" VALUES (1, 'a', 3)`);
ok(`INSERT INTO "d e" ("c d", "X y", "z-1") VALUES (2, 'b', 4)`);
refused("CHECK nommé par Oracle", `INSERT INTO "d e" VALUES (3, 'c', 0)`, "ORA-02290");
same("espace : *", 'SELECT * FROM "d e" ORDER BY 1', ["c d", "X y", "z-1"], [[1, "a", 3], [2, "b", 4]]);
same("espace : colonnes", 'SELECT "c d", "X y" FROM "d e" WHERE "c d" = 1', ["c d", "X y"], [[1, "a"]]);
rows("espace : alias de table", 'SELECT t."c d" + 1 FROM "d e" t ORDER BY 1', [[2], [3]]);
same("espace : alias de colonne", 'SELECT "c d" "a b" FROM "d e" ORDER BY 1', ["a b"], [[1], [2]]);
rows("espace : dictionnaire", "SELECT table_name FROM user_tables WHERE table_name LIKE '%e'", [["d e"]]);
rows("espace : colonnes du dictionnaire", "SELECT column_name, data_type, nullable FROM user_tab_columns " +
  "WHERE table_name = 'd e' ORDER BY column_id", [["c d", "NUMBER", "N"], ["X y", "VARCHAR2", "N"], ["z-1", "NUMBER", "Y"]]);
rows("espace : contraintes", "SELECT constraint_type, search_condition FROM user_constraints " +
  "WHERE table_name = 'd e' ORDER BY 1, 2", [["C", '"X y" IS NOT NULL'], ["C", '"z-1" > 0'], ["P", null]]);
ok('CREATE VIEW "v w" AS SELECT "c d", "X y" "a b" FROM "d e"');
rows("espace : vue", 'SELECT * FROM "v w" ORDER BY 1', [[1, "a"], [2, "b"]]);
rows("espace : colonnes de la vue", "SELECT column_name FROM user_tab_columns WHERE table_name = 'v w' " +
  "ORDER BY column_id", [["c d"], ["a b"]]);
ok(`UPDATE "d e" SET "c d" = "c d" + 10 WHERE "X y" = 'a'`);
ok(`DELETE FROM "d e" WHERE "X y" = 'b'`);
ok('ALTER TABLE "d e" ADD ("e f" NUMBER DEFAULT 7)');
rows("espace : après ALTER", 'SELECT * FROM "d e" ORDER BY 1', [[11, "a", 3, 7]]);
ok('ALTER TABLE "d e" DROP COLUMN "e f"');
ok('CREATE TABLE "1x" AS SELECT "c d" "k k", "X y" FROM "d e"');
same("chiffre en tête : CTAS", 'SELECT * FROM "1x"', ["k k", "X y"], [[11, "a"]]);
refused("nom vide", 'CREATE TABLE "" (a NUMBER)', "ORA-01741");
refused("guillemet dans le nom", 'CREATE TABLE "a""b" (a NUMBER)', "ORA-25716");
ok('CREATE TABLE e2 ("a b" NUMBER)');
check("DESCRIBE d'un nom avec espace", JSON.stringify(run('DESCRIBE "d e"').rows) ===
  '[["c d","NOT NULL","NUMBER"],["X y","NOT NULL","VARCHAR2(5)"],["z-1",null,"NUMBER"]]', run('DESCRIBE "d e"').rows);
refused("DESCRIBE : guillemet non fermé", 'DESCRIBE "d e', "SP2-0312");
refused("autre casse avec espace", 'SELECT "A b" FROM e2', "ORA-00904");
// Vue SELECT * sur une table à colonne entre guillemets : Oracle la crée (relevé sous Oracle).
ok('CREATE VIEW "w*" AS SELECT * FROM "d e"');
same("vue SELECT * : colonnes entre guillemets", 'SELECT * FROM "w*"', ["c d", "X y", "z-1"], [[11, "a", 3]]);
ok('CREATE VIEW w2 AS SELECT t.* FROM "d e" t');
same("vue t.* : colonnes entre guillemets", "SELECT * FROM w2", ["c d", "X y", "z-1"], [[11, "a", 3]]);
// Expression sans alias, même quand un nom entre guillemets du FROM s'écrit comme son en-tête.
ok('CREATE TABLE "1" (a NUMBER)');
refused("vue : expression sans alias", 'CREATE VIEW w3 AS SELECT 1 FROM "1"', "ORA-00998");
// Limites : casse seule entre deux alias, crochet fermant dans un nom (SQLite ne sait pas l'écrire).
refused("CTAS : alias ne différant que par la casse", 'CREATE TABLE x3 AS SELECT "c d" "e f", "c d" "E F" FROM "d e"', "non simulé");
refused("vue : alias ne différant que par la casse", 'CREATE VIEW w4 AS SELECT "c d" "e f", "c d" "E F" FROM "d e"', "non simulé");
refused("crochet fermant dans un nom", 'CREATE TABLE "t]" (a NUMBER)', "non simulé");
ok('DROP VIEW "w*"');
ok("DROP VIEW w2");
ok('DROP TABLE "1" PURGE');
ok('DROP TABLE "1x" PURGE');
ok('DROP VIEW "v w"');
ok('DROP TABLE "d e" PURGE');

// Les noms sans guillemets ne changent pas.
same("nom sans guillemets", "SELECT * FROM t2", ["COL"], [[7]]);
session.close();

console.log(`${fail ? "\x1b[31m" : "\x1b[32m"}${pass}/${pass + fail} OK\x1b[0m - noms entre guillemets dans la session`);
process.exit(fail ? 1 : 0);
