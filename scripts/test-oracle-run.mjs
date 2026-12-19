// test-oracle-run.mjs - teste l'exécution d'une instruction comme Oracle (js/oracle-run.js),
// seule suite d'étapes de la page TD (engine.js) et de la session (oracle-session.js) :
//   1. lignes : chaque requête de scripts/oracle-run-expected.json est exécutée par la page
//      (engine.runQuery, données SQLite filtrées comme par le générateur) et par la session
//      (données data/oracle.sql) ; ses lignes sont comparées, par les empreintes de canon.js,
//      à celles qu'a rendues Oracle 23ai (gvenzl/oracle-free:23.26.4, valeurs relevées une fois
//      par run_oracle_batch de verify-oracle-parity.py, heures seules réduites à HH:MM comme
//      dans la page). Une erreur attendue est un code ORA ;
//      Les en-têtes de la page et de la session sont comparés entre eux ;
//   2. ordre des étapes de runOracle : contrôle strict avant toute réécriture de l'appelant,
//      traduction rendue, explication de l'appelant, interruption jamais expliquée ;
//      message de SQLite rendu sans le nom interne de l'enveloppe des sous-requêtes scalaires ;
//   3. LMD de la session : transaction ouverte seulement après les contrôles stricts.
//
//   node scripts/test-oracle-run.mjs
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as engine from "../templates/web-td/js/engine.js";
import { runOracle } from "../templates/web-td/js/oracle-run.js";
import { Session } from "../templates/web-td/js/oracle-session.js";
import { translateOracle } from "../templates/web-td/js/oracle-translate.js";
import { setupOracle } from "../templates/web-td/js/oracle-install.js";
import { hourOnly } from "../templates/web-td/js/oracle-calendar.js";
import { hashResult } from "../templates/web-td/js/canon.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });

const GREEN = "\x1b[32m", RED = "\x1b[31m", NC = "\x1b[0m";
let ok = 0, ko = 0;
function check(cond, msg) {
  if (cond) ok++;
  else { ko++; console.log(`${RED}✗${NC} ${msg}`); }
}

// Données de la page : schema.sql et insert.sql filtrés par sqlite_compat.py, comme le générateur.
function pageData(db) {
  return JSON.parse(execFileSync("python3", ["-c", `
import importlib.util, json, sys
sys.path.insert(0, 'scripts')
spec = importlib.util.spec_from_file_location('gwt', 'scripts/generate-web-td.py')
gwt = importlib.util.module_from_spec(spec); spec.loader.exec_module(gwt)
print(json.dumps(gwt.load_data(sys.argv[1])))
`, join("docs/shared/data", db)], { cwd: ROOT, encoding: "utf8" }));
}

const ordered = (sql) => /\bORDER\s+BY\b/i.test(sql);
const same = async (sql, rows, expected) =>
  await hashResult(expected[0]?.length ?? rows[0]?.length ?? 0, rows, ordered(sql)) ===
  await hashResult(expected[0]?.length ?? rows[0]?.length ?? 0, expected, ordered(sql));
const code = (error) => /^(ORA-\d+)/.exec(error ?? "")?.[1] ?? null;

// ── 1. Lignes, comparées à Oracle ───────────────────────────────────────────

const { cases } = JSON.parse(readFileSync(join(ROOT, "scripts/oracle-run-expected.json"), "utf8"));
for (const db of [...new Set(cases.map((c) => c.db))]) {
  const [schema, insert] = pageData(db);
  const oracleData = readFileSync(join(ROOT, "docs/shared/data", db, "oracle.sql"), "utf8");
  // Comme la page : le script Oracle des données sert au LDD saisi dans une requête.
  const files = { schema, insert, oracle: oracleData };
  globalThis.fetch = async (name) => ({ ok: true, text: async () => files[name] });
  await engine.initEngine("schema", "insert", SQL);
  await engine.initSession("oracle");

  for (const c of cases.filter((x) => x.db === db)) {
    const page = engine.runQuery(c.sql);
    const session = new Session(SQL);
    session.run(oracleData);
    const [inSession] = session.run(c.sql);
    session.close();
    if (!c.error) {
      check(JSON.stringify(page.cols) === JSON.stringify(inSession.cols),
        `${c.id} : en-têtes de la page ${JSON.stringify(page.cols)} ≠ session ${JSON.stringify(inSession.cols)}`);
    }
    for (const [where, r] of [["page", page], ["session", inSession]]) {
      if (c.error) {
        check(code(r.error) === c.error, `${c.id} (${where}) : ${c.error} attendue, obtenu ${r.error ?? "des lignes"}`);
        continue;
      }
      if (r.error) { check(false, `${c.id} (${where}) : ${r.error}`); continue; }
      const rows = r.rows.map((row) => row.map(hourOnly));
      check(await same(c.sql, rows, c.rows),
        `${c.id} (${where}) : lignes différentes d'Oracle\n  obtenu : ${JSON.stringify(rows.slice(0, 5))}` +
        `\n  Oracle : ${JSON.stringify(c.rows.slice(0, 5))}`);
    }
  }
}

