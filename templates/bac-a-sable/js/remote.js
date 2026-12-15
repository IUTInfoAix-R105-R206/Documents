// remote.js - côté page : l'espace de travail vit dans un exécutant à part (interruptible.js).
// Après une interruption, l'exécutant neuf rejoue les exécutions qui avaient modifié la base,
// transaction en cours comprise.

import { interruptible, interruptedMessage } from "./interruptible.js";

export async function connect(spawn, config, limit) {
  let journal = []; // textes à rejouer depuis l'ouverture ou la dernière réinitialisation
  let current; // tables et schéma du moment
  const runner = interruptible({ spawn, limit, opening: () => ({ type: "open", config, journal }), onOpen: (reply) => { current = reply; } });
  await runner.open();
  const sql = config.mode === "sql";
  return {
    tables: () => current.tables,
    schema: () => current.schema,
    async run(text) {
      const reply = await runner.call({ type: "run", text });
      if (!reply) {
        return [{ sql: text, error: interruptedMessage(limit) +
          (sql ? ". Aucune instruction de cette exécution n'a été prise en compte ; la base est dans l'état précédent." : "") }];
      }
      current = reply;
      // Une simple lecture ne change rien ; une erreur, si : un CREATE refusé valide la transaction.
      // Une requête coupée par la session (trop de lignes) ne doit pas être relancée.
      const kept = reply.steps.filter((s) => !s.error?.startsWith("Requête interrompue"));
      if (sql && kept.some((s) => !s.rows)) {
        journal.push(kept.length === reply.steps.length ? text : kept.map((s) => `${s.sql}\n/`).join("\n"));
      }
      return reply.steps;
    },
    async reset() {
      journal = [];
      current = await runner.call({ type: "reset" }) ?? current;
    },
    close: runner.close,
  };
}
