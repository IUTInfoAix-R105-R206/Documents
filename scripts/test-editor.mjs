// test-editor.mjs - l'éditeur commun (templates/web-td/js/editor.js).
// Usage : node scripts/test-editor.mjs
//  - keyAction : ce que fait une touche dans l'éditeur (exécuter, indenter, rien) ;
//  - un seul éditeur : aucun autre module des TD ou des bacs à sable ne crée de zone de saisie ;
//  - l'éditeur seul écrit dans la zone de saisie : aucun autre module (complétion comprise,
//    qui renvoie une modification) ne réécrit textarea.value (cela effaçait l'historique de Ctrl+Z).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { keyAction } = await import(path.join(root, "templates/web-td/js/editor.js"));

let failures = 0, count = 0;
function check(name, actual, expected) {
  count++;
  if (actual === expected) return;
  failures++;
  console.error(`✗ ${name} : obtenu ${JSON.stringify(actual)}, attendu ${JSON.stringify(expected)}`);
}

// Ctrl/Cmd + Entrée exécute ; Entrée seule passe à la ligne.
check("Ctrl+Entrée", keyAction("Enter", { ctrl: true }), "run");
check("Cmd+Entrée", keyAction("Enter", { meta: true }), "run");
check("Entrée", keyAction("Enter", {}), null);
check("Maj+Entrée", keyAction("Enter", { shift: true }), null);
// Tab indente ; Maj+Tab sort du champ (le navigateur s'en charge).
check("Tab", keyAction("Tab", {}), "indent");
check("Maj+Tab", keyAction("Tab", { shift: true }), null);
check("Ctrl+Tab (changement d'onglet)", keyAction("Tab", { ctrl: true }), null);
check("Alt+Tab (changement de fenêtre)", keyAction("Tab", { alt: true }), null);
check("lettre", keyAction("a", {}), null);
check("sans modificateurs", keyAction("Tab"), "indent");

// Un seul éditeur : la zone de saisie (classe q-input) n'est créée que par editor.js.
for (const dir of ["templates/web-td/js", "templates/bac-a-sable/js"]) {
  for (const file of fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(".js"))) {
    if (dir === "templates/web-td/js" && file === "editor.js") continue;
    const text = fs.readFileSync(path.join(root, dir, file), "utf8");
    check(`${dir}/${file} ne crée pas d'éditeur`, /el\(\s*["']textarea["']|createElement\(\s*["']textarea["']|class:\s*["'][^"']*\bq-input\b/.test(text), false);
  }
}

// L'éditeur seul écrit dans la zone de saisie : réécrire textarea.value, setRangeText ou
// execCommand ailleurs contournerait sa règle d'annulation (Ctrl+Z). La complétion renvoie
// une modification ; les appelants (app.js, sandbox.js) passent par setText.
for (const dir of ["templates/web-td/js", "templates/bac-a-sable/js"]) {
  for (const file of fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(".js"))) {
    if (dir === "templates/web-td/js" && file === "editor.js") continue;
    const text = fs.readFileSync(path.join(root, dir, file), "utf8");
    check(`${dir}/${file} n'écrit pas textarea.value`, /\btextarea\.value\s*(=(?!=)|\+=)/.test(text), false);
    check(`${dir}/${file} n'appelle ni execCommand ni setRangeText`, /\bexecCommand\b|\bsetRangeText\b/.test(text), false);
  }
}

if (failures) {
  console.error(`\n${failures}/${count} échec(s).`);
  process.exit(1);
}
console.log(`\x1b[32m${count}/${count} OK\x1b[0m - éditeur commun.`);
