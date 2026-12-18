// test-session-index.mjs - CREATE [UNIQUE] INDEX et DROP INDEX dans la session simulée
// (oracle-session.js), comme Oracle 23ai : espace de noms des index (distinct de celui des tables,
// partagé avec les index des clés primaires et UNIQUE), liste de colonnes déjà indexée (ORA-01408),
// index unique contrôlé comme une contrainte (en fin d'instruction ; (A, NULL) deux fois refusé),
// dictionnaire (User_Indexes, User_Ind_Columns, User_Objects), index supprimés avec leur table ou
// leur colonne, contrainte qui reprend un index existant (ORA-02429). Valeurs relevées sous Oracle
// (sonde « Index : CREATE [UNIQUE] INDEX, DROP INDEX… » de oracle-session-probes.json).
//   node scripts/test-session-index.mjs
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
const indexes = (table) => `SELECT index_name, uniqueness FROM user_indexes WHERE table_name = '${table}' ORDER BY 1`;

// Création, liste déjà indexée, espace de noms.
ok("CREATE TABLE t (a NUMBER CONSTRAINT pk_t PRIMARY KEY, b VARCHAR2(10), c NUMBER, d NUMBER)");
ok("INSERT INTO t VALUES (1, 'x', 5, 1)");
ok("INSERT INTO t VALUES (2, 'x', 6, 2)");
ok("CREATE INDEX ix ON t (b)");
refused("CREATE INDEX ix2 ON t (b)", "ORA-01408");
refused("CREATE UNIQUE INDEX ux ON t (b)", "ORA-01408");
refused("CREATE INDEX ix6 ON t (a)", "ORA-01408");               // index de la clé primaire
refused("CREATE INDEX ix10 ON t (B ASC)", "ORA-01408");
ok("CREATE INDEX ix3 ON t (b, c)");
ok("CREATE INDEX ix4 ON t (c, b)");                               // autre ordre : autre liste
refused("CREATE INDEX ix ON t (c)", "ORA-00955");
refused("CREATE INDEX pk_t ON t (c)", "ORA-00955");               // index de la clé primaire
ok("CREATE INDEX t ON t (d)");                                    // les tables ont leur espace de noms
refused("CREATE INDEX ix7 ON nope (a)", "ORA-00942");
refused("CREATE INDEX ix8 ON t (zz)", "ORA-00904");
refused("CREATE INDEX ixdup ON t (c, c)", "ORA-00957");
refused("ALTER TABLE t ADD CONSTRAINT ix UNIQUE (a, d)", "ORA-00955"); // aucun index ne commence par (a, d)
rows(indexes("T"), [["IX", "NONUNIQUE"], ["IX3", "NONUNIQUE"], ["IX4", "NONUNIQUE"], ["PK_T", "UNIQUE"], ["T", "NONUNIQUE"]]);
rows("SELECT index_name, column_name, column_position, descend FROM user_ind_columns WHERE table_name = 'T' " +
  "ORDER BY index_name, column_position", [["IX", "B", 1, "ASC"], ["IX3", "B", 1, "ASC"], ["IX3", "C", 2, "ASC"],
  ["IX4", "C", 1, "ASC"], ["IX4", "B", 2, "ASC"], ["PK_T", "A", 1, "ASC"], ["T", "D", 1, "ASC"]]);
rows("SELECT object_name, object_type FROM user_objects WHERE object_type = 'INDEX' ORDER BY 1",
  [["IX", "INDEX"], ["IX3", "INDEX"], ["IX4", "INDEX"], ["PK_T", "INDEX"], ["T", "INDEX"]]);

// Index unique : doublon refusé à la création, contrôlé en fin d'instruction ensuite.
refused("CREATE UNIQUE INDEX ub2 ON t (b, b)", "ORA-00957");
ok("INSERT INTO t VALUES (3, 'y', NULL, NULL)");
ok("INSERT INTO t VALUES (4, 'y', NULL, NULL)");
refused("CREATE UNIQUE INDEX ubd ON t (b, d)", "ORA-01452");
ok("DELETE FROM t WHERE a > 2");
ok("CREATE UNIQUE INDEX uc ON t (c)");
refused("INSERT INTO t VALUES (3, 'y', 5, 7)", "ORA-00001: unique constraint (UC)");
ok("UPDATE t SET c = c + 1");
rows("SELECT a, c FROM t ORDER BY a", [[1, 6], [2, 7]]);
ok("CREATE UNIQUE INDEX ubd ON t (b, d)");
ok("INSERT INTO t VALUES (3, 'z', 9, NULL)");
refused("INSERT INTO t VALUES (4, 'z', 10, NULL)", "ORA-00001: unique constraint (UBD)");
ok("INSERT INTO t VALUES (5, NULL, 11, NULL)");
ok("INSERT INTO t VALUES (6, NULL, 12, NULL)");

