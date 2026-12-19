// session-expect.mjs - questions LDD/LMD des pages web : point de départ, états attendus,
// sondes. Utilisé par le générateur et par verify-oracle-session.py, via session-run.mjs ;
// jamais publié (la page ne reçoit que des empreintes et les sondes, pas le corrigé).
//
// Une question dont le corrigé ne contient aucune requête d'interrogation (ALTER, CREATE,
// UPDATE, bloc BEGIN … END…) est notée sur l'ÉTAT de la base qu'elle produit, jamais sur
// le texte de la réponse :
//   - point de départ : les données d'origine (data/oracle.sql), puis les réponses aux
//     questions de sa balise `-- @requires Q11, Q19` (et à leurs propres prérequis), chacune
//     suivie de COMMIT. Dans le navigateur, ce sont les réponses de l'étudiant, et la
//     question reste bloquée tant qu'elles ne sont pas réussies ;
//   - état attendu : canonicalState() de la session (oracle-session.js) après la réponse,
//     une empreinte par table ou vue ;
//   - sondes : modifications essayées puis annulées (probe()), qui jugent les contraintes
//     CHECK ajoutées par la question quel que soit leur nom ou leur écriture.
// Trois modes :
//   - « state » : toutes les tables et vues sont comparées (TD1 : ALTER, UPDATE…) ;
//   - « views » : la question crée des vues (TD6 Q1-Q8). Seules les vues sont jugées, sur
//     une session où ne sont rejouées que les instructions CREATE / DROP VIEW de la réponse :
//     les insertions de démonstration, libres, ne comptent pas ;
//   - « result » : interrogation du dictionnaire (TD6 Q12-Q19), exécutable dans la seule
//     session : aucun état comparé.
// Une question annotée `c:` est en plus notée sur le résultat de sa dernière requête
// d'interrogation, comme une question ordinaire (empreintes de canon.js).
//
// Une question vient de td_correction.py : { num, variants: [{ sql, label }], requires,
// cols, rows, raw_expected }. La notation des réponses est dans session-grade.js.

import { SqlReader } from "../templates/web-td/js/query-reading.js";
import { Session } from "../templates/web-td/js/oracle-session.js";
import { Parser } from "../templates/web-td/js/session-parser.js";
import { splitScript } from "../templates/web-td/js/session-script.js";
import { family, conditionColumns } from "../templates/web-td/js/session-names.js";
import { hashResult, sha256Hex } from "../templates/web-td/js/canon.js";
import { viewStatements, lastResult } from "../templates/web-td/js/session-grade.js";
import { canonProblem } from "./canon-strict.mjs";