// ── 2. Étapes de runOracle ──────────────────────────────────────────────────

function fresh() {
  const db = new SQL.Database();
  db.run("CREATE TABLE T (a INTEGER, b VARCHAR(10)); INSERT INTO T VALUES (1, 'x'), (2, NULL), (3, 'y');");
  setupOracle(db);
  return db;
}

{
  const db = fresh();
  const r = runOracle(db, "SELECT a, NVL(b, '-') FROM T ORDER BY a");
  check(JSON.stringify(r.cols) === JSON.stringify(["A", "NVL(B,'-')"]), `en-têtes d'Oracle : ${r.cols}`);
  check(JSON.stringify(r.rows) === JSON.stringify([[1, "x"], [2, "-"], [3, "y"]]), `lignes : ${JSON.stringify(r.rows)}`);
  check(r.translated === translateOracle("SELECT a, NVL(b, '-') FROM T ORDER BY a"), `SQL traduit rendu : ${r.translated}`);

  // Contrôle strict : refus expliqué, avant la réécriture de l'appelant.
  let prepared = 0;
  const strict = runOracle(db, "SELECT a, COUNT(*) FROM T", { prepare: (s) => { prepared++; return s; } });
  check(code(strict.error) === "ORA-00937" && prepared === 0, `refus strict avant prepare : ${strict.error}, prepare ×${prepared}`);

  // Réécriture de l'appelant : exécutée, mais en-têtes et explications lisent le texte d'origine.
  const rewritten = runOracle(db, "SELECT a FROM T WHERE a = 1", { prepare: () => "SELECT a FROM T WHERE a = 2" });
  check(JSON.stringify(rewritten.rows) === "[[2]]" && rewritten.cols[0] === "A", `prepare : ${JSON.stringify(rewritten)}`);

  // Erreur de SQLite : explication de l'appelant, sinon celle d'error-explain.js.
  const mine = runOracle(db, "SELECT c FROM T", { explain: (m) => `mienne : ${m}` });
  check(mine.error?.startsWith("mienne : ") && /no such column/.test(mine.error), `explain de l'appelant : ${mine.error}`);
  const theirs = runOracle(db, "SELECT c FROM T");
  check(code(theirs.error) === "ORA-00904", `explication par défaut : ${theirs.error}`);

  // Connus de l'appelant (session) : "Tq" créé entre guillemets est admis.
  db.run('CREATE TABLE "Tq" (x INTEGER)');
  check(runOracle(db, 'SELECT * FROM "Tq"', { known: new Set(['"Tq"']) }).error === undefined, "known transmis à checkOracle");
  const unknown = runOracle(db, 'SELECT * FROM "Tq"').error;
  check(code(unknown) === "ORA-00942", `sans known, "Tq" refusé : ${unknown}`);

  // Texte sans instruction : aucun résultat.
  const empty = runOracle(db, "-- rien");
  check(empty.empty === true && empty.rows.length === 0, `texte vide : ${JSON.stringify(empty)}`);

  // Interruption : message des garde-fous, jamais expliqué.
  const loop = runOracle(db, "WITH n(i) AS (SELECT 1 FROM DUAL UNION ALL SELECT i + 1 FROM n) SELECT i FROM n",
    { explain: () => "expliquée" });
  check(loop.interrupted === true && loop.error !== "expliquée", `interruption : ${JSON.stringify(loop).slice(0, 120)}`);

  // Cellules transformées (heures seules de la page).
  const mapped = runOracle(db, "SELECT a FROM T WHERE a = 1", { map: (v) => v * 10 });
  check(JSON.stringify(mapped.rows) === "[[10]]", `map : ${JSON.stringify(mapped.rows)}`);
  db.close();
}

// Enveloppe ORA-01427 (CTE [ora-01427 #N] de translateOracle) : l'explication (explainError ou
// celle de l'appelant) reçoit le message de SQLite pour la requête écrite, jamais le nom interne.
{
  const db = fresh();
  const INTERNAL = /ora-01427_* #\d|\[ora-01427\]/i;
  const star = runOracle(db, "SELECT a, (SELECT * FROM T) FROM T", { explain: (m) => m });
  check(star.error === "sub-select returns 2 columns - expected 1", `sous-requête de 2 colonnes, message transmis : ${star.error}`);
  const explained = runOracle(db, "SELECT a, (SELECT * FROM T) FROM T").error;
  check(/^ORA-00913: .*renvoie 2 colonnes/.test(explained), `sous-requête de 2 colonnes, expliquée : ${explained}`);
  // Message de SQLite inattendu qui nommerait l'enveloppe : le nom n'atteint pas l'étudiant.
  const failing = Object.create(db);
  failing.iterateStatements = () => { throw new Error('too many references to "ora-01427 #1": max 65535'); };
  for (const explain of [(m) => m, null]) {
    const r = runOracle(failing, "SELECT a FROM T WHERE a = (SELECT a FROM T)", { explain });
    check(r.error && !INTERNAL.test(r.error), `message inattendu (${explain ? "appelant" : "explainError"}) : ${r.error}`);
  }
  // CTE de l'étudiant au nom de l'enveloppe : l'enveloppe en prend un autre, son nom reste cité.
  const own = runOracle(db, 'WITH "ora-01427 #1" AS (SELECT a FROM T) SELECT a FROM T WHERE a = (SELECT x FROM "ora-01427 #1")',
    { explain: (m) => m });
  check(own.error === "no such column: x", `CTE de l'étudiant : ${own.error}`);
  db.close();
}

