// test-evaluator.mjs - l'évaluateur (evaluator.js) : exécute et note une réponse avec la
// règle que voit l'étudiant. Fichiers LIVRÉS d'un site, moteur appelé directement (sans Worker).
//   node scripts/test-evaluator.mjs output/web/td7   (ou td1-algebre, r206-td1, r206-td6)
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const site = resolve(process.argv[2] ?? "output/web/td7");
const require = createRequire(import.meta.url);
globalThis.initSqlJs = require(resolve(site, "vendor/sqljs/sql-wasm.js"));
globalThis.fetch = async (p) => ({ ok: true, text: async () => readFileSync(resolve(site, p), "utf8") });
process.chdir(site);
const engine = await import(resolve(site, "js/engine.js"));
const { makeEvaluator, failedRun, failedPart } = await import(resolve(site, "js/evaluator.js"));
const questions = JSON.parse(readFileSync(resolve(site, "questions.json"), "utf8"));
const db = questions.database;
await engine.initEngine(db.schemaFile, db.insertFile);
if (db.oracleFile) await engine.initSession(db.oracleFile);
const { evaluate, execute, tryRun } = makeEvaluator({ engine, mode: questions.mode || "sql", catalog: db.catalog });
const byId = new Map(questions.sections.flatMap((s) => s.items).filter((i) => i.type === "question").map((i) => [i.id, i]));
const Q = (id) => byId.get(id);

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const SUITES = {
  "r1.05-td7": () => {
    const Q4 = "SELECT numCl, nom, prenom, cp, ville FROM Client\nWHERE ville NOT IN ('PARIS', 'MARSEILLE')\nORDER BY numCl DESC";
    test("SQL exact : empreintes exposées, aucune tolérance", async () => {
      const v = await evaluate(Q("q4"), Q4 + ";");
      assert.equal(v.state, "exacte");
      assert.equal(v.detail.g.kind, "exact");
      assert.equal(v.detail.g.tolerated, null);
      assert.ok(Q("q4").hashesSorted.includes(v.detail.g.hashes.sorted));
      assert.equal(v.detail.g.hashes.ordered, Q("q4").hashOrdered);
      assert.deepEqual([v.detail.result.cols.length, v.detail.result.rows.length], [5, 8]);
      assert.equal(v.detail.sql, null);
    });
    test("SQL : mauvais ordre des lignes", async () => {
      const v = await evaluate(Q("q4"), Q4.replace("DESC", "ASC"));
      assert.deepEqual([v.state, v.detail.g.kind], ["inexacte", "order"]);
    });
    test("SQL : colonnes dans un autre ordre, refusé", async () => {
      const v = await evaluate(Q("q4"), Q4.replace("numCl, nom", "nom, numCl"));
      assert.deepEqual([v.state, v.detail.g.kind, v.detail.g.permuted], ["inexacte", "columns", true]);
    });
    test("SQL : résultat faux", async () => {
      const v = await evaluate(Q("q4"), "SELECT numCl, nom, prenom, cp, ville FROM Client ORDER BY numCl DESC");
      assert.deepEqual([v.state, v.detail.g.kind, v.detail.g.colsOk, v.detail.g.rowsOk], ["inexacte", "wrong", true, false]);
    });
    test("terrain d'essai : la dernière instruction, sans note, sur une base neuve", async () => {
      const out = await tryRun("UPDATE Client SET ville = 'X';\nSELECT COUNT(*) FROM Client WHERE ville = 'X'");
      assert.ok(out.result.rows[0][0] > 0, JSON.stringify(out.result));
      assert.equal(out.sql, null);
      const next = await tryRun("SELECT COUNT(*) FROM Client WHERE ville = 'X'");
      assert.deepEqual(next.result.rows, [[0]], "l'UPDATE ne survit pas : base neuve à chaque exécution");
      assert.match((await tryRun("SELECT nom FROM Client AS C")).result.error, /ORA-03048/);
    });
    test("SQL : refus d'Oracle (alias de table avec AS)", async () => {
      const v = await evaluate(Q("q4"), "SELECT numCl, nom, prenom, cp, ville FROM Client AS C");
      assert.equal(v.state, "erreur");
      assert.match(v.detail.result.error, /ORA-03048/);
      assert.equal(v.detail.g.kind, "error");
    });
    test("SQL : quantificateur réécrit (le texte Oracle passe les contrôles stricts)", async () => {
      const v = await evaluate(Q("q4"), "SELECT numCl, nom, prenom, cp, ville FROM Client\n"
        + "WHERE ville <> ALL (SELECT 'PARIS' FROM DUAL UNION SELECT 'MARSEILLE' FROM DUAL)\nORDER BY numCl DESC");
      assert.equal(v.state, "exacte");
    });
    test("sélection exécutée sans notation", async () => {
      const out = await execute(Q("q4"), "SELECT COUNT(*) FROM Client");
      assert.equal(out.result.rows.length, 1);
      assert.equal(out.g, undefined);
    });
    test("exécution impossible ou interrompue : même forme que la page affiche", () => {
      const v = failedRun(Q("q4"), "trop long", true);
      assert.deepEqual(v, { state: "interrompue", detail: { result: { error: "trop long", interrupted: true }, g: { kind: "error", message: "trop long" }, sql: null } });
      assert.equal(failedRun(Q("q4"), "chargement").state, "erreur");
      assert.deepEqual(failedPart(Q("q4"), "trop long", true), { result: { error: "trop long", interrupted: true } });
    });
  },

  "r1.05-td1-algebre": () => {
    test("algèbre exacte : SQL compilé fourni", async () => {
      const v = await evaluate(Q("q2"), "R2.1 := SELECTION (Avion / localisation = 'NICE')\nR2.2 := PROJECTION (R2.1 / numAv, nomAv)");
      assert.deepEqual([v.state, v.detail.g.tolerated], ["exacte", null]);
      assert.match(v.detail.sql, /SELECT/i);
    });
    test("algèbre : attributs dans un autre ordre, accepté avec tolérance", async () => {
      const v = await evaluate(Q("q2"), "R2.1 := SELECTION (Avion / localisation = 'NICE')\nR2.2 := PROJECTION (R2.1 / nomAv, numAv)");
      assert.deepEqual([v.state, v.detail.g.kind, v.detail.g.tolerated], ["exacte", "exact", "colonnes"]);
    });
    test("algèbre : erreur de compilation", async () => {
      const v = await evaluate(Q("q2"), "R2.1 := SELECTON (Avion / x = 1)");
      assert.equal(v.state, "erreur");
      assert.ok(v.detail.compileError);
    });
    test("terrain d'essai en algèbre : compilé dans l'exécutant, SQL compilé renvoyé", async () => {
      const out = await tryRun("R := PROJECTION (Avion / nomAv)");
      assert.ok(out.result.rows.length > 0);
      assert.match(out.sql, /SELECT/i);
      const bad = await tryRun("R := PROJECTON (Avion / nomAv)");
      assert.ok(bad.result.error && bad.sql === null, JSON.stringify(bad));
    });
    test("algèbre : sélection compilée puis exécutée", async () => {
      const out = await execute(Q("q2"), "R := PROJECTION (Avion / nomAv)");
      assert.ok(out.result.rows.length > 0);
      await assert.rejects(() => execute(Q("q2"), "R := PROJECTON (Avion / nomAv)"));
    });
  },

  "r2.06-td1": () => {
    const Q11 = "ALTER TABLE Planning ADD tarifEnf NUMBER(6,2);\nALTER TABLE Reservation ADD nbEnf NUMBER(2);";
    const Q16 = "UPDATE Reservation SET nbEnf = 2 WHERE numCl = 2103;\nUPDATE Reservation SET nbEnf = 1 WHERE numCl = (SELECT numCl FROM Client WHERE nom = 'JAROLIM' AND prenom = 'THOMAS');";
    test("LDD/LMD exacte, puis inexacte", async () => {
      assert.equal((await evaluate(Q("q11"), Q11)).state, "exacte");
      const v = await evaluate(Q("q11"), "ALTER TABLE Planning ADD tarifEnf NUMBER(6,2);");
      assert.equal(v.state, "inexacte");
      assert.ok(v.detail.steps.length && v.detail.g.different.length);
    });
    test("LDD/LMD : part des réponses aux prérequis", async () => {
      assert.equal((await evaluate(Q("q16"), Q16, [Q11])).state, "exacte");
      assert.equal((await evaluate(Q("q16"), Q16, [])).state, "inexacte");
    });
    test("LDD/LMD : sélection exécutée après les prérequis", async () => {
      const out = await execute(Q("q16"), "SELECT COUNT(nbEnf) FROM Reservation;", [Q11]);
      assert.deepEqual(out.steps.at(-1).rows, [[0]]);
    });
    test("LDD/LMD : exécution interrompue", () => {
      assert.deepEqual(failedRun(Q("q16"), "trop long", true), { state: "interrompue", detail: { compileError: "trop long" } });
      assert.throws(() => failedPart(Q("q16"), "trop long", true), /trop long/);
    });
  },

  "r2.06-td6": () => {
    test("LDD/LMD notée aussi sur le résultat de sa dernière requête", async () => {
      const ok = "SELECT constraint_name FROM user_constraints WHERE constraint_type = 'P' ORDER BY 1;";
      const v = await evaluate(Q("q18"), ok);
      assert.deepEqual([v.state, v.detail.g.state, v.detail.g.result.kind], ["exacte", true, "exact"]);
      const bad = await evaluate(Q("q18"), "SELECT constraint_name FROM user_constraints;");
      assert.deepEqual([bad.state, bad.detail.g.result.kind], ["inexacte", "wrong"]);
      const none = await evaluate(Q("q18"), "COMMIT;");
      assert.deepEqual([none.state, none.detail.g.result.kind], ["inexacte", "error"]);
    });
  },
};

const suite = SUITES[questions.tdId];
if (!suite) { console.error(`Pas de tests pour ${questions.tdId}`); process.exit(2); }
suite();
let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log("ok   " + name); }
  catch (e) { failed++; console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").join("\n     ")); }
}
console.log(`${questions.tdId} : ${tests.length - failed}/${tests.length}`);
process.exit(failed ? 1 : 0);