// Variante (alternative) : sans libellé, « V1 », « Version … ». Tout autre bloc PROMPT d'une
// question (« Insertion invalide ») complète chacune de ses variantes.
const RE_ALTERNATIVE = /^(?:V[0-9]+|Version\b)/i;
const RE_QUERY = /^\s*\(*\s*(?:SELECT|WITH)\b/i;
const RE_TABLE_COUNT = /`(\w+)`\s*:\s*([0-9]+)\s+tuples?/g;
const RE_DICTIONARY = /\bUSER_(?:TABLES|TAB_COLUMNS|CONSTRAINTS|CONS_COLUMNS|OBJECTS|VIEWS)\b/i;
const RE_VIEW_DDL = /^\s*(?:CREATE\s+(?:OR\s+REPLACE\s+)?VIEW|DROP\s+VIEW)\b/i;
const RE_ORDER_BY = /\border\s+by\b/i;
const MAX_PROBE_VALUES = 30;
const US = "\x1f";

export class SessionQuestionError extends Error {}
const fail = (message) => { throw new SessionQuestionError(message); };

const sqlsOf = (question) => (question.variants || []).map((v) => v.sql || "");

// Question qui demande la session : LDD/LMD (aucune variante ne commence par une
// interrogation), ou interrogation du dictionnaire de données.
export function isSessionQuestion(question) {
  const sqls = sqlsOf(question);
  if (!sqls.some((s) => s.trim())) return false;
  return !sqls.some((s) => RE_QUERY.test(s)) || sqls.some((s) => RE_DICTIONARY.test(s));
}

export function sessionMode(question) {
  const sqls = sqlsOf(question);
  if (sqls.some((s) => RE_QUERY.test(s))) return "result";
  if (sqls.some((s) => splitScript(s).some((st) => RE_VIEW_DDL.test(st)))) return "views";
  return "state";
}

// Un script complet par variante, blocs annexes compris.
export function variantScripts(question) {
  const alternatives = question.variants.filter((v) => !v.label || RE_ALTERNATIVE.test(v.label));
  const extras = question.variants.filter((v) => !alternatives.includes(v)).map((v) => v.sql);
  return alternatives.map((v) => [v.sql, ...extras].join("\n"));
}

// Prérequis de la question, transitifs, dans l'ordre du sujet.
export function prerequisites(questions, num) {
  const byNum = new Map(questions.map((q) => [q.num, q]));
  const order = questions.map((q) => q.num);
  const found = new Set();
  const todo = [...(byNum.get(num).requires || [])];
  while (todo.length) {
    const n = todo.pop();
    if (!byNum.has(n)) fail(`Q${num} : prérequis Q${n} inconnu`);
    if (order.indexOf(n) >= order.indexOf(num)) fail(`Q${num} : le prérequis Q${n} doit la précéder`);
    if (!isSessionQuestion(byNum.get(n))) fail(`Q${num} : le prérequis Q${n} ne modifie pas la base`);
    if (!found.has(n)) {
      found.add(n);
      todo.push(...(byNum.get(n).requires || []));
    }
  }
  return order.filter((n) => found.has(n));
}

// Session au point de départ : données d'origine, puis chaque prérequis validé.
function startSession(SQL, dataScript, prefix) {
  const session = new Session(SQL);
  for (const script of [dataScript, ...prefix]) {
    session.run(script);
    session.execute("COMMIT");
  }
  return session;
}

// ── Sondes ───────────────────────────────────────────────────────────────────
// Les nombres gardent la distinction entier / réel des données : un réel s'écrit comme en
// Python (repr), et les valeurs essayées sont rangées réels d'abord, puis entiers, puis textes.

// Chaînes et nombres écrits dans un texte SQL.
function literals(text) {
  const out = [];
  for (const { kind, text: value } of new SqlReader(text).t) {
    if (kind === "str" && value.length >= 2) out.push(value.slice(1, -1).replaceAll("''", "'"));
    else if (kind === "num") out.push(Number(value));
  }
  return out;
}

function toNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const n = Number(value.trim());
  return Number.isNaN(n) ? null : n;
}

function numberText(n) {
  if (Number.isInteger(n)) return String(n);
  const a = Math.abs(n);
  if (a !== 0 && a < 1e-4) {   // Python : 1e-05, JavaScript : 0.00001
    const [m, e] = n.toExponential().split("e");
    return `${m}e${e[0] === "-" ? "-" : "+"}${e.replace(/^[-+]/, "").padStart(2, "0")}`;
  }
  return String(n);
}

const quoteText = (value) => "'" + String(value).replaceAll("'", "''") + "'";

function sqlValue(value, col) {
  if (value === null || value === undefined) return "NULL";
  const kind = family(col);
  if (kind === "number") {
    const n = toNumber(value);
    return n !== null ? numberText(n) : quoteText(value);
  }
  if (kind === "date") return `TO_DATE('${String(value).slice(0, 10)}', 'YYYY-MM-DD')`;
  return quoteText(value);
}

// Ordre des valeurs essayées : réels, entiers, textes ; puis par valeur.
const rank = (v) => (typeof v === "string" ? 2 : Number.isInteger(v) ? 1 : 0);
function byKind(a, b) {
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === "string") return a < b ? -1 : a > b ? 1 : 0;
  return a - b;
}

