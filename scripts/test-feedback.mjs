// test-feedback.mjs - le contenu des retours d'une question (templates/web-td/js/feedback.js) :
// pour chaque verdict de l'évaluateur, les pastilles que lit l'étudiant (texte, ton, appui).
// Sans site ni navigateur : la mise en page (renderFeedback) n'est pas testée ici.
//   node scripts/test-feedback.mjs
import assert from "node:assert/strict";
import { queryFeedback, sessionFeedback, errorFeedback, feedbackText, resultText, stepsText } from "../templates/web-td/js/feedback.js";

const Q = { expectedCols: 2, expectedRows: 3 };
const counts = (ok) => [
  { text: `${ok ? "✓" : "✗"} Colonnes (attendu 2, obtenu 2)`, tone: ok ? "ok" : "ko", strong: false },
  { text: `${ok ? "✓" : "✗"} Lignes (attendu 3, obtenu 3)`, tone: ok ? "ok" : "ko", strong: false },
];
const ok = (text, strong = false) => ({ text, tone: "ok", strong });
const ko = (text, strong = false) => ({ text, tone: "ko", strong });
const warn = (text) => ({ text, tone: "warn", strong: false });
const g = (kind, more = {}) => ({ kind, colsOk: true, rowsOk: true, ncols: 2, nrows: 3, ...more });

let n = 0;
function test(name, actual, expected) {
  n++;
  try { assert.deepEqual(actual, expected); } catch (e) { console.error(`✗ ${name}\n${e.message}`); process.exitCode = 1; }
}

// ── Requête ─────────────────────────────────────────────────────────────────
test("exact", queryFeedback(Q, g("exact")), { error: false, chips: [...counts(true), ok("✓ Résultat exact", true)] });
test("exact, attributs permutés (algèbre)", queryFeedback(Q, g("exact", { permuted: true })),
  { error: false, chips: [...counts(true), ok("✓ Résultat exact", true), warn("attributs dans un autre ordre (équivalent en algèbre)")] });
test("colonnes dans le désordre", queryFeedback(Q, g("columns")),
  { error: false, chips: [...counts(true), warn("≈ Contenu correct, mais les colonnes ne sont pas dans l'ordre demandé")] });
test("ordre non respecté", queryFeedback(Q, g("order")),
  { error: false, chips: [...counts(true), warn("≈ Contenu correct, mais l'ordre demandé n'est pas respecté")] });
test("bons nombres, contenu différent", queryFeedback(Q, g("wrong")),
  { error: false, chips: [...counts(true), ko("✗ Bons nombres de colonnes/lignes, mais le contenu diffère")] });
test("contenu différent, conseil ROUND", queryFeedback(Q, g("wrong", { roundHint: true })),
  { error: false, chips: [...counts(true), ko("✗ Bons nombres de colonnes/lignes, mais le contenu diffère"),
    warn("Le résultat attendu n'est pas arrondi : retirez ROUND / TRUNC si l'énoncé ne le demande pas")] });
test("incorrect", queryFeedback(Q, g("wrong", { colsOk: false, ncols: 1 })), { error: false, chips: [
  ko("✗ Colonnes (attendu 2, obtenu 1)"), ok("✓ Lignes (attendu 3, obtenu 3)"), ko("✗ Résultat incorrect")] });
test("erreur SQL", queryFeedback(Q, { kind: "error", message: "ORA-00942: table or view does not exist" }),
  { error: true, chips: [ko("✗ Erreur SQL : ORA-00942: table or view does not exist")] });
test("erreur SQL sans message", queryFeedback(Q, { kind: "error" }), { error: true, chips: [ko("✗ Erreur SQL")] });
test("hash impossible", queryFeedback(Q, { kind: "hashfail", message: "boom" }),
  { error: true, chips: [ko("✗ Vérification impossible (calcul du hash) : boom")] });

// ── Erreur hors notation (compilation, erreur interne) ──────────────────────
test("erreur", errorFeedback("Erreur interne : x"), { error: true, chips: [ko("✗ Erreur interne : x")] });

// ── LDD/LMD ─────────────────────────────────────────────────────────────────
const S = (mode, states = ["s"]) => ({ ...Q, session: { mode, states } });
const st = (more) => ({ state: false, missing: [], extra: [], different: [], probes: true, ...more });
test("état exact", sessionFeedback(S("tables"), st({ state: true })),
  { error: false, chips: [ok("✓ État de la base exact", true)] });
test("vues conformes", sessionFeedback(S("views"), st({ state: true })),
  { error: false, chips: [ok("✓ Vue(s) conforme(s)", true)] });
test("état exact et requête exacte", sessionFeedback(S("tables"), st({ state: true, result: g("exact") })),
  { error: false, chips: [...counts(true), ok("✓ Résultat exact", true), ok("✓ État de la base exact")] });
test("requête seule (aucun état attendu)", sessionFeedback(S("result", []), st({ result: g("order") })),
  { error: false, chips: [...counts(true), warn("≈ Contenu correct, mais l'ordre demandé n'est pas respecté")] });
test("état faux, détail", sessionFeedback(S("tables"), st({ missing: ["T1"], extra: ["T2"], different: ["T3"], probes: false })),
  { error: false, chips: [ko("✗ La base n'est pas dans l'état attendu"), ko("T1 : absente"), ko("T2 : en trop"),
    ko("T3 : colonnes, clés ou lignes différentes"), warn("Contraintes : elles n'acceptent pas exactement les valeurs attendues")] });
test("vues fausses, détail", sessionFeedback(S("views"), st({ different: ["V1"], probes: false })),
  { error: false, chips: [ko("✗ Les vues ne sont pas celles attendues"), ko("V1 : colonnes ou lignes différentes"),
    warn("WITH CHECK OPTION : la vue n'accepte pas exactement les modifications attendues")] });

// ── Annonces aux lecteurs d'écran ───────────────────────────────────────────
test("annonce d'un verdict", feedbackText(queryFeedback(Q, g("exact"))),
  "Colonnes (attendu 2, obtenu 2). Lignes (attendu 3, obtenu 3). Résultat exact.");
test("annonce d'un contenu approché", feedbackText(queryFeedback(Q, g("order"))).endsWith("Contenu correct, mais l'ordre demandé n'est pas respecté."), true);
test("annonce d'une erreur", feedbackText(errorFeedback("La base est absente.")), "La base est absente.");
test("annonce d'un résultat", resultText({ cols: ["A"], rows: [[1], [2]] }), "2 lignes, 1 colonne.");
test("annonce d'un résultat vide", resultText({ cols: ["A", "B"], rows: [] }), "0 ligne, 2 colonnes.");
test("annonce d'un résultat en erreur", resultText({ error: "ORA-00942: table or view does not exist" }),
  "Erreur SQL : ORA-00942: table or view does not exist.");
test("annonce d'un script", stepsText([{ sql: "COMMIT" }]), "1 instruction exécutée.");
test("annonce d'un script et de sa dernière interrogation", stepsText([{ sql: "COMMIT" }, { sql: "SELECT", cols: ["A"], rows: [[1]] }]),
  "2 instructions exécutées. Dernier résultat : 1 ligne, 1 colonne.");
test("annonce d'un script en erreur", stepsText([{ sql: "COMMIT" }, { sql: "DROP TABLE x", error: "ORA-00942: no" }, { sql: "y", error: "ORA-1" }]),
  "3 instructions, 2 en erreur. Première erreur : ORA-00942: no.");

if (!process.exitCode) console.log(`✓ ${n} retours vérifiés`);
