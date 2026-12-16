// test-engine-client.mjs - exécution des requêtes des TD dans un exécutant à part
// (engine-client.js ↔ serve-td.js) : résultats inchangés, requêtes sans fin interrompues.
//   node scripts/test-engine-client.mjs
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Worker } from "node:worker_threads";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "../templates/web-td");
const DATA = mkdtempSync(join(tmpdir(), "engine-client-"));
process.on("exit", () => rmSync(DATA, { recursive: true, force: true }));
const file = (name, text) => { writeFileSync(join(DATA, name), text); return pathToFileURL(join(DATA, name)).href; };
const TABLE = "CREATE TABLE Vol (numVol NUMBER PRIMARY KEY, villeDep VARCHAR(20));\n";
const ROWS = "INSERT INTO Vol VALUES (1, 'NICE');\nINSERT INTO Vol VALUES (2, 'LYON');\n";
const database = {
  schemaFile: file("schema.sql", TABLE.replace("NUMBER", "INTEGER")), insertFile: file("insert.sql", ROWS),
  oracleFile: file("oracle.sql", TABLE + ROWS),
};

let pass = 0, fail = 0;
function check(name, got, want = true) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) pass++;
  else { fail++; console.log(`  ✗ ${name}\n      obtenu  ${a}\n      attendu ${b}`); }
}

let workers = 0;
function spawn() { // équivalent Node de worker.js
  workers++;
  const worker = new Worker(`
    const { parentPort, workerData: w } = require("node:worker_threads");
    const { readFileSync } = require("node:fs");
    globalThis.fetch = async (url) => ({ text: async () => readFileSync(new URL(url), "utf8") });
    const ready = Promise.all([import(w.serve), require(w.sql + ".js")({ locateFile: () => w.sql + ".wasm" })])
      .then(([m, SQL]) => m.serve(SQL));
    parentPort.on("message", async ({ id, ...message }) => {
      try { parentPort.postMessage({ ...await (await ready)(message), id }); }
      catch (e) { parentPort.postMessage({ id, failure: String(e.message || e) }); }
    });`,
  { eval: true, workerData: { serve: join(WEB, "js/serve-td.js"), sql: join(WEB, "vendor/sqljs/sql-wasm") } });
  const port = { postMessage: (m) => worker.postMessage(m), terminate: () => worker.terminate() };
  worker.on("message", (data) => port.onmessage({ data }));
  worker.on("error", (e) => port.onerror(e));
  return port;
}

const engine = await import(join(WEB, "js/engine-client.js"));
const COUNT = "SELECT COUNT(*) FROM Vol";
const LOOP = "WITH r (n) AS (SELECT 1 FROM DUAL UNION ALL SELECT n + 1 FROM r) ";
check("avant chargement : message", /en cours de chargement/.test((await engine.runQuery(COUNT)).error));
check("avant chargement : schéma vide", engine.getSchema().tables, []);
// Question notée par l'évaluateur (evaluator.js), dans l'exécutant : COUNT(*) FROM Vol = 2.
const { hashResult } = await import(join(WEB, "js/canon.js"));
const question = { id: "q1", expectedCols: 1, expectedRows: 1, orderSensitive: false, hashOrdered: null,
  hashesSorted: [await hashResult(1, [[2]], false)] };
const sessionQuestion = { id: "q2", expectedCols: null, session: { requires: [], probes: [], mode: "result", states: [] } };
const early = await engine.evaluate(question, COUNT, []);
check("avant chargement : verdict", [early.state, /en cours de chargement/.test(early.detail.result.error)], ["erreur", true]);
await engine.initEngine(database, { spawn, limit: 700 });
check("schéma", engine.getSchema().columns.Vol, ["numVol", "villeDep"]);
check("requête", (await engine.runQuery(COUNT)).rows, [[2]]);
check("erreur Oracle", !!(await engine.runQuery("SELECT x FROM Vol")).error);
// LDD : lu par la session simulée, partie de data/oracle.sql (comme les bacs à sable).
check("LDD par la session", (await engine.runQuery(
  "CREATE TABLE z (a VARCHAR2(10)); INSERT INTO z VALUES (' a '); SELECT TRIM(a) || '|' FROM z")).rows, [["a|"]]);
