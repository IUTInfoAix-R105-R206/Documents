// serve.js - côté exécutant (worker.js) : un espace de travail (workspace.js) piloté par messages.

import { createWorkspace } from "./workspace.js";

export function serve(SQL) {
  let workspace = null;
  return ({ type, text, config, journal }) => {
    let steps;
    if (type === "run") steps = workspace.run(text);
    else if (type === "reset") workspace.reset();
    else {
      workspace = createWorkspace(SQL, config);
      for (const past of journal) workspace.run(past);
    }
    return { steps, tables: workspace.tables(), schema: workspace.schema() };
  };
}
