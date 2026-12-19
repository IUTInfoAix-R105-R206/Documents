// test-sheet.mjs - feuille de réponses (sheet.js) : verdicts, prérequis et verrous, file
// d'exécution, progression, enregistrement. Sans navigateur.
//   node scripts/test-sheet.mjs                      (évaluateur simulé)
//   node scripts/test-sheet.mjs output/web/r206-td1  (en plus : vrai moteur, vraies questions)
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { makeSheet } from "../templates/web-td/js/sheet.js";

const tick = () => new Promise((r) => setTimeout(r, 0));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Questions de R2.06 TD1, réduites à ce qui compte : q16 part de q11, q20 de q11, q16 et q19.
const Q = (id, requires) => ({ type: "question", id, num: id.slice(1), expectedCols: requires ? null : 1,
  ...(requires ? { session: { requires, mode: "state", probes: [], states: [] } } : {}) });
const QUESTIONS = [Q("q10"), Q("q11", []), Q("q16", ["q11"]), Q("q19", []), Q("q20", ["q11", "q16", "q19"])];

// Évaluateur simulé : une réponse « ok… » est exacte, « ko… » inexacte, « boucle… »
// interrompue, « boum » lève une exception. Les prérequis reçus et le nombre d'exécutions
// simultanées sont relevés ; `hold` retient une exécution jusqu'à ce qu'on la libère.
function fake() {
  const calls = [];
  let active = 0, maxActive = 0, hold = null;
  async function work(kind, question, input, prereqs) {
    active++; maxActive = Math.max(maxActive, active);
    calls.push({ kind, id: question.id, input, prereqs });
    try {
      await tick();
      if (hold) await hold.promise;
      if (input === "boum") throw new Error("boum");
      if (kind === "execute") return { shown: input, prereqs };
      if (input.startsWith("boucle")) return { state: "interrompue", detail: { message: "trop long" } };
      return { state: input.startsWith("ok") ? "exacte" : "inexacte", detail: { input } };
    } finally { active--; }
  }
  return {
    calls,
    get maxActive() { return maxActive; },
    holdNext() { let release; hold = { promise: new Promise((r) => { release = r; }) }; return () => { hold = null; release(); }; },
    evaluate: (q, input, prereqs) => work("evaluate", q, input, prereqs),
    execute: (q, input, prereqs) => work("execute", q, input, prereqs),
  };
}

function setup(answers = {}) {
  const ev = fake(), saved = [], events = [];
  const sheet = makeSheet({ questions: QUESTIONS, answers, evaluate: ev.evaluate, execute: ev.execute,
    save: () => saved.push(JSON.stringify(answers)), saveDelay: 5 });
  sheet.subscribe((id, verdict, cause) => events.push([id, verdict.state, cause]));
  return { sheet, ev, saved, events, answers };
}
const states = (sheet) => Object.fromEntries(QUESTIONS.map((q) => [q.id, sheet.verdict(q.id).state]));
const all = async (sheet, answers) => { for (const [id, text] of Object.entries(answers)) { sheet.edit(id, text); await sheet.run(id); } };

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("une réponse exacte est notée, comptée et enregistrée tout de suite", async () => {
  const { sheet, saved, events } = setup();
  sheet.edit("q10", "ok SELECT");
  const v = await sheet.run("q10");
  assert.equal(v.state, "exacte");
  assert.deepEqual(v.detail, { input: "ok SELECT" });
  assert.deepEqual(sheet.progress(), { exact: 1, total: 5 });
  assert.ok(saved.length >= 1 && JSON.parse(saved.at(-1)).q10 === "ok SELECT");
  assert.deepEqual(events.at(-1), ["q10", "exacte", "exécution"]);
});

test("au départ : sans verdict, et verrouillée si un prérequis manque", () => {
  const { sheet } = setup();
  assert.deepEqual(states(sheet), { q10: "vide", q11: "vide", q16: "verrouillée", q19: "vide", q20: "verrouillée" });
  assert.deepEqual(sheet.missing("q20"), ["q11", "q16", "q19"]);
  assert.deepEqual(sheet.missing("q10"), []);
});

