// module-imports.mjs - imports statiques de modules ES, lus par l'analyseur de V8 sans les
// exécuter (vm.SourceTextModule) : import … from, import "…", export … from. Les imports
// dynamiques (import(…)) n'y figurent pas. Utilisé par generate-bac-a-sable.py.
//   node --experimental-vm-modules module-imports.mjs a.js b.js  → {"a.js": ["./x.js"], …}
// Un module illisible : message sur la sortie d'erreur, code 1.
import vm from "node:vm";
import { readFileSync } from "node:fs";

const out = {};
for (const file of process.argv.slice(2)) {
  try {
    out[file] = new vm.SourceTextModule(readFileSync(file, "utf8"), { identifier: file }).dependencySpecifiers;
  } catch (e) {
    console.error(`✗ ${file} : ${e.message}`);
    process.exit(1);
  }
}
console.log(JSON.stringify(out));
