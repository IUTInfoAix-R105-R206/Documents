// test-store.mjs - une feuille enregistrée (buildExport) puis reprise (parseExport) redonne
// les mêmes réponses.  node scripts/test-store.mjs
import assert from "node:assert/strict";
import { buildExport, parseExport } from "../templates/web-td/js/store.js";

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
assert.ok(parseExport(sql, "SELECT 1").error, "fichier quelconque");
assert.ok(parseExport(sql, "").error, "fichier vide");
console.log("OK - enregistrement et reprise d'une feuille");
