// verify-web-td.mjs - preuve que hash Python (générateur) == hash WASM (navigateur).
//
// Note chaque variante de correction (output/web-verify/<td>/solutions.json, texte Oracle
// d'origine) avec l'évaluateur LIVRÉ (evaluator.js, engine.js, canon.js, sql.js du site),
// comme une saisie d'étudiant, et exige un verdict exact sans tolérance : les empreintes JS
// sont alors celles que Python a calculées dans questions.json. Vérifie aussi la parité
// des fixtures de canonicalisation. Code de sortie ≠ 0 en cas de divergence.
//
// Usage : node scripts/verify-web-td.mjs <site_dir> <verify_dir>

import { createRequire } from "module";
import { readFileSync } from "fs";
import { resolve } from "path";

const require = createRequire(import.meta.url);

const [, , siteDirArg, verifyDirArg] = process.argv;
if (!siteDirArg || !verifyDirArg) {
  console.error("Usage : node verify-web-td.mjs <site_dir> <verify_dir>");
  process.exit(2);
}
const siteDir = resolve(siteDirArg);
const verifyDir = resolve(verifyDirArg);

const RED = "\x1b[31m", GREEN = "\x1b[32m", DIM = "\x1b[2m", NC = "\x1b[0m";
function readJson(p) { return JSON.parse(readFileSync(p, "utf8")); }

// ── Charger le canon.js LIVRÉ (contrat partagé) ──────────────────────────────
const canon = await import(resolve(siteDir, "js/canon.js"));

// ── Moteur et évaluateur LIVRÉS ──────────────────────────────────────────────
// engine.js (sql.js, couche Oracle, clés étrangères) et evaluator.js (la notation que voit
// l'étudiant), appelés directement : sql.js en global et fichiers lus sur disque, comme
// dans la page ; engine.js résout vendor/sqljs/ relativement au répertoire du site.
globalThis.initSqlJs = require(resolve(siteDir, "vendor/sqljs/sql-wasm.js"));
globalThis.fetch = async (p) => ({ text: async () => readFileSync(resolve(siteDir, p), "utf8") });
process.chdir(siteDir);
const engine = await import(resolve(siteDir, "js/engine.js"));
const { makeEvaluator } = await import(resolve(siteDir, "js/evaluator.js"));

// ── Données de référence ─────────────────────────────────────────────────────
const questions = readJson(resolve(siteDir, "questions.json"));
const { solutions } = readJson(resolve(verifyDir, "solutions.json"));
const fixtures = readJson(resolve(verifyDir, "canon-fixtures.json"));

const qById = new Map();
for (const s of questions.sections)
  for (const it of s.items)
    if (it.type === "question") qById.set(it.id, it);

let fails = 0;
let checks = 0;

// ── 1. Parité des fixtures de canonicalisation ───────────────────────────────
function decodeFixture(fx) {
  switch (fx.k) {
    case "null": return null;
    case "int": return fx.v;
    case "real": return fx.v;
    case "negzero": return -0;
    case "div": return fx.a / fx.b;
    case "text": return fx.v;
    default: throw new Error("fixture inconnue: " + fx.k);
  }
}

fixtures.cellFixtures.forEach((fx, i) => {
  checks++;
  const got = canon.canonCell(decodeFixture(fx));
  if (got !== fixtures.cells[i]) {
    fails++;
    console.log(`${RED}✗${NC} fixture cellule[${i}] ${JSON.stringify(fx)} py=${JSON.stringify(fixtures.cells[i])} js=${JSON.stringify(got)}`);
  }
});
for (let i = 0; i < fixtures.resultFixtures.length; i++) {
  checks++;
  const rf = fixtures.resultFixtures[i];
  const rows = rf.rows.map((row) => row.map(decodeFixture));
  const got = await canon.hashResult(rf.ncols, rows, rf.ordered);
  if (got !== fixtures.results[i]) {
    fails++;
    console.log(`${RED}✗${NC} fixture résultat[${i}] py=${fixtures.results[i].slice(0, 12)} js=${got.slice(0, 12)}`);
  }
}
console.log(`${DIM}Fixtures de canonicalisation : ${fixtures.cellFixtures.length} cellules + ${fixtures.resultFixtures.length} résultats${NC}`);

