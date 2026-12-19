// test-session-commentaires.mjs - COMMENT ON TABLE et COMMENT ON COLUMN dans la session simulée
// (oracle-session.js), comme Oracle 23ai : commentaires lus dans User_Tab_Comments et User_Col_Comments,
// perdus avec leur objet ou leur colonne, erreurs de syntaxe (sans validation) et de nom (après validation).
// Valeurs relevées sous Oracle (sonde « Commentaires : COMMENT ON… » de oracle-session-probes.json).
//   node scripts/test-session-commentaires.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));
const { hasDdl, runDdlScript } = await import(join(ROOT, "templates/web-td/js/session-grade.js"));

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
  check(`${sql} → ${code}`, (r.error ?? "").startsWith(code), r.error ?? "acceptée");
};
const rows = (sql, want) => {
  const r = run(sql);
  check(sql, !r.error && JSON.stringify(r.rows) === JSON.stringify(want), r.error ?? r.rows);
};
const TABLES = "SELECT table_name, table_type, comments FROM user_tab_comments ORDER BY table_name";
const COLUMNS = "SELECT table_name, column_name, comments FROM user_col_comments ORDER BY table_name, column_name";

// Sans commentaire : une ligne par objet et par colonne, COMMENTS NULL.
ok('CREATE TABLE ct (a NUMBER PRIMARY KEY, b NUMBER, "Mix" NUMBER)');
ok("CREATE VIEW cv AS SELECT a FROM ct");
rows(TABLES, [["CT", "TABLE", null], ["CV", "VIEW", null]]);
rows(COLUMNS, [["CT", "A", null], ["CT", "B", null], ["CT", "Mix", null], ["CV", "A", null]]);

// Table, vue, colonnes ; le dernier commentaire remplace le précédent.
ok("COMMENT ON TABLE ct IS 'brouillon'");
ok("comment on table CT is 'prix de l''article'");
ok("COMMENT ON TABLE cv IS 'une vue'");
ok("COMMENT ON COLUMN ct.a IS 'clé'");
ok("COMMENT ON COLUMN ct.b IS 'valeur'");
ok("COMMENT ON COLUMN ct.\"Mix\" IS 'casse'");
rows(TABLES, [["CT", "TABLE", "prix de l'article"], ["CV", "VIEW", "une vue"]]);
rows(COLUMNS, [["CT", "A", "clé"], ["CT", "B", "valeur"], ["CT", "Mix", "casse"], ["CV", "A", null]]);

// Une vue ou une table tirée de CT n'en reprend pas les commentaires.
ok("COMMENT ON COLUMN cv.a IS 'de la vue'");
ok("CREATE OR REPLACE VIEW cv AS SELECT a FROM ct");
ok("CREATE TABLE cc AS SELECT a FROM ct");
rows("SELECT table_name, comments FROM user_tab_comments WHERE table_name <> 'CT' ORDER BY 1", [["CC", null], ["CV", null]]);
rows("SELECT table_name, comments FROM user_col_comments WHERE table_name <> 'CT' ORDER BY 1", [["CC", null], ["CV", null]]);

// Commentaire effacé par '', perdu avec sa colonne, gardé par un ALTER d'une autre colonne.
ok("COMMENT ON TABLE ct IS ''");
rows("SELECT comments FROM user_tab_comments WHERE table_name = 'CT'", [[null]]);
ok("ALTER TABLE ct DROP COLUMN b");
ok("ALTER TABLE ct ADD b NUMBER");
rows("SELECT column_name, comments FROM user_col_comments WHERE table_name = 'CT' ORDER BY 1", [["A", "clé"], ["B", null], ["Mix", "casse"]]);