check("LDD par la session : colonne sans type", /^ORA-02263/.test((await engine.runQuery("CREATE TABLE z (a)")).error), true);
// DROP … IF EXISTS d'un nom préfixé d'un schéma : rien sous Oracle (main.Vol ne supprime pas Vol).
for (const drop of ["DROP TABLE IF EXISTS main.Vol", "DROP VIEW IF EXISTS main.Vol", 'DROP TABLE IF EXISTS "App"."Tq"']) {
  check(`schéma : ${drop}`, (await engine.runQuery(`${drop}; ${COUNT}`)).rows, [[2]]);
}
check("schéma : DROP … IF EXISTS app.T, T local intact", (await engine.runQuery(
  'CREATE TABLE T (a INTEGER); INSERT INTO T VALUES (1); DROP TABLE IF EXISTS app.T; SELECT a FROM T')).rows, [[1]]);
check("schéma : DROP … IF EXISTS … CASCADE CONSTRAINTS PURGE",
  (await engine.runQuery(`DROP TABLE IF EXISTS app.T CASCADE CONSTRAINTS PURGE; ${COUNT}`)).rows, [[2]]);
{ // comme un DROP ordinaire
  const plain = await engine.runQuery("DROP VIEW IF EXISTS Absente");
  check("schéma : DROP … IF EXISTS en dernier", await engine.runQuery("DROP VIEW IF EXISTS app.V"), plain);
}
{
  const after = await engine.runQuery(`${COUNT}; DROP VIEW IF EXISTS app.V`);
  check("schéma : DROP … IF EXISTS après un SELECT, sans résultat", [after.cols, after.rows], [[], []]);
}
check("schéma : DROP … IF EXISTS suivi d'un mot invalide", !!(await engine.runQuery(`DROP TABLE IF EXISTS app.T BOGUS; ${COUNT}`)).error, true);
check("schéma : DROP … IF EXISTS sans point-virgule", !!(await engine.runQuery(`DROP TABLE IF EXISTS app.T ${COUNT}`)).error, true);
check("schéma : DROP VIEW … PURGE", !!(await engine.runQuery(`DROP VIEW IF EXISTS app.V PURGE; ${COUNT}`)).error, true);
// En-têtes d'Oracle (relevés sous Oracle 23ai), pas ceux du SQL traduit (ORA_NVL, ORA_ADD, LEVEL_).
check("en-têtes d'Oracle", (await engine.runQuery("SELECT NVL(villeDep, 'x'), numVol + 1, v.numVol, villeDep ville, v.* FROM Vol v;")).cols,
  ["NVL(VILLEDEP,'X')", "NUMVOL+1", "NUMVOL", "VILLE", "NUMVOL", "VILLEDEP"]);
check("en-têtes d'Oracle : LEVEL, dernière instruction", (await engine.runQuery(
  "SELECT 1 FROM DUAL; SELECT LEVEL, numVol FROM Vol START WITH numVol = 1 CONNECT BY PRIOR numVol = numVol - 1")).cols,
["LEVEL", "NUMVOL"]);
check("en-têtes d'Oracle : vue en ligne", (await engine.runQuery("SELECT x.*, v.* FROM (SELECT numVol + 1, villeDep v FROM Vol) x, Vol v")).cols,
  ["NUMVOL+1", "V", "NUMVOL", "VILLEDEP"]);
// Tables et vues créées (par la session) : vue nommée par sa requête.
const created = await engine.runQuery('CREATE TABLE TQ ("MiXeD" INTEGER, b INTEGER); ' +
  'CREATE TABLE "TX2" (real_col INTEGER); CREATE TABLE TX (wrong_col INTEGER); ' +
  'CREATE VIEW VQ AS SELECT numVol AS "MiXeD", numVol + 1 n FROM Vol; ' +
  'SELECT TQ.*, "TX2".*, VQ.* FROM TQ, "TX2", VQ');
// Limite connue de la session (#518 n° 11) : elle range les noms de colonnes en majuscules,
// même entre guillemets (Oracle afficherait MiXeD).
check("en-têtes d'Oracle : table et vue créées", created.cols ?? created.error, ["MIXED", "B", "REAL_COL", "MIXED", "N"]);
check("algèbre : en-têtes du SQL compilé", (await engine.runQuery('SELECT "numVol" FROM "Vol"', "algebra")).cols, ["numVol"]);
check("algèbre : SQL exécuté tel quel", (await engine.runQuery('SELECT "numVol" FROM "Vol"', "algebra")).rows.length, 2);

