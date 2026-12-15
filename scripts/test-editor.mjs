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

// L'éditeur seul écrit dans la zone de saisie : réécrire sa valeur, setRangeText ou execCommand
// ailleurs contournerait sa règle d'annulation (Ctrl+Z). La complétion renvoie une modification ;
// les appelants (app.js, sandbox.js) passent par setText. Toute affectation à « .value » est
// refusée, quel que soit le nom de la variable (un alias de editor.textarea compris), sauf sur
// les sélecteurs de fichier, qu'on vide pour pouvoir reprendre le même fichier.
const VALUE_WRITERS_ALLOWED = new Set(["fileInput", "picker"]);

// Code sans commentaires ; avec strings = false, le contenu des chaînes est aussi effacé.
// Les expressions régulières littérales sont sautées (une apostrophe dedans n'ouvre pas une
// chaîne) : un « / » est une expression quand il suit un opérateur, une ouverture ou « return ».
function codeOnly(text, { strings = true } = {}) {
  let out = "", i = 0;
  const regexAllowed = () => {
    const before = out.trimEnd();
    return before === "" || /[(,=:[!&|?{};+\-*%<>~^]$/.test(before) || /\b(?:return|typeof|case)$/.test(before);
  };
  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if (c === "/" && n === "/") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const e = text.indexOf("*/", i + 2); i = e < 0 ? text.length : e + 2; continue; }
    if (c === "/" && regexAllowed()) {
      let j = i + 1, inClass = false;
      while (j < text.length && text[j] !== "\n" && (inClass || text[j] !== "/")) {
        if (text[j] === "\\") j++;
        else if (text[j] === "[") inClass = true;
        else if (text[j] === "]") inClass = false;
        j++;
      }
      out += "/re/"; i = j + 1; continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === "\\" ? 2 : 1;
      out += strings ? text.slice(i, j + 1) : c + c;
      i = j + 1; continue;
    }
    out += c; i++;
  }
  return out;
}

// Affectations interdites : « x.value = », « x.value += », « x["value"] = » (x hors liste).
// Le point se cherche hors chaînes (une chaîne qui cite « x.value = » n'écrit rien) ; la forme
// entre crochets, dont le nom est une chaîne, se cherche sur le code avec ses chaînes.
function valueWrites(text) {
  const found = [];
  const scan = (code, re) => {
    for (const m of code.matchAll(re)) if (!VALUE_WRITERS_ALLOWED.has(m[1])) found.push(m[0].trim());
  };
  scan(codeOnly(text, { strings: false }), /([A-Za-z_$][\w$]*)?\s*\.\s*value\s*(\+=|=(?!=))/g);
  scan(codeOnly(text), /([A-Za-z_$][\w$]*)?\s*\[\s*["'`]value["'`]\s*\]\s*(\+=|=(?!=))/g);
  return found;
}
// Appels interdits, par le point ou entre crochets (document["execCommand"](…)).
const editingCalls = (text) => /\b(?:execCommand|setRangeText)\b/.test(codeOnly(text, { strings: false }))
  || /\[\s*["'`](?:execCommand|setRangeText)["'`]\s*\]/.test(codeOnly(text));

// La garde elle-même : alias, crochets, commentaires et chaînes.
check("garde : alias de la zone de saisie", valueWrites("const input = editor.textarea; input.value = t;").length, 1);
check("garde : crochets", valueWrites('editor.textarea["value"] = t;').length, 1);
check("garde : +=", valueWrites("textarea.value += t;").length, 1);
check("garde : comparaison permise", valueWrites("if (textarea.value === t) f();").length, 0);
check("garde : lecture permise", valueWrites("const t = textarea.value.trim();").length, 0);
check("garde : sélecteur de fichier permis", valueWrites('picker.value = "";').length, 0);
check("garde : commentaire ignoré", valueWrites("// textarea.value = t\n/* x.value = 1 */").length, 0);
check("garde : apostrophe dans une expression régulière", valueWrites("const r = /'/g; x.value = 1;").length, 1);
check("garde : division n'est pas une expression", valueWrites("const a = b / 2; x.value = c / 3;").length, 1);
check("garde : chaîne qui cite une affectation", valueWrites('const aide = "input.value = t";').length, 0);
check("garde : appel entre crochets", editingCalls('document["execCommand"]("insertText");'), true);
check("garde : appel entre crochets (setRangeText)", editingCalls("textarea['setRangeText'](t, 0, 1);"), true);
check("garde : chaîne ignorée", editingCalls('const s = "execCommand"; // setRangeText'), false);
check("garde : appel repéré", editingCalls('document.execCommand("insertText");'), true);

for (const dir of ["templates/web-td/js", "templates/bac-a-sable/js"]) {
  for (const file of fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith(".js"))) {
    if (dir === "templates/web-td/js" && file === "editor.js") continue;
    const text = fs.readFileSync(path.join(root, dir, file), "utf8");
    check(`${dir}/${file} n'affecte aucune valeur de champ (${valueWrites(text).join(" ; ")})`, valueWrites(text).length, 0);
    check(`${dir}/${file} n'appelle ni execCommand ni setRangeText`, editingCalls(text), false);
  }
}

if (failures) {
  console.error(`\n${failures}/${count} échec(s).`);
  process.exit(1);
}
console.log(`\x1b[32m${count}/${count} OK\x1b[0m - éditeur commun.`);
