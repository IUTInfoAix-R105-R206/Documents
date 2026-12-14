// test-bac-a-sable.mjs - bacs à sable en algèbre (CM2, R1.05) et en SQL (CM5, R2.06) :
// chargement des bases, puis exécution libre avec état conservé (workspace.js).
//   node scripts/test-bac-a-sable.mjs
import { Session } from "../templates/web-td/js/oracle-session.js";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const data = (db) => readFileSync(join(ROOT, "docs/shared/data", db, "oracle.sql"), "utf8");

let pass = 0, fail = 0;
function check(name, got, want = true) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) pass++;
  else { fail++; console.log(`  ✗ ${name}\n      obtenu  ${a}\n      attendu ${b}`); }
}

// ── Les deux bases ──
const ROWS = {
  "cm2-etudiants": { ETUDIANT: 6, SOCIETE: 4, PERSONNEL: 7, CONVENTION: 8, STAGIAIRE: 4 },
  "cm5-conventions": { ETUDIANT: 6, SOCIETE: 4, PERSONNEL: 8, CONVENTION: 8, ORGANIGRAMME: 8 },
};
for (const [db, want] of Object.entries(ROWS)) {
  const session = new Session(SQL);
  check(`${db} : aucune erreur`, session.run(data(db)).filter((s) => s.error).map((s) => s.error), []);
  session.execute("ROLLBACK"); // le script valide lui-même ses données
  check(`${db} : lignes par table`, Object.fromEntries(Object.entries(session.state()).map(([t, r]) => [t, r.length])), want);
  session.close();
}

console.log(`${pass}/${pass + fail} OK - bacs à sable`);
process.exit(fail === 0 ? 0 : 1);
