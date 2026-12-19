// test-oracle-session.mjs - teste la session Oracle simulée des pages
// (templates/web-td/js/oracle-session.js, sous sql.js) : après chaque instruction, résultat
// ou message d'erreur, tables et dictionnaire de données, puis état canonique et sondes en fin
// de scénario, comparés à des valeurs attendues (scripts/oracle-session-expected.json : une
// empreinte par étape). Scénarios : tous les corrigés, leurs données, les sondes de
// oracle-session-probes.json et des cas construits, refus explicites compris.
// Valeurs relevées avec l'ancien jumeau Python (oracle_session.py) ; la conformité à Oracle
// lui-même est vérifiée à part (scripts/verify-oracle-session.py). Après une modification
// voulue, réécrire les valeurs attendues et relire les étapes signalées :
//   node scripts/test-oracle-session.mjs --update
//   node scripts/test-oracle-session.mjs
import { Session } from "../templates/web-td/js/oracle-session.js";
import { DICTIONARY } from "../templates/web-td/js/session-catalog.js";
import { splitScript } from "../templates/web-td/js/session-script.js";
import { sqliteColumns } from "../templates/web-td/js/oracle-headers.js";
import { canonCell } from "../templates/web-td/js/canon.js";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// Horloge du test : elle part toujours du 19/12/2026 à 10 h, puis avance normalement. Des sondes lisent le
// mois ou l'année de SYSDATE, ou l'arrondissent (ROUND(SYSDATE) donne le lendemain après midi) : avec la
// vraie date, les valeurs attendues ne vaudraient que le matin, et plus du tout l'année suivante.
const RealDate = Date;
const SHIFT = new RealDate(2026, 11, 19, 10).getTime() - RealDate.now();
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [RealDate.now() + SHIFT]));
  }
  static now() {
    return RealDate.now() + SHIFT;
  }
};

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const initSqlJs = createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"));
const SQL = await initSqlJs({ locateFile: (f) => join(VENDOR, f) });
const read = (...path) => readFileSync(join(ROOT, ...path), "utf8");