// Valeurs essayées pour une colonne : NULL, celles des données et du corrigé, leurs voisines.
function candidates(col, data, lits) {
  let values = [];
  if (family(col) === "number") {
    for (const v of [...data, ...lits]) {
      const n = toNumber(v);
      if (n !== null) values.push(n, n - 1, n + 1);
    }
    values.push(0, -1);
  } else if (family(col) === "text") {
    for (const v of [...data, ...lits]) if (typeof v === "string") values.push(v, v.toLowerCase());
    values.push("ZZZ");
  }
  const unique = [];
  for (const v of values) if (!unique.includes(v)) unique.push(v);
  // NULL : accepté par un CHECK, refusé par une vue WITH CHECK OPTION (la ligne en sortirait).
  return [null, ...unique.sort(byKind).slice(0, MAX_PROBE_VALUES)];
}

const distinct = (rows, i) => [...new Set(rows.map((r) => r[i]).filter((v) => v !== null))].sort(byKind);
const colOf = (table, key) => table.cols.find((c) => c.key === key);

// Vues WITH CHECK OPTION : modifications de leur première ligne.
function viewProbes(end, lits) {
  const probes = [];
  for (const view of end.views) {
    if (!view.check) continue;
    const simple = end.viewReader.simpleSelect(new Parser(view.text));
    const base = simple.table;
    const shown = view.cols.map((c) => c.key);
    const keys = base.cons.find((c) => c.type === "P")?.cols ?? [];
    // La clé primaire n'est pas modifiée : la ligne visée resterait sinon à identifier, et
    // Oracle contrôle l'unicité après WITH CHECK OPTION (limite de oracle-session.js).
    const columns = conditionColumns(base, simple.cond || "").filter((k) => shown.includes(k) && !keys.includes(k));
    const rows = end.sql(`SELECT * FROM [${view.name}]`)[1];
    if (!rows.length || !keys.every((k) => shown.includes(k))) continue;
    const row = rows[0];
    const where = keys.map((k) => `${k} = ${sqlValue(row[shown.indexOf(k)], colOf(base, k))}`).join(" AND ");
    for (const key of columns) {
      const col = colOf(base, key);
      for (const value of candidates(col, distinct(rows, shown.indexOf(key)), lits)) {
        probes.push(`UPDATE ${view.name} SET ${key} = ${sqlValue(value, col)} WHERE ${where}`);
      }
    }
  }
  return probes;
}

// Instructions qui sondent les contraintes CHECK ajoutées par la question, et les vues
// WITH CHECK OPTION.
export function makeProbes(start, end, questionText) {
  const checks = (t) => t.cons.filter((c) => c.type === "C" && !c.notnull);
  const before = new Set(start.tables.flatMap((t) => checks(t).map((c) => JSON.stringify([t.key, c.cond]))));
  const lits = literals(questionText);
  const probes = [];
  for (const table of end.tables) {
    const added = checks(table).filter((c) => !before.has(JSON.stringify([table.key, c.cond])));
    const columns = [];
    for (const c of added) for (const k of c.cols) if (!columns.includes(k)) columns.push(k);
    if (!columns.length) continue;
    const [, rows] = end.sql(`SELECT * FROM [${table.name}] ORDER BY rowid`);
    const keys = table.cons.find((c) => c.type === "P")?.cols ?? [];
    const names = table.cols.map((c) => c.key);
    for (const key of columns) {
      const col = colOf(table, key);
      for (const value of candidates(col, distinct(rows, names.indexOf(key)), lits)) {
        if (rows.length && keys.length) {
          const row = rows[0];
          const where = keys.map((k) => `${k} = ${sqlValue(row[names.indexOf(k)], colOf(table, k))}`).join(" AND ");
          probes.push(`UPDATE ${table.name} SET ${key} = ${sqlValue(value, col)} WHERE ${where}`);
        } else {
          const filler = { number: "1", text: "'Z'", date: "TO_DATE('2000-01-01', 'YYYY-MM-DD')" };
          const values = table.cols.map((c) => (c.key === key ? sqlValue(value, col) : filler[family(c)]));
          probes.push(`INSERT INTO ${table.name} (${names.join(", ")}) VALUES (${values.join(", ")})`);
        }
      }
    }
  }
  return probes.concat(viewProbes(end, lits));
}

// ── États attendus ───────────────────────────────────────────────────────────

