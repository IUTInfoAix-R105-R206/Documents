// test-autocomplete.mjs - teste la logique de suggestion contextuelle (pure, sans DOM).
//   node scripts/test-autocomplete.mjs
import { suggest, buildAliasMap, algebraAcceptSuffix, completionAction, contextAttributes, anchorStillValid, acceptEdit, completionKey } from "../templates/web-td/js/autocomplete.js";

const SCHEMA = {
  tables: ["Client", "Voyage", "Reservation"],
  columns: {
    Client: ["numCl", "nom", "ville"],
    Voyage: ["idV", "dateDep", "villeArr"],
    Reservation: ["numCl", "idV", "dateRes"],
  },
  allColumns: ["numCl", "nom", "ville", "idV", "dateDep", "villeArr", "dateRes"],
};

let pass = 0, fail = 0;
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const labels = (r) => r.items.map((i) => i.label);
function check(name, cond) {
  if (cond) { pass++; } else { fail++; console.log(`  ✗ ${name}`); }
}

// ── SQL : contexte tables après FROM/JOIN (relations en MAJUSCULES) ──
let r = suggest("sql", "SELECT nom FROM Cl", SCHEMA);
check("FROM Cl -> CLIENT", labels(r).includes("CLIENT") && r.word === "Cl" && r.items[0].kind === "table");

r = suggest("sql", "SELECT * FROM Voyage JOIN Re", SCHEMA);
check("JOIN Re -> RESERVATION", labels(r)[0] === "RESERVATION");

// ── SQL : contexte colonnes ailleurs (attributs en MAJUSCULES) ──
r = suggest("sql", "SELECT n", SCHEMA);
check("SELECT n -> colonnes NOM/NUMCL", labels(r).includes("NOM") && labels(r).includes("NUMCL")
  && r.items[0].kind === "col");

// ── SQL : qualificateur alias. -> colonnes de la table ──
r = suggest("sql", "SELECT * FROM Voyage v WHERE v.", SCHEMA);
check("v. (alias Voyage) -> colonnes Voyage", JSON.stringify(labels(r)) === JSON.stringify(["IDV", "DATEDEP", "VILLEARR"]));

r = suggest("sql", "SELECT * FROM Voyage v, Reservation r WHERE r.i", SCHEMA);
check("r.i (alias Reservation) -> IDV", JSON.stringify(labels(r)) === JSON.stringify(["IDV"]));

r = suggest("sql", "SELECT ville FROM Client.", SCHEMA);
check("Client. (table réelle) -> colonnes Client", JSON.stringify(labels(r)) === JSON.stringify(["NUMCL", "NOM", "VILLE"]));

// ── Pas de complétion dans une chaîne non fermée ──
check("dans une chaîne -> aucune complétion", suggest("sql", "WHERE ville = 'MAR", SCHEMA, true).items.length === 0);
check("chaîne fermée -> complétion normale", suggest("sql", "WHERE ville = 'MAR' AND n", SCHEMA).items.length > 0);

// ── SQL : mot vide sans force -> rien ; avec force -> propositions ──
check("SELECT (espace) sans force -> vide", suggest("sql", "SELECT ", SCHEMA).items.length === 0);
check("SELECT (espace) avec force -> non vide", suggest("sql", "SELECT ", SCHEMA, true).items.length > 0);

// ── buildAliasMap ──
let m = buildAliasMap("SELECT * FROM Voyage V, Planning P WHERE V.idV = P.idV");
check("aliasMap virgule", m.v === "Voyage" && m.p === "Planning");
m = buildAliasMap("SELECT * FROM Voyage V INNER JOIN Reservation R ON V.idV = R.idV");
check("aliasMap JOIN", m.v === "Voyage" && m.r === "Reservation");

// ── Algèbre : opérateurs après := ──
r = suggest("algebra", "R1 := SEL", SCHEMA);
check("R1 := SEL -> SÉLECTION (graphie française)", labels(r)[0] === "SÉLECTION");
// Préfixe insensible aux accents et à la casse.
r = suggest("algebra", "R1 := SÉL", SCHEMA);
check("R1 := SÉL -> SÉLECTION", labels(r)[0] === "SÉLECTION" && r.word === "SÉL");
r = suggest("algebra", "R1 := diff", SCHEMA);
check("R1 := diff -> DIFFÉRENCE", labels(r)[0] === "DIFFÉRENCE");
// Affectation avec « = » : mêmes propositions qu'après « := ».
r = suggest("algebra", "R1 = SEL", SCHEMA);
check("R1 = SEL -> SÉLECTION", labels(r)[0] === "SÉLECTION");
r = suggest("algebra", "R1 := SELECTION (Client / ville = 'X')\nR2 = ", SCHEMA, true);
check("R2 = (force) -> opérateurs", labels(r).includes("PROJECTION") && r.items.every((i) => i.kind === "kw"));
// Mais « = » dans une condition reste une comparaison : côté droit = attribut (ou valeur libre).
r = suggest("algebra", "R1 = SELECTION (Client / ville = ", SCHEMA, true);
check("comparaison « = » -> attributs, pas d'opérateurs", eq(labels(r), ["NUMCL", "NOM", "VILLE"]));
r = suggest("algebra", "R1 = SELECTION (Client / ville != n", SCHEMA);
check("comparaison « != » + n -> NOM, NUMCL", eq(labels(r), ["NUMCL", "NOM"]));