// Ce qu'Oracle ne permet pas de comparer : refus « non simulé », formes invalides, découpage.
const CASES = [
  "CREATE TABLE T AS SELECT * FROM DUAL;",
  "CREATE SEQUENCE s;",
  "ALTER TABLE Inexistante RENAME TO X;",
  "CREATE TABLE T (a NUMBER);\nALTER TABLE T RENAME COLUMN a TO b;\nALTER TABLE T MODIFY CONSTRAINT c DISABLE;",
  "DECLARE\n  x NUMBER;\nBEGIN\n  NULL;\nEND;\n/",
  "BEGIN\n  DBMS_OUTPUT.PUT_LINE('x');\nEND;\n/",
  "BEGIN\n  SELECT 1 FROM DUAL;\nEND;\n/",
  "BEGIN\n  NULL;\nEND;\n/\nBEGIN END;\n/\nBEGIN\n  NULL\nEND;\n/",
  "CREATE TABLE T (a NUMBER PRIMARY KEY DEFERRABLE);",
  "CREATE TABLE A (x NUMBER);\nCREATE TABLE B (y NUMBER);\nCREATE VIEW V AS SELECT x, y FROM A, B WITH CHECK OPTION;",
  "CREATE TABLE T (a DATE);\nINSERT INTO T VALUES ('pas une date');\nINSERT INTO T VALUES (TO_DATE('31/02/2004', 'DD/MM/YYYY'));",
  "CREATE TABLE T (a NUMBER, b VARCHAR2(9) DEFAULT 'ND');\nINSERT INTO T (a) VALUES (TO_NUMBER('x'));\nINSERT INTO T (a) VALUES (1)",
  "PROMPT \"Q1 - l'état ; initial\"\nSET SQLBLANKLINES ON\nSELECT 'a;b' FROM DUAL;;\n/\nDESC\nEXIT",
  "SELECT 1 / 2 FROM DUAL\n/\nSELECT 4 /\n2 FROM DUAL;",
  "\r\nCREATE TABLE T (a NUMBER);\r\nINSERT INTO T VALUES (1);\r\nROLLBACK;\r\n",
  "CREATE TABLE \"DEUX MOTS\" (a NUMBER);\nCREATE TABLE ORA__x (a NUMBER);\nCREATE TABLE User_Tables (a NUMBER);",
  "DELETE FROM User_Tables;\nCOMMIT TRAVAIL;\nINSERT INTO T VALUES ('non terminée",
  "",
  // Types qu'Oracle 23ai accepte (vérifié) mais que la session ne simule pas : « non simulé ».
  "CREATE TABLE T (a TIMESTAMP WITH TIME ZONE);\nCREATE TABLE T (a TIMESTAMP(3) WITH LOCAL TIME ZONE);\nCREATE TABLE T (a INTERVAL DAY TO SECOND);\nCREATE TABLE T (a RAW(10));\nCREATE TABLE T (a LONG RAW);\nCREATE TABLE T (a LONG);\nCREATE TABLE T (a BLOB);\nCREATE TABLE T (a NCLOB);\nCREATE TABLE T (a BOOLEAN);\nCREATE TABLE T (a NUMBER GENERATED ALWAYS AS IDENTITY);\nCREATE TABLE T (a NUMBER AS (1));\nCREATE TABLE T (a NUMBER PRIMARY KEY DISABLE);\nCREATE TABLE T (a NUMBER DEFAULT ON NULL 5);\nCREATE TABLE T (a NUMBER) ORGANIZATION HEAP;\nCREATE TABLE T (a NUMBER) COMPRESS FOR OLTP;\nCREATE TABLE T (a TIMESTAMP CHECK (EXTRACT(HOUR FROM a) < 12));",
  // États de contrainte et options de table ou d'ALTER TABLE valides sous Oracle 23ai (vérifié) : « non simulé ».
  "CREATE TABLE T (a NUMBER, CONSTRAINT pk PRIMARY KEY (a) DISABLE);\nCREATE TABLE T (a NUMBER, CHECK (a > 0) RELY);\nCREATE TABLE T (a NUMBER, CONSTRAINT pk PRIMARY KEY (a) USING INDEX);\nCREATE TABLE T (a NUMBER);\nALTER TABLE T ADD CONSTRAINT c CHECK (a > 0) ENABLE VALIDATE;\nALTER TABLE T ADD CONSTRAINT u UNIQUE (a) NOVALIDATE;\nALTER TABLE T INMEMORY;\nALTER TABLE T ALLOCATE EXTENT;\nCREATE TABLE T2 (a NUMBER) PARALLEL (DEGREE 4);\nCREATE TABLE T2 (a NUMBER) INMEMORY;\nCREATE TABLE T2 (a NUMBER) MAXTRANS 255;",
  // CREATE TABLE … AS : types qu'on ne déduit pas comme Oracle (SUBSTR : 8, TO_CHAR : 40…) : « non simulé ».
  "CREATE TABLE T0 (x NUMBER, y VARCHAR2(10));\nCREATE TABLE C AS SELECT SUBSTR(y, 1, 2) AS s FROM T0;\nCREATE TABLE C AS SELECT TO_CHAR(x) AS s FROM T0;\nCREATE TABLE C AS SELECT x FROM T0 UNION SELECT 2 FROM DUAL;\nCREATE TABLE C AS SELECT +x AS p FROM T0;\nCREATE TABLE C AS SELECT x FROM T0;",
  // CREATE TABLE … AS que la session ne simule pas (types relevés sous Oracle, autres que ceux qu'elle déduit) :
  // table dérivée, USING, CAST qui tronque, alias en minuscules, vue à colonne NOT NULL, NVL de types mêlés, dictionnaire.
  "CREATE TABLE A (k NUMBER(3) NOT NULL, x VARCHAR2(5) NOT NULL);\nCREATE TABLE B (k NUMBER(9), y DATE);\nCREATE VIEW V AS SELECT k, x FROM A;\nCREATE TABLE C AS SELECT x FROM (SELECT k AS x FROM A);\nCREATE TABLE C AS SELECT * FROM (SELECT x, k FROM A) s;\nCREATE TABLE C AS SELECT k FROM A JOIN B USING (k);\nCREATE TABLE C AS SELECT CAST(x AS VARCHAR2(2)) AS c FROM A;\nCREATE TABLE C AS SELECT x AS \"Nom\" FROM A;\nCREATE TABLE C AS SELECT x FROM V;\nCREATE TABLE C AS SELECT NVL(x, 12345) AS n FROM A;\nCREATE TABLE C AS SELECT table_name FROM User_Tables;\nCREATE TABLE C AS SELECT CASE WHEN k > 0 THEN 1 END FROM A;\nCREATE TABLE C AS SELECT UPPER(k) AS u FROM A;\nCREATE TABLE C AS SELECT LOWER(y) AS l FROM B;\nCREATE TABLE C AS SELECT x, y FROM A, B RIGHT JOIN A a2 ON a2.k = B.k;",
];

