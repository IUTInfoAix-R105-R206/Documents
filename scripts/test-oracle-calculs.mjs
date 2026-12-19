// test-oracle-calculs.mjs - valeurs calculées comme Oracle 23ai : LENGTH d'un nombre, fonctions
// mathématiques hors de leur domaine, intervalle d'années ou de mois multiplié ou divisé.
// Attendu : valeurs de la colonne, ou début du message. Relevé sous Oracle ; de bout en bout :
// sonde « Valeurs calculées » d'oracle-session-probes.json.
//   node scripts/test-oracle-calculs.mjs
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { translateOracle } from "../templates/web-td/js/oracle-translate.js";
import { setupOracle } from "../templates/web-td/js/oracle-install.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });

const SETUP = `CREATE TABLE px (n NUMBER, v VARCHAR2(20), d DATE, p NUMBER(6,2));
INSERT INTO px VALUES (1, 'LYON', DATE '2026-01-10', NULL)`;
const DOMAIN = (x) => `ORA-01428: Argument ${x} is out of range.`;
const OVERFLOW = "ORA-01426: numeric overflow";
const ADDED = (e) => `TO_CHAR(d + ${e}, 'YYYY-MM-DD')`;

const CASES = [
  // LENGTH d'un nombre : longueur du texte qu'Oracle en fait (5, .5, -.5), jamais « 5.0 ».
  ["LENGTH(n + 4)", 1], ["LENGTH(n - 4)", 2], ["LENGTH(n + 0.5)", 3], ["LENGTH(0.5 + 0.5)", 1], ["LENGTH(n / 1)", 1],
  ["LENGTH(n / 2)", 2], ["LENGTH(0.5)", 2], ["LENGTH(-0.5)", 3], ["LENGTH(12.50)", 4], ["LENGTH(0)", 1],
  ["LENGTH(MOD(n, 2))", 1], ["LENGTH(ROUND(n))", 1], ["LENGTH(TRUNC(n))", 1], ["LENGTH(d - d)", 1], ["LENGTH(TO_NUMBER('5'))", 1],
  ["LENGTH(EXTRACT(YEAR FROM d))", 4], ["LENGTH(INSTR(v, 'Y'))", 1], ["LENGTH(CAST(5 AS INTEGER))", 1], ["LENGTH(NVL(n, 2))", 1],
  ["LENGTH(-(n + 4))", 2], ["LENGTH(SQRT(16))", 1], ["LENGTH(MEDIAN(n))", 1], ["LENGTH(1000000 * 1000000)", 13],
  // … et d'un texte ou d'une date.
  ["LENGTH(v)", 4], ["LENGTH('été')", 3], ["LENGTH('')", null], ["LENGTH(p)", null], ["LENGTH(d)", 9],
  // Hors du domaine de la fonction : refus, pas NULL.
  ["POWER(-8, 0.5)", DOMAIN(-8)], ["POWER(n - 9, 0.5)", DOMAIN(-8)], ["POWER('-8', '0.5')", DOMAIN(-8)],
  ["SQRT(-1)", DOMAIN(-1)], ["LN(0)", DOMAIN(0)], ["LN(-1)", DOMAIN(-1)], ["LOG(10, 0)", DOMAIN(0)], ["LOG(0, 10)", DOMAIN(0)],
  ["LOG(-1, 10)", DOMAIN(-1)], ["LOG(1, 10)", DOMAIN(1)], ["ACOS(2)", DOMAIN(2)], ["ASIN(2)", DOMAIN(2)],
  ["POWER(0, -1)", OVERFLOW], ["POWER(2, 1000)", OVERFLOW], ["EXP(1000)", OVERFLOW],
  ["POWER(-8, 2)", 64], ["POWER(-8, -1)", -0.125], ["POWER(0, 0)", 1], ["POWER(0, 0.5)", 0], ["POWER(1.1, 2)", 1.21],
  ["POWER(-8, NULL)", null], ["POWER(p, 2)", null], ["SQRT(16)", 4], ["SQRT('16')", 4], ["SQRT(p)", null], ["LN(1)", 0], ["LN(NULL)", null],
  ["LOG(10, 1000)", 3], ["LOG(2, 8)", 3], ["LOG(3, 81)", 4], ["LOG(NULL, 2)", null], ["EXP(0)", 1], ["ACOS(1)", 0], ["LN('x')", "ORA-01722"],
  // Intervalle d'années ou de mois : nombre entier de mois, tronqué vers zéro.
  [ADDED("INTERVAL '2' MONTH / 2"), "2026-02-10"], [ADDED("INTERVAL '3' MONTH / 2"), "2026-02-10"], [ADDED("INTERVAL '1' YEAR / 4"), "2026-04-10"],
  [ADDED("INTERVAL '1' YEAR / 5"), "2026-03-10"], [ADDED("INTERVAL '-3' MONTH / 2"), "2025-12-10"], [ADDED("(INTERVAL '2' MONTH) / 2"), "2026-02-10"],
  ["TO_CHAR(d - INTERVAL '2' MONTH / 2, 'YYYY-MM-DD')", "2025-12-10"], [ADDED("INTERVAL '2' MONTH / '2'"), "2026-02-10"],
  [ADDED("INTERVAL '2' MONTH / 2 * 3"), "2026-04-10"], ["TO_CHAR(2 * INTERVAL '1' MONTH / 2 + d, 'YYYY-MM-DD')", "2026-02-10"],
  [ADDED("INTERVAL '3' MONTH * 0.5"), "2026-02-10"], [ADDED("0.5 * INTERVAL '3' MONTH"), "2026-02-10"],
  [ADDED("NUMTOYMINTERVAL(1.5, 'MONTH')"), "2026-03-10"], [ADDED("NUMTOYMINTERVAL(-1.5, 'MONTH')"), "2025-11-10"],
  [ADDED("INTERVAL '2' MONTH / p"), null], [ADDED("INTERVAL '2' MONTH / 0"), "ORA-01884"], [ADDED("2 / INTERVAL '2' MONTH"), "ORA-30081"],
  [ADDED("INTERVAL '2' MONTH / INTERVAL '1' MONTH"), "ORA-00932"], [ADDED("INTERVAL '2' MONTH / v"), "ORA-01722"],
  [ADDED("INTERVAL '2' DAY / 2"), "2026-01-11"],
  // Intervalle affiché : refusé, multiplié ou divisé aussi.
  ...["INTERVAL '3' MONTH", "INTERVAL '3' MONTH / 2", "(INTERVAL '3' MONTH) / 2", "2 * INTERVAL '3' MONTH", "INTERVAL '3' DAY * 2"]
    .map((x) => [x, "non simulé : l'affichage d'un intervalle"]),
];

let ok = 0;
for (const [expression, want] of CASES) {
  const db = new SQL.Database();
  setupOracle(db);
  db.run(translateOracle(SETUP));
  const { error, rows } = runOracle(db, `SELECT ${expression} FROM px`);
  db.close();
  const got = error ?? rows[0][0];
  if (typeof want === "string" && /^(ORA-|non simulé)/.test(want) ? error?.startsWith(want) : got === want) { ok++; continue; }
  console.log(`✗ ${expression}\n  obtenu : ${JSON.stringify(got)}\n  attendu : ${JSON.stringify(want)}`);
}
console.log(`${ok}/${CASES.length} OK - valeurs calculées`);
if (ok !== CASES.length) process.exit(1);
