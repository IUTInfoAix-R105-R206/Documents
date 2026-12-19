// test-session-update-sous-requete.mjs - UPDATE dont un SET reçoit une sous-requête qui rend plusieurs
// lignes pour une ligne modifiée, comme Oracle 23ai : quand l'optimiseur réécrit la sous-requête en
// jointure (un seul bloc SELECT, WHERE en conjonction avec une égalité corrélée, liste sans colonne de la
// table modifiée ni fonction qui change NULL en valeur), ORA-30926 ; sinon ORA-01427. Un n-uplet
// « SET (a, b) = (SELECT …) » est refusé de même (SQLite garderait sa première ligne). Codes relevés
// sous Oracle 23ai (sonde « UPDATE dont la sous-requête du SET rend plusieurs lignes » de
// oracle-session-probes.json, comparée à Oracle par verify-oracle-session).
// Écart connu : quand la première valeur écrite dans une ligne est sa valeur actuelle, Oracle ne lève
// rien (selon le plan d'exécution) ; la page lève ORA-30926.
//   node scripts/test-session-update-sous-requete.mjs
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const { Session } = await import(join(ROOT, "templates/web-td/js/oracle-session.js"));
const { runOracle } = await import(join(ROOT, "templates/web-td/js/oracle-run.js"));
const { setupOracle } = await import(join(ROOT, "templates/web-td/js/oracle-install.js"));

let pass = 0, fail = 0;
const check = (label, ok, got) => {
  if (ok) pass++;
  else { fail++; console.log(`  ✗ ${label}\n      obtenu : ${JSON.stringify(got)}`); }
};

const SETUP = [
  "CREATE TABLE ka (id NUMBER PRIMARY KEY, dept NUMBER, sal NUMBER, s VARCHAR2(20))",
  "CREATE TABLE kb (dept NUMBER, sal NUMBER, s VARCHAR2(20))",
  "CREATE TABLE kc (dept NUMBER, x NUMBER)",
  "INSERT INTO ka VALUES (1, 10, 100, 'a')",
  "INSERT INTO ka VALUES (2, 10, 200, 'b')",
  "INSERT INTO ka VALUES (3, 20, 300, 'c')",
  "INSERT INTO kb VALUES (10, 1, 'x')",
  "INSERT INTO kb VALUES (10, 2, NULL)",
  "INSERT INTO kb VALUES (20, 3, 'z')",
  "INSERT INTO kc VALUES (10, 7)",
  "INSERT INTO kc VALUES (20, 8)",
  "CREATE VIEW kv AS SELECT id, dept, sal FROM ka",
  "CREATE VIEW kbv AS SELECT dept, sal FROM kb",
];