// DROP INDEX ; index d'une contrainte ; colonne et table supprimées.
refused("DROP INDEX pk_t", "ORA-02429");
ok("DROP INDEX ix");
refused("DROP INDEX ix", "ORA-01418");
ok("DROP INDEX T");
ok("ALTER TABLE t DROP COLUMN c");
rows(indexes("T"), [["PK_T", "UNIQUE"], ["UBD", "UNIQUE"]]);
ok("TRUNCATE TABLE t");
rows(indexes("T"), [["PK_T", "UNIQUE"], ["UBD", "UNIQUE"]]);
ok("ALTER TABLE t ADD (e NUMBER)");                                // recréation de la table
ok("INSERT INTO t VALUES (1, 'x', 1, 1)");
refused("INSERT INTO t VALUES (2, 'x', 1, 2)", "ORA-00001: unique constraint (UBD)");
ok("DROP TABLE t PURGE");
rows("SELECT COUNT(*) FROM user_indexes", [[0]]);

// Contrainte posée sur une liste déjà indexée : elle reprend l'index, qu'on ne peut plus supprimer.
ok("CREATE TABLE u (a NUMBER, d NUMBER)");
ok("CREATE INDEX ixd ON u (d)");
ok("ALTER TABLE u ADD CONSTRAINT uq_d UNIQUE (d)");
rows(indexes("U"), [["IXD", "NONUNIQUE"]]);
rows("SELECT object_name FROM user_objects WHERE object_type = 'INDEX' ORDER BY 1", [["IXD"]]);
refused("DROP INDEX ixd", "ORA-02429");
ok("INSERT INTO u VALUES (1, NULL)");
ok("INSERT INTO u VALUES (2, 5)");
refused("INSERT INTO u VALUES (3, 5)", "ORA-00001: unique constraint (UQ_D)");
ok("ALTER TABLE u DROP CONSTRAINT uq_d");
rows(indexes("U"), [["IXD", "NONUNIQUE"]]);
ok("DROP INDEX ixd");
// Index dont les premières colonnes sont celles de la contrainte : repris aussi.
ok("CREATE INDEX ixad ON u (a, d)");
ok("ALTER TABLE u ADD CONSTRAINT uq_a UNIQUE (a)");
rows(indexes("U"), [["IXAD", "NONUNIQUE"]]);
refused("DROP INDEX ixad", "ORA-02429");
refused("INSERT INTO u VALUES (2, 6)", "ORA-00001: unique constraint (UQ_A)");
ok("ALTER TABLE u ADD CONSTRAINT uq_da UNIQUE (d, a)");          // (a, d) dans un autre ordre
rows(indexes("U"), [["IXAD", "NONUNIQUE"]]);
ok("DROP TABLE u PURGE");

// Noms entre guillemets : casse exacte ; deux noms qui ne diffèrent que par la casse, non simulé.
ok('CREATE TABLE "Ta" ("Cx" NUMBER, b NUMBER, c NUMBER)');
ok('CREATE INDEX "Ix" ON "Ta" ("Cx")');
refused("DROP INDEX ix", "ORA-01418");
refused('CREATE INDEX IX ON "Ta" (b)', "non simulé");
refused('CREATE INDEX "Ix" ON "Ta" (b)', "ORA-00955");
rows(`SELECT index_name FROM user_indexes WHERE table_name = 'Ta'`, [["Ix"]]);
ok('DROP INDEX "Ix"');
ok('DROP TABLE "Ta" PURGE');
// Une vue n'a pas d'index.
ok("CREATE TABLE tv (a NUMBER)");
ok("CREATE VIEW vv AS SELECT a FROM tv");
refused("CREATE INDEX iv ON vv (a)", "ORA-01702");
// Contrainte qui reprend un index : le message parle de la contrainte.
ok("CREATE INDEX itv ON tv (a)");
ok("ALTER TABLE tv ADD CONSTRAINT pk_tv PRIMARY KEY (a)");
ok("INSERT INTO tv VALUES (1)");
const dup = run("INSERT INTO tv VALUES (1)").error ?? "";
check("ORA-00001 d'une clé qui reprend un index", dup.startsWith("ORA-00001: unique constraint (PK_TV)") &&
  dup.includes("contrainte de clé primaire"), dup);
ok("DROP VIEW vv");
ok("DROP TABLE tv PURGE");