// ── Primes dans les noms de relations (R'4.1) : pas pris pour des chaînes ──
r = suggest("algebra", "R'1 := PROJECTION (Voyage / idV, villeArr)\nR''2 = SÉLECTION (R'1 / ", SCHEMA, true);
check("relation R'1 -> ses attributs", eq(labels(r), ["IDV", "VILLEARR"]));
r = suggest("algebra", "R'1 := PROJECTION (Voyage / idV)\nR2 = UNION (R", SCHEMA);
check("relation R'1 proposée avec son prime", labels(r).includes("R'1"));
r = suggest("algebra", "R'1 = SÉLECTION (Voyage / villeArr = 'NICE' ET v", SCHEMA);
check("condition après un nom avec prime -> attributs", eq(labels(r), ["VILLEARR"]));
r = suggest("algebra", "R'1 = SEL", SCHEMA);
check("R'1 = SEL -> SÉLECTION", labels(r)[0] === "SÉLECTION");
check("vraie chaîne non fermée -> rien", suggest("algebra", "R'1 = SÉLECTION (Voyage / villeArr = 'NI", SCHEMA, true).items.length === 0);
check("R'1 + relation complète -> séparateur « / »",
  completionAction("algebra", "R'1 = SÉLECTION (VOYAGE", SCHEMA, true).text === "/");
// Flèche Unicode → dans RENOMMAGE : nouveau nom libre, puis schéma renommé suivi.
check("après → : nouveau nom libre", suggest("algebra", "R1 = RENOMMAGE (Voyage / idV → ", SCHEMA, true).items.length === 0);
r = suggest("algebra", "R1 = RENOMMAGE (Voyage / villeArr → dest)\nR2 = PROJECTION (R1 / ", SCHEMA, true);
check("RENOMMAGE avec → : schéma renommé", eq(labels(r), ["IDV", "DATEDEP", "DEST"]));

// ── Comparateurs ≠ ≤ ≥ : mêmes contextes que <> <= >= ──
for (const [sym, ascii] of [["≠", "<>"], ["≤", "<="], ["≥", ">="]]) {
  for (const [what, text] of [
    ["côté droit", (op) => `R1 = SELECTION (Client / ville ${op} `],
    ["côté droit collé", (op) => `R1 = SELECTION (Client / ville${op}n`],
    ["après valeur", (op) => `R1 = SELECTION (Client / numCl${op}3 `],
    ["après attribut comparé", (op) => `R1 = SELECTION (Client / ville${op}nom `],
    ["après chaîne collée", (op) => `R1 = SELECTION (Client / ville${op}'NICE' `],
    ["JOINTURE", (op) => `R1 = JOINTURE (Client, Reservation / numCl ${op} `],
  ]) {
    const got = labels(suggest("algebra", text(sym), SCHEMA, true));
    check(`${sym} (${what}) -> comme ${ascii}`,
      got.length > 0 && eq(got, labels(suggest("algebra", text(ascii), SCHEMA, true))));
  }
}

// ── Au-delà du premier argument (listes, conditions) ──
r = suggest("algebra", "R1 := PROJECTION (Voyage / idV, ", SCHEMA, true);
check("PROJECTION 2e attribut -> attributs (pas de relations)", eq(labels(r), ["IDV", "DATEDEP", "VILLEARR"]));
r = suggest("algebra", "R1 := PROJECTION (Voyage / idV, villeArr, d", SCHEMA);
check("PROJECTION 3e attribut -> DATEDEP", eq(labels(r), ["DATEDEP"]));
r = suggest("algebra", "R1 := RENOMMAGE (Voyage / idV -> id, ", SCHEMA, true);
check("RENOMMAGE 2e paire -> attributs", eq(labels(r), ["IDV", "DATEDEP", "VILLEARR"]));
r = suggest("algebra", "R1 := RENOMMAGE (Voyage / idV -> ", SCHEMA, true);
check("RENOMMAGE après -> : nouveau nom libre", r.items.length === 0);
check("RENOMMAGE 2e attribut complet -> séparateur ' -> '",
  completionAction("algebra", "R1 := RENOMMAGE (Voyage / idV -> id, villeArr", SCHEMA, true).text === " -> ");
r = suggest("algebra", "R1 := SELECTION (Voyage / villeArr = 'NICE' ET ", SCHEMA, true);
check("SÉLECTION après ET -> attributs (pas d'opérateurs)", eq(labels(r), ["IDV", "DATEDEP", "VILLEARR"]));
r = suggest("algebra", "R1 := SELECTION (Voyage / NON ", SCHEMA, true);
check("SÉLECTION après NON -> attributs", eq(labels(r), ["IDV", "DATEDEP", "VILLEARR"]));
r = suggest("algebra", "R1 := SELECTION (Voyage / villeArr = 'NICE' OU (idV > 3 ET v", SCHEMA);
check("sous-condition parenthésée -> attributs de la relation", eq(labels(r), ["VILLEARR"]));
r = suggest("algebra", "R1 := SELECTION (Voyage / villeArr = 'NICE' ", SCHEMA, true);
check("après une comparaison complète -> ET / OU", eq(labels(r), ["ET", "OU"]));
r = suggest("algebra", "R1 := SELECTION (Voyage / idV > 3 ", SCHEMA, true);
check("après un nombre -> ET / OU", eq(labels(r), ["ET", "OU"]));
r = suggest("algebra", "R1 := SELECTION (Voyage / (idV > 3 OU idV < 1) ", SCHEMA, true);
check("après une sous-condition fermée -> ET / OU", eq(labels(r), ["ET", "OU"]));
r = suggest("algebra", "R1 := SELECTION (Voyage / villeArr ", SCHEMA, true);
check("après un attribut (comparateur attendu) -> rien", r.items.length === 0);
r = suggest("algebra", "R1 := JOINTURE (Client, Reservation / numCl = ", SCHEMA, true);
check("JOINTURE côté droit -> attributs des deux relations", eq(labels(r), ["NUMCL", "NOM", "VILLE", "IDV", "DATERES"]));
r = suggest("algebra", "R1 := JOINTURE (Client, Reservation / numCl = numCl ", SCHEMA, true);
check("JOINTURE après une égalité -> ET seulement", eq(labels(r), ["ET"]));
r = suggest("algebra", "R1 := JOINTURE (Client, Reservation / numCl = numCl ET d", SCHEMA);
check("JOINTURE 2e condition -> attributs", eq(labels(r), ["DATERES"]));
r = suggest("algebra", "R1 := DIVISION (Reservation, ", SCHEMA, true);
check("DIVISION 2e relation -> relations", labels(r).includes("CLIENT") && r.items.every((i) => i.kind === "table" || i.kind === "rel"));
r = suggest("algebra", "R1 := PROJECTION (Voyage / idV)\nR2 := UNION (R1, ", SCHEMA, true);
check("UNION 2e relation -> relations dont R1", labels(r).includes("R1") && labels(r).includes("VOYAGE"));
r = suggest("algebra", "R1 := SELECTION (Voyage / idV > 3)\n", SCHEMA, true);
check("début de ligne (nom à affecter) -> rien", r.items.length === 0);
r = suggest("algebra", "R1 := SELECTION (Voyage / idV > 3) ", SCHEMA, true);
check("après l'expression fermée -> rien", r.items.length === 0);
check("parenthèse dans une chaîne ignorée",
  eq(labels(suggest("algebra", "R1 := SELECTION (Voyage / villeArr = '(' ET ", SCHEMA, true)), ["IDV", "DATEDEP", "VILLEARR"]));