// [instruction, code attendu : "30926", "01427" ou null (acceptée)], relevés sous Oracle 23ai.
const CASES = [
  ["UPDATE ka SET sal = (SELECT sal FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET sal = (SELECT sal FROM ka t WHERE t.dept = ka.dept)", "30926"],
  ["UPDATE ka SET sal = (SELECT sal FROM kb)", "01427"],
  ["UPDATE ka SET sal = (SELECT sal FROM ka)", "01427"],
  ["UPDATE ka SET sal = (SELECT sal FROM kv WHERE kv.dept = ka.dept)", "30926"],
  ["UPDATE ka SET sal = 0 WHERE sal = (SELECT sal FROM ka t WHERE t.dept = ka.dept)", "01427"],
  ["UPDATE ka SET (sal, dept) = (SELECT sal, dept FROM ka t WHERE t.dept = ka.dept)", "30926"],
  ["UPDATE ka SET (sal, dept) = (SELECT sal, dept FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET (sal, dept) = (SELECT sal, dept FROM kb)", "01427"],
  ["UPDATE ka SET (sal, dept) = (SELECT sal, dept FROM kb WHERE kb.dept = ka.dept + 1000)", null],
  ["UPDATE ka SET sal = 1 + (SELECT sal FROM ka t WHERE t.dept = ka.dept)", "01427"],
  ["UPDATE kv SET sal = (SELECT sal FROM ka t WHERE t.dept = kv.dept)", "30926"],
  ["UPDATE kv SET (sal, dept) = (SELECT sal, dept FROM kb WHERE kb.dept = kv.dept)", "30926"],
  ["UPDATE ka SET sal = CASE WHEN id > 0 THEN (SELECT sal FROM ka t WHERE t.dept = ka.dept) END", "01427"],
  ["UPDATE ka SET sal = (SELECT sal FROM ka t WHERE t.id = ka.id)", null],
  ["UPDATE ka SET sal = (SELECT sal FROM kb WHERE kb.dept = ka.dept), dept = (SELECT dept FROM kb)", "01427"],
  ["UPDATE ka SET dept = (SELECT dept FROM kb), sal = (SELECT sal FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET sal = (SELECT sal FROM kb WHERE kb.dept IN (SELECT d.dept FROM ka d WHERE d.id = ka.id))", "01427"],
  ["UPDATE ka SET sal = (SELECT sal FROM kb WHERE kb.dept = ka.dept UNION SELECT 9 FROM dual)", "01427"],
  ["UPDATE ka SET sal = (SELECT sal FROM kb WHERE kb.dept = ka.dept) WHERE dept = (SELECT dept FROM kb)", "01427"],
  ["UPDATE ka k SET sal = (SELECT sal FROM kb WHERE kb.dept = k.dept)", "30926"],
  ["UPDATE ka SET sal = (SELECT DISTINCT dept FROM kb WHERE kb.dept = ka.dept)", null],
  ["UPDATE ka SET sal = ((SELECT sal FROM kb WHERE kb.dept = ka.dept))", "30926"],
  ["UPDATE ka SET sal = (SELECT CASE WHEN kb.sal = 1 THEN NULL ELSE kb.sal END FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET sal = (SELECT kb.sal + 1 FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET sal = (SELECT NVL(kb.sal, 0) FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET sal = (SELECT 5 FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET sal = (SELECT kb.sal FROM kb JOIN kc ON kc.dept = kb.dept WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET sal = (SELECT kb.sal FROM kb, kc WHERE kc.dept = kb.dept AND kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET sal = (SELECT SUM(kb.sal) FROM kb WHERE kb.dept >= ka.dept GROUP BY kb.dept)", "01427"],
  ["UPDATE ka SET sal = (SELECT kb.sal FROM kb WHERE kb.dept >= ka.dept)", "01427"],
  ["UPDATE ka SET sal = (SELECT kb.sal FROM kb WHERE kb.dept = ka.dept AND kb.sal > 0)", "30926"],
  ["UPDATE ka SET sal = (SELECT s.sal FROM kb s WHERE s.dept = ka.dept + 0)", "30926"],
  ["UPDATE ka SET sal = (SELECT DISTINCT kb.sal FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET sal = (SELECT kb.sal FROM kb WHERE kb.dept = ka.dept FETCH FIRST 2 ROWS ONLY)", "01427"],
  ["UPDATE ka SET sal = (SELECT kb.sal FROM kb WHERE kb.dept = ka.dept OR kb.sal = 99)", "01427"],
  ["UPDATE ka SET sal = (SELECT kb.sal + ka.id FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET (sal, dept) = (SELECT kb.sal + 1, kb.dept FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET sal = (SELECT sal FROM kbv WHERE kbv.dept = ka.dept)", "30926"],
  ["UPDATE ka SET sal = (WITH w AS (SELECT dept, sal FROM kb) SELECT sal FROM w WHERE w.dept = ka.dept)", "30926"],
  ["UPDATE ka SET s = (SELECT kb.s || 'x' FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET s = (SELECT UPPER(kb.s) FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET s = (SELECT COALESCE(kb.s, 'z') FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET s = (SELECT DECODE(kb.s, 'x', 'y', 'w') FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET s = (SELECT NULLIF(kb.s, 'x') FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET s = (SELECT 'abc' FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET s = (SELECT NULL FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET s = (SELECT SUBSTR(kb.s, 1, 1) FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET s = (SELECT CONCAT(kb.s, 'x') FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET s = (SELECT NVL2(kb.s, 'a', 'b') FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET s = (SELECT (SELECT 'q' FROM dual) FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET s = (SELECT REPLACE(kb.s, 'x', 'y') FROM kb WHERE kb.dept = ka.dept)", "01427"],
  ["UPDATE ka SET s = (SELECT LENGTH(kb.s) FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET s = (SELECT TO_CHAR(kb.sal) FROM kb WHERE kb.dept = ka.dept)", "30926"],
  ["UPDATE ka SET s = (SELECT GREATEST(kb.s, 'a') FROM kb WHERE kb.dept = ka.dept)", "30926"],
  // Alias de la sous-requête qui reprend le nom de la table modifiée : non corrélée.
  ["UPDATE ka SET sal = (SELECT ka.sal FROM kb ka WHERE ka.dept = 10)", "01427"],
  ["UPDATE ka SET (sal, dept) = (SELECT ka.sal, ka.dept FROM kb ka WHERE ka.dept = 10)", "01427"],
  // Colonne non qualifiée : de la table modifiée quand aucune relation de la sous-requête ne l'a.
  ["UPDATE ka SET sal = (SELECT kc.x FROM kc WHERE kc.dept = 10 AND kc.x = id + 6)", null],
  ["UPDATE ka SET sal = (SELECT kb.sal FROM kb WHERE kb.dept = id * 10)", "30926"],
];