const jobs = [];
for (const res of readdirSync(join(ROOT, "docs")).filter((d) => d.startsWith("r")).sort()) {
  for (const td of readdirSync(join(ROOT, "docs", res)).filter((d) => d.startsWith("td")).sort()) {
    if (!existsSync(join(ROOT, "docs", res, td, `${td}-correction.sql`))) continue;
    jobs.push({
      name: `corrigé ${res}/${td}`,
      data: read("docs", res, td, "data/oracle.sql"),
      script: read("docs", res, td, `${td}-correction.sql`),
    });
  }
}
for (const probe of JSON.parse(read("scripts/oracle-session-probes.json")).scenarios) {
  jobs.push({
    name: `sonde ${probe.name}`,
    data: probe.data ? read("docs/shared/data", probe.data, "oracle.sql") : "",
    script: probe.script.join("\n"),
  });
}
CASES.forEach((script, i) => jobs.push({ name: `cas construit ${i + 1}`, data: "", script }));

const cells = (rows) => rows.map((row) => row.map(canonCell));
// L'horloge avance pendant le test : l'heure de SYSDATE est masquée.
const CLOCK = new RegExp(`${new Date().getFullYear()}-[0-9]{2}-[0-9]{2} [0-9:]{8}`, "g");
// L'ordre des clés d'un objet ne compte pas.
const stable = (value) => JSON.stringify(value, (key, v) =>
  (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
const digest = (step) => createHash("sha256").update(stable(step).replace(CLOCK, "SYSDATE")).digest("hex").slice(0, 16);

// Vues du dictionnaire relevées à chaque étape : sans les index ni les commentaires, qui ne
// changeraient que les empreintes (User_Objects montre déjà chaque index ; leur contenu est fixé
// par test-session-index.mjs et test-session-commentaires.mjs, et comparé à Oracle par verify-oracle-session).
const SNAPSHOT = DICTIONARY.filter(([name]) =>
  !["User_Indexes", "User_Ind_Columns", "User_Tab_Comments", "User_Col_Comments"].includes(name));

// Étapes d'un scénario : [instruction, erreur, lignes, colonnes, tables (, dictionnaire)],
// puis [« canonique », état canonique, issues des sondes].
function steps(job) {
  const session = new Session(SQL);
  const out = [];
  for (const statement of [...splitScript(job.data), "COMMIT", ...splitScript(job.script)]) {
    const r = session.execute(statement);
    const step = [statement, r.error ?? null, r.rows ? cells(r.rows) : null, r.cols ?? null,
      Object.fromEntries(Object.entries(session.state()).map(([t, rows]) => [t, cells(rows)]))];
    if (!["INSERT", "SELECT"].includes(statement.trimStart().slice(0, 6).toUpperCase())) {
      step.push(SNAPSHOT.map(([name]) => cells(session.execute(`SELECT * FROM ${name}`).rows)));
    }
    out.push(step);
  }
  const probes = session.tables.flatMap((t) => ["NULL", "'ZZZ'", "-1"].map((v) => `UPDATE ${t.name} SET ${t.cols[0].key} = ${v}`));
  out.push(["canonique", session.canonicalState(), session.probe(probes)]);
  session.close();
  return out;
}

const EXPECTED = join(ROOT, "scripts/oracle-session-expected.json");
const actual = Object.fromEntries(jobs.map((job) => [job.name, steps(job)]));
if (process.argv.includes("--update")) {
  const hashes = Object.fromEntries(Object.entries(actual).map(([name, list]) => [name, list.map(digest)]));
  writeFileSync(EXPECTED, JSON.stringify(hashes, null, 1) + "\n");
  console.log(`Valeurs attendues réécrites : ${EXPECTED}`);
  process.exit(0);
}
const expected = JSON.parse(readFileSync(EXPECTED, "utf8"));

let pass = 0;
let fail = 0;
for (const job of jobs) {
  const want = expected[job.name];
  if (!want) { fail++; console.log(`  ✗ ${job.name} : scénario sans valeurs attendues (--update)`); continue; }
  const list = actual[job.name];
  const at = list.findIndex((step, i) => digest(step) !== want[i]);
  if (at < 0 && list.length === want.length) { pass += list.length; continue; }
  fail++;
  pass += Math.max(at, 0);
  if (at < 0) { console.log(`  ✗ ${job.name} : ${list.length} étapes, ${want.length} attendues`); continue; }
  // (champs : 0 instruction, 1 erreur, 2 lignes, 3 colonnes, 4 tables, 5 dictionnaire)
  const step = list[at];
  console.log(`  ✗ ${job.name}, étape ${at + 1} « ${String(step[0]).replace(/\s+/g, " ").slice(0, 80)} » différente`);
  console.log(`      obtenue : ${stable(step.slice(1)).slice(0, 400)}`);
}

// En-têtes des colonnes : ceux d'Oracle (relevés sous Oracle 23ai avec
// DBMS_SQL.DESCRIBE_COLUMNS2), tirés de la requête écrite et non du SQL traduit.
const HEADERS = [
  ["SELECT * FROM T", ["A", "NUMPIL", "NOM", "D"]],
  ["SELECT nvl(a, 0), a + 1, a+1 , numpil, t.numPil, nom x, nom AS \"Mixed y\", a\"q\", Nvl(a,0)Nb FROM t",
    ["NVL(A,0)", "A+1", "A+1", "NUMPIL", "NUMPIL", "X", "Mixed y", "q", "NB"]],
  ["SELECT t.*, a FROM t", ["A", "NUMPIL", "NOM", "D", "A"]],
  ["SELECT 'Abc  d', upper( nom ) || ' -- x' , count(*), count( DISTINCT a ) FROM t GROUP BY nom",
    ["'ABCD'", "UPPER(NOM)||'--X'", "COUNT(*)", "COUNT(DISTINCTA)"]],
  ["SELECT (select max(a) from t) , CASE WHEN a > 0 THEN 'oui' ELSE 'non' END, -a, a/*c d*/+1, 1e3, 1.50, .5, 007 FROM t",
    ["(SELECTMAX(A)FROMT)", "CASEWHENA>0THEN'OUI'ELSE'NON'END", "-A", "A/*CD*/+1", "1E3", "1.50", ".5", "007"]],
  ["SELECT d + 1, TO_CHAR(d, 'dd/mm/yyyy'), DATE '2020-01-01', sysdate - d, ROUND(a, 2), a||'x', 'L''x', nom||'é' FROM t",
    ["D+1", "TO_CHAR(D,'DD/MM/YYYY')", "DATE'2020-01-01'", "SYSDATE-D", "ROUND(A,2)", "A||'X'", "'L''X'", "NOM||'É'"]],
  ["SELECT \"T\".a, t . a, t.a + 1 FROM t", ["A", "A", "T.A+1"]],
  ["SELECT a+1 FROM t UNION ALL SELECT 2 FROM t ORDER BY 1", ["A+1"]],
  ["WITH c AS (SELECT a FROM t) SELECT a * 2 FROM c", ["A*2"]],
  ["SELECT DISTINCT a \"x\" FROM t", ["x"]],
  ["SELECT LEVEL, nom FROM t START WITH a = 1 CONNECT BY PRIOR a = numPil", ["LEVEL", "NOM"]],
  ["SELECT * FROM User_Tables", ["TABLE_NAME", "TABLESPACE_NAME"]],
  // * développés d'après le FROM (tables, vues en ligne, CTE) ; NATURAL / USING : noms de SQLite.
  ["SELECT t.*, a+1, t.* FROM t", ["A", "NUMPIL", "NOM", "D", "A+1", "A", "NUMPIL", "NOM", "D"]],
  ["SELECT x.* FROM (SELECT a AS \"MiXeD\", a+1 FROM t) x", ["MiXeD", "A+1"]],
  ["SELECT * FROM t x JOIN (SELECT a b, nvl(a,0) FROM t) y ON x.a = y.b", ["A", "NUMPIL", "NOM", "D", "B", "NVL(A,0)"]],
  ["SELECT * FROM t NATURAL JOIN (SELECT a, 1 z FROM t)", ["A", "NUMPIL", "NOM", "D", "Z"]],
  ["SELECT * FROM t JOIN t u USING (a)", ["A", "NUMPIL", "NOM", "D", "NUMPIL", "NOM", "D"]],
  ["WITH c (x, y) AS (SELECT a, a FROM t), d AS (SELECT x + 1, c.* FROM c) SELECT d.*, c.* FROM d, c", ["X+1", "X", "Y", "X", "Y"]],
  // Fin d'un opérande, pas un alias.
  ["SELECT a IS NULL, a BETWEEN 1 AND numpil, nom COLLATE BINARY, a IS NOT NULL FROM t",
    ["AISNULL", "ABETWEEN1ANDNUMPIL", "NOMCOLLATEBINARY", "AISNOTNULL"]],
  ["SELECT NVL(a, 0) FROM t;;", ["NVL(A,0)"]],
  // Vues : liste de colonnes, sinon en-têtes de leur requête ; un nom entre guillemets garde
  // sa casse, comme sous Oracle.
  ["SELECT v.*, w.* FROM V2 v, VQ w", ["X", "Y", "MiXeD", "N"]],
];
{
  const session = new Session(SQL);
  session.run("CREATE TABLE T (a NUMBER, numPil NUMBER, nom VARCHAR2(20), d DATE);\nINSERT INTO T VALUES (1, 2, 'x', SYSDATE);\n" +
    "CREATE VIEW V2 (x, y) AS SELECT a, numPil FROM t;\nCREATE VIEW VQ AS SELECT a AS \"MiXeD\", a + 1 n FROM t;");
  for (const [sql, want] of HEADERS) {
    const r = session.execute(sql);
    if (JSON.stringify(r.cols) === JSON.stringify(want)) pass++;
    else { fail++; console.log(`  ✗ en-têtes de « ${sql} »\n      obtenus  ${JSON.stringify(r.cols ?? r.error)}\n      attendus ${JSON.stringify(want)}`); }
  }
  session.close();
}
// Colonnes d'une table d'un schéma chargé (pages) : seule une DÉCLARATION entre guillemets
// garde sa casse, pas un nom homonyme cité dans une contrainte ou un REFERENCES.
{
  const db = new SQL.Database();
  db.run('CREATE TABLE P ("MiXeD" INTEGER PRIMARY KEY); CREATE TABLE TCON (a INTEGER, mixed INTEGER REFERENCES P ("MiXeD"), ' +
    '"b" INTEGER, CONSTRAINT "a" CHECK (a > 0))');
  const got = sqliteColumns(db)("TCON");
  const want = ["A", "MIXED", "b"];
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else { fail++; console.log(`  ✗ colonnes de TCON : ${JSON.stringify(got)}, attendues ${JSON.stringify(want)}`); }
  db.close();
}

// Panneau des bacs à sable (objects) : il signale une vue invalide (ORA-04063) sans la lire
// pour l'étudiant, donc sans faire passer ses colonnes en UNDEFINED dans le dictionnaire.
{
  const session = new Session(SQL);
  session.run("CREATE TABLE T (a NUMBER, b NUMBER);\nCREATE VIEW V AS SELECT a, b FROM T;\nALTER TABLE T DROP COLUMN b;");
  const types = () => JSON.stringify(session.execute("SELECT data_type FROM User_Tab_Columns WHERE table_name = 'V'").rows);
  const before = types();
  const error = session.objects().find((o) => o.name === "V")?.error ?? "";
  if (error.startsWith('ORA-04063: view "V" has errors') && types() === before && before.includes("NUMBER")) pass++;
  else { fail++; console.log(`  ✗ objects() et vue invalide : ${error} ; types ${before} puis ${types()}`); }
  session.close();
}

console.log(`${pass}/${pass + fail} OK - session Oracle simulée : ${jobs.length} scénarios`);
process.exit(fail === 0 ? 0 : 1);
