// workspace.js - espace de travail d'un bac à sable (sans DOM, testé sous Node).
//
// Une session Oracle simulée (oracle-session.js) est ouverte sur le script de données et
// garde son état d'une exécution à l'autre, jusqu'à reset(). En algèbre, l'expression est
// compilée (algebra.js) puis exécutée dans cette même session, dont les données ne changent
// jamais. Les modules importés viennent de templates/web-td/js, copiés à la génération.

import { Session } from "./oracle-session.js";
import { compileAlgebra } from "./algebra.js";
import { hourOnly } from "./oracle-calendar.js";

// Lignes envoyées au panneau des tables par objet : le nombre total est donné à part.
export const PANEL_ROWS = 200;

export function createWorkspace(SQL, { mode, dataScript }) {
  let session = null;

  function reset() {
    session?.close();
    session = new Session(SQL);
    const failed = session.run(dataScript).find((step) => step.error !== undefined);
    if (failed) throw new Error(failed.error);
    session.execute("COMMIT");
  }

  // Tables puis vues, avec leur nombre de lignes et leurs premières lignes du moment
  // (modifications non validées comprises) : voir Session.objects.
  function tables() {
    return session.objects(PANEL_ROWS).map((t) => ({ ...t, rows: t.rows.map((r) => r.map(hourOnly)) }));
  }

  // Schéma pour la complétion, même forme que getSchema() (engine.js).
  function schema() {
    const objects = [...session.tables, ...session.views];
    // Noms écrits comme à leur création, ceux du panneau (Session.objects).
    const columns = Object.fromEntries(objects.map((o) => [o.spelling ?? o.name,
      o.cols.map((c) => c.spelling ?? c.name ?? c.key)]));
    const all = new Map(Object.values(columns).flat().map((c) => [c.toLowerCase(), c]));
    // Noms créés entre guillemets ("d e", "MiXeD") : la complétion les écrit ainsi.
    const quotedName = (x) => x.name !== undefined && !/^[A-Z][A-Z0-9_$#]*$/.test(x.name);
    const quoted = objects.flatMap((o) => [o, ...o.cols].filter(quotedName).map((x) => x.spelling ?? x.name));
    return { tables: Object.keys(columns), columns, allColumns: [...all.values()], quoted };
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
        // Session.explain donne déjà le message d'Oracle et son explication.
        if (step.error !== undefined) return step;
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