// Opérateur accentué / affectation « = » : attributs de la bonne relation.
r = suggest("algebra", "R1 = SÉLECTION (Client / ", SCHEMA, true);
check("SÉLECTION (Client / -> attributs de Client",
  JSON.stringify(labels(r)) === JSON.stringify(["NUMCL", "NOM", "VILLE"]));
check("SÉLECTION (Client -> séparateur « / »", algebraAcceptSuffix("R1 = SÉLECTION (", "table") === "/");
r = suggest("algebra", "R1 = PROJECTION (Voyage / idV, villeArr)\nR2 = SÉLECTION (R1 / ", SCHEMA, true);
check("relation définie avec « = » -> ses attributs",
  JSON.stringify(labels(r)) === JSON.stringify(["IDV", "VILLEARR"]));
r = suggest("algebra", "R1 = PROJECTION (Voyage / idV)\nR2 = DIFFÉRENCE (", SCHEMA, true);
check("relation définie avec « = » proposée comme opérande", labels(r).includes("R1"));

// ── Algèbre : relations après ( (en MAJUSCULES) ──
r = suggest("algebra", "SELECTION (Vo", SCHEMA);
check("( Vo -> VOYAGE", labels(r).includes("VOYAGE") && r.items[0].kind === "table");

// ── Algèbre : attributs après / (en MAJUSCULES) ──
// Contextuel : SELECTION(Voyage/ ne propose QUE les attributs de Voyage (pas ceux de Client).
r = suggest("algebra", "SELECTION (Voyage / vi", SCHEMA);
check("/ vi -> VILLEARR (de Voyage), pas VILLE (de Client)", labels(r).includes("VILLEARR") && !labels(r).includes("VILLE"));

// ── Algèbre : séparateur inséré après une relation/attribut accepté ──
check("relation SELECTION -> /", algebraAcceptSuffix("SELECTION(", "table") === "/");
check("relation PROJECTION -> /", algebraAcceptSuffix("PROJECTION (", "table") === "/");
check("relation RENOMMAGE -> /", algebraAcceptSuffix("RENOMMAGE (", "table") === "/");
check("attribut RENOMMAGE -> ' -> '", algebraAcceptSuffix("RENOMMAGE (R1 / NUMAV", "col") === " -> ");
check("attribut SELECTION -> rien", algebraAcceptSuffix("SELECTION (AVION / ", "col") === "");
check("1re relation UNION -> ', '", algebraAcceptSuffix("UNION(", "table") === ", ");
check("2e relation JOINTURE -> ' / '", algebraAcceptSuffix("JOINTURE(A, ", "table") === " / ");
check("2e relation JOINTURE_NATURELLE -> rien", algebraAcceptSuffix("JOINTURE_NATURELLE(A, ", "table") === "");

// ── Bug reproduit : sur un nom DÉJÀ complet, ne pas « proposer NUMAV mais insérer -> ».
//    L'appel explicite doit renvoyer un SÉPARATEUR (insertion directe), jamais une liste
//    proposant le mot déjà tapé.
let a = completionAction("algebra", "RENOMMAGE(R1/VILLEARR", SCHEMA, true);
check("RENOMMAGE + attribut complet -> séparateur ' -> ' (pas de liste)", a.type === "separator" && a.text === " -> ");
a = completionAction("algebra", "SELECTION(VOYAGE", SCHEMA, true);
check("SELECTION + relation complète -> séparateur '/'", a.type === "separator" && a.text === "/");
a = completionAction("algebra", "SELECTION(VOYAGE", SCHEMA, true);
check("jamais de proposition égale au mot déjà tapé", a.type !== "list" || !a.items.some((i) => i.label === "VOYAGE"));
a = completionAction("algebra", "SELECTION(VO", SCHEMA, true);
check("nom partiel -> liste normale (propose VOYAGE)", a.type === "list" && a.items.some((i) => i.label === "VOYAGE"));
a = completionAction("algebra", "SELECTION(VOYAGE/VILLEARR", SCHEMA, true);
check("attribut complet sans séparateur (SELECTION) -> rien", a.type === "none");
a = completionAction("sql", "WHERE ville = 'MAR", SCHEMA, true);
check("dans une chaîne -> rien (action none)", a.type === "none");

