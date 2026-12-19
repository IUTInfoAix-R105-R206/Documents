// verify-web-td-algebra.mjs - preuve que le compilateur+hash LIVRÉ reproduit les
// hashes de questions.json (chemin navigateur).
//
// Note chaque bloc de référence (solutions.json) avec l'évaluateur LIVRÉ (evaluator.js :
// algebra.js, engine.js en mode « algebra », canon.js, sql.js), comme une saisie d'étudiant,
// et exige un verdict exact sans tolérance (attributs dans l'ordre attendu).
//
// Usage : node scripts/verify-web-td-algebra.mjs <site_dir> <verify_dir>

import { createRequire } from "module";
import { readFileSync } from "fs";
import { resolve } from "path";

const require = createRequire(import.meta.url);
const [, , siteArg, verifyArg] = process.argv;
if (!siteArg || !verifyArg) {
  console.error("Usage : node verify-web-td-algebra.mjs <site_dir> <verify_dir>");
  process.exit(2);
}
const site = resolve(siteArg), verify = resolve(verifyArg);
const RED = "\x1b[31m", GREEN = "\x1b[32m", NC = "\x1b[0m";
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

// Moteur LIVRÉ (engine.js) : sql.js en global et fetch des fichiers du site, comme dans
// la page ; engine.js résout vendor/sqljs/ relativement au répertoire du site.
globalThis.initSqlJs = require(resolve(site, "vendor/sqljs/sql-wasm.js"));
globalThis.fetch = async (p) => ({ ok: true, text: async () => readFileSync(resolve(site, p), "utf8") });
process.chdir(site);
const engine = await import(resolve(site, "js/engine.js"));
const { makeEvaluator } = await import(resolve(site, "js/evaluator.js"));

const questions = readJson(resolve(site, "questions.json"));
const catalog = questions.database.catalog;
await engine.initEngine(questions.database.schemaFile, questions.database.insertFile);

// Notation que voit l'étudiant (evaluator.js) ; le corrigé doit être exact sans tolérance.
const { evaluate } = makeEvaluator({ engine, mode: "algebra", catalog });

const qById = new Map();
for (const s of questions.sections) for (const it of s.items) if (it.type === "question") qById.set(it.id, it);
const { solutions } = readJson(resolve(verify, "solutions.json"));

let fails = 0, checks = 0;
for (const sol of solutions) {
  const q = qById.get(sol.id);
  if (!q) { fails++; console.log(`${RED}✗${NC} ${sol.id} absent de questions.json`); continue; }
  for (let v = 0; v < sol.blocks.length; v++) {
    checks++;
    const block = sol.blocks[v].text;
    const tag = sol.blocks.length > 1 ? `${sol.id} v${v + 1}` : sol.id;
    const verdict = await evaluate(q, block);
    const { g, compileError } = verdict.detail;
    const problems = [];
    if (compileError) problems.push(`compilation : ${compileError}`);
    else if (g.kind === "error" || g.kind === "hashfail") problems.push(`exécution : ${g.message}`);
    else {
      if (g.ncols !== q.expectedCols) problems.push(`colonnes ${g.ncols}≠${q.expectedCols}`);
      if (g.nrows !== q.expectedRows) problems.push(`lignes ${g.nrows}≠${q.expectedRows}`);
      if (!q.hashesSorted.includes(g.hashes.sorted)) problems.push(`hash ${g.hashes.sorted.slice(0, 10)} absent`);
      if (g.tolerated) problems.push(`exact seulement avec tolérance (${g.tolerated})`);
    }
    if (verdict.state !== "exacte" && !problems.length) problems.push(verdict.state);
    if (problems.length) { fails++; console.log(`${RED}✗${NC} ${tag} - ${problems.join(", ")}`); }
    else console.log(`${GREEN}✓${NC} ${tag} - ${g.ncols}c × ${g.nrows}r, hash ${g.hashes.sorted.slice(0, 10)}`);
  }
}

const nq = solutions.length;
console.log("");
if (fails === 0) {
  console.log(`${GREEN}${nq}/${nq} OK${NC} - ${checks} vérifications, compilateur+hash LIVRÉ == questions.json.`);
  process.exit(0);
} else {
  console.log(`${RED}ÉCHEC${NC} - ${fails} divergence(s) sur ${checks} vérifications.`);
  process.exit(1);
}
