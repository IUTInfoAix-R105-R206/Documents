// test-module-layers.mjs - sens des dépendances entre les modules de la simulation d'Oracle
// (docs/adr/0002-simulation-oracle-lisible.md) : un module n'importe que ceux d'en dessous.
//   node scripts/test-module-layers.mjs
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const JS = join(HERE, "../templates/web-td/js");

// Modules de valeurs, du premier au dernier : ni jeton ni requête, rien que les précédents.
const VALUES = ["oracle-values.js", "oracle-calendar.js", "oracle-formats.js", "oracle-text.js"];
// Lecture d'un texte SQL : jetons, puis structure de la requête. Elle ne dépend ni des contrôles ni
// de la traduction, qui s'appuient sur elle.
const READING = new Map([
  ["sql-tokens.js", ["oracle-functions.js"]],
  ["query-reading.js", ["sql-tokens.js", "oracle-functions.js"]],
  ["expression-reading.js", []],
]);
// Modules sur lesquels s'appuie la session : aucun ne l'importe, ni n'importe de quoi installer la simulation
// sur une base. session-grade.js, qui emploie la session pour noter, est au-dessus d'elle.
const SESSION = new Map([
  ["session-errors.js", []],
  ["session-script.js", ["sql-tokens.js"]],
  ["session-names.js", ["query-reading.js", "session-errors.js"]],
  ["session-parser.js", ["oracle-checks.js", "oracle-functions.js", "query-reading.js", "session-errors.js", "session-names.js",
    "sql-tokens.js"]],
  ["session-catalog.js", ["error-explain.js", "oracle-headers.js", "session-errors.js", "session-names.js", "session-parser.js"]],
  ["session-views.js", ["oracle-functions.js", "oracle-headers.js", "session-names.js", "session-parser.js"]],
  ["session-database.js", ["execute.js", "oracle-arguments.js", "oracle-conditions.js", "oracle-frames.js", "oracle-headers.js",
    "oracle-run.js",
    "oracle-scalar.js", "oracle-translate.js", "oracle-types.js", "session-errors.js", "sql-tokens.js"]],
  ["session-tables.js", ["oracle-translate.js", "session-errors.js", "session-names.js"]],
  ["session-dictionary.js", ["session-catalog.js", "session-errors.js", "session-names.js"]],
  ["session-columns.js", ["expression-reading.js", "oracle-headers.js", "result-types.js", "session-errors.js",
    "session-names.js", "session-parser.js", "sql-tokens.js"]],
  ["session-ddl.js", ["error-explain.js", "name-words.js", "oracle-checks.js", "oracle-functions.js", "oracle-headers.js",
    "oracle-types.js", "session-catalog.js", "session-errors.js", "session-names.js", "session-parser.js", "sql-tokens.js"]],
  ["session-dml.js", ["error-explain.js", "oracle-checks.js", "oracle-dml.js", "oracle-scalar.js", "oracle-types.js",
    "session-errors.js", "session-names.js", "session-parser.js", "sql-tokens.js"]],
]);
// Modules qui installent la simulation sur une base : seuls ceux qui ouvrent une base s'en servent.
const INSTALL_USERS = ["engine.js", "oracle-session.js"];

const files = readdirSync(JS).filter((f) => f.endsWith(".js"));
const read = JSON.parse(execFileSync(process.execPath,
  ["--no-warnings", "--experimental-vm-modules", join(HERE, "module-imports.mjs"), ...files.map((f) => join(JS, f))],
  { encoding: "utf8" }));
const imports = new Map(Object.entries(read).map(([file, list]) => [basename(file), list.map((x) => basename(x))]));

let ok = 0, fail = 0;
const check = (label, bad) => {
  if (!bad.length) ok++;
  else { fail++; console.error(`  ✗ ${label} : ${bad.join(", ")}`); }
};

for (const [rank, file] of VALUES.entries()) {
  if (!imports.has(file)) { check(file, ["module absent"]); continue; }
  check(`${file} n'importe que ${VALUES.slice(0, rank).join(", ") || "rien"}`,
    imports.get(file).filter((x) => !VALUES.slice(0, rank).includes(x)));
}
for (const [file, below] of [...READING, ...SESSION]) {
  if (!imports.has(file)) { check(file, ["module absent"]); continue; }
  check(`${file} n'importe que ${below.join(", ") || "rien"}`, imports.get(file).filter((x) => !below.includes(x)));
}
check("chaque module session-*.js est dans la liste",
  [...imports.keys()].filter((f) => /^session-/.test(f) && f !== "session-grade.js" && !SESSION.has(f)));
check("oracle-functions.js n'importe rien", imports.get("oracle-functions.js") ?? ["module absent"]);
check("oracle-install.js n'est importé que par ceux qui ouvrent une base",
  [...imports].filter(([f, list]) => list.includes("oracle-install.js") && !INSTALL_USERS.includes(f)).map(([f]) => f));

console.log(`${fail ? "✗" : "✓"} Sens des dépendances : ${ok} réussis, ${fail} échec(s)`);
process.exit(fail ? 1 : 0);