// ── Après « / » : uniquement des attributs, jamais de connecteur (quel que soit l'opérateur) ──
for (const ctx of ["SELECTION (VOYAGE / ", "RENOMMAGE (R1 / ", "PROJECTION (R1 / ", "JOINTURE (A, B / "]) {
  check(`${ctx.trim()} -> attributs seuls`, !suggest("algebra", ctx, SCHEMA, true).items.some((i) => i.kind === "kw"));
}
// ── ET/OU/NON ne sont jamais proposés (ni en début d'expression) ──
check("début d'expression -> opérateurs relationnels sans ET/OU/NON",
  !suggest("algebra", "R1 := ", SCHEMA, true).items.some((i) => ["ET", "OU", "NON"].includes(i.label)));

// ── contextAttributes : attributs de l'opérande courant (table de base ET relation intermédiaire) ──
check("SELECTION(Voyage/ -> attributs de Voyage",
  eq(contextAttributes("R1 := SELECTION(Voyage/", SCHEMA), ["idV", "dateDep", "villeArr"]));
check("SELECTION(Client/ -> attributs de Client",
  eq(contextAttributes("R1 := SELECTION(Client/", SCHEMA), ["numCl", "nom", "ville"]));
// Relation intermédiaire : PROJECTION restreint le schéma.
check("PROJECTION puis SELECTION(R1/ -> attributs projetés",
  eq(contextAttributes("R1 := PROJECTION(Voyage/idV, dateDep)\nR2 := SELECTION(R1/", SCHEMA), ["idV", "dateDep"]));
// SELECTION préserve le schéma ; RENOMMAGE(R1/ voit donc les attributs de Voyage.
check("SELECTION puis RENOMMAGE(R1/ -> attributs de Voyage",
  eq(contextAttributes("R1 := SELECTION(Voyage/dateDep > '2020')\nR2 := RENOMMAGE(R1/", SCHEMA), ["idV", "dateDep", "villeArr"]));
// JOINTURE : la condition voit les attributs des deux relations.
check("JOINTURE(Voyage, Reservation/ -> attributs des deux", (() => {
  const a = contextAttributes("R1 := JOINTURE(Voyage, Reservation/", SCHEMA);
  return a.includes("dateDep") && a.includes("dateRes");
})());
// RENOMMAGE renomme le schéma résultant.
check("RENOMMAGE renomme le schéma suivi",
  eq(contextAttributes("R1 := RENOMMAGE(Voyage/villeArr -> destination)\nR2 := SELECTION(R1/", SCHEMA), ["idV", "dateDep", "destination"]));

// ── SQL contextuel : colonnes non qualifiées restreintes aux tables du FROM/JOIN ──
r = suggest("sql", "SELECT nom FROM Client WHERE ", SCHEMA, true);
check("WHERE après FROM Client -> colonnes de Client, pas de Voyage",
  labels(r).includes("NOM") && !labels(r).includes("DATEDEP"));
// Le FROM peut être APRÈS le curseur (liste du SELECT) : scope via la requête complète.
r = suggest("sql", "SELECT vi", SCHEMA, false, "SELECT vi FROM Voyage");
check("SELECT vi ... FROM Voyage -> VILLEARR (Voyage) pas VILLE (Client)",
  labels(r).includes("VILLEARR") && !labels(r).includes("VILLE"));
// Plusieurs tables -> union de leurs colonnes.
r = suggest("sql", "SELECT * FROM Client c, Voyage v WHERE ", SCHEMA, true);
check("FROM Client, Voyage -> colonnes des deux, pas de Reservation",
  labels(r).includes("NOM") && labels(r).includes("DATEDEP") && !labels(r).includes("DATERES"));
// Sans FROM connu -> repli sur toutes les colonnes.
r = suggest("sql", "SELECT ", SCHEMA, true);
check("SELECT sans FROM -> repli toutes colonnes", labels(r).includes("NOM") && labels(r).includes("DATEDEP"));

// ── Clause FROM : après FROM/virgule -> tables seules ; après une table -> jointures ──
r = suggest("sql", "SELECT * FROM Voyage, ", SCHEMA, true);
check("FROM Voyage, -> tables seules (aucun mot-clé)", r.items.length > 0 && r.items.every((i) => i.kind === "table"));
r = suggest("sql", "SELECT * FROM ", SCHEMA, true);
check("FROM (vide) -> tables seules", r.items.length > 0 && r.items.every((i) => i.kind === "table"));
r = suggest("sql", "SELECT * FROM Voyage ", SCHEMA, true);
check("FROM Voyage (après table) -> JOIN/WHERE, pas SELECT",
  labels(r).includes("JOIN") && labels(r).includes("WHERE") && !labels(r).includes("SELECT"));

// ── Position d'expression (SELECT, WHERE...) : colonnes + fonctions, pas de table ni clause ──
r = suggest("sql", "SELECT ", SCHEMA, true);
check("SELECT -> DISTINCT + fonctions, pas de table ni démarreur de clause",
  labels(r).includes("DISTINCT") && labels(r).includes("COUNT")
  && !r.items.some((i) => i.kind === "table") && !labels(r).includes("FROM") && !labels(r).includes("WHERE"));
r = suggest("sql", "SELECT ", SCHEMA, true, "SELECT  FROM Voyage");
check("SELECT list scopé Voyage -> colonnes de Voyage, pas de Client ni de table",
  labels(r).includes("VILLEARR") && !labels(r).includes("NOM") && !r.items.some((i) => i.kind === "table"));

