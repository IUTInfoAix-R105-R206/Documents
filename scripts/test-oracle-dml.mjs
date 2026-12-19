// test-oracle-dml.mjs - LMD de la session simulée (oracle-dml.js, DmlRunner.dml) : forme des
// INSERT, UPDATE et DELETE lue comme Oracle, colonnes qualifiées par l'alias ou la table,
// INSERT ALL et INSERT FIRST. Chaque cas part d'une session neuve (tables TP et TC ci-dessous) ;
// attendu : début du message d'erreur (code et texte d'Oracle 23ai, relevés sous Oracle), ou
// null et le contenu des tables après l'instruction. La conformité de bout en bout est vérifiée
// sous Oracle par les sondes de oracle-session-probes.json (scénario « LMD »).
//   node scripts/test-oracle-dml.mjs
import { Session } from "../templates/web-td/js/oracle-session.js";
import { readDml } from "../templates/web-td/js/oracle-dml.js";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const initSqlJs = createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"));
const SQL = await initSqlJs({ locateFile: (f) => join(VENDOR, f) });

const SETUP = `CREATE TABLE tp (k NUMBER PRIMARY KEY, v NUMBER, w VARCHAR2(10) DEFAULT 'ND');
CREATE TABLE tc (k NUMBER, n NUMBER);
INSERT INTO tp VALUES (1, 10, 'A');
INSERT INTO tp VALUES (2, 20, 'B');
COMMIT;`;
const TP = [[1, 10, "A"], [2, 20, "B"]];
const nf = (k) => `ORA-00904: ${k}: invalid identifier`;

