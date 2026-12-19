// test-oracle-chaines.mjs - chaînes q'[…]' d'Oracle (délimiteur choisi, apostrophes libres), lues partout :
// requêtes, session, découpage d'un script, coloration, complétion. Relevé sous Oracle 23ai ; de bout en
// bout : sonde « Chaînes q'[…]' » d'oracle-session-probes.json.
//   node scripts/test-oracle-chaines.mjs
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { setupOracle } from "../templates/web-td/js/oracle-install.js";
import { Session } from "../templates/web-td/js/oracle-session.js";
import { splitScript } from "../templates/web-td/js/session-script.js";
import { highlightSQL } from "../templates/web-td/js/highlight.js";
import { completionAction, suggest } from "../templates/web-td/js/autocomplete.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });

let n = 0, failed = 0;
function check(label, got, want) {
  n++;
  const error = typeof want === "string" && want.startsWith("ORA-");
  if (error ? String(got).startsWith(want) : JSON.stringify(got) === JSON.stringify(want)) return;
  failed++;
  console.log(`✗ ${label}\n  obtenu : ${JSON.stringify(got)}\n  attendu : ${JSON.stringify(want)}`);
}

const db = new SQL.Database();
setupOracle(db);
const query = (sql) => { const r = runOracle(db, sql); return r.error ?? r.rows; };
const value = (expression, want) => {
  const got = query(`SELECT ${expression} FROM dual`);
  check(expression, Array.isArray(got) ? got[0][0] : got, want);
};

// Délimiteurs : crochets appariés, ou le même caractère des deux côtés.
value("q'[l'eau]'", "l'eau"); value("q'{a}'", "a"); value("Q'(a)b)'", "a)b"); value("q'<a>'", "a"); value("q'!a'b!'", "a'b");
value("q'😀a'b😀'", "a'b"); value("q'éaé'", "a"); value("q'|x|'", "x"); value("q'XabcX'", "abc"); value("q'a1a'", "1"); value("q'[a]]'", "a]"); value("q'[[a]]'", "[a]"); value("q'[a]b]'", "a]b");
value("nq'[é]'", "é"); value("NQ'[x'y]'", "x'y"); value("q'[L1\nL2]'", "L1\nL2"); value("q'[a;b]'", "a;b");
value("q'[a -- b]'", "a -- b"); value("q'[a /* b]'", "a /* b"); value("q'[a\"b]'", 'a"b');
// Chaîne vide : NULL. Apostrophes doublées : gardées telles quelles.
value("q'[]'", null); value("NVL(q'[]', 'vide')", "vide"); value("DECODE(q'[]', NULL, 'vide', 'non')", "vide"); value("'a' || q'[]' || 'b'", "ab");
value("LENGTH(q'[a'']')", 3);
// Dans une expression, une condition, un littéral typé.
value("q'[a]' || 'b'", "ab"); value("TRIM(q'[ a ]')", "a"); value("TO_CHAR(DATE q'[2026-01-01]', q'[YYYY]')", "2026");
value("TO_CHAR(TO_DATE(q'[2026-01-31]', q'[YYYY-MM-DD]'), 'DD')", "31");
check("comparaison", query("SELECT 1 FROM dual WHERE q'[a]' = 'a' AND 'b' IN (q'[b]', 'c') AND q'[]' IS NULL"), [[1]]);
// q reste un nom ailleurs.
check("alias q", query("SELECT q.x FROM (SELECT 'a' x FROM dual) q"), [["a"]]);
check("alias de colonne q", query("SELECT 'a' q FROM dual"), [["a"]]);
check("en-têtes", runOracle(db, "SELECT q'[l'eau]', nq'{ab}', q'[L  'x]' || 'b', q'[l'a]' x FROM dual").cols, ["Q'[L'EAU]'", "NQ'{AB}'", "Q'[L'X]'||'B'", "X"]);
// Erreurs.
for (const open of ["q'[a'", "q'[l'eau'", "q'[a", "q'!a'"]) value(open, "ORA-01756");
check("explication", /q'\[.*\]'/.test(query("SELECT q'[a' FROM dual")), true);
// Deux chaînes accolées ne se fondent pas en une seule ('a''b').
for (const pair of ["q'[a]'q'[b]'", "'a'q'[b]'", "q'[a]''b'", "'a'N'b'"]) value(pair, "ORA-00923");
check("IS q'[b]'", query("SELECT 1 FROM dual WHERE 'a' IS q'[b]'"), "ORA-00908: Unexpected token b after IS or IS NOT");