// ── Après une colonne dans un WHERE : comparateurs + prédicats (pas de colonnes) ──
r = suggest("sql", "SELECT * FROM Voyage WHERE villeArr ", SCHEMA, true);
check("WHERE colonne -> comparateurs + IN/LIKE/IS, pas de colonne ni DISTINCT",
  labels(r).includes("=") && labels(r).includes("IN") && labels(r).includes("IS")
  && !labels(r).includes("IDV") && !labels(r).includes("DISTINCT"));
r = suggest("sql", "SELECT * FROM Voyage WHERE ", SCHEMA, true);
check("WHERE (début) -> colonnes, pas de comparateur",
  labels(r).includes("VILLEARR") && !labels(r).includes("="));
// ON et HAVING : même logique que WHERE.
r = suggest("sql", "SELECT * FROM Voyage v JOIN Reservation r ON r.idV ", SCHEMA, true);
check("ON colonne -> comparateurs", labels(r).includes("=") && labels(r).includes("IN"));
// HAVING après un agrégat COUNT(*) -> comparateurs (jeton précédent ')').
r = suggest("sql", "SELECT idV FROM Voyage GROUP BY idV HAVING COUNT(*) ", SCHEMA, true);
check("HAVING COUNT(*) -> comparateurs", labels(r).includes("=") && labels(r).includes(">"));
// Après une valeur -> connecteurs AND/OR (pas de colonnes ni comparateurs).
r = suggest("sql", "SELECT * FROM Voyage WHERE villeArr = 'NICE' ", SCHEMA, true);
check("après valeur -> AND/OR seulement", labels(r).includes("AND") && labels(r).includes("OR")
  && !labels(r).includes("=") && !labels(r).includes("IDV"));
// GROUP BY / ORDER BY : colonnes + fonctions (+ ASC/DESC), pas DISTINCT/AS.
r = suggest("sql", "SELECT * FROM Voyage GROUP BY ", SCHEMA, true);
check("GROUP BY -> colonnes, pas de DISTINCT", labels(r).includes("VILLEARR") && !labels(r).includes("DISTINCT"));
r = suggest("sql", "SELECT * FROM Voyage ORDER BY ", SCHEMA, true);
check("ORDER BY -> colonnes + ASC/DESC", labels(r).includes("VILLEARR") && labels(r).includes("ASC") && labels(r).includes("DESC"));

// ── Limite 1 : le ')' d'un IN(...) / sous-requête -> AND/OR (pas comparateur) ──
r = suggest("sql", "SELECT * FROM Voyage WHERE idV IN (SELECT numCl FROM Client) ", SCHEMA, true);
check("après IN(sous-requête) -> AND/OR, pas de comparateur",
  labels(r).includes("AND") && labels(r).includes("OR") && !labels(r).includes("="));
// mais le ')' d'un agrégat reste un opérande -> comparateur
r = suggest("sql", "SELECT idV FROM Voyage GROUP BY idV HAVING SUM(idV) ", SCHEMA, true);
check("après agrégat SUM(...) -> comparateur", labels(r).includes("=") && !labels(r).includes("AND"));

// ── Limite 2 : la portée d'une sous-requête sœur ne fuit pas dans la requête englobante ──
r = suggest("sql", "SELECT * FROM Voyage WHERE idV IN (SELECT numCl FROM Client) AND ", SCHEMA, true);
check("après une sous-requête sœur -> colonnes de Voyage seulement (pas Client)",
  labels(r).includes("VILLEARR") && !labels(r).includes("NOM"));
// dans une sous-requête, sa table est en portée (+ englobante pour corrélation)
r = suggest("sql", "SELECT * FROM Voyage WHERE idV IN (SELECT numCl FROM Client WHERE n", SCHEMA, true);
check("dans la sous-requête -> colonnes de Client visibles", labels(r).includes("NOM"));

// ── Produit cartésien et condition sur plusieurs lignes ──
check("R1 := PROD -> PRODUIT", labels(suggest("algebra", "R1 := PROD", SCHEMA))[0] === "PRODUIT");
check("1re relation PRODUIT -> ', '", algebraAcceptSuffix("PRODUIT(", "table") === ", ");
check("2e relation PRODUIT -> rien", algebraAcceptSuffix("PRODUIT(A, ", "table") === "");
check("schéma d'un PRODUIT : attributs des deux relations",
  eq(contextAttributes("R1 := PRODUIT (Client, Voyage)\nR2 := PROJECTION (R1 / ", SCHEMA),
    [...SCHEMA.columns.Client, ...SCHEMA.columns.Voyage]));
check("condition continuée à la ligne -> attribut",
  eq(labels(suggest("algebra", "R1 = SÉLECTION (Voyage / villeArr = 'X' ET\n  v", SCHEMA)), ["VILLEARR"]));
check("ligne vide dans une condition -> attributs, pas de nom de relation",
  labels(suggest("algebra", "R1 = SÉLECTION (Voyage / villeArr = 'X' ET\n  ", SCHEMA, true)).includes("VILLEARR"));
check("relation définie sur plusieurs lignes -> ses attributs",
  eq(contextAttributes("R0 = PROJECTION (Voyage / idV, villeArr)\nR1 = SÉLECTION (R0 / idV = 1 ET\n villeArr = 'X')\nR2 = PROJECTION (R1 / ", SCHEMA),
    ["idV", "villeArr"]));

// ── SQL : début d'instruction (bac à sable R2.06 : « SE » ne proposait que la colonne SEXE) ──
const SB = { ...SCHEMA, columns: { ...SCHEMA.columns, Client: [...SCHEMA.columns.Client, "sexe"] },
  allColumns: [...SCHEMA.allColumns, "sexe"] };
