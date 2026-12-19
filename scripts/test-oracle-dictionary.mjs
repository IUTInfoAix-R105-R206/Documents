// test-oracle-dictionary.mjs - dictionnaire de données de la session simulée (USER_TABLES,
// USER_TAB_COLUMNS, USER_CONSTRAINTS, USER_CONS_COLUMNS, USER_OBJECTS, USER_VIEWS, TAB) : une
// requête fausse y reçoit l'erreur d'Oracle (ORA-00904, ORA-00918…), pas « non simulé » ;
// SELECT UNIQUE (synonyme de DISTINCT) ; tables internes de SQLite (sqlite_master) refusées
// (ORA-00942), dans la session comme dans une page ; page sans dictionnaire : message « non
// simulé ». Attendu : début du message d'erreur (code d'Oracle 23ai), ou les lignes rendues ;
// de bout en bout sous Oracle : sonde « Dictionnaire de données ».
//   node scripts/test-oracle-dictionary.mjs
import { Session } from "../templates/web-td/js/oracle-session.js";
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { translateOracle } from "../templates/web-td/js/oracle-translate.js";
import { setupOracle } from "../templates/web-td/js/oracle-install.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const initSqlJs = createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"));
const SQL = await initSqlJs({ locateFile: (f) => join(VENDOR, f) });

const SETUP = `CREATE TABLE dp (k NUMBER CONSTRAINT dp_pk PRIMARY KEY, v VARCHAR2(30));
CREATE TABLE dc (k NUMBER CONSTRAINT dc_fk REFERENCES dp (k), n NUMBER(5));
CREATE VIEW dv AS SELECT k FROM dp;
COMMIT;`;
const N = (name) => `ORA-00904: ${name}: invalid identifier`;
const A = (name) => `ORA-00918: ${name}: column ambiguously specified`;
const T = (name) => `ORA-00942: table or view "${name}" does not exist`;

// [instruction, attendu : lignes (triées) ou début du message d'erreur]
const SESSION = [
  ["SELECT col_name FROM user_tab_columns WHERE table_name = 'DP'", N('"COL_NAME"')],
  ["SELECT column_name FROM user_tab_columns WHERE table_name = \"DP\"", N('"DP"')],
  ["SELECT name FROM user_tables", N('"NAME"')],
  ["SELECT constraint_name FROM user_constraints WHERE type = 'P'", N('"TYPE"')],
  ["SELECT constraint_name FROM user_constraints WHERE constraint_type = \"P\"", N('"P"')],
  ["SELECT constraint_name, table_name FROM user_constraints c INNER JOIN user_tab_columns t ON c.table_name = t.table_name",
    A("TABLE_NAME")],
  ["SELECT ucc.constraint_name FROM user_cons_columns ucc, user_tab_columns utc WHERE table_name = table_name",
    A("TABLE_NAME")],
  ["SELECT column_name, u1.table_name FROM user_tab_columns u1 INNER JOIN user_tab_columns u2 ON u1.column_name = u2.column_name",
    A("COLUMN_NAME")],
  ["SELECT DISTINCT constraint_name, column_name FROM user_cons_columns NATURAL JOIN user_tab_columns", []],
  ["SELECT tname, tabtype FROM tab ORDER BY tname", [["DC", "TABLE"], ["DP", "TABLE"], ["DV", "VIEW"]]],
  ["SELECT tname FROM tab WHERE tabtype = 'TABLE' ORDER BY 1", [["DC"], ["DP"]]],
  ["SELECT UNIQUE constraint_type FROM user_constraints ORDER BY 1", [["P"], ["R"]]],
  ["SELECT COUNT(UNIQUE table_name) FROM user_constraints", [[2]]],
  ["SELECT table_name FROM user_tables ORDER BY 1", [["DC"], ["DP"]]],
  ["SELECT name FROM sqlite_master WHERE type = 'table'", T("SQLITE_MASTER")],
  ["SELECT * FROM sqlite_temp_master", T("SQLITE_TEMP_MASTER")],
  ["SELECT * FROM all_tables", "Les vues du dictionnaire de données Oracle ne sont pas simulées"],
  ["SELECT * FROM user_tablez", T("USER_TABLEZ")],
  ["WITH sqlite_x AS (SELECT 1 a FROM dual) SELECT a FROM sqlite_x", [[1]]],
  ["WITH ora__x (a) AS (SELECT 2 FROM dual) SELECT a FROM ora__x", [[2]]],
];