// À travers une vue WITH CHECK OPTION aussi, l'index unique est contrôlé en fin d'instruction.
ok("CREATE TABLE tw (a NUMBER, c NUMBER)");
ok("INSERT INTO tw VALUES (1, 1)");
ok("INSERT INTO tw VALUES (2, 2)");
ok("CREATE UNIQUE INDEX uw ON tw (c)");
ok("CREATE VIEW vw AS SELECT a, c FROM tw WHERE c < 10 WITH CHECK OPTION");
ok("UPDATE vw SET c = c + 1");
rows("SELECT a, c FROM tw ORDER BY a", [[1, 2], [2, 3]]);
ok("DROP VIEW vw");
ok("DROP TABLE tw PURGE");

// IF NOT EXISTS : rien sans erreur si le nom d'index est pris ou si la liste est déjà indexée
// (ORA-01408 tue) ; ORA-00942, ORA-00904, ORA-00957 et ORA-01452 restent levées.
ok("CREATE TABLE zi (a NUMBER, b NUMBER)");
ok("INSERT INTO zi VALUES (1, 1)");
ok("INSERT INTO zi VALUES (1, 2)");
ok("CREATE INDEX zix ON zi (b)");
ok("CREATE INDEX IF NOT EXISTS zix ON zi (a)");
ok("CREATE UNIQUE INDEX IF NOT EXISTS zix ON zi (a)");
ok("CREATE INDEX IF NOT EXISTS zuy ON zi (b)");
ok("CREATE INDEX IF NOT EXISTS zi ON zi (a, b)");
refused("CREATE INDEX IF NOT EXISTS zix ON nosuch (a)", "ORA-00942");
refused("CREATE INDEX IF NOT EXISTS zix ON zi (zz)", "ORA-00904");
refused("CREATE INDEX IF NOT EXISTS zix ON zi (a, a)", "ORA-00957");
refused("CREATE UNIQUE INDEX IF NOT EXISTS zux ON zi (a)", "ORA-01452");
// Doublons sans effet quand le nom est pris ou la liste indexée (relevé sous Oracle).
ok("CREATE INDEX zia ON zi (a)");
ok("CREATE UNIQUE INDEX IF NOT EXISTS zq ON zi (a)");
ok("DROP INDEX zia");
ok("CREATE TABLE zs (a NUMBER CONSTRAINT zs_pk PRIMARY KEY)");
ok("CREATE INDEX IF NOT EXISTS zs_pk ON zi (b)");
ok("DROP TABLE zs PURGE");
rows(indexes("ZI"), [["ZI", "NONUNIQUE"], ["ZIX", "NONUNIQUE"]]);
// DROP INDEX IF EXISTS : rien si l'index n'existe pas ; ORA-02429 pour celui d'une contrainte.
ok("DROP INDEX IF EXISTS zi");
ok("DROP INDEX IF EXISTS zi");
ok("ALTER TABLE zi ADD CONSTRAINT zu UNIQUE (a, b)");
refused("DROP INDEX IF EXISTS zu", "ORA-02429");
rows(indexes("ZI"), [["ZIX", "NONUNIQUE"], ["ZU", "UNIQUE"]]);
ok("DROP TABLE zi PURGE");

// Colonne d'un index repris par une contrainte : ORA-02429, même avec CASCADE CONSTRAINTS ;
// une colonne de la contrainte emporte la contrainte et l'index.
ok("CREATE TABLE zd (a NUMBER, b NUMBER, d NUMBER)");
ok("CREATE INDEX zbd ON zd (b, d)");
ok("ALTER TABLE zd ADD CONSTRAINT zdu UNIQUE (b)");
refused("ALTER TABLE zd DROP COLUMN d", "ORA-02429");
refused("ALTER TABLE zd DROP COLUMN d CASCADE CONSTRAINTS", "ORA-02429");
refused("ALTER TABLE zd DROP (a, d)", "ORA-02429");
rows(indexes("ZD"), [["ZBD", "NONUNIQUE"]]);
ok("ALTER TABLE zd DROP (b, d)");
rows(indexes("ZD"), []);
rows("SELECT constraint_name FROM user_constraints WHERE table_name = 'ZD'", []);
ok("DROP TABLE zd PURGE");

// Formes non simulées : message explicite.
ok("CREATE TABLE w (a NUMBER, b VARCHAR2(5))");
refused("CREATE INDEX iw ON w (UPPER(b))", "non simulé");
refused("CREATE INDEX iw ON w (a DESC)", "non simulé");
refused("CREATE BITMAP INDEX iw ON w (a)", "non simulé");
refused("CREATE INDEX iw ON w (a) TABLESPACE users", "non simulé");
ok("DROP TABLE w PURGE");
session.close();

console.log(`${fail ? "\x1b[31m" : "\x1b[32m"}${pass}/${pass + fail} OK\x1b[0m - CREATE INDEX et DROP INDEX dans la session`);
process.exit(fail ? 1 : 0);
