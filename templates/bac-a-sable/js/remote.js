// remote.js - côté page : l'espace de travail vit dans un exécutant à part, pour que la page
// réponde toujours. SQLite ne rend pas la main pendant une requête (COUNT, ORDER BY… sur une
// récursion sans fin) : au-delà du délai, l'exécutant est arrêté, puis un neuf rejoue les
// exécutions qui avaient modifié la base, transaction en cours comprise.

const INTERRUPTED = "Requête interrompue";

// spawn() crée un exécutant { postMessage, terminate, onmessage, onerror }.
export async function connect(spawn, config, limit = 6000) {
  let worker, current, serial = 0;
  let journal = []; // textes à rejouer depuis l'ouverture ou la dernière réinitialisation

  // Envoie un message et attend la réponse ; null si le délai est dépassé.
  function ask(message, delay) {
    return new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = delay && setTimeout(() => { worker.terminate(); resolve(null); }, delay);
      worker.onmessage = ({ data }) => {
        if (data.id !== id) return;
        clearTimeout(timer);
        if (data.failure !== undefined) return reject(new Error(data.failure));
        current = data;
        resolve(data);
      };
      worker.onerror = (e) => { clearTimeout(timer); reject(new Error(e.message || "exécution impossible")); };
      worker.postMessage({ ...message, id });
    });
  }
  function open() {
    worker = spawn();
    return ask({ type: "open", config, journal });
  }

  await open();
  return {
    tables: () => current.tables,
    schema: () => current.schema,
    async run(text) {
      const reply = await ask({ type: "run", text }, limit);
      if (!reply) {
        await open();
        return [{ sql: text, error: `${INTERRUPTED} : plus de ${limit / 1000} s ` +
          "(requête récursive sans fin ou produit cartésien trop grand ?)" +
          (config.mode === "sql" ? ". Aucune instruction de cette exécution n'a été prise en compte ; la base est dans l'état précédent." : "") }];
      }
      // Une simple lecture ne change rien ; une erreur, si : un CREATE refusé valide la transaction.
      const changes = reply.steps.some((s) => !s.rows && !s.error?.startsWith(INTERRUPTED));
      if (config.mode === "sql" && changes) journal.push(text);
      return reply.steps;
    },
    async reset() {
      journal = [];
      await ask({ type: "reset" });
    },
    close: () => worker.terminate(),
  };
}