// [instruction, erreur attendue (début) ou null, { tp, tc } attendus si null]
const CASES = [
  // Colonnes qualifiées par l'alias ou, sans alias, par le nom de la table.
  ["UPDATE tp R SET R.v = R.v + 1 WHERE R.k = 1", null, { tp: [[1, 11, "A"], [2, 20, "B"]] }],
  ["UPDATE tp SET tp.v = tp.v + 1 WHERE tp.k = 1", null, { tp: [[1, 11, "A"], [2, 20, "B"]] }],
  ["UPDATE tp R SET (R.v, R.w) = (SELECT 5, 'Z' FROM dual) WHERE R.k = 2", null, { tp: [[1, 10, "A"], [2, 5, "Z"]] }],
  ["UPDATE tp R SET R.v = (SELECT COUNT(*) FROM tc C WHERE C.k = R.k), w = 'X'", null,
    { tp: [[1, 0, "X"], [2, 0, "X"]] }],
  ["INSERT INTO tp R (R.k, R.v) VALUES (3, 30)", null, { tp: [...TP, [3, 30, "ND"]] }],
  ["INSERT INTO tp (tp.k, tp.v) VALUES (4, 40)", null, { tp: [...TP, [4, 40, "ND"]] }],
  ["UPDATE tp R SET tp.v = 1", nf('"TP"."V"')],
  ["UPDATE tp R SET X.v = 1", nf('"X"."V"')],
  ["UPDATE tp SET tc.k = 1", nf('"TC"."K"')],
  ["UPDATE tp R SET (R.v, X.w) = (SELECT 5, 'Z' FROM dual)", nf('"X"."W"')],
  ["INSERT INTO tp R (X.k) VALUES (5)", nf('"X"."K"')],
  ["INSERT INTO tp R (tp.k) VALUES (5)", nf('"TP"."K"')],
  ["DELETE FROM tp R WHERE tp.k = 1", nf('"TP"."K"')],
  ["DELETE FROM tp R WHERE R.k = 1", null, { tp: [[2, 20, "B"]] }],
  ["UPDATE nonexist x SET y.c = 1", "ORA-00942: table or view"],
  ["INSERT INTO nonexist x (y.c) VALUES (1)", "ORA-00942: table or view"],
  // Forme de l'instruction.
  ["INSERT tc (k, n) VALUES (1, 1)", "ORA-00925: missing INTO keyword"],
  ["UPDATE tp R INNER JOIN tc C ON R.k = C.k SET R.v = 1", "ORA-00971: missing SET keyword"],
  ["UPDATE tp v = 1", "ORA-00971: missing SET keyword"],
  ["UPDATE tp R WHERE R.k = 1", "ORA-00971: missing SET keyword"],
  ["UPDATE tp AS R SET R.v = 1", "ORA-00971: missing SET keyword"],
  ["UPDATE SET v = 1", "ORA-00903: invalid table name"],
  ["UPDATE tp SET v = 1,", "ORA-03083: Missing column or expression in the SET clause of an UPDATE statement"],
  ["UPDATE tp SET v = 1, WHERE k = 1", "ORA-03083: Missing column or expression in the SET clause of an UPDATE statement"],
  ["UPDATE tp SET v == 1", "ORA-00936: missing expression"],
  ["UPDATE tp SET v = v - 50%", "ORA-00911: %: invalid character after <number>"],
  // Une colonne n'a pas de sens dans VALUES (chaîne entre guillemets doubles comprise).
  ["INSERT INTO tc (k, n) VALUES (\"A\", 1)", "ORA-00984: column not allowed here"],
  ["INSERT INTO tc (k, n) VALUES (k, 1)", "ORA-00984: column not allowed here"],
  ["INSERT INTO tc VALUES (tp.k, 1)", "ORA-00984: column not allowed here"],
  ["INSERT INTO tc VALUES ((SELECT MAX(k) FROM tp), NULL)", null, { tc: [[2, null]] }],
  ["INSERT INTO tp VALUES (6, LENGTH('abc'), TO_CHAR(DATE '2004-01-01', 'YYYY'))", null,
    { tp: [...TP, [6, 3, "2004"]] }],
  ["INSERT INTO tp VALUES (7, CASE WHEN 1 = 1 THEN -1 END, DEFAULT)", null, { tp: [...TP, [7, -1, "ND"]] }],
  ["INSERT INTO tp VALUES (3, 1, CAST(NULL AS VARCHAR2(5 CHAR)))", null, { tp: [...TP, [3, 1, null]] }],
  ["INSERT INTO tp VALUES (4, CAST(1 AS NUMBER(5,2)), CAST('a' AS VARCHAR2(5 BYTE)))", null, { tp: [...TP, [4, 1, "a"]] }],
  ["INSERT INTO tp VALUES (5, 1, 'a' COLLATE BINARY)", null, { tp: [...TP, [5, 1, "a"]] }],
  // INSERT ALL, INSERT FIRST : la requête source est lue une fois ; tout ou rien.
  ["INSERT ALL INTO tc (k, n) VALUES (1, 1) INTO tc VALUES (2, 2) SELECT * FROM dual", null, { tc: [[1, 1], [2, 2]] }],
  ["INSERT ALL INTO tc VALUES (1, 1) (SELECT * FROM dual)", null, { tc: [[1, 1]] }],
  ["INSERT ALL INTO tc (n, k) VALUES (v, k) INTO tc SELECT k, v FROM tp WHERE k = 2", null, { tc: [[2, 20], [2, 20]] }],
  ["INSERT ALL INTO tp (k, v) VALUES (k + 100, v) SELECT k, v FROM tp", null,
    { tp: [...TP, [101, 10, "ND"], [102, 20, "ND"]] }],
  ["INSERT ALL WHEN v > 15 THEN INTO tc VALUES (k, v) SELECT k, v FROM tp", null, { tc: [[2, 20]] }],
  ["INSERT FIRST WHEN v > 15 THEN INTO tc VALUES (k, v) ELSE INTO tc VALUES (k, 0) SELECT k, v FROM tp", null,
    { tc: [[1, 0], [2, 20]] }],
  ["INSERT ALL WHEN v > 5 THEN INTO tc VALUES (k, 1) WHEN v > 15 THEN INTO tc VALUES (k, 2) SELECT k, v FROM tp", null,
    { tc: [[1, 1], [2, 1], [2, 2]] }],
  ["INSERT FIRST WHEN v > 5 THEN INTO tc VALUES (k, 1) WHEN v > 15 THEN INTO tc VALUES (k, 2) SELECT k, v FROM tp", null,
    { tc: [[1, 1], [2, 1]] }],
  ["INSERT FIRST WHEN NULL = 1 THEN INTO tc VALUES (1, 1) WHEN 1 = 1 THEN INTO tc VALUES (2, 2) SELECT * FROM dual", null,
    { tc: [[2, 2]] }],
  ["INSERT ALL WHEN 1 = 0 THEN INTO tc VALUES (1, 1) ELSE INTO tc VALUES (3, 3) INTO tc VALUES (4, 4) SELECT * FROM dual",
    null, { tc: [[3, 3], [4, 4]] }],
  // DEFAULT dans INSERT ALL : pour une colonne sans valeur par défaut, Oracle 23ai décale les
  // valeurs suivantes ; non simulé.
  ["INSERT ALL INTO tp (k, w) VALUES (k + 10, DEFAULT) SELECT k FROM tp", null, { tp: [...TP, [11, null, "ND"], [12, null, "ND"]] }],
  ["INSERT ALL INTO tp (w, k) VALUES (DEFAULT, k + 10) SELECT k FROM tp WHERE k = 1", null, { tp: [...TP, [11, null, "ND"]] }],
  ["INSERT ALL INTO tp (v, k) VALUES (DEFAULT, k + 10) SELECT k FROM tp", "non simulé : DEFAULT dans INSERT ALL", { tp: TP }],
  ["UPDATE tp SET w = DEFAULT, v = DEFAULT WHERE k = 1", null, { tp: [[1, null, "ND"], TP[1]] }],
  // Acceptés par Oracle, hors programme : vue en ligne modifiée, MERGE.
  ["UPDATE (SELECT v FROM tp WHERE k = 1) SET v = 0", "non simulé : LMD sur une requête entre parenthèses", { tp: TP }],
  ["DELETE FROM (SELECT * FROM tp WHERE v > 15)", "non simulé : LMD sur une requête entre parenthèses", { tp: TP }],
  ["DELETE (SELECT * FROM tp WHERE v > 15)", "non simulé : LMD sur une requête entre parenthèses", { tp: TP }],
  ["INSERT INTO (SELECT k, v FROM tp) VALUES (3, 30)", "non simulé : LMD sur une requête entre parenthèses", { tp: TP }],
  ["MERGE INTO tp t USING (SELECT 1 k FROM dual) s ON (t.k = s.k) WHEN MATCHED THEN UPDATE SET t.v = 0", "non simulé : MERGE", { tp: TP }],
  ["INSERT ALL WHEN CASE WHEN v > 10 THEN 1 ELSE 0 END = 1 THEN INTO tc VALUES (k, v) SELECT k, v FROM tp", null,
    { tc: [[2, 20]] }],
  ["INSERT ALL INTO tc (k, n) VALUES (1, 1) INTO tc VALUES (2, 2)", "ORA-00928: SELECT keyword missing"],
  ["INSERT ALL INTO tc VALUES (1, 1) WHEN 1 = 1 THEN INTO tc VALUES (2, 2) SELECT * FROM dual",
    "ORA-00928: SELECT keyword missing"],
  ["INSERT ALL INTO tc t (k) VALUES (7) SELECT * FROM dual", "ORA-00928: SELECT keyword missing"],
  ["INSERT FIRST INTO tc VALUES (1, 1) SELECT * FROM dual", "ORA-02000: missing WHEN keyword"],
  ["INSERT ALL tc VALUES (1, 1) SELECT * FROM dual", "ORA-02000: missing WHEN or INTO keyword"],
  ["INSERT ALL INTO tc (k, zz) VALUES (1, 1) SELECT * FROM dual", nf('"ZZ"')],
  ["INSERT ALL INTO tc VALUES (zz, 1) SELECT * FROM dual", nf('"ZZ"')],
  ["INSERT ALL INTO tc VALUES (1) SELECT * FROM dual", "ORA-00947: not enough values"],
  ["INSERT ALL INTO nope VALUES (1) SELECT * FROM dual", "ORA-00942: table or view"],
  ["INSERT ALL INTO tp (k, v) VALUES (9, 1) INTO tp (k, v) VALUES (9, 2) SELECT * FROM dual",
    "ORA-00001: unique constraint", { tp: TP }],
  // Vues : WITH CHECK OPTION sur une vue qui lit t.* ou DISTINCT (modifiable si la liste a la
  // clé primaire, Oracle 23ai), ou sur une vue non modifiable (créée, LMD refusé : ORA-01732).
  ["CREATE VIEW vq AS SELECT R.* FROM tp R WHERE R.v > 5 WITH CHECK OPTION;\nINSERT INTO vq (k, v) VALUES (3, 1)",
    "ORA-01402: view WITH CHECK OPTION where-clause violation", { tp: TP }],
  ["CREATE VIEW vq AS SELECT R.* FROM tp R WHERE R.v > 5 WITH CHECK OPTION;\nINSERT INTO vq (k, v) VALUES (3, 30)", null,
    { tp: [...TP, [3, 30, "ND"]] }],
  ["CREATE VIEW vq AS SELECT tp.* FROM tp WHERE v > 15 WITH CHECK OPTION;\nUPDATE vq SET v = 1 WHERE k = 2",
    "ORA-01402: view WITH CHECK OPTION where-clause violation"],
  ["CREATE VIEW vd AS SELECT DISTINCT * FROM tp WHERE v > 5 WITH CHECK OPTION;\nINSERT INTO vd (k, v) VALUES (3, 30)", null,
    { tp: [...TP, [3, 30, "ND"]] }],
  ["CREATE VIEW vd AS SELECT DISTINCT * FROM tp WHERE v > 5 WITH CHECK OPTION;\nINSERT INTO vd (k, v) VALUES (3, 1)",
    "ORA-01402: view WITH CHECK OPTION where-clause violation"],
  ["CREATE VIEW vd AS SELECT DISTINCT k AS cle, v FROM tp WHERE v > 5 WITH CHECK OPTION;\nUPDATE vd SET v = 1 WHERE cle = 1",
    "ORA-01402: view WITH CHECK OPTION where-clause violation"],
  ["CREATE VIEW vd AS SELECT DISTINCT k AS cle, v FROM tp WHERE v > 5 WITH CHECK OPTION;\nUPDATE vd SET v = 99 WHERE cle = 1",
    null, { tp: [[1, 99, "A"], [2, 20, "B"]] }],
  ["CREATE VIEW vd AS SELECT DISTINCT k AS cle, v FROM tp WHERE v > 5 WITH CHECK OPTION;\nDELETE FROM vd WHERE cle = 2",
    null, { tp: [[1, 10, "A"]] }],
  ["CREATE VIEW vs AS SELECT k, v, w FROM tp;\nINSERT INTO vs (k, v) VALUES (4, 30)", null, { tp: [...TP, [4, 30, "ND"]] }],
  ["CREATE VIEW vs AS SELECT k, v, w FROM tp;\nINSERT INTO vs (k, w) VALUES (4, NULL)", null, { tp: [...TP, [4, null, null]] }],
  ["CREATE VIEW vn AS SELECT DISTINCT v FROM tp;\nINSERT INTO vn (v) VALUES (3)",
    "ORA-01732: data manipulation operation not legal on this view"],
  ["CREATE VIEW vn AS SELECT DISTINCT v, w FROM tp;\nUPDATE vn SET v = 3",
    "ORA-01732: data manipulation operation not legal on this view"],
  ["CREATE VIEW vx AS SELECT k FROM tp UNION SELECT k FROM tc WITH CHECK OPTION;\nDELETE FROM vx",
    "ORA-01732: data manipulation operation not legal on this view"],
  ["CREATE VIEW vj AS SELECT DISTINCT tp.k, tc.n FROM tp JOIN tc ON tp.k = tc.k WITH CHECK OPTION;\nINSERT INTO vj (k) VALUES (5)",
    "ORA-01732: data manipulation operation not legal on this view"],
  ["CREATE VIEW vg AS SELECT v, COUNT(*) n FROM tp GROUP BY v WITH CHECK OPTION;\nDELETE FROM vg",
    "ORA-01732: data manipulation operation not legal on this view"],
  ["CREATE VIEW vg AS SELECT v, COUNT(*) n FROM tp GROUP BY v WITH CHECK OPTION;\nSELECT * FROM vg", null],
  ["CREATE VIEW vt AS SELECT k AS truncate FROM tp;\nSELECT * FROM vt", null],
  ["CREATE VIEW vr AS SELECT DISTINCT R.*, C.n FROM tp R JOIN tc C ON R.k = C.k WITH CHECK OPTION;\nSELECT * FROM vr", null],
  ["CREATE VIEW vr AS SELECT C.n, R.* FROM tc C JOIN tp R ON R.k = C.k AND R.k IN (SELECT k FROM tc);\nSELECT * FROM vr", null],
  // Point-virgule oublié entre deux CREATE VIEW : le second CREATE est lu dans la requête.
  ["CREATE VIEW v1 AS SELECT k FROM tp GROUP BY k\nCREATE VIEW v2 AS SELECT k FROM tp",
    "ORA-03048: SQL reserved word 'CREATE' is not syntactically valid following '...SELECT k FROM tp GROUP BY k\n'"],
  ["CREATE VIEW v1 AS SELECT k FROM tp\nCREATE VIEW v2 AS SELECT k FROM tp",
    "ORA-03048: SQL reserved word 'CREATE' is not syntactically valid following '...VIEW v1 AS SELECT k FROM tp\n'"],
  // SQL*Plus : START lance un fichier de commandes.
  ["START TRANSACTION", 'SP2-0310: unable to open file "TRANSACTION.sql"'],
];