// Textes canoniques notés : tout l'état, les seules vues, ou rien.
function gradedObjects(session, how) {
  if (how === "result") return {};
  const views = new Set(session.views.map((v) => v.key));
  return Object.fromEntries(Object.entries(session.canonicalState()).filter(([k]) => how === "state" || views.has(k)));
}

// Empreintes publiées : une par objet, une pour les sondes.
async function fingerprint(session, probes, how) {
  const objects = {};
  for (const [key, text] of Object.entries(gradedObjects(session, how)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    objects[key] = await sha256Hex(text);
  }
  return { objects, probes: await sha256Hex(session.probe(probes).join(US)) };
}

// Les annotations du corrigé (t:, « `Table` : N tuples ») décrivent bien l'état obtenu.
function checkAnnotations(question, steps, session) {
  const num = question.num;
  const counts = [...(question.raw_expected || "").matchAll(RE_TABLE_COUNT)];
  const state = session.state();
  for (const [, table, n] of counts) {
    const got = (state[table.toUpperCase()] || []).length;
    if (got !== Number(n)) fail(`Q${num} : ${table} annoté à ${n} tuples, ${got} obtenus`);
  }
  const result = lastResult(steps);
  if (question.rows !== null && question.rows !== undefined && !counts.length) {
    if (!result || result.rows.length !== question.rows) {
      fail(`Q${num} : t:${question.rows} annoté, ${result ? result.rows.length : "aucun résultat"} obtenus`);
    }
  }
  if (question.cols !== null && question.cols !== undefined) {
    if (!result || result.cols.length !== question.cols) {
      fail(`Q${num} : c:${question.cols} annoté, ${result ? result.cols.length : "aucun résultat"} obtenus`);
    }
  }
}

// Script rejoué pour juger l'état (le résultat, lui, vient toujours du script entier).
export const gradedScript = (script, how) => (how === "views" ? viewStatements(script) : script);

// Tout ce qu'il faut pour noter la question : prérequis, scripts, sondes, empreintes, et
// résultat attendu si la question est annotée c:. Lève SessionQuestionError.
export async function expected(SQL, questions, dataScript, num) {
  const byNum = new Map(questions.map((q) => [q.num, q]));
  const question = byNum.get(num);
  const how = sessionMode(question);
  const requires = prerequisites(questions, num);
  const prefix = requires.map((n) => variantScripts(byNum.get(n))[0]);
  const variants = variantScripts(question);
  const text = question.variants.map((v) => v.sql).join("\n");
  let probes = null;
  const states = [], results = [];
  for (const script of variants) {
    let full = startSession(SQL, dataScript, prefix);
    const steps = full.run(script);
    if (probes === null) checkAnnotations(question, steps, full);
    const result = lastResult(steps);
    if (question.cols !== null && question.cols !== undefined) {
      const ordered = RE_ORDER_BY.test(result.sql);
      const problem = canonProblem(result.rows);
      if (problem) fail(`Q${num} : ${problem}`);
      results.push([await hashResult(result.cols.length, result.rows, false),
        ordered ? await hashResult(result.cols.length, result.rows, true) : null,
        ordered, result.cols.length, result.rows.length]);
    }
    if (how === "views") {
      full.close();
      full = startSession(SQL, dataScript, prefix);
      full.run(gradedScript(script, how));
    }
    if (probes === null) {
      if (how === "result") probes = [];
      else {
        const start = startSession(SQL, dataScript, prefix);
        probes = makeProbes(start, full, text);
        start.close();
      }
    }
    const state = await fingerprint(full, probes, how);
    if (!states.some((s) => JSON.stringify(s) === JSON.stringify(state))) states.push(state);
    full.close();
  }
  const out = { requires, prefix, variants, probes, states: how === "result" ? [] : states, mode: how };
  if (results.length) {
    out.result = {
      hashesSorted: [...new Set(results.map((r) => r[0]))], hashOrdered: results[0][1],
      orderSensitive: results[0][2], expectedCols: results[0][3], expectedRows: results[0][4],
    };
  }
  return out;
}