// Syntaxe.
refused("COMMENT", "ORA-02000: missing ON keyword");
refused("COMMENT TABLE ct IS 'x'", "ORA-02000: missing ON keyword");
for (const sql of ["COMMENT ON", "COMMENT ON ct IS 'x'", "COMMENT ON VIEW cv IS 'x'", "COMMENT ON INDEX cv IS 'x'"]) refused(sql, "ORA-32594");
for (const sql of ["COMMENT ON TABLE ct", "COMMENT ON TABLE ct = 'x'", "COMMENT ON TABLE ct 'x'", "COMMENT ON COLUMN ct.a 'x'",
  "COMMENT ON COLUMN ct.a, ct.b IS 'x'", "COMMENT ON TABLE ct.a.b IS 'x'", "COMMENT ON COLUMN s.ct.a.b IS 'x'"]) {
  refused(sql, "ORA-02000: missing IS keyword");
}
for (const value of ["", " NULL", " 12", ' "x"', " ('x')"]) refused(`COMMENT ON TABLE ct IS${value}`, "ORA-02000: missing  keyword");
for (const sql of ["COMMENT ON TABLE IS 'x'", "COMMENT ON TABLE select IS 'x'", "COMMENT ON COLUMN IS 'x'", "COMMENT ON COLUMN a IS 'x'",
  "COMMENT ON COLUMN ct. IS 'x'", "COMMENT ON COLUMN ct.select IS 'x'"]) refused(sql, "ORA-00903");
refused("COMMENT ON TABLE ct IS 'x' 'y'", "ORA-03046");
refused("COMMENT ON TABLE ct IS 'x' || 'y'", "ORA-03048");
refused("COMMENT ON TABLE ct IS 'x' y", "ORA-03049");
refused("COMMENT ON TABLE ct IS 'x' \"y\"", "ORA-03049");
refused("COMMENT ON TABLE ct IS 'x' 12", "ORA-03047");
refused("COMMENT ON TABLE ct IS N'x'", "non simulé");
refused("BEGIN COMMENT ON TABLE ct IS 'x'; END;", "ORA-06550");

// Noms.
refused("COMMENT ON TABLE zz IS 'x'", "ORA-00942");
refused("COMMENT ON TABLE \"ct\" IS 'x'", "ORA-00942");
refused("COMMENT ON TABLE autre.ct IS 'x'", 'ORA-00942: table or view "AUTRE"."CT"');
refused("COMMENT ON COLUMN autre.ct.a IS 'x'", 'ORA-00942: table or view "AUTRE"."CT"');
refused("COMMENT ON COLUMN zz.a IS 'x'", "ORA-00942");
refused("COMMENT ON COLUMN ct.zz IS 'x'", 'ORA-00904: "ZZ": invalid identifier');
refused("COMMENT ON COLUMN ct.mix IS 'x'", 'ORA-00904: "MIX": invalid identifier');
for (const sql of ["COMMENT ON TABLE dual IS 'x'", "COMMENT ON TABLE user_tables IS 'x'", "COMMENT ON TABLE tab IS 'x'",
  "COMMENT ON COLUMN dual.dummy IS 'x'", "COMMENT ON COLUMN user_tables.table_name IS 'x'"]) refused(sql, "ORA-41900");

// Transaction : validée par un commentaire réussi ou un nom inconnu, pas par une erreur de syntaxe.
const committed = (sql, want) => {
  run("INSERT INTO cc VALUES (1)");
  run(sql);
  run("ROLLBACK");
  rows("SELECT COUNT(*) FROM cc", [[want]]);
  run("TRUNCATE TABLE cc");
};
committed("COMMENT ON TABLE ct IS 'x'", 1);
committed("COMMENT ON TABLE zz IS 'x'", 1);
committed("COMMENT ON COLUMN ct.zz IS 'x'", 1);
committed("COMMENT ON TABLE dual IS 'x'", 1);
committed("COMMENT ON TABLE ct = 'x'", 0);
committed("COMMENT ON ct IS 'x'", 0);
committed("COMMENT ON COLUMN a IS 'x'", 0);

// Objets supprimés, et page de requêtes (script avec LDD).
ok("DROP VIEW cv");
ok("DROP TABLE ct");
rows(TABLES, [["CC", "TABLE", null]]);
const script = "COMMENT ON TABLE t IS 'ok';\nSELECT comments FROM user_tab_comments;";
const page = hasDdl(script) ? runDdlScript(SQL, "CREATE TABLE t (a NUMBER);", script) : { error: "pas lu comme LDD" };
check("script d'une page", JSON.stringify(page.rows) === '[["ok"]]', page);

session.close();
console.log(fail ? `${fail} échec(s) sur ${pass + fail}` : `${pass}/${pass} OK - COMMENT ON`);
process.exit(fail ? 1 : 0);
