// test-oracle-session.mjs - prouve que la session Oracle JS
// (templates/web-td/js/oracle-session.js, sous sql.js) se comporte exactement comme son
// jumeau Python (scripts/oracle_session.py, sous le SQLite de Python) :
//   1. même découpage des scripts ;
//   2. après chaque instruction, même résultat ou même message d'erreur, mêmes tables,
//      même dictionnaire de données ;
// sur tous les corrigés, leurs données, les sondes de oracle-session-probes.json et des
// cas construits, refus explicites compris.
// La conformité à Oracle lui-même est vérifiée à part (scripts/verify-oracle-session.py).
//   node scripts/test-oracle-session.mjs
import { Session, splitScript, DICTIONARY } from "../templates/web-td/js/oracle-session.js";
import { canonCell } from "../templates/web-td/js/canon.js";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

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

const PYTHON = `
import json, sys
from oracle_session import Session, split_script, DICTIONARY
from webtd_canon import canon_cell
cells = lambda rows: [[canon_cell(v) for v in row] for row in rows]
out = []
for job in json.load(sys.stdin):
    session, steps = Session(), []
    for statement in split_script(job["data"]) + ["COMMIT"] + split_script(job["script"]):
        r = session.execute(statement)
        step = [statement, r.get("error"), cells(r["rows"]) if "rows" in r else None, r.get("cols"),
                {t: cells(rows) for t, rows in session.state().items()}]
        if statement.lstrip()[:6].upper() not in ("INSERT", "SELECT"):
            step.append([cells(session.execute(f"SELECT * FROM {name}")["rows"]) for name, _ in DICTIONARY])
        steps.append(step)
    # État canonique (notation des pages web) et sondes, en fin de scénario.
    probes = ["UPDATE " + t["name"] + " SET " + t["cols"][0]["key"] + " = " + v for t in session.tables for v in ("NULL", "'ZZZ'", "-1")]
    steps.append(["canonique", session.canonical_state(), session.probe(probes)])
    session.close()
    out.append(steps)
json.dump(out, sys.stdout)
`;
const python = JSON.parse(execFileSync("python3", ["-c", PYTHON], {
  cwd: join(ROOT, "scripts"), input: JSON.stringify(jobs), encoding: "utf8", maxBuffer: 1 << 30,
}));

const cells = (rows) => rows.map((row) => row.map(canonCell));
// Les deux moitiés ne s'exécutent pas à la même seconde : l'heure de SYSDATE est masquée.
const CLOCK = new RegExp(`${new Date().getFullYear()}-[0-9]{2}-[0-9]{2} [0-9:]{8}`, "g");
// L'ordre des clés d'un objet ne compte pas.
const stable = (value) => JSON.stringify(value, (key, v) =>
  (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));

let pass = 0;
let fail = 0;
jobs.forEach((job, j) => {
  const statements = [...splitScript(job.data), "COMMIT", ...splitScript(job.script)];
  const expected = python[j];
  if (stable(statements) !== stable(expected.slice(0, -1).map((step) => step[0]))) {
    fail++;
    console.log(`  ✗ ${job.name} : découpage différent`);
    return;
  }
  const session = new Session(SQL);
  for (const [i, statement] of statements.entries()) {
    const r = session.execute(statement);
    const step = [statement, r.error ?? null, r.rows ? cells(r.rows) : null, r.cols ?? null,
      Object.fromEntries(Object.entries(session.state()).map(([t, rows]) => [t, cells(rows)]))];
    if (!["INSERT", "SELECT"].includes(statement.trimStart().slice(0, 6).toUpperCase())) {
      step.push(DICTIONARY.map(([name]) => cells(session.execute(`SELECT * FROM ${name}`).rows)));
    }
    if (stable(step).replace(CLOCK, "SYSDATE") === stable(expected[i]).replace(CLOCK, "SYSDATE")) {
      pass++;
    } else {
      fail++;
      const part = step.findIndex((v, k) => stable(v) !== stable(expected[i][k]));
      // (champs : 0 instruction, 1 erreur, 2 lignes, 3 colonnes, 4 tables, 5 dictionnaire)
      console.log(`  ✗ ${job.name}, « ${statement.replace(/\s+/g, " ").slice(0, 80)} » (champ ${part})`);
      console.log(`      JS     : ${stable(step[part]).slice(0, 300)}`);
      console.log(`      Python : ${stable(expected[i][part]).slice(0, 300)}`);
      break;                                    // la suite du scénario en découle
    }
  }
  const probes = session.tables.flatMap((t) => ["NULL", "'ZZZ'", "-1"].map((v) => `UPDATE ${t.name} SET ${t.cols[0].key} = ${v}`));
  const last = ["canonique", session.canonicalState(), session.probe(probes)];
  if (stable(last) === stable(expected[expected.length - 1])) pass++;
  else { fail++; console.log(`  ✗ ${job.name} : état canonique ou sondes différents`); }
  session.close();
});

console.log(`${pass}/${pass + fail} OK - session Oracle (JS == Python) : ${jobs.length} scénarios`);
process.exit(fail === 0 ? 0 : 1);