const code = (r) => (r.error ? (/^ORA-(\d{5})/.exec(r.error)?.[1] ?? r.error) : null);

// Session : chaque cas sur la base de départ (ROLLBACK après).
const session = new Session(SQL);
for (const s of SETUP) {
  const r = session.execute(s);
  if (r.error) throw new Error(`${s} : ${r.error}`);
}
session.execute("COMMIT");
const before = JSON.stringify(session.execute("SELECT * FROM ka ORDER BY id").rows);
for (const [sql, want] of CASES) {
  const r = session.execute(sql);
  check(`session : ${sql} → ${want ?? "acceptée"}`, code(r) === want, r.error ?? r);
  if (want) {
    check(`session : ${sql} ne modifie rien`, JSON.stringify(session.execute("SELECT * FROM ka ORDER BY id").rows) === before,
      session.execute("SELECT * FROM ka ORDER BY id").rows);
  }
  session.execute("ROLLBACK");
}

// Page : runOracle sur une base neuve pour chaque instruction (pas de LDD : tables créées directement).
const SQLITE = [
  "CREATE TABLE ka (id NUMBER PRIMARY KEY, dept NUMBER, sal NUMBER, s VARCHAR2(20))",
  "CREATE TABLE kb (dept NUMBER, sal NUMBER, s VARCHAR2(20))",
  "CREATE TABLE kc (dept NUMBER, x NUMBER)",
  "INSERT INTO ka VALUES (1, 10, 100, 'a'), (2, 10, 200, 'b'), (3, 20, 300, 'c')",
  "INSERT INTO kb VALUES (10, 1, 'x'), (10, 2, NULL), (20, 3, 'z')",
  "INSERT INTO kc VALUES (10, 7), (20, 8)",
  "CREATE VIEW kv AS SELECT id, dept, sal FROM ka",
  "CREATE VIEW kbv AS SELECT dept, sal FROM kb",
];
for (const [sql, want] of CASES) {
  // Vue modifiable, alias de la cible (la page sans LDD ne les lit pas, comme main) : session seulement.
  if (/^UPDATE (kv |ka k )/.test(sql)) continue;
  const db = new SQL.Database();
  setupOracle(db);
  for (const s of SQLITE) db.run(s);
  const r = runOracle(db, sql);
  check(`page : ${sql} → ${want ?? "acceptée"}`, code(r) === want, r.error ?? r);
  db.close();
}