check("début : SE -> SELECT seul, pas la colonne SEXE", eq(labels(suggest("sql", "SE", SB)), ["SELECT"]));
check("début : sel (minuscules) -> SELECT", eq(labels(suggest("sql", "sel", SCHEMA)), ["SELECT"]));
check("début, après espaces et ligne vide -> SELECT", eq(labels(suggest("sql", "\n  SE", SB)), ["SELECT"]));
check("début forcé : SELECT en tête, puis LDD/LMD, sans colonne",
  labels(suggest("sql", "", SCHEMA, true))[0] === "SELECT"
  && ["INSERT", "UPDATE", "DELETE", "CREATE", "ROLLBACK"].every((k) => labels(suggest("sql", "", SCHEMA, true)).includes(k))
  && suggest("sql", "", SCHEMA, true).items.every((i) => i.kind === "kw"));
check("début : UP -> UPDATE (pas la fonction UPPER)", eq(labels(suggest("sql", "UP", SCHEMA)), ["UPDATE"]));
check("après « ; » -> nouvelle instruction", eq(labels(suggest("sql", "SELECT * FROM Client;\nSE", SB)), ["SELECT"]));
check("« ; » dans une chaîne ne coupe pas l'instruction",
  labels(suggest("sql", "SELECT * FROM Client WHERE nom = 'a;b' AND n", SCHEMA)).includes("NOM"));
check("« ; » dans un commentaire ne coupe pas l'instruction",
  labels(suggest("sql", "SELECT * -- a;b\nFROM Cl", SCHEMA)).includes("CLIENT"));
r = suggest("sql", "SELECT * FROM Voyage;\nSELECT * FROM Client WHERE n", SCHEMA);
check("2e instruction : portée de son FROM seulement", labels(r).includes("NOM") && !labels(r).includes("IDV"));
r = suggest("sql", "SELECT * FROM Client;\nSELECT n", SCHEMA, false, "SELECT * FROM Client;\nSELECT n FROM Voyage;");
check("2e instruction : FROM après le curseur, pas celui de la 1re", !labels(r).includes("NOM"));
check("start absolu après « ; »", suggest("sql", "SELECT 1 FROM Client;\nSE", SB).start === 22);
check("sous-requête : ( SE -> SELECT", labels(suggest("sql", "SELECT * FROM Client WHERE numCl IN (SE", SB)).includes("SELECT"));
check("après UNION -> SELECT", eq(labels(suggest("sql", "SELECT nom FROM Client UNION SE", SB)), ["SELECT"]));
check("après MINUS -> SELECT", eq(labels(suggest("sql", "SELECT nom FROM Client MINUS SE", SB)), ["SELECT"]));
check("INSERT I -> INTO", eq(labels(suggest("sql", "INSERT I", SCHEMA)), ["INTO"]));
check("INSERT INTO Cl -> CLIENT", eq(labels(suggest("sql", "INSERT INTO Cl", SCHEMA)), ["CLIENT"]));
check("UPDATE Cl -> CLIENT", eq(labels(suggest("sql", "UPDATE Cl", SCHEMA)), ["CLIENT"]));
check("UPDATE Client S -> SET", eq(labels(suggest("sql", "UPDATE Client S", SCHEMA)), ["SET"]));
check("UPDATE Client SET v -> colonnes de Client", eq(labels(suggest("sql", "UPDATE Client SET v", SCHEMA)), ["VILLE"]));
check("DELETE F -> FROM", eq(labels(suggest("sql", "DELETE F", SCHEMA)), ["FROM"]));
check("CREATE V -> VIEW", eq(labels(suggest("sql", "CREATE V", SCHEMA)), ["VIEW"]));
check("DROP TABLE Cl -> CLIENT", eq(labels(suggest("sql", "DROP TABLE Cl", SCHEMA)), ["CLIENT"]));
// Relecture PR #54 : mots-clés LDD seulement en tête d'instruction ; commentaires ignorés.
check("ON DELETE (contrainte) -> pas FROM",
  !labels(suggest("sql", "CREATE TABLE T (x INT REFERENCES Client ON DELETE ", SCHEMA, true)).includes("FROM"));
check("ALTER TABLE Client DROP -> pas TABLE/VIEW",
  !labels(suggest("sql", "ALTER TABLE Client DROP ", SCHEMA, true)).includes("VIEW"));
check("commentaire -- en tête -> SELECT", eq(labels(suggest("sql", "-- Q1\nSE", SB)), ["SELECT"]));
check("commentaire après « ; » -> SELECT", eq(labels(suggest("sql", "SELECT * FROM Client; -- suite\nSE", SB)), ["SELECT"]));
check("commentaire puis UPDATE Client S -> SET", eq(labels(suggest("sql", "-- note\nUPDATE Client S", SCHEMA)), ["SET"]));
check("commentaire bloc en tête -> SELECT", eq(labels(suggest("sql", "/* Q1 */ SE", SB)), ["SELECT"]));
check("« ; » dans /* */ ne coupe pas",
  labels(suggest("sql", "SELECT * /* a;b */ FROM Cl", SCHEMA)).includes("CLIENT"));
check("dans un commentaire -> rien", suggest("sql", "-- SE", SB).items.length === 0);
check("apostrophe dans un commentaire -> SELECT", eq(labels(suggest("sql", "-- l'étudiant\nSE", SB)), ["SELECT"]));
check("completionAction : apostrophe dans un commentaire -> SELECT",
  eq(completionAction("sql", "-- l'étudiant\nSE", SB).items?.map((i) => i.label), ["SELECT"]));