// Session : DEFAULT, CHECK, LMD, vue, CREATE TABLE … AS.
const session = new Session(SQL);
const run = (statement) => { const r = session.execute(statement); return r.error ?? r.rows ?? null; };
for (const statement of [
  "CREATE TABLE qt (a VARCHAR2(20) DEFAULT q'[l'eau]', b NUMBER, c VARCHAR2(10) CHECK (c IN (q'{a}', q'!b'c!')))",
  "INSERT INTO qt (b, c) VALUES (1, q'[b'c]')", "INSERT INTO qt VALUES (q'[x;y]', 2, 'a')", "UPDATE qt SET a = q'(d'un)' WHERE a = q'[l'eau]'",
  "CREATE VIEW qv AS SELECT a, q'[d'or]' AS o FROM qt WHERE a = q'[d'un]'", "CREATE TABLE qc AS SELECT q'[l'eau]' AS a, nq'[é'a]' AS b FROM dual",
]) check(statement, run(statement), null);
check("CHECK", run("INSERT INTO qt (b, c) VALUES (3, q'[z]')"), "ORA-02290");
check("table", run("SELECT * FROM qt ORDER BY b"), [["d'un", 1, "b'c"], ["x;y", 2, "a"]]);
check("vue", run("SELECT * FROM qv"), [["d'un", "d'or"]]);
check("texte de la vue", run("SELECT text FROM user_views"), [["SELECT a, q'[d'or]' AS o FROM qt WHERE a = q'[d'un]'"]]);
check("types du CREATE TABLE … AS", run("SELECT data_type, data_length FROM user_tab_columns WHERE table_name = 'QC' ORDER BY column_id"), [["CHAR", 5], ["NCHAR", 6]]);

check("découpage du script", splitScript("SELECT q'[a;'b]' FROM dual;\nSELECT q'!;!' FROM dual;"), ["SELECT q'[a;'b]' FROM dual", "SELECT q'!;!' FROM dual"]);
const colored = (html) => [...html.matchAll(/<span class="tok-string">([^<]*)<\/span>/g)].map((m) => m[1]);
check("coloration", colored(highlightSQL("SELECT q'[l'eau]', 'b', Nq'{x}' FROM t")), ["q'[l'eau]'", "'b'", "Nq'{x}'"]);
const SCHEMA = { tables: ["Pilote"], columns: { Pilote: ["numPil", "nomPil"] }, allColumns: ["numPil", "nomPil"] };
const labels = (text) => suggest("sql", text, SCHEMA).items.map((i) => i.label);
check("complétion après la chaîne", labels("SELECT q'[l'eau]' FROM Pilote WHERE nomP"), labels("SELECT 'x' FROM Pilote WHERE nomP"));
check("complétion après FROM", labels("SELECT q'[l'eau]' FROM Pil").includes("PILOTE"), true);
const offered = (text) => completionAction("sql", text, SCHEMA).items?.map((i) => i.label) ?? [];   // ce que l'éditeur appelle
check("liste de l'éditeur après la chaîne", offered("SELECT q'[l'eau]' FROM Pil").includes("PILOTE"), true);
check("pas de liste dans la chaîne", offered("SELECT q'[l'eau' FROM Pil"), []);
check("complétion dans la chaîne", labels("SELECT q'[l'eau FROM Pil"), []);
check("« ; » dans la chaîne", labels("SELECT q'[a;'b]' FROM Pil").includes("PILOTE"), true);

console.log(`${n - failed}/${n} OK - chaînes q'[…]'`);
if (failed) process.exit(1);