test("une réponse vide n'est pas exécutée et retire le verdict", async () => {
  const { sheet, ev } = setup();
  await all(sheet, { q10: "ok" });
  sheet.edit("q10", "  \n ");
  assert.equal((await sheet.run("q10")).state, "vide");
  assert.equal(ev.calls.length, 1);
  assert.deepEqual(sheet.progress(), { exact: 0, total: 5 });
});

test("les prérequis réussis sont rejoués : les réponses arrivent dans l'ordre de requires", async () => {
  const { sheet, ev } = setup();
  await all(sheet, { q11: "ok 11", q16: "ok 16", q19: "ok 19", q20: "ok 20" });
  assert.deepEqual(states(sheet), { q10: "vide", q11: "exacte", q16: "exacte", q19: "exacte", q20: "exacte" });
  assert.deepEqual(ev.calls.filter((c) => c.id === "q20").at(-1).prereqs, ["ok 11", "ok 16", "ok 19"]);
});

test("vider q11 verrouille q16 et q20, de proche en proche", async () => {
  const { sheet, events } = setup();
  await all(sheet, { q11: "ok 11", q16: "ok 16", q19: "ok 19", q20: "ok 20" });
  events.length = 0;
  sheet.edit("q11", "");
  await sheet.run("q11");
  assert.deepEqual(states(sheet), { q10: "vide", q11: "vide", q16: "verrouillée", q19: "exacte", q20: "verrouillée" });
  assert.deepEqual(events, [["q11", "vide", "exécution"], ["q16", "verrouillée", "verrou"], ["q20", "verrouillée", "verrou"]]);
  assert.deepEqual(sheet.progress(), { exact: 1, total: 5 });
});

test("une q11 interrompue verrouille aussi q16 et q20", async () => {
  const { sheet } = setup();
  await all(sheet, { q11: "ok 11", q16: "ok 16", q19: "ok 19", q20: "ok 20" });
  sheet.edit("q11", "boucle infinie");
  assert.equal((await sheet.run("q11")).state, "interrompue");
  assert.deepEqual(states(sheet), { q10: "vide", q11: "interrompue", q16: "verrouillée", q19: "exacte", q20: "verrouillée" });
});

test("réussir de nouveau q11 déverrouille et réévalue q16 puis q20", async () => {
  const { sheet, events, ev } = setup();
  await all(sheet, { q11: "ok 11", q16: "ok 16", q19: "ok 19", q20: "ok 20" });
  sheet.edit("q11", "ko");
  await sheet.run("q11");
  events.length = 0;
  sheet.edit("q11", "ok 11 bis");
  await sheet.run("q11");
  assert.deepEqual(events, [["q11", "exacte", "exécution"], ["q16", "exacte", "réévaluation"], ["q20", "exacte", "réévaluation"]]);
  assert.deepEqual(ev.calls.at(-1).prereqs, ["ok 11 bis", "ok 16", "ok 19"]);
});

test("une réponse modifiée pendant son exécution n'est pas notée, et ses dépendantes se verrouillent", async () => {
  const s = setup();
  await all(s.sheet, { q11: "ok 11", q16: "ok 16" });
  const release = s.ev.holdNext();
  s.sheet.edit("q11", "ok 11 bis");
  const pending = s.sheet.run("q11");
  await sleep(5);
  s.sheet.edit("q11", "ok 11 ter");
  release();
  const v = await pending;
  assert.equal(v.state, "vide");
  assert.equal(v.detail.changed, true);
  assert.equal(s.sheet.verdict("q16").state, "verrouillée");
});

test("les exécutions passent une par une, même lancées ensemble", async () => {
  const { sheet, ev } = setup();
  sheet.edit("q10", "ok 10"); sheet.edit("q11", "ok 11"); sheet.edit("q19", "ok 19");
  const runs = await Promise.all([sheet.run("q10"), sheet.run("q11"), sheet.run("q19"), sheet.runSelection("q10", "ok")]);
  assert.deepEqual(runs.slice(0, 3).map((v) => v.state), ["exacte", "exacte", "exacte"]);
  assert.equal(ev.maxActive, 1);
});