check("Ctrl+Espace dans un commentaire -> rien", suggest("sql", "-- SE", SB, true).items.length === 0
  && suggest("sql", "/* a ", SB, true).items.length === 0 && suggest("sql", "-- a\n", SB, true).items.length > 0);
check("CREATE OR REPLACE V -> VIEW", eq(labels(suggest("sql", "CREATE OR REPLACE V", SCHEMA)), ["VIEW"]));
check("CREATE OR R -> REPLACE", eq(labels(suggest("sql", "CREATE OR R", SCHEMA)), ["REPLACE"]));
// ── Mots-clés de la clause suivante (TD R2.06 : « SELECT * FR » ne proposait pas FROM) ──
const has = (t, k) => labels(suggest("sql", t, SCHEMA)).includes(k);
check("SELECT * FR -> FROM", eq(labels(suggest("sql", "SELECT * FR", SCHEMA)), ["FROM"]));
check("SELECT nom F -> FROM", has("SELECT nom F", "FROM"));
check("SELECT nom, F -> pas FROM (élément attendu)", !has("SELECT nom, F", "FROM"));
check("SELECT DISTINCT F -> pas FROM", !has("SELECT DISTINCT F", "FROM"));
check("SELECT COUNT(*) F -> FROM", has("SELECT COUNT(*) F", "FROM"));
check("SELECT liste : colonnes toujours d'abord", suggest("sql", "SELECT n", SCHEMA).items[0].kind === "col");
check("WHERE … valeur GR -> GROUP", has("SELECT * FROM Client WHERE ville = 'X' GR", "GROUP"));
check("WHERE … valeur O -> OR, ORDER", has("SELECT * FROM Client WHERE numCl = 1 O", "OR") && has("SELECT * FROM Client WHERE numCl = 1 O", "ORDER"));
check("WHERE … ) M -> MINUS", has("SELECT * FROM Client WHERE numCl IN (1, 2) M", "MINUS"));
check("WHERE début : pas GROUP", !has("SELECT * FROM Client WHERE GR", "GROUP"));
check("GROUP B -> BY", eq(labels(suggest("sql", "SELECT * FROM Client GROUP B", SCHEMA)), ["BY"]));
check("ORDER B -> BY", eq(labels(suggest("sql", "SELECT * FROM Client ORDER B", SCHEMA)), ["BY"]));
check("GROUP BY ville H -> HAVING", has("SELECT ville FROM Client GROUP BY ville H", "HAVING"));
check("GROUP BY ville O -> ORDER", has("SELECT ville FROM Client GROUP BY ville O", "ORDER"));
check("GROUP BY v -> colonnes (VILLE)", has("SELECT ville FROM Client GROUP BY v", "VILLE"));
check("ORDER BY nom F -> FETCH", has("SELECT * FROM Client ORDER BY nom F", "FETCH"));
check("ORDER BY nom : pas HAVING", !has("SELECT * FROM Client ORDER BY nom H", "HAVING"));
check("HAVING … valeur O -> ORDER", has("SELECT ville FROM Client GROUP BY ville HAVING COUNT(*) > 1 O", "ORDER"));
check("FROM Client U -> UNION", has("SELECT * FROM Client U", "UNION"));
check("FROM Client M -> MINUS", has("SELECT * FROM Client M", "MINUS"));
check("ON … valeur W -> WHERE", has("SELECT * FROM Client c JOIN Voyage v ON c.numCl = 1 W", "WHERE"));
check("ON … valeur J -> JOIN", has("SELECT * FROM Client c JOIN Voyage v ON c.numCl = 1 J", "JOIN"));
// ── Agrégats : interdits dans WHERE et ON (ORA-00934), proposés dans SELECT, HAVING, ORDER BY ──
const AGG = ["COUNT", "SUM", "AVG", "MIN", "MAX"];
const lbl = (t) => labels(suggest("sql", t, SCHEMA, true));
check("WHERE -> pas d'agrégat", !AGG.some((f) => lbl("SELECT * FROM Client WHERE ").includes(f)));
check("WHERE -> fonctions de ligne", ["UPPER", "SUBSTR", "ROUND"].every((f) => lbl("SELECT * FROM Client WHERE ").includes(f)));
check("WHERE … AND -> pas d'agrégat", !lbl("SELECT * FROM Client WHERE numCl = 1 AND ").includes("COUNT"));
check("ON -> pas d'agrégat", !lbl("SELECT * FROM Client c JOIN Voyage v ON ").includes("MAX"));
check("HAVING -> agrégats", AGG.every((f) => lbl("SELECT ville FROM Client GROUP BY ville HAVING ").includes(f)));
check("SELECT -> agrégats", lbl("SELECT ").includes("COUNT"));
check("ORDER BY -> agrégats", lbl("SELECT ville FROM Client GROUP BY ville ORDER BY ").includes("COUNT"));
check("sous-requête du WHERE : son SELECT propose les agrégats",
  lbl("SELECT * FROM Voyage WHERE idV > (SELECT ").includes("AVG"));
check("WHERE : COUNT(*) reste reconnu comme opérande",
  lbl("SELECT * FROM Client WHERE COUNT(*) ").includes("="));
check("TD inchangé : SELECT n -> colonnes", labels(suggest("sql", "SELECT n", SCHEMA)).includes("NOM"));

