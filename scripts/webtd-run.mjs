// webtd-run.mjs - exécute des requêtes Oracle ou des expressions d'algèbre avec le moteur
// LIVRÉ des pages web, pour les scripts Python (generate-web-td.py, generate-web-td-algebra.py,
// verify-oracle-parity.py) : la simulation d'Oracle n'existe qu'en JavaScript
// (docs/adr/0001-simulation-oracle-en-javascript.md).
//
// Lit un travail JSON sur stdin, écrit le résultat JSON sur stdout.
//
// Travail :
//   { schema, insert,            données SQLite (filtrées par sqlite_compat.py)
//     mode: "sql" | "algebra",   "sql" par défaut
//     queries: [texte, ...],     requêtes en syntaxe Oracle (sans point-virgule final), ou
//                                expressions d'algèbre relationnelle en mode "algebra"
//     reverse: bool,             recalculer aussi avec PRAGMA reverse_unordered_selects
//     rows: bool,                renvoyer les lignes (sinon : seulement formes et empreintes)
//     rowsets: [{ncols, rows}] } lignes venues d'ailleurs (Oracle) à mettre sous la même forme
// Résultat :
//   { results: [ { error, kind? } | { translated, ncols, nrows, hashSorted, hashOrdered,
//                                     canonError?, reverseSorted?, reverseOrdered?, rows? } ],
//     rowsets: [ { rows, hashSorted, hashOrdered } ],
//     catalog? }                 mode "algebra" : { Relation: [attributs] }, celui que la page
//                                publie dans questions.json pour compiler l'algèbre
//
// Chaque requête passe par engine.js comme une saisie d'étudiant (contrôles stricts,
// traduction, clés étrangères, heures réduites à HH:MM) ; les empreintes viennent de canon.js.
// En algèbre, comme dans la page : algebra.js compile l'expression avec le catalogue, puis
// engine.runQueryTranslated(sql, "algebra") l'exécute ; `translated` est alors le SQL compilé, et
// `kind` dit si une erreur vient de la compilation ("algebra") ou de l'exécution ("sql").
// canonError signale une valeur que le générateur refuse de publier (BLOB, nombre non fini
// ou hors plage). Les fichiers JS et sql.js sont lus depuis --web-root (défaut :
// templates/web-td), le répertoire copié dans les sites.
//
//   node scripts/webtd-run.mjs [--web-root DIR] < travail.json

import { createRequire } from "module";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { canonProblem } from "./canon-strict.mjs";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));

function argVal(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const webRoot = resolve(argVal("--web-root", resolve(here, "..", "templates", "web-td")));

const { hashResult } = await import(resolve(webRoot, "js/canon.js"));
const { setupOracle } = await import(resolve(webRoot, "js/oracle-install.js"));
const { hourOnly } = await import(resolve(webRoot, "js/oracle-calendar.js"));
const { executeAll } = await import(resolve(webRoot, "js/execute.js"));
const engine = await import(resolve(webRoot, "js/engine.js"));
const { compileAlgebra, AlgebraError } = await import(resolve(webRoot, "js/algebra.js"));
const initSqlJs = require(resolve(webRoot, "vendor/sqljs/sql-wasm.js"));
const SQL = await initSqlJs({ locateFile: () => resolve(webRoot, "vendor/sqljs/sql-wasm.wasm") });

const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const job = JSON.parse(Buffer.concat(chunks).toString("utf8"));

// engine.js lit les données par fetch, comme dans la page.
const files = { schema: job.schema, insert: job.insert || "", oracle: job.oracle };
globalThis.fetch = async (name) => ({ ok: true, text: async () => files[name] });
await engine.initEngine("schema", "insert", SQL);
// Script Oracle des données : la page le charge aussi (oracleFile), et y lit le LDD saisi.
if (typeof job.oracle === "string") await engine.initSession("oracle");
const algebra = job.mode === "algebra";

// Catalogue des relations : celui du moteur, sans la table DUAL qu'il ajoute pour Oracle
// (l'algèbre ne la connaît pas, et la complétion ne doit pas la proposer).
const catalog = algebra
  ? Object.fromEntries(Object.entries(engine.getSchema().columns).filter(([t]) => t !== "DUAL"))
  : null;

// Requête prête pour engine.runQueryTranslated : le texte Oracle, ou le SQL compilé de l'algèbre.
function prepare(text) {
  if (!algebra) return { sql: text };
  try {
    return { sql: compileAlgebra(text, catalog).sql };
  } catch (e) {
    if (e instanceof AlgebraError) return { error: String(e.message || e), kind: "algebra" };
    throw e;
  }
}

// Garde de déterminisme : même requête, lignes non ordonnées produites dans l'ordre inverse.
function runReversed(translated) {
  const db = new SQL.Database();
  try {
    setupOracle(db);
    db.run(files.schema);
    if (files.insert.trim()) db.run(files.insert);
    db.run("PRAGMA reverse_unordered_selects = ON");
    return executeAll(db, translated, hourOnly)?.rows ?? [];
  } finally {
    db.close();
  }
}

const results = [];
for (const text of job.queries || []) {
  const p = prepare(text);
  if (p.error) { results.push({ error: p.error, kind: p.kind }); continue; }
  const r = engine.runQueryTranslated(p.sql, algebra ? "algebra" : "sql");
  if (r.error) { results.push(algebra ? { error: r.error, kind: "sql" } : { error: r.error }); continue; }
  const ncols = r.cols.length;
  // translated : SQL exécuté par la page (traduit d'Oracle, ou compilé de l'algèbre).
  const out = { translated: r.translated, ncols, nrows: r.rows.length };
  const problem = canonProblem(r.rows);
  if (problem) out.canonError = problem;
  out.hashSorted = await hashResult(ncols, r.rows, false);
  out.hashOrdered = await hashResult(ncols, r.rows, true);
  if (job.reverse) {
    // translated vaut null pour un script lu par la session (LDD) : rejoué par elle. Une erreur
    // de ce rejeu (résultat qui dépend de l'ordre des lignes) rend la variante fausse.
    let rev;
    if (out.translated === null) {
      const replay = engine.runDdlReversed(p.sql);
      if (replay.error) {
        results.push({ error: `${replay.error} (garde de déterminisme : même script, lignes non ordonnées à l'envers)` });
        continue;
      }
      rev = replay.rows;
    } else {
      rev = runReversed(out.translated);
    }
    out.reverseSorted = await hashResult(ncols, rev, false);
    out.reverseOrdered = await hashResult(ncols, rev, true);
  }
  if (job.rows) out.rows = r.rows;
  results.push(out);
}

const rowsets = [];
for (const { ncols, rows } of job.rowsets || []) {
  const shaped = rows.map((row) => row.map(hourOnly));
  rowsets.push({
    rows: shaped,
    hashSorted: await hashResult(ncols, shaped, false),
    hashOrdered: await hashResult(ncols, shaped, true),
  });
}

process.stdout.write(JSON.stringify(algebra ? { results, rowsets, catalog } : { results, rowsets }));
