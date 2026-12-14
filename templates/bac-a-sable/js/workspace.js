// workspace.js - espace de travail d'un bac à sable (sans DOM, testé sous Node).
//
// Une session Oracle simulée (oracle-session.js) est ouverte sur le script de données et
// garde son état d'une exécution à l'autre, jusqu'à reset(). En algèbre, l'expression est
// compilée (algebra.js) puis exécutée dans cette même session, dont les données ne changent
// jamais. Les modules importés viennent de templates/web-td/js, copiés à la génération.

import { Session } from "./oracle-session.js";
import { compileAlgebra } from "./algebra.js";
import { hourOnly, oracleHint } from "./oracle-compat.js";

const quote = (name) => `"${name.replace(/"/g, '""')}"`;

export function createWorkspace(SQL, { mode, dataScript }) {
  let session = null;

  function reset() {
    session?.close();
    session = new Session(SQL);
    const failed = session.run(dataScript).find((step) => step.error !== undefined);
    if (failed) throw new Error(failed.error);
    session.execute("COMMIT");
  }

  // Tables puis vues, avec leur contenu du moment (modifications non validées comprises).
  function tables() {
    const view = (obj, kind) => {
      const cols = obj.cols.map((c) => c.name ?? c.key);
      const keyed = (type) => { // colonnes d'une clé primaire (P) ou étrangère (R)
        const keys = new Set((obj.cons ?? []).filter((c) => c.type === type).flatMap((c) => c.cols));
        return cols.filter((_, i) => keys.has(obj.cols[i].key));
      };
      const info = { name: obj.name, kind, cols, primary: keyed("P"), foreign: keyed("R") };
      try {
        return { ...info, rows: session.rows(`SELECT * FROM ${quote(obj.name)}`).map((r) => r.map(hourOnly)) };
      } catch (e) {
        return { ...info, rows: [], error: message(e) }; // vue devenue invalide
      }
    };
    return [...session.tables.map((t) => view(t, "table")), ...session.views.map((v) => view(v, "view"))];
  }

  // Schéma pour la complétion, même forme que getSchema() (engine.js).
  function schema() {
    const objects = [...session.tables, ...session.views];
    const columns = Object.fromEntries(objects.map((o) => [o.name, o.cols.map((c) => c.name ?? c.key)]));
    const all = new Map(Object.values(columns).flat().map((c) => [c.toLowerCase(), c]));
    return { tables: Object.keys(columns), columns, allColumns: [...all.values()] };
  }

  function runAlgebra(text) {
    try {
      const [cols, rows] = session.sql(compileAlgebra(text, schema().columns).sql);
      return [{ sql: text, cols, rows: rows.map((r) => r.map(hourOnly)) }];
    } catch (e) {
      return [{ sql: text, error: message(e) }];
    }
  }

  function runSql(text) {
    try {
      return session.run(text).map((step) => {
        if (step.error !== undefined) {
          const hint = oracleHint(step.sql, step.error);
          return hint && !step.error.includes(hint) ? { ...step, error: `${step.error} - ${hint}` } : step;
        }
        return step.rows ? { ...step, rows: step.rows.map((r) => r.map(hourOnly)) } : step;
      });
    } catch (e) {
      return [{ sql: text, error: message(e) }];
    }
  }

  // Exécute le texte : une étape { sql, cols?, rows?, error? } par instruction (une seule en
  // algèbre). Ne lève jamais d'exception.
  function run(text) {
    if (!text.trim()) return [];
    const steps = mode === "algebra" ? runAlgebra(text) : runSql(text);
    if (steps.length) return steps;
    const open = text.lastIndexOf("/*") > text.lastIndexOf("*/");
    return [{ sql: text, error: "Aucune instruction à exécuter" + (open ? " : un commentaire /* n'est pas fermé." : ".") }];
  }

  reset();
  return { run, tables, schema, reset };
}

function message(e) {
  return String(e?.message ?? e);
}