test("relancer une question déjà en cours ne fait rien", async () => {
  const { sheet, ev } = setup();
  sheet.edit("q10", "ok");
  const [a, b] = await Promise.all([sheet.run("q10"), sheet.run("q10")]);
  assert.equal(a.state, "exacte");
  assert.equal(b, null);
  assert.equal(ev.calls.length, 1);
});

test("une erreur interne retire l'ancien ✓", async () => {
  const { sheet } = setup();
  await all(sheet, { q10: "ok" });
  sheet.edit("q10", "boum");
  const v = await sheet.run("q10");
  assert.equal(v.state, "erreur");
  assert.match(v.detail.internalError, /boum/);
  assert.deepEqual(sheet.progress(), { exact: 0, total: 5 });
});

test("un abonné qui lève une erreur ne bloque ni les autres abonnés ni les questions dépendantes", async () => {
  const { sheet, events } = setup();
  await all(sheet, { q11: "ok 11", q16: "ok 16" });
  const logged = [], realError = console.error;
  console.error = (...args) => logged.push(args.join(" "));
  const off = sheet.subscribe((id, v, cause) => {
    if (id === "q11" && cause === "exécution") throw new Error("affichage cassé");
  });
  let after = 0;
  const offAfter = sheet.subscribe(() => after++);
  try {
    sheet.edit("q11", "ko 11");
    const v = await sheet.run("q11"); // ne rejette pas
    assert.equal(v.state, "inexacte");
    assert.ok(after >= 2, "l'abonné suivant (la progression) est prévenu, pour q11 puis pour q16");
    assert.ok(events.some(([id, state, cause]) => id === "q16" && state === "verrouillée" && cause === "verrou"),
      "q16 est réévaluée : son ancien ✓ disparaît");
    assert.deepEqual(sheet.progress(), { exact: 0, total: 5 });
    assert.ok(logged.some((l) => /affichage cassé/.test(l)), "l'erreur reste visible dans la console");
  } finally {
    console.error = realError; off(); offAfter();
  }
});

test("exécuter une question verrouillée renvoie « verrouillée » sans rien lancer", async () => {
  const { sheet, ev, events } = setup();
  sheet.edit("q16", "ok 16");
  const v = await sheet.run("q16");
  assert.equal(v.state, "verrouillée");
  assert.equal(ev.calls.length, 0);
  assert.deepEqual(events.at(-1), ["q16", "verrouillée", "exécution"]);
  assert.equal((await sheet.runSelection("q16", "ok")).state, "verrouillée");
});

test("une sélection s'exécute après les prérequis, sans toucher au verdict", async () => {
  const { sheet, ev, saved } = setup();
  await all(sheet, { q11: "ok 11", q16: "ok 16" });
  sheet.edit("q16", "ko 16\nSELECT 1");
  const before = saved.length;
  const out = await sheet.runSelection("q16", "SELECT 1");
  assert.deepEqual(out, { output: { shown: "SELECT 1", prereqs: ["ok 11"] } });
  assert.equal(sheet.verdict("q16").state, "exacte");
  assert.ok(saved.length > before, "la réponse est enregistrée");
  assert.equal(ev.calls.at(-1).kind, "execute");
  sheet.edit("q10", "boum");
  assert.match((await sheet.runSelection("q10", "boum")).error, /boum/);
});

test("au chargement : toutes les réponses enregistrées sont réévaluées", async () => {
  const { sheet, events } = setup({ q10: "ok", q11: "ok 11", q16: "ok 16", q19: "ko" });
  await sheet.reevaluateAll();
  assert.deepEqual(states(sheet), { q10: "exacte", q11: "exacte", q16: "exacte", q19: "inexacte", q20: "verrouillée" });
  assert.ok(events.every(([, , cause]) => cause !== "exécution"));
  assert.deepEqual(sheet.progress(), { exact: 3, total: 5 });
});

