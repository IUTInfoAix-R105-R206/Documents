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
check("oracle-install.js n'est importé que par ceux qui ouvrent une base",
  [...imports].filter(([f, list]) => list.includes("oracle-install.js") && !INSTALL_USERS.includes(f)).map(([f]) => f));

console.log(`${fail ? "✗" : "✓"} Sens des dépendances : ${ok} réussis, ${fail} échec(s)`);
process.exit(fail ? 1 : 0);