// ── Liste périmée : le curseur a quitté le mot pour lequel elle a été ouverte ──
// (signalé par des étudiants : la proposition s'écrivait à l'endroit du clic, loin du mot)
{
  const text = "SELECT nom FROM Cl WHERE ville = 'AIX'";
  const anchor = text.indexOf("Cl");
  const end = anchor + 2;
  check("liste valide : curseur au bout du mot", anchorStillValid("sql", text, end, anchor, SCHEMA));
  check("liste valide : curseur dans le mot", anchorStillValid("sql", text, anchor + 1, anchor, SCHEMA));
  check("liste valide : liste vide ouverte par Ctrl+Espace", anchorStillValid("sql", "SELECT ", 7, 7, SCHEMA));
  check("liste périmée : curseur dans un autre mot", !anchorStillValid("sql", text, text.indexOf("ville") + 3, anchor, SCHEMA));
  check("liste périmée : curseur avant le mot", !anchorStillValid("sql", text, 3, anchor, SCHEMA));
  check("liste périmée : curseur après une espace", !anchorStillValid("sql", text, end + 1, anchor, SCHEMA));
  check("liste périmée : curseur en fin de texte", !anchorStillValid("sql", text, text.length, anchor, SCHEMA));
  const alg = "R1 = SELECTION(Vol / vil";
  check("algèbre : liste valide", anchorStillValid("algebra", alg, alg.length, alg.length - 3, SCHEMA));
  check("acceptEdit : remplace le mot", eq(acceptEdit("sql", text, end, anchor, { label: "CLIENT", kind: "table" }, SCHEMA), { start: anchor, end, text: "CLIENT" }));
  check("acceptEdit : liste périmée -> null", acceptEdit("sql", text, 3, anchor, { label: "CLIENT", kind: "table" }, SCHEMA) === null);
  const relEdit = acceptEdit("algebra", "R1 = SELECTION(Vo", 17, 15, { label: "Vol", kind: "rel" }, SCHEMA);
  check("acceptEdit : séparateur d'algèbre ajouté", relEdit && relEdit.text === "Vol" + algebraAcceptSuffix("R1 = SELECTION(", "rel") && relEdit.start === 15 && relEdit.end === 17);
  check("algèbre : curseur dans un autre mot", !anchorStillValid("algebra", alg, 2, alg.length - 3, SCHEMA));
}

// ── Touches, liste ouverte ou fermée (completionKey) ──
{
  const k = (key, o = {}) => completionKey(key, { open: true, ...o });
  check("fermée : Ctrl+Espace ouvre", completionKey(" ", { ctrl: true }) === "open");
  check("fermée : Cmd+Espace (code) ouvre", completionKey("Unidentified", { meta: true, code: "Space" }) === "open");
  check("fermée : Espace seul ne fait rien", completionKey(" ") === null);
  check("fermée : Entrée ne fait rien", completionKey("Enter") === null);
  check("fermée : Tab ne fait rien (l'éditeur indente)", completionKey("Tab") === null);
  check("ouverte : ↓ parcourt", k("ArrowDown") === "next");
  check("ouverte : ↑ parcourt", k("ArrowUp") === "prev");
  check("ouverte : Entrée accepte", k("Enter") === "accept");
  check("ouverte : Tab accepte", k("Tab") === "accept");
  check("ouverte : Ctrl+Entrée ferme et exécute", k("Enter", { ctrl: true }) === "close");
  check("ouverte : Cmd+Entrée ferme et exécute", k("Enter", { meta: true }) === "close");
  for (const mod of ["shift", "ctrl", "meta", "alt"]) {
    check(`ouverte : ${mod}+Tab ferme sans accepter`, k("Tab", { [mod]: true }) === "close");
  }
  for (const key of ["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]) {
    check(`ouverte : ${key} ferme`, k(key) === "close");
    check(`ouverte : Maj+${key} (sélection) ferme`, k(key, { shift: true }) === "close");
  }
  check("ouverte : Échap ferme et prend la touche", k("Escape") === "dismiss");
  check("ouverte : une lettre suit la frappe", k("a") === null);
  check("ouverte : Retour arrière suit la frappe", k("Backspace") === null);
}

// Noms entre guillemets (session : "d e", "MiXeD") : proposés entre guillemets, casse gardée ;
// le guillemet déjà tapé fait partie du mot remplacé.
const QUOTED = { tables: ["d e", "MiXeD", "T2"], columns: { "d e": ["c d", "X"], MiXeD: ["Col"], T2: ["COL"] },
  allColumns: ["c d", "X", "Col", "COL"], quoted: ["d e", "c d", "MiXeD", "Col"] };
r = suggest("sql", "SELECT * FROM d", QUOTED);
check("nom avec espace proposé entre guillemets", labels(r).includes('"d e"') && r.start === 14, [labels(r), r.start]);
r = suggest("sql", 'SELECT * FROM "d', QUOTED);
check("guillemet déjà tapé", labels(r).includes('"d e"') && r.start === 14, [labels(r), r.start]);
r = suggest("sql", "SELECT * FROM Mi", QUOTED);
check("nom mixte gardé", labels(r).includes('"MiXeD"'), labels(r));
r = suggest("sql", "SELECT * FROM T", QUOTED);
check("nom ordinaire en majuscules", labels(r).includes("T2"), labels(r));
r = suggest("sql", "SELECT c", QUOTED, false, 'SELECT c FROM "d e"');
check("colonne avec espace", labels(r).includes('"c d"'), labels(r));
const inString = `SELECT * FROM "d e" WHERE X = 'x"y' AND "c`;
r = suggest("sql", inString, QUOTED, false, inString);
check("guillemet d'une chaîne non compté", labels(r).includes('"c d"') && r.start === inString.length - 2, [labels(r), r.start]);

console.log(`${pass}/${pass + fail} OK - logique d'autocomplétion contextuelle`);
process.exit(fail === 0 ? 0 : 1);
