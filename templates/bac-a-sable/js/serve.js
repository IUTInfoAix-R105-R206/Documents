// serve.js - côté exécutant : un espace de travail (workspace.js) piloté par messages.
// Reçoit { id, type, … } et répond { id, steps?, tables, schema } ou { id, failure }.

import { createWorkspace } from "./workspace.js";

export function serve(SQL, post) {
  let workspace = null;
  return ({ id, type, text, config, journal }) => {
    try {
      let steps;
      if (type === "open") {
        workspace = createWorkspace(SQL, config);
        for (const past of journal) workspace.run(past);
      } else if (type === "reset") workspace.reset();
      else steps = workspace.run(text);
      post({ id, steps, tables: workspace.tables(), schema: workspace.schema() });
    } catch (e) {
      post({ id, failure: String(e?.message ?? e) });
    }
  };
}
