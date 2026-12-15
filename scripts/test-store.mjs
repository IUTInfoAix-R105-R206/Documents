// test-store.mjs - une feuille enregistrée (buildExport) puis reprise (parseExport) redonne
// les mêmes réponses ; nature des questions (nature.js).
//   node scripts/test-store.mjs                   (feuille fabriquée)
//   node scripts/test-store.mjs output/web/td6 …  (en plus : feuille complète de chaque site)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildExport, parseExport, makeStore } from "../templates/web-td/js/store.js";
import { natureOf } from "../templates/web-td/js/nature.js";

const q = (num, statement, extra = {}) => ({ type: "question", id: "q" + num, num: String(num), statement, expectedCols: 1, ...extra });
const sheet = (mode) => ({
  tdLabel: "R1.05 - TD6", title: "Interrogation en SQL", mode,
  sections: [
    { name: "A", items: [q(1, "Les « avions » ?"), { type: "instruction", text: "…" }, q(2, "Cours", { expectedCols: null })] },
    { name: "B", items: [q(3, "Vols desservant Paris ?"), q(4, "Sans réponse"), q(10, "Dernière")] },
    // Question LDD/LMD : pas de résultat attendu (expectedCols null), mais notée sur l'état.
    { name: "C", items: [q(11, "Ajoutez une colonne", { expectedCols: null, session: { requires: [], mode: "state" } })] },
  ],
});
const answers = {
  q1: "SELECT *\n\nFROM Avion -- tous;",
  q3: "-- Q1 - je repars de la question 1\nSELECT COUNT(*) FROM Vol;",
  q10: "SELECT 'é' FROM DUAL;",
  q11: "ALTER TABLE Avion ADD (couleur VARCHAR2(10));",
};
const sql = sheet("sql"), state = { answers, name: "Élodie Martin-Nevot" };
const text = buildExport(sql, state);
const back = parseExport(sql, text);
assert.deepEqual(back, { answers, name: state.name });
assert.deepEqual(parseExport(sql, "﻿" + text.replace(/\n/g, "\r\n")), back, "BOM et fins de ligne Windows");

const reworded = structuredClone(sql);
reworded.sections[1].items[0].statement = "Vols à destination de Paris ?";
assert.deepEqual(parseExport(reworded, text), back, "énoncé reformulé depuis l'enregistrement");

const alg = sheet("algebra"), algState = { answers: { q1: "R1 := SELECTION (Avion / capacite > 350)" }, name: "" };
assert.deepEqual(parseExport(alg, buildExport(alg, algState)), algState);

assert.ok(parseExport({ ...sql, tdLabel: "R1.05 - TD7" }, text).error, "feuille d'un autre TD");

// Brouillon du terrain d'essai : gardé sous sa clé d'avant, effacé avec les réponses par
// « Tout effacer », jamais dans la feuille enregistrée.
const ls = new Map();
globalThis.localStorage = { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
const store = makeStore("r1.05-td7");
assert.equal(store.loadDraft(), "", "pas de brouillon au départ");
store.saveDraft("SELECT 1 FROM DUAL");
assert.equal(ls.get("webtd:r1.05-td7:playground"), "SELECT 1 FROM DUAL", "clé d'avant gardée");
assert.equal(makeStore("r1.05-td7").loadDraft(), "SELECT 1 FROM DUAL");
store.save({ answers: { q1: "x" }, name: "" });
store.clear();
assert.equal(ls.size, 0, "Tout effacer retire les réponses et le brouillon");
assert.ok(!buildExport(sql, state).includes("SELECT 1 FROM DUAL"), "le brouillon n'est pas dans la feuille");
delete globalThis.localStorage;
assert.ok(parseExport(sql, "SELECT 1").error, "fichier quelconque");
assert.ok(parseExport(sql, "").error, "fichier vide");

// Nature : déduite de expectedCols et session, à cet endroit seulement.
const items = sql.sections.flatMap((s) => s.items).filter((i) => i.type === "question");
assert.deepEqual(items.map((i) => [i.id, natureOf(i)]),
  [["q1", "requête"], ["q2", "cours"], ["q3", "requête"], ["q4", "requête"], ["q10", "requête"], ["q11", "session"]]);
assert.equal(natureOf({ expectedCols: 1, session: { requires: [] } }), "session", "session avec résultat");

// Feuille complète de chaque site : chaque question notée a une réponse ; toutes reviennent,
// les questions de cours sont marquées comme telles et n'en ont pas.
for (const site of process.argv.slice(2)) {
  const questions = JSON.parse(readFileSync(resolve(site, "questions.json"), "utf8"));
  const all = questions.sections.flatMap((s) => s.items).filter((i) => i.type === "question");
  const answers = {};
  for (const i of all) answers[i.id] = `SELECT '${i.id}' FROM DUAL;`;
  const text = buildExport(questions, { answers, name: "x" });
  const back = parseExport(questions, text);
  const graded = all.filter((i) => natureOf(i) !== "cours");
  assert.deepEqual(Object.keys(back.answers).sort(), graded.map((i) => i.id).sort(), `${questions.tdId} : réponses reprises`);
  for (const i of graded) assert.equal(back.answers[i.id], answers[i.id], `${questions.tdId} ${i.id}`);
  const theory = all.length - graded.length;
  const marked = text.split("\n").filter((l) => l === "-- (question de cours : réponse rédigée sur feuille)").length;
  assert.equal(marked, theory, `${questions.tdId} : questions de cours marquées`);
  console.log(`OK - ${questions.tdId} : ${graded.length} réponses reprises, ${theory} question(s) de cours`);
}
console.log("OK - enregistrement et reprise d'une feuille");