// readDml : lecture seule, sans base (formes refusées avant toute exécution).
const READS = [
  ["UPDATE tp R SET R.v = 1 WHERE R.k = 1", { sql: "UPDATE tp R SET v = 1 WHERE R.k = 1" }],
  ["UPDATE tp SET (tp.v, w) = (SELECT 1, 'a' FROM dual)", { sql: "UPDATE tp SET (v, w) = (SELECT 1, 'a' FROM dual)" }],
  ["INSERT INTO tp R (R.k, v) VALUES (1, 2)", { sql: "INSERT INTO tp (k, v) VALUES (1, 2)" }],
  ["DELETE tp WHERE k = 1", { sql: "DELETE tp WHERE k = 1" }],
  ["INSERT INTO tp R (R.k, R.v, w) VALUES (1, DEFAULT, 'x')", { sql: "INSERT INTO tp (k, w) VALUES (1, 'x')" }],
  ["INSERT INTO tp VALUES (DEFAULT, 2, DEFAULT)", { sql: "INSERT INTO tp (V) VALUES (2)" }],
  ["INSERT INTO tp (k) VALUES (DEFAULT)", { sql: "INSERT INTO tp DEFAULT VALUES" }],
  ["INSERT INTO tp (k) VALUES (DEFAULT, 1)", { sql: "INSERT INTO tp (k) VALUES (NULL, 1)" }],
];

