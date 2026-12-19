// test-upper-lower.mjs - UPPER et LOWER comme Oracle, dans les pages et dans la session : lettres
// accentuées comprises (upper et lower de SQLite ne changent que l'ASCII), texte pris tel quel
// même en forme de date, NULL et chaîne vide, nombres. Valeurs d'Oracle 23ai (sonde « UPPER et
// LOWER accentués » de oracle-session-probes.json, comparée par verify-oracle-session).
//   node scripts/test-upper-lower.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));
const { setupOracle } = await import(join(ROOT, "templates/web-td/js/oracle-install.js"));
const { runOracle } = await import(join(ROOT, "templates/web-td/js/oracle-run.js"));

let pass = 0, fail = 0;
const check = (label, ok, got) => {
  if (ok) pass++;
  else { fail++; console.log(`  ✗ ${label}\n      obtenu : ${JSON.stringify(got)}`); }
};

const CASES = [
  ["SELECT UPPER('élève à Noël'), LOWER('ÉLÈVE À NOËL') FROM DUAL", [["ÉLÈVE À NOËL", "élève à noël"]]],
  ["SELECT UPPER(NULL), LOWER('') FROM DUAL", [[null, null]]],
  ["SELECT UPPER(12), LOWER(0.10) FROM DUAL", [["12", ".1"]]],
  ["SELECT UPPER('2024-02-01 03:04:05'), LOWER('2024-02-01') FROM DUAL", [["2024-02-01 03:04:05", "2024-02-01"]]],
  ["SELECT COUNT(*) FROM DUAL WHERE UPPER('été') = 'ÉTÉ'", [[1]]],
];

// Page de TD : chemin des requêtes (oracle-run.js).
const db = new SQL.Database();
setupOracle(db);
for (const [sql, want] of CASES) {
  const r = runOracle(db, sql);
  check(`page : ${sql}`, JSON.stringify(r.rows) === JSON.stringify(want), r.error ?? r.rows);
}
db.close();

// Session : mêmes requêtes, et une colonne réécrite par UPDATE.
const session = new Session(SQL);
for (const [sql, want] of CASES) {
  const r = session.execute(sql);
  check(`session : ${sql}`, JSON.stringify(r.rows) === JSON.stringify(want), r.error ?? r.rows);
}
for (const sql of ["CREATE TABLE T (v VARCHAR2(40))", "INSERT INTO T VALUES ('2024-02-01 03:04:05 été')",
  "UPDATE T SET v = UPPER(v)"]) session.execute(sql);
const r = session.execute("SELECT v FROM T");
check("session : UPDATE v = UPPER(v)", JSON.stringify(r.rows) === '[["2024-02-01 03:04:05 ÉTÉ"]]', r.error ?? r.rows);
session.close();

console.log(`${fail ? "\x1b[31m" : "\x1b[32m"}${pass}/${pass + fail} OK\x1b[0m - UPPER et LOWER`);
process.exit(fail ? 1 : 0);