// Erreurs d'analyse de l'UPDATE : avant ORA-30926 et ORA-01427 (l'UPDATE est analysé d'abord) ;
// commentaire final : même lecture. [instruction, code attendu]
const PARSED = [
  ["UPDATE ka SET sal = (SELECT sal FROM kb WHERE kb.dept = ka.dept) WHERE", "00936"],
  ["UPDATE ka SET nope = (SELECT sal FROM kb)", "00904"],
  ["UPDATE ka SET (sal, nope) = (SELECT sal, dept FROM kb WHERE kb.dept = ka.dept)", "00904"],
  ["UPDATE ka SET sal = (SELECT sal FROM kb WHERE kb.dept = ka.dept) WHERE id > 0 -- c", "30926"],
  ["UPDATE ka SET (sal, dept) = (SELECT sal, dept FROM kb) WHERE id > 0 -- c", "01427"],
  ["UPDATE ka SET (sal, dept) = (SELECT sal, dept FROM kb WHERE kb.dept = ka.dept -- c\n) WHERE id > 0", "30926"],
];
for (const [sql, want] of PARSED) {
  let r;
  try { r = session.execute(sql); } catch (e) { r = { error: `exception ${e.message}` }; }
  check(`session : ${sql} → ${want}`, code(r) === want, r.error ?? r);
  session.execute("ROLLBACK");
  const db = new SQL.Database();
  setupOracle(db);
  for (const x of SQLITE) db.run(x);
  try { r = runOracle(db, sql); } catch (e) { r = { error: `exception ${e.message}` }; }
  check(`page : ${sql} → ${want}`, code(r) === want, r.error ?? r);
  db.close();
}
// RETURNING mal formé : son erreur, pas celle de la sous-requête.
for (const sql of ["UPDATE ka SET sal = (SELECT sal FROM kb WHERE kb.dept = ka.dept) RETURNING",
  "UPDATE ka SET (sal, dept) = (SELECT sal, dept FROM kb WHERE kb.dept = ka.dept) WHERE id > 0 RETURNING sal INTO :x"]) {
  const db = new SQL.Database();
  setupOracle(db);
  for (const x of SQLITE) db.run(x);
  const r = runOracle(db, sql);
  check(`page : ${sql} → ni 30926 ni 01427`, r.error && !["30926", "01427"].includes(code(r)), r.error ?? r);
  db.close();
}
// Un n-uplet refusé ne laisse rien dans la table (page, sans transaction).
{
  const db = new SQL.Database();
  setupOracle(db);
  for (const x of SQLITE) db.run(x);
  const r = runOracle(db, "UPDATE ka SET (sal, dept) = (SELECT sal, dept FROM kb WHERE kb.dept = ka.dept)");
  check("page : n-uplet refusé → 30926", code(r) === "30926", r.error ?? r);
  const left = JSON.stringify(db.exec("SELECT id, dept, sal FROM ka ORDER BY id")[0].values);
  check("page : n-uplet refusé ne modifie rien", left === "[[1,10,100],[2,10,200],[3,20,300]]", left);
  db.close();
}

// Point-virgule final (page) : même lecture.
{
  const db = new SQL.Database();
  setupOracle(db);
  for (const s of SQLITE) db.run(s);
  const r = runOracle(db, "UPDATE ka SET sal = (SELECT sal FROM kb WHERE kb.dept = ka.dept) WHERE id > 0;");
  check("page : point-virgule final → 30926", code(r) === "30926", r.error ?? r);
  db.close();
}

console.log(`${pass} réussis, ${fail} échoués`);
if (fail) process.exit(1);
