// session-run.mjs - session Oracle simulée (oracle-session.js) au service des scripts Python
// (generate-web-td.py, verify-oracle-session.py) : la simulation d'Oracle n'existe qu'en
// JavaScript (docs/adr/0001-simulation-oracle-en-javascript.md). Appelé par webtd_js.py.
//
// Lit un travail JSON sur stdin, écrit le résultat JSON sur stdout. Trois opérations :
//
//   { op: "expected", data, questions }
//     Questions LDD/LMD d'un corrigé (questions : toutes ses questions, dans l'ordre du sujet,
//     telles que td_correction.py les lit). Renvoie { sessions: { num: attendu | { error } } }
//     pour chaque question de session ; attendu : voir session-expect.mjs, plus statements
//     (instructions du corrigé, pour l'audit anti-fuite) et graded (script de chaque variante
//     rejoué pour juger l'état : les seules instructions de vue en mode « views »).
//
//   { op: "play", scenarios: [{ data, script }], dictionary: { nom: requête } }
//     Rejoue chaque scénario dans la session simulée, comme verify-oracle-session.py le joue
//     sous Oracle. Renvoie { plays: [{ problems, checks: [{ sql, label, describe, result }] }] } :
//     après chaque instruction, son résultat, puis, si elle peut modifier la base, chaque
//     table et chaque requête du dictionnaire.
//
//   { op: "signatures", days, sets: [lignes] }
//     Forme comparable de lignes (Oracle ou session) : heures seules réduites, dates du jour
//     et noms de contrainte générés masqués, cellules de canon.js, lignes triées.
//     Renvoie { signatures: [[texte, ...]] }.
//
//   node scripts/session-run.mjs < travail.json

import { createRequire } from "module";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { Session } from "../templates/web-td/js/oracle-session.js";
import { splitScript } from "../templates/web-td/js/session-script.js";
import { hourOnly } from "../templates/web-td/js/oracle-calendar.js";
import { canonCell } from "../templates/web-td/js/canon.js";
import { expected, gradedScript, isSessionQuestion, SessionQuestionError } from "./session-expect.mjs";

const require = createRequire(import.meta.url);
const vendor = resolve(dirname(fileURLToPath(import.meta.url)), "..", "templates", "web-td", "vendor", "sqljs");
const SQL = await require(resolve(vendor, "sql-wasm.js"))({ locateFile: (f) => resolve(vendor, f) });

const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const job = JSON.parse(Buffer.concat(chunks).toString("utf8"));

const US = "\x1f";
const RE_QUERY = /^(?:SELECT\b|WITH\b|\()/i;
const RE_DESC = /^DESC(?:RIBE)?\s/i;
const RE_IGNORED = /^(?:PROMPT|REM|REMARK|SET|EXIT|QUIT|SHOW|COLUMN|SPOOL)\b/i;

async function expectedAll({ data, questions }) {
  const sessions = {};
  for (const q of questions) {
    if (!isSessionQuestion(q)) continue;
    try {
      const e = await expected(SQL, questions, data, q.num);
      e.statements = e.variants.flatMap(splitScript);
      e.graded = e.variants.map((v) => gradedScript(v, e.mode));
      sessions[q.num] = e;
    } catch (err) {
      if (!(err instanceof SessionQuestionError)) throw err;
      sessions[q.num] = { error: err.message };
    }
  }
  return { sessions };
}

function play({ data, script }, dictionary) {
  const session = new Session(SQL);
  const problems = (data ? session.run(data) : []).filter((r) => r.error !== undefined)
    .map((r) => `données : ${r.error}`);
  session.execute("COMMIT");
  const checks = [];
  const ask = (sql, result, label, describe = false, state = false) =>
    checks.push({ sql, result, label, describe, state });
  const askState = (label) => {
    for (const table of session.tables) {
      // Nom créé entre guillemets ("d e", "MiXeD", "1x") : relu entre guillemets.
      const query = `SELECT * FROM ${/^[A-Z][A-Z0-9_$#]*$/.test(table.name) ? table.name : `"${table.name}"`}`;
      ask(query, session.execute(query), `${label} → table ${table.key}`, false, true);
    }
    for (const [name, query] of Object.entries(dictionary)) {
      ask(query, session.execute(query), `${label} → dictionnaire, ${name}`, false, true);
    }
  };
  askState("état initial");
  for (const statement of splitScript(script)) {
    if (RE_IGNORED.test(statement)) continue;
    const label = `« ${statement.split(/\s+/).filter(Boolean).join(" ").slice(0, 90)} »`;
    const result = session.execute(statement);
    if (RE_DESC.test(statement)) { ask(statement, result, label, true); continue; }
    ask(statement, result, label);
    if (!RE_QUERY.test(statement)) askState(label);
  }
  session.close();
  return { problems, checks };
}

function signature(rows, days) {
  const mask = (v) => {
    if (typeof v === "string") {
      if (days.includes(v.slice(0, 10))) return "SYSDATE";
      if (/^SYS_C[0-9]+$/.test(v)) return "SYS_C*";
    }
    return v;
  };
  return rows.map((row) => row.map((v) => canonCell(mask(hourOnly(v)))).join(US)).sort();
}

let out;
if (job.op === "expected") out = await expectedAll(job);
else if (job.op === "play") out = { plays: job.scenarios.map((s) => play(s, job.dictionary)) };
else if (job.op === "signatures") out = { signatures: job.sets.map((rows) => signature(rows, job.days)) };
else throw new Error(`opération inconnue : ${job.op}`);
process.stdout.write(JSON.stringify(out));