// Scripts : TAB n'est qu'un synonyme public, l'étudiant peut créer sa table TAB ; liste des tables
// d'une explication sans le dictionnaire, mais avec une table nommée user_….
const SCRIPTS = [
  ["CREATE TABLE tab (x NUMBER);\nINSERT INTO tab VALUES (7);\nSELECT x FROM tab", [[7]]],
  ["CREATE TABLE tab (x NUMBER);\nSELECT table_name FROM user_tables ORDER BY 1", [["DC"], ["DP"], ["TAB"]]],
  ["CREATE TABLE tab (x NUMBER);\nDROP TABLE tab;\nSELECT tname FROM tab ORDER BY 1", [["DC"], ["DP"], ["DV"]]],
  ["CREATE VIEW tab AS SELECT v FROM dp;\nSELECT COUNT(*) FROM tab", [[0]]],
  ["CREATE VIEW tab AS SELECT v FROM dp;\nSELECT column_name FROM user_tab_columns WHERE table_name = 'TAB'", [["V"]]],
  ["CREATE TABLE tab (x NUMBER);\nDROP TABLE tab PURGE;\nSELECT COUNT(*) FROM tab", [[3]]],
  ["INSERT INTO tab VALUES ('X', 'TABLE', NULL)", "ORA-01031"],
  ["CREATE TABLE user_profile (x NUMBER);\nSELECT * FROM inconnue",
    `${T("INCONNUE")} - tables de la base : dc, dp, dv, user_profile.`],
];

const sameRows = (got, want) => JSON.stringify(got) === JSON.stringify(want);

let ok = 0, ko = 0;
const check = (label, sql, got, want) => {
  const pass = typeof want === "string" ? (got.error ?? "").startsWith(want) : !got.error && sameRows(got.rows, want);
  if (pass) { ok++; return; }
  ko++;
  console.log(`✗ ${label} ${sql}\n  obtenu : ${got.error ?? JSON.stringify(got.rows)}\n  attendu : ${JSON.stringify(want)}`);
};

for (const [sql, want] of SESSION) {
  const s = new Session(SQL);
  for (const r of s.run(SETUP)) if (r.error) throw new Error(`préparation : ${r.error}`);
  const [r] = s.run(sql);
  check("session", sql, { error: r.error, rows: r.rows?.map((row) => row.map((v) => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v))) }, want);
}

for (const [script, want] of SCRIPTS) {
  const s = new Session(SQL);
  for (const r of s.run(SETUP)) if (r.error) throw new Error(`préparation : ${r.error}`);
  const results = s.run(script);
  const failed = results.find((r) => r.error);
  const r = failed ?? results.at(-1);
  check("script", script.replace(/\n/g, " "), { error: r.error, rows: r.rows?.map((row) => row.map((v) => (typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v))) }, want);
}

// Page d'un TD : pas de dictionnaire ; tables internes refusées.
const PAGE = [
  ["SELECT table_name FROM user_tables", "Les vues du dictionnaire de données Oracle ne sont pas simulées"],
  ["SELECT name FROM sqlite_master", T("SQLITE_MASTER")],
  ["WITH sqlite_x AS (SELECT k FROM dp) SELECT COUNT(*) FROM sqlite_x", [[3]]],
  ["SELECT * FROM tab", T("TAB")],
  ["SELECT UNIQUE v FROM dp ORDER BY 1", [["a"], ["b"]]],
];
for (const [sql, want] of PAGE) {
  const db = new SQL.Database();
  setupOracle(db);
  db.run(translateOracle("CREATE TABLE dp (k NUMBER PRIMARY KEY, v VARCHAR2(30)); INSERT INTO dp VALUES (1, 'b'); INSERT INTO dp VALUES (2, 'a'); INSERT INTO dp VALUES (3, 'a')"));
  check("page", sql, runOracle(db, sql), want);
  db.close();
}

const total = SESSION.length + SCRIPTS.length + PAGE.length;
console.log(`${ok}/${total} OK - dictionnaire de données`);
process.exit(ko ? 1 : 0);
