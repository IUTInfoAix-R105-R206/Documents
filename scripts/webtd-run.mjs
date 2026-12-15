// webtd-run.mjs - exécute des requêtes Oracle avec le moteur LIVRÉ des pages web, pour les
// scripts Python (generate-web-td.py, verify-oracle-parity.py) : la simulation d'Oracle
// n'existe qu'en JavaScript (docs/adr/0001-simulation-oracle-en-javascript.md).
//
// Lit un travail JSON sur stdin, écrit le résultat JSON sur stdout.
//
// Travail :
//   { schema, insert,            données SQLite (filtrées par sqlite_compat.py)
//     queries: [sql, ...],       requêtes en syntaxe Oracle (sans point-virgule final)
//     reverse: bool,             recalculer aussi avec PRAGMA reverse_unordered_selects
//     rows: bool,                renvoyer les lignes (sinon : seulement formes et empreintes)
//     rowsets: [{ncols, rows}] } lignes venues d'ailleurs (Oracle) à mettre sous la même forme
// Résultat :
//   { results: [ { error } | { translated, ncols, nrows, hashSorted, hashOrdered,
//                              canonError?, reverseSorted?, reverseOrdered?, rows? } ],
//     rowsets: [ { rows, hashSorted, hashOrdered } ] }
//
// Chaque requête passe par engine.js comme une saisie d'étudiant (contrôles stricts,
// traduction, clés étrangères, heures réduites à HH:MM) ; les empreintes viennent de canon.js.
// canonError signale une valeur que le générateur refuse de publier (BLOB, nombre non fini
// ou hors plage). Les fichiers JS et sql.js sont lus depuis --web-root (défaut :
// templates/web-td), le répertoire copié dans les sites.
//
//   node scripts/webtd-run.mjs [--web-root DIR] < travail.json

import { createRequire } from "module";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));

function argVal(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const webRoot = resolve(argVal("--web-root", resolve(here, "..", "templates", "web-td")));

const { hashResult } = await import(resolve(webRoot, "js/canon.js"));
const compat = await import(resolve(webRoot, "js/oracle-compat.js"));
const engine = await import(resolve(webRoot, "js/engine.js"));
const initSqlJs = require(resolve(webRoot, "vendor/sqljs/sql-wasm.js"));
const SQL = await initSqlJs({ locateFile: () => resolve(webRoot, "vendor/sqljs/sql-wasm.wasm") });

const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const job = JSON.parse(Buffer.concat(chunks).toString("utf8"));

// engine.js lit les données par fetch, comme dans la page.
const files = { schema: job.schema, insert: job.insert || "" };
globalThis.fetch = async (name) => ({ text: async () => files[name] });
await engine.initEngine("schema", "insert", SQL);

// Les empreintes ne restent identiques d'un calcul à l'autre que pour des valeurs simples.
const NUMERIC_LIMIT = 1e9;
function canonProblem(rows) {
  for (const row of rows) {
    for (const v of row) {
      if (v instanceof Uint8Array) return "BLOB non supporté";
      if (typeof v === "number") {
        if (!Number.isFinite(v)) return `valeur numérique non finie : ${v}`;
        if (Math.abs(v) >= NUMERIC_LIMIT) return `valeur numérique hors plage (|v| >= 1e+09) : ${v}`;
      }
    }
  }
  return null;
}

// Garde de déterminisme : même requête, lignes non ordonnées produites dans l'ordre inverse.
function runReversed(translated) {
  const db = new SQL.Database();
  try {
    compat.registerOracleFunctions(db);
    db.run(files.schema);
    if (files.insert.trim()) db.run(files.insert);
    db.run(compat.ORACLE_SETUP_SQL);
    db.run("PRAGMA reverse_unordered_selects = ON");
    let rows = [];
    for (const stmt of db.iterateStatements(translated)) {
      rows = [];
      while (stmt.step()) rows.push(stmt.get().map(compat.hourOnly));
    }
    return rows;
  } finally {
    db.close();
  }
}

const results = [];
for (const sql of job.queries || []) {
  const r = engine.runQuery(sql, "sql");
  if (r.error) { results.push({ error: r.error }); continue; }
  const ncols = r.cols.length;
  const out = { translated: compat.translateOracle(sql), ncols, nrows: r.rows.length };
  const problem = canonProblem(r.rows);
  if (problem) out.canonError = problem;
  out.hashSorted = await hashResult(ncols, r.rows, false);
  out.hashOrdered = await hashResult(ncols, r.rows, true);
  if (job.reverse) {
    const rev = runReversed(out.translated);
    out.reverseSorted = await hashResult(ncols, rev, false);
    out.reverseOrdered = await hashResult(ncols, rev, true);
  }
  if (job.rows) out.rows = r.rows;
  results.push(out);
}

const rowsets = [];
for (const { ncols, rows } of job.rowsets || []) {
  const shaped = rows.map((row) => row.map(compat.hourOnly));
  rowsets.push({
    rows: shaped,
    hashSorted: await hashResult(ncols, shaped, false),
    hashOrdered: await hashResult(ncols, shaped, true),
  });
}

process.stdout.write(JSON.stringify({ results, rowsets }));
