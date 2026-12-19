// test-ldd-pages.mjs - LDD saisi dans une page de requêtes (terrain d'essai, question SQL) :
// un script qui contient une instruction de LDD (CREATE, ALTER, DROP, TRUNCATE, RENAME,
// COMMENT) passe par la session simulée (oracle-session.js), partie du script Oracle des
// données (data/oracle.sql), comme les bacs à sable ; sinon, par le chemin des requêtes
// (oracle-run.js). Rendu : celui de runQuery ({ cols, rows } de la dernière requête, ou
// { error } de la première instruction refusée).
//   node scripts/test-ldd-pages.mjs
import { hasDdl, runDdlScript } from "../templates/web-td/js/session-grade.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const initSqlJs = createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"));
const SQL = await initSqlJs({ locateFile: (f) => join(VENDOR, f) });

const DATA = `CREATE TABLE Pilote (numPil NUMBER(4) PRIMARY KEY, nomPil VARCHAR2(20) NOT NULL);
INSERT INTO Pilote VALUES (1, 'MIRANDA');
INSERT INTO Pilote VALUES (2, 'LETHANH');
COMMIT;`;

let pass = 0, fail = 0;
const check = (label, ok, got) => {
  if (ok) pass++;
  else { fail++; console.log(`  ✗ ${label}\n      obtenu : ${JSON.stringify(got)}`); }
};

// Repérage du LDD : début d'instruction, commentaires et casse ignorés ; pas dans une chaîne.
for (const [sql, want] of [
  ["SELECT * FROM Pilote", false],
  ["-- CREATE TABLE\nSELECT 'CREATE TABLE' FROM DUAL", false],
  ["UPDATE Pilote SET nomPil = 'X'", false],
  ["create table T (a NUMBER)", true],
  ["SELECT 1 FROM DUAL;\n/* note */ ALTER TABLE Pilote ADD (age NUMBER)", true],
  ["CREATE OR REPLACE VIEW V AS SELECT * FROM Pilote", true],
  ["DROP TABLE Pilote", true],
  ["TRUNCATE TABLE Pilote", true],
]) check(`hasDdl(${JSON.stringify(sql)})`, hasDdl(sql) === want, hasDdl(sql));

const run = (script) => runDdlScript(SQL, DATA, script, (v) => v);

// Le résultat est celui de la dernière requête, après le LDD.
let r = run("CREATE VIEW V AS SELECT nomPil FROM Pilote WHERE numPil = 1;\nSELECT * FROM V");
check("vue puis requête", !r.error && JSON.stringify(r.rows) === '[["MIRANDA"]]' && r.cols[0] === "NOMPIL", r);

// La session refuse comme Oracle : colonne sans type, type inconnu (ORA-03060 de la session).
r = run("CREATE TABLE T (a, b NUMBER)");
check("colonne sans type", /^ORA-02263/.test(r.error ?? ""), r);
r = run("CREATE TABLE T (a TEXT(3))");
check("type inconnu", /^ORA-03060/.test(r.error ?? ""), r);

// CREATE TABLE … AS : table créée par la session, lignes recopiées.
r = run("CREATE TABLE P2 AS SELECT * FROM Pilote WHERE numPil > 1;\nSELECT numPil, nomPil FROM P2");
check("CREATE TABLE … AS", !r.error && JSON.stringify(r.rows) === '[[2,"LETHANH"]]', r);

// La première erreur arrête la lecture du résultat (comme le chemin des requêtes).
r = run("ALTER TABLE Absente ADD (x NUMBER);\nSELECT * FROM Pilote");
check("erreur d'abord", /^ORA-00942/.test(r.error ?? ""), r);

// Résultat de la dernière instruction, comme le chemin des requêtes : rien après un DROP.
r = run("CREATE TABLE T (a NUMBER);\nSELECT * FROM Pilote;\nDROP TABLE T");
check("dernière instruction", !r.error && r.cols.length === 0 && r.rows.length === 0, r);

// LDD seul : pas de résultat, pas d'erreur.
r = run("CREATE TABLE T (a NUMBER)");
check("LDD seul", !r.error && r.cols.length === 0 && r.rows.length === 0, r);

// Chaque exécution part des données d'origine.
run("DROP TABLE Pilote");
r = run("ALTER TABLE Pilote ADD (age NUMBER);\nSELECT COUNT(*) FROM Pilote");
check("base neuve à chaque exécution", !r.error && r.rows[0][0] === 2, r);

// map : transformation de chaque cellule (heures seules de la page).
r = runDdlScript(SQL, DATA, "CREATE VIEW V AS SELECT * FROM Pilote;\nSELECT nomPil FROM V ORDER BY 1", (v) => `<${v}>`);
check("map", JSON.stringify(r.rows) === '[["<LETHANH>"],["<MIRANDA>"]]', r);

// Garde-fous (execute.js) : une interruption garde son drapeau, et la limite de lignes vaut pour
// tout le script, comme sur le chemin des requêtes.
const recursive = (n) => `WITH r(n) AS (SELECT 1 FROM DUAL UNION ALL SELECT n + 1 FROM r WHERE n < ${n}) SELECT n FROM r`;
r = run(`CREATE TABLE T (a NUMBER);\n${recursive(100001)}`);
check("interruption signalée", r.interrupted === true && /interrompue/.test(r.error ?? ""), { ...r, rows: undefined });
r = run(`CREATE TABLE T (a NUMBER);\n${recursive(60000)};\n${recursive(60000)}`);
check("limite cumulée sur le script", r.interrupted === true, { ...r, rows: r.rows?.length });

// engine.js : une page ouverte sans script Oracle (initEngine seul) n'hérite pas de celui de la
// page précédente, dans le même exécutant.
{
  const engine = await import("../templates/web-td/js/engine.js");
  const files = {
    schema: "CREATE TABLE Pilote (numPil INTEGER PRIMARY KEY, nomPil TEXT);",
    insert: "INSERT INTO Pilote VALUES (1, 'A'); INSERT INTO Pilote VALUES (2, 'B'); INSERT INTO Pilote VALUES (3, 'C');",
    oracle: DATA,
  };
  globalThis.fetch = async (name) => ({ ok: true, text: async () => files[name] });
  await engine.initEngine("schema", "insert", SQL);
  await engine.initSession("oracle");
  r = engine.runQuery("CREATE VIEW V AS SELECT * FROM Pilote;\nSELECT COUNT(*) FROM V");
  check("page avec oracle.sql : session", !r.error && r.rows[0][0] === 2, r);
  await engine.initEngine("schema", "insert", SQL);
  r = engine.runQuery("CREATE VIEW V AS SELECT * FROM Pilote;\nSELECT COUNT(*) FROM V");
  check("page suivante sans oracle.sql : sa propre base", !r.error && r.rows[0][0] === 3, r);
}

console.log(`${fail ? "\x1b[31m" : "\x1b[32m"}${pass}/${pass + fail} OK\x1b[0m - LDD des pages par la session`);
process.exit(fail ? 1 : 0);