// Requête hiérarchique : « non simulée » seulement si la traduction l'a laissée ; traduite, son
// erreur est expliquée comme les autres.
{
  const db = fresh();
  db.run("CREATE TABLE A (n INTEGER, p INTEGER); INSERT INTO A VALUES (1, NULL), (2, 1), (3, 2); CREATE VIEW V AS SELECT * FROM A");
  const NOT = /n'est pas simulée/;
  const leaf = runOracle(db, "SELECT n FROM A WHERE CONNECT_BY_ISLEAF = 1 START WITH p IS NULL CONNECT BY PRIOR n = p");
  check(JSON.stringify(leaf.rows) === "[[3]]", `CONNECT_BY_ISLEAF : ${JSON.stringify(leaf.rows ?? leaf.error)}`);
  // Sur une vue : recopiée et numérotée (Hierarchy), comme Oracle.
  const view = runOracle(db, "SELECT n FROM V START WITH p IS NULL CONNECT BY PRIOR n = p");
  check(JSON.stringify(view.rows) === "[[1],[2],[3]]", `CONNECT BY sur une vue : ${JSON.stringify(view.rows ?? view.error)}`);
  for (const sql of ["SELECT n FROM A, T START WITH p IS NULL CONNECT BY PRIOR n = p",
    "SELECT n FROM A START WITH p IS NULL CONNECT BY PRIOR n = p AND p IN (SELECT n FROM A)"]) {
    const r = runOracle(db, sql);
    check(NOT.test(r.error ?? ""), `forme non simulée : ${sql} → ${r.error ?? JSON.stringify(r.rows)}`);
  }
  // Hiérarchie traduite dans une sous-requête : l'erreur de la requête englobante ressort.
  const outer = runOracle(db, "SELECT a FROM T JOIN A ON T.a = A.n WHERE n IN (SELECT n FROM A START WITH p IS NULL " +
    "CONNECT BY PRIOR n = p) AND nope = 1");
  check(/^ORA-00904/.test(outer.error ?? ""), `colonne inconnue autour d'une hiérarchie : ${outer.error}`);
  // Boucle : ORA-01436 sans NOCYCLE (aucune ligne rendue), parcours arrêté avec NOCYCLE.
  db.run("CREATE TABLE B (n INTEGER, p INTEGER); INSERT INTO B VALUES (7, 8), (8, 7)");
  const loop = runOracle(db, "SELECT n, LEVEL FROM B START WITH n = 7 CONNECT BY PRIOR n = p");
  check(code(loop.error) === "ORA-01436", `boucle sans NOCYCLE : ${loop.error ?? JSON.stringify(loop.rows)}`);
  const nocycle = runOracle(db, "SELECT n, LEVEL FROM B START WITH n = 7 CONNECT BY NOCYCLE PRIOR n = p");
  check(JSON.stringify(nocycle.rows) === "[[7,1],[8,2]]", `boucle avec NOCYCLE : ${JSON.stringify(nocycle.rows ?? nocycle.error)}`);
  const level = runOracle(db, "SELECT LEVEL FROM A");
  check(code(level.error) === "ORA-01788", `LEVEL sans CONNECT BY : ${level.error}`);
  db.close();
}

// ── 3. LMD de la session : transaction ouverte après les contrôles stricts ──

{
  const session = new Session(SQL);
  session.run("CREATE TABLE T (a NUMBER PRIMARY KEY)");
  const [strict] = session.run("INSERT INTO T SELECT a, COUNT(*) FROM T");
  check(code(strict.error) && !session.inTransaction, `refus strict : aucune transaction (${strict.error})`);
  session.run("INSERT INTO T VALUES (1)");
  session.run("COMMIT");
  const [dup] = session.run("INSERT INTO T VALUES (1)");
  check(code(dup.error) === "ORA-00001" && session.inTransaction, `refus de SQLite : transaction ouverte (${dup.error})`);
  const [del] = session.run("DELETE T WHERE a = 1");
  check(!del.error && JSON.stringify(session.run("SELECT COUNT(*) FROM T")[0].rows) === "[[0]]", `DELETE sans FROM : ${del.error}`);
  session.close();
}

console.log(ko ? `${RED}${ko} échec(s)${NC}, ${ok} réussite(s)` : `${GREEN}✓ ${ok} vérifications${NC}`);
process.exit(ko ? 1 : 0);