for (const end of ["SELECT COUNT(*) FROM r", "SELECT n FROM r ORDER BY n DESC", "SELECT n FROM r WHERE n < 0"]) {
  const r = await engine.runQuery(LOOP + end);
  check(`interrompue : ${end}`, [/^Requête interrompue/.test(r.error), r.interrupted], [true, true]);
}
check("la requête suivante marche", (await engine.runQuery(COUNT)).rows, [[2]]);

// Deux demandes sans attendre : la seconde n'est ni perdue ni comptée dans le délai de la première.
const [slow, next] = await Promise.all([engine.runQuery(LOOP + "SELECT COUNT(*) FROM r"), engine.runQuery(COUNT)]);
check("demandes simultanées", [slow.interrupted, next.rows], [true, [[2]]]);

const session = await engine.runSession(["INSERT INTO Vol VALUES (3, 'PARIS');"], `${COUNT};`, [], "state");
check("LDD/LMD : part des prérequis", session.steps.at(-1).rows, [[3]]);
const stuck = await engine.runSession([], LOOP + "SELECT COUNT(*) FROM r;", [], "result");
check("LDD/LMD : interrompue", [/^Requête interrompue/.test(stuck.error), stuck.interrupted], [true, true]);

const verdict = await engine.evaluate(question, COUNT, []);
check("évaluation dans l'exécutant", [verdict.state, verdict.detail.g.hashes.sorted], ["exacte", question.hashesSorted[0]]);
check("évaluation : résultat faux", (await engine.evaluate(question, "SELECT 3 FROM DUAL", [])).state, "inexacte");
const looping = await engine.evaluate(question, LOOP + "SELECT COUNT(*) FROM r", []);
check("évaluation interrompue", [looping.state, looping.detail.result.interrupted], ["interrompue", true]);
check("sélection", (await engine.execute(question, COUNT, [])).result.rows, [[2]]);
check("sélection interrompue", (await engine.execute(question, LOOP + "SELECT COUNT(*) FROM r", [])).result.interrupted, true);
check("sélection LDD/LMD : étapes", (await engine.execute(sessionQuestion, `${COUNT};`, [])).steps.at(-1).rows, [[2]]);
check("sélection LDD/LMD : erreur dans l'étape", !!(await engine.execute(sessionQuestion, "SELEC 1;", [])).steps.at(-1).error, true);
check("sélection LDD/LMD interrompue",
  await engine.execute(sessionQuestion, LOOP + "SELECT COUNT(*) FROM r;", []).then(() => false, (e) => /interrompue/.test(e.message)), true);
check("un exécutant neuf par interruption", workers, 9);
engine.closeEngine();

// ── interruptible.js : fermeture et redémarrages ratés ──
const { interruptible } = await import(join(WEB, "js/interruptible.js"));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// Exécutant factice : « open » répond (ou échoue si broken), « ok » répond, « stuck » jamais.
let made = 0, killed = 0, broken = false;
const fake = () => {
  made++;
  const port = { terminate: () => { killed++; }, postMessage: ({ id, type }) => {
    if (type === "crash") queueMicrotask(() => port.onerror({ message: "panne" }));
    else if (type !== "stuck") queueMicrotask(() => port.onmessage({ data: type === "open" && broken ? { id, failure: "coupure" } : { id, type } }));
  } };
  return port;
};
const opened = [];
const runner = interruptible({ spawn: fake, opening: () => ({ type: "open" }), onOpen: (r) => opened.push(r.type), limit: 50 });
await runner.open();
broken = true;
check("redémarrage raté : erreur", await runner.call({ type: "stuck" }).catch((e) => e.message), "coupure");
broken = false;
check("demande suivante : nouvel exécutant ouvert", [await runner.call({ type: "ok" }).then((r) => r.type), made], ["ok", 3]);
check("onOpen appelé à chaque ouverture réussie", opened.length, 2);
check("panne : erreur", await runner.call({ type: "crash" }).catch((e) => e.message), "panne");
check("après une panne : nouvel exécutant", [await runner.call({ type: "ok" }).then((r) => r.type), made], ["ok", 4]);
const pending = runner.call({ type: "stuck" }).catch((e) => e.message);
await pause(5);
runner.close();
await Promise.race([pending, pause(150)]);
await pause(100);
check("fermé pendant une demande : pas de nouvel exécutant", [made, killed], [4, 4]);

check("données absentes : erreur transmise", await engine.initEngine({ ...database, insertFile: "file:///absent" }, { spawn })
  .then(() => "", (e) => e.message !== ""));
engine.closeEngine();

console.log(`${pass}/${pass + fail} OK - exécution à part des TD`);
process.exit(fail === 0 ? 0 : 1);
