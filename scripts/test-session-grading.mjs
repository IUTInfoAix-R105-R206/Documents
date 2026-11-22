// test-session-grading.mjs - notation des questions LDD/LMD d'un site généré, sur des
// réponses d'étudiant : formes différentes du corrigé mais justes, erreurs plausibles,
// et blocage tant qu'un prérequis n'est pas réussi. Utilise les fichiers LIVRÉS du site.
//   node scripts/test-session-grading.mjs output/web/r206-td1
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const site = resolve(process.argv[2] ?? "output/web/r206-td1");
const SQL = await createRequire(import.meta.url)(resolve(site, "vendor/sqljs/sql-wasm.js"))(
  { locateFile: () => resolve(site, "vendor/sqljs/sql-wasm.wasm") });
const { runSessionAnswer, gradeSession, missingPrerequisites } = await import(resolve(site, "js/session-grade.js"));
const questions = JSON.parse(readFileSync(resolve(site, "questions.json"), "utf8"));
const data = readFileSync(resolve(site, questions.database.oracleFile), "utf8");
const byId = new Map(questions.sections.flatMap((s) => s.items).filter((i) => i.session).map((i) => [i.id, i]));

// Réponses justes de l'étudiant aux prérequis (elles-mêmes vérifiées ci-dessous).
const GOOD = {
  q11: "ALTER TABLE Planning ADD tarifEnf NUMBER(6,2);\nALTER TABLE Reservation ADD nbEnf NUMBER(2);",
  q15: `CREATE TABLE Capacite (hotel VARCHAR2(20), typeC VARCHAR2(15), nbCh NUMBER(3),
  PRIMARY KEY (hotel, typeC),
  CHECK (typeC IN ('SIMPLE', 'DOUBLE', 'DOUBLE LUXE', 'SUITE', 'SUITE JUNIOR', 'SUITE PRESTIGE')));`,
  q16: `UPDATE Reservation SET nbEnf = 2 WHERE numCl = 2103;
UPDATE Reservation SET nbEnf = 1 WHERE numCl = (SELECT numCl FROM Client WHERE nom = 'JAROLIM' AND prenom = 'THOMAS');`,
  q19: `CREATE TABLE AncienneReservation (numCl NUMBER(6), idV NUMBER(6), dateDep DATE, nbPers NUMBER(2),
  dateArch DATE, nbEnf NUMBER(2), CONSTRAINT pk_AR PRIMARY KEY (numCl, idV, dateDep));`,
};
const INSERTS = [["ANTIQUE", "SIMPLE", 10], ["ANTIQUE", "DOUBLE", 75], ["ANTIQUE", "DOUBLE LUXE", 12],
  ["ANTIQUE", "SUITE", 5], ["ELIAS BEACH", "DOUBLE", 83], ["ELIAS BEACH", "SUITE", 27], ["OLD BRIDGE", "SIMPLE", 25],
  ["OLD BRIDGE", "DOUBLE", 75], ["SAFARI JAMBO", "SIMPLE", 32], ["SAFARI JAMBO", "DOUBLE", 100],
  ["TRANSATLANTIQUE", "DOUBLE", 200], ["BAMBURI", "DOUBLE", 150]];
const values = (rows) => rows.map(([h, t, n]) => `INSERT INTO Capacite VALUES ('${h}', '${t}', ${n});`).join("\n");
const ARCHIVE = `INSERT INTO AncienneReservation SELECT numCl, idV, dateDep, nbPers, SYSDATE, nbEnf
  FROM Reservation WHERE dateRes < TO_DATE('2004-01-01', 'YYYY-MM-DD');`;
const PURGE = "DELETE FROM Reservation WHERE dateRes < TO_DATE('2004-01-01', 'YYYY-MM-DD');";

