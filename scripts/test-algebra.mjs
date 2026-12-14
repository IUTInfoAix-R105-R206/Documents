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
error("message du comparateur attendu", "R1 := SELECTION (Avion / capacite 1)", "(= <> != ≠ < > <= ≤ >= ≥)");

// ── Symboles mathématiques ≠ ≤ ≥ ──
for (const [sym, ascii] of [["≠", "<>"], ["≤", "<="], ["≥", ">="]]) {
  const forms = {
    "nombre": (op) => `R1 := SELECTION (Avion / capacite ${op} 350)`,
    "chaîne, sans espaces": (op) => `R1 := SELECTION (Avion / localisation${op}'NICE')`,
    "heure, sans espaces": (op) => `R1 := SELECTION (Vol / heureDep${op}18:00)`,
    "deux attributs, NON, ET": (op) => `R1 := SELECTION (Vol / NON (villeDep${op}villeArr) ET numVol ${op} 3)`,
    "JOINTURE": (op) => `R1 := JOINTURE (Pilote, Vol / numPil ${op} numPil)`,
  };
  for (const [what, prog] of Object.entries(forms)) same(`${sym} équivaut à ${ascii} (${what})`, prog(sym), prog(ascii));
  check(`${sym} dans une chaîne reste littéral`, sqlOf(`R1 := SELECTION (Avion / nomAv = '${sym}')`).includes(`'${sym}'`));
  check(`coloration : ${sym} comparateur`,
    highlightAlgebra(`R1 := SELECTION (Avion / capacite${sym}350)`).includes(`<span class="tok-punct">${sym}</span>`));
  error(`${sym} n'est pas une affectation`, `R1 ${sym} Avion`, "« := » (ou « = ») attendu");
}
same("≠ en forme décomposée (= + barre combinante)",
  "R1 := SELECTION (Avion / capacite =\u0338 350)",
  "R1 := SELECTION (Avion / capacite <> 350)");

// ── Notation des documents Word : primes et flèche Unicode ──
same("noms avec primes (R'4.1, R''6.1)",
  "R'4.1 = SÉLECTION (Pilote / adresse = 'PARIS' ET salaire >= 5000)\nR''4.2 = PROJECTION (R'4.1 / nomPil)",
  "R4.1 := SELECTION (Pilote / adresse = 'PARIS' ET salaire >= 5000)\nR4.2 := PROJECTION (R4.1 / nomPil)");
same("prime collé puis chaîne après un comparateur",
  "R'1=SÉLECTION (Pilote / nomPil='MARTIN')",
  "R1 := SELECTION (Pilote / nomPil = 'MARTIN')");
check("R'1 et R1 sont deux relations distinctes",
  sqlOf("R1 = PROJECTION (Pilote / numPil)\nR'1 = PROJECTION (Pilote / nomPil)\nR2 = PROJECTION (R1 / numPil)").includes("SELECT"));
same("flèche → = ->",
  "R1 = RENOMMAGE (Pilote / numPil → np, nomPil→nm)",
  "R1 := RENOMMAGE (Pilote / numPil -> np, nomPil -> nm)");
error("chaîne non terminée toujours signalée", "R1 := SELECTION (Pilote / nomPil = 'MARTIN)", "chaîne non terminée");

// ── Une relation n'est affectée qu'une fois ──
error("relation affectée deux fois",
  "R15.3 = PROJECTION (Vol / heureDep)\nR15.3 = PROJECTION (R15.3 / heureDep)",
  "relation « R15.3 » déjà définie ligne 1");
error("affectation en double, casse et accents ignorés",
  "Résultat = PROJECTION (Vol / heureDep)\nRESULTAT = PROJECTION (Vol / villeDep)",
  "déjà définie ligne 1");
error("primes distincts mais même nom refusé", "R'1 = Pilote\nR'1 = Vol", "« R'1 » déjà définie");

// ── Produit cartésien ──
check("PRODUIT : attributs des deux relations",
  (() => { try { return compileAlgebra("R1 = PRODUIT (Pilote, Avion)", CATALOG).finalSchema.length === 8; } catch { return false; } })());
check("PRODUIT coloré", highlightAlgebra("R1 = PRODUIT (A, B)").includes("PRODUIT</span>"));
error("PRODUIT : attribut en double ambigu",
  "R1 = PRODUIT (Pilote, Vol)\nR2 = PROJECTION (R1 / numPil)", "ambigu");
error("PRODUIT en minuscules", "R1 = produit (Pilote, Vol)", "écrivez-le en majuscules : PRODUIT");

// ── Condition sur plusieurs lignes (coupée après ET ou OU) ──
for (const op of ["ET", "OU"]) same(`condition coupée après ${op}`,
  `R1 = SELECTION (Avion / capacite > 350 ${op}\n   localisation = 'NICE')`,
  `R1 = SELECTION (Avion / capacite > 350 ${op} localisation = 'NICE')`);
same("condition coupée après ET, avec commentaire",
  "R1 = SELECTION (Avion / capacite > 350 ET -- grands avions\n\n   localisation = 'NICE')",
  "R1 = SELECTION (Avion / capacite > 350 ET localisation = 'NICE')");
same("jointure coupée après ET",
  "R1 = JOINTURE (Pilote, Vol / numPil = numPil ET\n adresse = villeDep)",
  "R1 = JOINTURE (Pilote, Vol / numPil = numPil ET adresse = villeDep)");
error("deux affectations sur une ligne toujours refusées", "R1 = Avion R2 = Vol", "fin de ligne attendue");

// ── Coloration ──
const hl = highlightAlgebra("R1 = SÉLECTION (Avion / capacite != 350) -- c");
check("coloration : SÉLECTION mot-clé", hl.includes('<span class="tok-keyword">SÉLECTION</span>'), hl);
check("coloration : != comparateur", hl.includes('<span class="tok-punct">!=</span>'), hl);
const hlp = highlightAlgebra("R'4.1 = RENOMMAGE (R / a → b) ET x = 'NICE'");
check("coloration : prime dans le nom (pas une chaîne)", hlp.startsWith("R'4.1 ") && hlp.includes('<span class="tok-string">\'NICE\'</span>'), hlp);
check("coloration : flèche →", hlp.includes('<span class="tok-punct">→</span>'), hlp);
check("coloration : sélection (minuscules) non mot-clé",
  !highlightAlgebra("R1 := sélection (A / x = 1)").includes("tok-keyword"));

console.log(`${pass}/${pass + fail} OK - syntaxe et coloration de l'algèbre`);
process.exit(fail === 0 ? 0 : 1);
