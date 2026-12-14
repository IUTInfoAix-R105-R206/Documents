// worker.js - exécutant du navigateur (Web Worker classique : sql.js n'est pas un module).
/* global importScripts, initSqlJs */

importScripts("../vendor/sqljs/sql-wasm.js");
const ready = Promise.all([
  import("./serve.js"),
  initSqlJs({ locateFile: (f) => new URL("../vendor/sqljs/" + f, self.location.href).href }),
]).then(([m, SQL]) => m.serve(SQL, (reply) => self.postMessage(reply)));

self.onmessage = async ({ data }) => {
  try { (await ready)(data); } catch (e) { self.postMessage({ id: data.id, failure: String(e?.message ?? e) }); }
};