const CASES = [
  ["q11", true, "deux ALTER sans parenthèses", GOOD.q11],
  ["q11", true, "un seul ALTER par table, avec DESCRIBE", "alter table planning add (tarifenf number(6,2));\nalter table reservation add (nbenf number(2,0));\nDESCRIBE Planning"],
  ["q11", false, "un seul attribut", "ALTER TABLE Planning ADD (tarifEnf NUMBER(6,2));"],
  ["q11", false, "mauvais type", "ALTER TABLE Planning ADD (tarifEnf VARCHAR2(6));\nALTER TABLE Reservation ADD (nbEnf NUMBER(2));"],
  ["q11", false, "erreur de syntaxe", "ALTER TABLE Planning ADD COLUMN tarifEnf NUMBER(6,2);\nALTER TABLE Reservation ADD COLUMN nbEnf NUMBER(2);"],
  ["q12", true, "minuscules et espaces", "alter table OptionV modify ( libelle varchar2(40) );"],
  ["q12", true, "VARCHAR au lieu de VARCHAR2", "ALTER TABLE OptionV MODIFY libelle VARCHAR(40);"],
  ["q12", false, "taille 30", "ALTER TABLE OptionV MODIFY (libelle VARCHAR2(30));"],
  ["q13", true, "OR au lieu de IN, autre nom, insertion refusée", "ALTER TABLE Client ADD CONSTRAINT c CHECK (categorie = 'BON' OR categorie = 'PRIVILEGIE');\nINSERT INTO Client (numCl, nom, prenom, categorie) VALUES (666, 'X', 'Y', 'MAUVAIS');"],
  ["q13", true, "sans nom de contrainte", "ALTER TABLE Client ADD CHECK (categorie IN ('PRIVILEGIE', 'BON'));"],
  ["q13", false, "liste trop large", "ALTER TABLE Client ADD (CONSTRAINT c CHECK (categorie IN ('BON', 'PRIVILEGIE', 'MAUVAIS')));"],
  ["q13", false, "insertion invalide acceptée faute de contrainte", "INSERT INTO Client (numCl, nom, prenom, categorie) VALUES (666, 'X', 'Y', 'MAUVAIS');"],
  ["q13", false, "rien", "SELECT * FROM Client"],
  ["q14", true, "IN au lieu de BETWEEN", "ALTER TABLE Voyage ADD CONSTRAINT c CHECK (nbEtoiles IN (3, 4, 5));"],
  ["q14", true, "deux inégalités", "ALTER TABLE Voyage ADD CONSTRAINT c CHECK (nbEtoiles >= 3 AND nbEtoiles <= 5);"],
  ["q14", false, "borne basse oubliée", "ALTER TABLE Voyage ADD CONSTRAINT c CHECK (nbEtoiles <= 5);"],
  ["q14", false, "borne haute exclue", "ALTER TABLE Voyage ADD CONSTRAINT c CHECK (nbEtoiles > 2 AND nbEtoiles < 5);"],
  ["q15", true, "contraintes en ligne", GOOD.q15],
  ["q15", true, "contraintes nommées, ordre différent", `CREATE TABLE Capacite (
  hotel VARCHAR2(20), typeC VARCHAR2(15), nbCh NUMBER(3,0),
  CONSTRAINT ck_t CHECK (typeC IN ('SUITE PRESTIGE', 'SUITE JUNIOR', 'SUITE', 'DOUBLE LUXE', 'DOUBLE', 'SIMPLE')),
  CONSTRAINT pk_c PRIMARY KEY (hotel, typeC));`],
  ["q15", false, "clé primaire sur l'hôtel seul", "CREATE TABLE Capacite (hotel VARCHAR2(20) PRIMARY KEY, typeC VARCHAR2(15), nbCh NUMBER(3), CHECK (typeC IN ('SIMPLE', 'DOUBLE', 'DOUBLE LUXE', 'SUITE', 'SUITE JUNIOR', 'SUITE PRESTIGE')));"],
  ["q15", false, "type de chambre oublié", "CREATE TABLE Capacite (hotel VARCHAR2(20), typeC VARCHAR2(15), nbCh NUMBER(3), PRIMARY KEY (hotel, typeC), CHECK (typeC IN ('SIMPLE', 'DOUBLE', 'SUITE', 'SUITE JUNIOR', 'SUITE PRESTIGE')));"],
  ["q15", false, "sans contrainte de domaine", "CREATE TABLE Capacite (hotel VARCHAR2(20), typeC VARCHAR2(15), nbCh NUMBER(3), PRIMARY KEY (hotel, typeC));"],
  ["q15", false, "CREATE TABLE AS SELECT (non simulé)", "CREATE TABLE Capacite AS SELECT hotel FROM Voyage;"],
  ["q16", true, "un seul UPDATE avec CASE", "UPDATE Reservation SET nbEnf = CASE WHEN numCl = 2103 THEN 2 ELSE 1 END WHERE numCl = 2103 OR numCl IN (SELECT numCl FROM Client WHERE nom = 'JAROLIM' AND prenom = 'THOMAS');"],
  ["q16", true, "forme du corrigé", GOOD.q16],
  ["q16", false, "WHERE oublié", "UPDATE Reservation SET nbEnf = 2;"],
  ["q17", true, "multiplication", "UPDATE Planning SET tarifEnf = tarif * 0.5;"],
  ["q17", false, "tarif écrasé", "UPDATE Planning SET tarif = tarif / 2;"],
  ["q18", true, "douze INSERT", values(INSERTS)],
  ["q18", true, "INSERT multiples puis COMMIT", `INSERT INTO Capacite (hotel, typeC, nbCh) VALUES ${INSERTS.map(([h, t, n]) => `('${h}', '${t}', ${n})`).join(", ")};\nCOMMIT;`],
  ["q18", false, "une ligne oubliée", values(INSERTS.slice(1))],
  ["q18", false, "un nombre faux", values([["ANTIQUE", "SIMPLE", 11], ...INSERTS.slice(1)])],
  ["q19", true, "forme sans contrainte nommée", GOOD.q19],
  ["q19", false, "colonnes dans un autre ordre", "CREATE TABLE AncienneReservation (numCl NUMBER(6), idV NUMBER(6), dateDep DATE, dateArch DATE, nbPers NUMBER(2), nbEnf NUMBER(2), PRIMARY KEY (numCl, idV, dateDep));"],
  ["q19", false, "sans clé primaire", "CREATE TABLE AncienneReservation (numCl NUMBER(6), idV NUMBER(6), dateDep DATE, nbPers NUMBER(2), dateArch DATE, nbEnf NUMBER(2));"],
  ["q20", true, "bloc BEGIN … END", `BEGIN\n  ${ARCHIVE}\n  ${PURGE}\nEND;\n/`],
  ["q20", true, "sans bloc, avec COMMIT", `${ARCHIVE}\n${PURGE}\nCOMMIT;`],
  ["q20", true, "date d'archivage tronquée au jour", ARCHIVE.replace("SYSDATE", "TRUNC(SYSDATE)") + `\n${PURGE}`],
  ["q20", false, "DELETE oublié", ARCHIVE],
  ["q20", false, "ROLLBACK final", `${ARCHIVE}\n${PURGE}\nROLLBACK;`],
  ["q20", false, "réservations de 2004 archivées aussi", ARCHIVE.replace("2004-01-01", "2005-01-01") + "\n" + PURGE.replace("2004-01-01", "2005-01-01")],
];

