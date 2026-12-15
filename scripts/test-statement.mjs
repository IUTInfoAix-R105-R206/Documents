// test-statement.mjs - découpage des énoncés en texte et tableaux Markdown (statementBlocks, pur).
//   node scripts/test-statement.mjs
import { statementBlocks } from "../templates/web-td/js/ui.js";

let pass = 0, fail = 0;
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function check(name, cond) { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}`); } }

// R2.06 TD1 Q18 : légende Pandoc « : … » avant le tableau.
const q18 = "Insérez les données suivantes.\n\n: Extension de la relation `Capacite` de la base de données Voyage\n\n"
  + "| `hotel` | `typeC` | `nbCh` |\n|---|---|---|\n| ANTIQUE | SIMPLE | 10 |\n| ANTIQUE | DOUBLE LUXE | 12 |\n| BAMBURI | DOUBLE | 150 |";
let b = statementBlocks(q18);
check("Q18 : texte puis tableau", eq(b.map((x) => x.type), ["text", "table"]));
check("Q18 : texte sans la légende", b[0].text === "Insérez les données suivantes.");
check("Q18 : légende", b[1].caption === "Extension de la relation `Capacite` de la base de données Voyage");
check("Q18 : en-tête", eq(b[1].header, ["`hotel`", "`typeC`", "`nbCh`"]));
check("Q18 : lignes (espaces internes gardés)", eq(b[1].rows, [["ANTIQUE", "SIMPLE", "10"], ["ANTIQUE", "DOUBLE LUXE", "12"], ["BAMBURI", "DOUBLE", "150"]]));

// Légende après le tableau, forme « Table: », texte après.
b = statementBlocks("Avant.\n\n| a | b |\n| :-- | --: |\n| 1 | 2 |\n\nTable: Ma légende\n\nAprès.");
check("légende après (Table:)", b[1].caption === "Ma légende" && eq(b.map((x) => x.type), ["text", "table", "text"]) && b[2].text === "Après.");
check("séparateur avec alignements", eq(b[1].rows, [["1", "2"]]));

// Sans tableau : texte inchangé (sauts de ligne gardés), une barre isolée n'est pas un tableau.
check("texte simple inchangé", eq(statementBlocks("Ligne 1\nLigne 2 avec `code`"), [{ type: "text", text: "Ligne 1\nLigne 2 avec `code`" }]));
check("« | » sans séparateur : texte", statementBlocks("| pas un tableau |\nsuite").every((x) => x.type === "text"));
check("« : » hors légende de tableau : texte gardé", statementBlocks(": rien\n\nTexte").length === 1);
check("énoncé vide", eq(statementBlocks(""), []) && eq(statementBlocks(undefined), []));

console.log(`${pass}/${pass + fail} OK - énoncés (texte et tableaux)`);
process.exit(fail === 0 ? 0 : 1);