const rows = (s, table) => s.run(`SELECT * FROM ${table} ORDER BY 1, 2`)[0].rows;
let ok = 0, ko = 0;
for (const [statement, want, tables] of CASES) {
  const s = new Session(SQL);
  for (const r of s.run(SETUP)) if (r.error) throw new Error(`préparation : ${r.error}`);
  const r = s.run(statement).at(-1);
  const problems = [];
  if (want === null && r.error) problems.push(`refus à tort : ${r.error}`);
  if (want !== null && !(r.error ?? "").startsWith(want)) problems.push(`${want} attendu, obtenu ${r.error ?? "accepté"}`);
  for (const [table, expected] of Object.entries(tables ?? {})) {
    const got = rows(s, table);
    if (JSON.stringify(got) !== JSON.stringify(expected)) {
      problems.push(`${table} : ${JSON.stringify(got)}, attendu ${JSON.stringify(expected)}`);
    }
  }
  if (want !== null && r.error && !/ - /.test(r.error) && !/^(SP2-|non simulé)/.test(want)) {
    // Toute erreur de la page est expliquée en français après le texte d'Oracle.
    if (!/^ORA-00(001|942|947)/.test(want)) problems.push(`sans explication : ${r.error}`);
  }
  s.close();
  if (problems.length) { ko++; console.log(`✗ ${statement}\n  ${problems.join("\n  ")}`); }
  else ok++;
}
for (const [statement, want] of READS) {
  const got = readDml(statement, (name) => (name === "TP" ? ["K", "V", "W"] : null));
  if (got.sql === want.sql && !got.error) ok++;
  else { ko++; console.log(`✗ readDml : ${statement}\n  ${JSON.stringify(got)}, attendu ${JSON.stringify(want)}`); }
}
console.log(`${ok}/${ok + ko} OK - LMD de la session (${CASES.length} cas, ${READS.length} lectures)`);
process.exit(ko ? 1 : 0);