let pass = 0, fail = 0;
for (const [id, wanted, what, answer] of CASES) {
  const q = byId.get(id);
  const prefix = q.session.requires.map((r) => GOOD[r]);
  const run = runSessionAnswer(SQL, data, prefix, answer, q.session.probes);
  const g = await gradeSession(q, run);
  if (g.exact === wanted) pass++;
  else {
    fail++;
    const errors = run.steps.filter((s) => s.error).map((s) => s.error.slice(0, 60));
    console.log(`  ✗ ${id} « ${what} » : ${g.exact ? "acceptée" : "refusée"}, attendu ${wanted ? "acceptée" : "refusée"}`,
      JSON.stringify({ ...g, errors }));
  }
}

// Blocage : une question ne se débloque que si tous ses prérequis sont exacts.
const lock = [
  ["q20", [], ["q11", "q16", "q19"]],
  ["q20", ["q11", "q19"], ["q16"]],
  ["q20", ["q11", "q16", "q19"], []],
  ["q18", ["q11"], ["q15"]],
  ["q13", [], []],
];
for (const [id, done, left] of lock) {
  const got = missingPrerequisites(byId.get(id), (r) => done.includes(r));
  if (JSON.stringify(got) === JSON.stringify(left)) pass++;
  else { fail++; console.log(`  ✗ blocage de ${id} avec ${done} : ${got}, attendu ${left}`); }
}

console.log(`${pass}/${pass + fail} OK - notation LDD/LMD : ${CASES.length} réponses, ${lock.length} blocages`);
process.exit(fail === 0 ? 0 : 1);
