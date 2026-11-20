// test-algebra.mjs - teste la syntaxe acceptée par le compilateur d'algèbre (algebra.js)
// et sa coloration (highlight.js), sans base de données : deux écritures équivalentes
// doivent produire exactement le même SQL.
//   node scripts/test-algebra.mjs
import { compileAlgebra } from "../templates/web-td/js/algebra.js";
import { highlightAlgebra } from "../templates/web-td/js/highlight.js";

const CATALOG = {
  Pilote: ["numPil", "nomPil", "adresse", "salaire"],
  Vol: ["numVol", "numPil", "villeDep", "villeArr", "heureDep"],
  Avion: ["numAv", "nomAv", "capacite", "localisation"],
};

let pass = 0, fail = 0;
function check(name, cond, detail = "") {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${name}${detail ? " - " + detail : ""}`); }
}
const sqlOf = (prog) => compileAlgebra(prog, CATALOG).sql;
function same(name, a, b) {
  let sa, sb;
  try { sa = sqlOf(a); sb = sqlOf(b); } catch (e) { return check(name, false, e.message); }
  check(name, sa === sb, `\n${sa}\n≠\n${sb}`);
}
function error(name, prog, fragment) {
  try { sqlOf(prog); check(name, false, "aucune erreur levée"); }
  catch (e) { check(name, e.message.includes(fragment), e.message); }
}

// ── Opérateurs accentués (graphie française) ──
same("SÉLECTION = SELECTION",
  "R1 := SÉLECTION (Avion / capacite > 350)",
  "R1 := SELECTION (Avion / capacite > 350)");
same("DIFFÉRENCE = DIFFERENCE",
  "R1 := PROJECTION (Pilote / numPil)\nR2 := PROJECTION (Vol / numPil)\nR3 := DIFFÉRENCE (R1, R2)",
  "R1 := PROJECTION (Pilote / numPil)\nR2 := PROJECTION (Vol / numPil)\nR3 := DIFFERENCE (R1, R2)");
same("accent en forme décomposée (e + accent combinant)",
  "R1 := SÉLECTION (Avion / capacite > 350)",
  "R1 := SELECTION (Avion / capacite > 350)");
same("attribut et relation accentués = sans accent",
  "Résultat := SÉLECTION (Avion / capacité > 350)",
  "Resultat := SELECTION (Avion / capacite > 350)");
error("opérateur en minuscules toujours refusé", "R1 := sélection (Avion / capacite > 350)",
  "écrivez-le en majuscules : SÉLECTION (ou SELECTION)");
error("opérateur sans accent en minuscules", "R1 := projection (Avion / nomAv)",
  "écrivez-le en majuscules : PROJECTION");
error("SÉLECTION reste un mot-clé (pas un nom de relation)", "R1 := PROJECTION (SÉLECTION / nomAv)",
  "« SELECTION » est un mot-clé");

// ── Affectation avec « = » ──
same("R1 = … équivaut à R1 := …",
  "R1 = SELECTION (Avion / capacite > 350)\nR2 = PROJECTION (R1 / nomAv)",
  "R1 := SELECTION (Avion / capacite > 350)\nR2 := PROJECTION (R1 / nomAv)");
same("« := » et « = » mélangés",
  "R1 = SELECTION (Avion / localisation = 'NICE')\nR2 := PROJECTION (R1 / nomAv)",
  "R1 := SELECTION (Avion / localisation = 'NICE')\nR2 := PROJECTION (R1 / nomAv)");
same("« = » sans espaces",
  "R1=SELECTION (Avion / capacite=350)",
  "R1 := SELECTION (Avion / capacite = 350)");
same("« = » avec une simple référence",
  "R1 = Avion",
  "R1 := Avion");
error("ni « := » ni « = »", "R1 SELECTION (Avion / capacite > 350)", "« := » (ou « = ») attendu");
error("« == » refusé", "R1 == SELECTION (Avion / capacite > 350)", "opérateur attendu");

// ── Comparateur « != » (synonyme de « <> ») ──
same("!= équivaut à <> (valeur)",
  "R1 := SELECTION (Avion / localisation != 'NICE')",
  "R1 := SELECTION (Avion / localisation <> 'NICE')");
same("!= équivaut à <> (deux attributs, NON, ET)",
  "R1 := SELECTION (Vol / NON (villeDep != villeArr) ET heureDep!=18:00)",
  "R1 := SELECTION (Vol / NON (villeDep <> villeArr) ET heureDep <> 18:00)");
same("!= dans une JOINTURE",
  "R1 := RENOMMAGE (Pilote / numPil -> np)\nR2 := JOINTURE (R1, Vol / np != numPil)",
  "R1 := RENOMMAGE (Pilote / numPil -> np)\nR2 := JOINTURE (R1, Vol / np <> numPil)");
check("SQL produit : <> (et jamais !=)", !sqlOf("R1 := SELECTION (Avion / capacite != 1)").includes("!="));
error("« ! » seul refusé", "R1 := SELECTION (Avion / capacite ! 1)", "caractère inattendu « ! »");
error("message du comparateur attendu", "R1 := SELECTION (Avion / capacite 1)", "(= <> != < > <= >=)");

// ── Coloration ──
const hl = highlightAlgebra("R1 = SÉLECTION (Avion / capacite != 350) -- c");
check("coloration : SÉLECTION mot-clé", hl.includes('<span class="tok-keyword">SÉLECTION</span>'), hl);
check("coloration : != comparateur", hl.includes('<span class="tok-punct">!=</span>'), hl);
check("coloration : sélection (minuscules) non mot-clé",
  !highlightAlgebra("R1 := sélection (A / x = 1)").includes("tok-keyword"));

console.log(`${pass}/${pass + fail} OK - syntaxe et coloration de l'algèbre`);
process.exit(fail === 0 ? 0 : 1);