test("une réponse interrompue n'est pas relancée, sauf si un prérequis change", async () => {
  const s = setup();
  await all(s.sheet, { q11: "ok 11", q16: "boucle 16" });
  const n = s.ev.calls.length;
  await s.sheet.reevaluateAll();
  assert.equal(s.ev.calls.filter((c) => c.id === "q16").length, s.ev.calls.slice(0, n).filter((c) => c.id === "q16").length);
  assert.equal(s.sheet.verdict("q16").state, "interrompue");
  s.sheet.edit("q11", "ok 11 bis");
  await s.sheet.run("q11");
  assert.equal(s.ev.calls.at(-1).id, "q16", "q16 relancée après le changement de q11");
});

test("une frappe est enregistrée après le délai, sans changer le verdict", async () => {
  const { sheet, saved } = setup();
  await all(sheet, { q10: "ok" });
  const before = saved.length;
  sheet.edit("q10", "ok modifié");
  assert.equal(saved.length, before);
  await sleep(20);
  assert.equal(saved.length, before + 1);
  assert.equal(JSON.parse(saved.at(-1)).q10, "ok modifié");
  assert.equal(sheet.verdict("q10").state, "exacte");
  assert.equal(sheet.answer("q10"), "ok modifié");
});

test("se désabonner deux fois ne retire pas un autre abonné", async () => {
  const { sheet, events } = setup();
  const off = sheet.subscribe(() => {});
  off(); off();
  sheet.edit("q10", "ok");
  await sheet.run("q10");
  assert.deepEqual(events.at(-1), ["q10", "exacte", "exécution"]);
});

// ── Vrai moteur, vraies questions (R2.06 TD1) ───────────────────────────────
const site = process.argv[2] && resolve(process.argv[2]);
if (site) {
  globalThis.initSqlJs = createRequire(import.meta.url)(resolve(site, "vendor/sqljs/sql-wasm.js"));
  globalThis.fetch = async (p) => ({ ok: true, text: async () => readFileSync(resolve(site, p), "utf8") });
  const engine = await import(resolve(site, "js/engine.js"));
  const { makeEvaluator } = await import(resolve(site, "js/evaluator.js"));
  const questions = JSON.parse(readFileSync(resolve(site, "questions.json"), "utf8"));
  const cwd = process.cwd();
  process.chdir(site);
  await engine.initEngine(questions.database.schemaFile, questions.database.insertFile);
  await engine.initSession(questions.database.oracleFile);
  process.chdir(cwd);
  const items = questions.sections.flatMap((s) => s.items).filter((i) => i.session);
  const { evaluate, execute } = makeEvaluator({ engine });
  test(`${questions.tdId} : vrai moteur, q16 se verrouille quand q11 est vidée`, async () => {
    const answers = {};
    const sheet = makeSheet({ questions: items, answers, evaluate, execute, save: () => {} });
    sheet.edit("q11", "ALTER TABLE Planning ADD tarifEnf NUMBER(6,2);\nALTER TABLE Reservation ADD nbEnf NUMBER(2);");
    sheet.edit("q16", "UPDATE Reservation SET nbEnf = 2 WHERE numCl = 2103;\nUPDATE Reservation SET nbEnf = 1 WHERE numCl = (SELECT numCl FROM Client WHERE nom = 'JAROLIM' AND prenom = 'THOMAS');");
    await sheet.reevaluateAll();
    assert.equal(sheet.verdict("q11").state, "exacte");
    assert.equal(sheet.verdict("q16").state, "exacte");
    sheet.edit("q11", "ALTER TABLE Planning ADD tarifEnf NUMBER(6,2);");
    await sheet.run("q11");
    assert.equal(sheet.verdict("q11").state, "inexacte");
    assert.equal(sheet.verdict("q16").state, "verrouillée");
  });
}

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log("ok   " + name); }
  catch (e) { failed++; console.log("FAIL " + name + "\n     " + (e.message || e).split("\n").join("\n     ")); }
}
console.log(`${tests.length - failed}/${tests.length}`);
process.exit(failed ? 1 : 0);