// ── 2. Rejeu de toutes les variantes de correction ───────────────────────────
// Chaque variante est notée par l'évaluateur LIVRÉ comme une saisie d'étudiant : texte Oracle
// d'origine, contrôles stricts, traduction, exécution, notation. Le corrigé doit être exact
// SANS tolérance ; l'empreinte JS doit être l'une de celles calculées par Python.
await engine.initEngine(questions.database.schemaFile, questions.database.insertFile);
if (questions.database.oracleFile) await engine.initSession(questions.database.oracleFile);
const { evaluate } = makeEvaluator({ engine, mode: "sql" });

// Écarts d'un résultat noté (g) : colonnes, lignes, empreintes.
function resultProblems(q, g) {
  if (g.kind === "error" || g.kind === "hashfail") return [g.message];
  const problems = [];
  if (g.ncols !== q.expectedCols) problems.push(`colonnes ${g.ncols}≠${q.expectedCols}`);
  if (g.nrows !== q.expectedRows) problems.push(`lignes ${g.nrows}≠${q.expectedRows}`);
  if (!q.hashesSorted.includes(g.hashes.sorted)) problems.push(`hash trié ${g.hashes.sorted.slice(0, 10)} absent`);
  if (q.orderSensitive && g.hashes.ordered !== q.hashOrdered) {
    problems.push(`hash ordonné ${(g.hashes.ordered || "").slice(0, 10)}≠${(q.hashOrdered || "").slice(0, 10)}`);
  }
  if (g.tolerated) problems.push(`exact seulement avec tolérance (${g.tolerated})`);
  return problems;
}

async function verifySession(q, sol) {
  for (let v = 0; v < sol.session.variants.length; v++) {
    checks++;
    const verdict = await evaluate(q, sol.session.variants[v], sol.session.prefix);
    const tag = sol.session.variants.length > 1 ? `${sol.id} v${v + 1}` : sol.id;
    const g = verdict.detail.g;
    const diff = g ? [...g.missing, ...g.extra, ...g.different] : [verdict.detail.compileError];
    if (g && !g.probes) diff.push("sondes");
    if (g?.result) diff.push(...resultProblems(q, g.result));
    if (verdict.state !== "exacte" || diff.length) {
      fails++;
      console.log(`${RED}✗${NC} ${tag} - état différent : ${diff.join(", ") || verdict.state}`);
    } else {
      console.log(`${GREEN}✓${NC} ${tag} - ${q.session.mode} (${q.session.states.length ? Object.keys(q.session.states[0].objects).length : 0} objets, ${q.session.probes.length} sondes${g.result ? `, résultat ${g.result.ncols}c × ${g.result.nrows}r, hash ${g.result.hashes.sorted.slice(0, 10)}` : ""})`);
    }
  }
}

for (const sol of solutions) {
  const q = qById.get(sol.id);
  if (!q) { fails++; console.log(`${RED}✗${NC} ${sol.id} absent de questions.json`); continue; }
  if (sol.session) { await verifySession(q, sol); continue; }

  const texts = sol.oracle ?? sol.variants;
  for (let v = 0; v < texts.length; v++) {
    checks++;
    const verdict = await evaluate(q, texts[v]);
    const { g, result } = verdict.detail;
    const problems = resultProblems(q, g);
    if (verdict.state !== "exacte" && !problems.length) problems.push(verdict.state);
    const tag = texts.length > 1 ? `${sol.id} v${v + 1}` : sol.id;
    if (problems.length) {
      fails++;
      console.log(`${RED}✗${NC} ${tag} - ${problems.join(", ")}`);
    } else {
      console.log(`${GREEN}✓${NC} ${tag} - ${result.cols.length}c × ${result.rows.length}r, hash ${g.hashes.sorted.slice(0, 10)}${q.orderSensitive ? " (ordonné vérifié)" : ""}`);
    }
  }
}

const nq = solutions.length;
console.log("");
if (fails === 0) {
  console.log(`${GREEN}${nq}/${nq} OK${NC} - ${checks} vérifications, hash Python == hash WASM pour toutes les variantes et fixtures.`);
  process.exit(0);
} else {
  console.log(`${RED}ÉCHEC${NC} - ${fails} divergence(s) sur ${checks} vérifications.`);
  process.exit(1);
}
