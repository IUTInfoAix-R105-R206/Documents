// test-error-explain.mjs - messages d'erreur montrés aux étudiants (templates/web-td/js/error-explain.js) :
// pour chaque erreur typique, le texte complet (code et message d'Oracle, puis explication en
// français), par les deux chemins des pages : engine.runQuery (questions SQL) et Session
// (questions LDD/LMD, bacs à sable). Les codes ont été relevés sous Oracle 23ai ; la session
// compare en plus ses codes à Oracle (make verify-oracle-session-*).
//
// Les messages attendus sont en clair dans scripts/error-explain-expected.json, pour qu'une
// modification se relise dans la différence. Après une modification voulue :
//   node scripts/test-error-explain.mjs --update
//   node scripts/test-error-explain.mjs
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const JS = join(ROOT, "templates/web-td/js");
const VENDOR = join(ROOT, "templates/web-td/vendor/sqljs");
const SQL = await createRequire(import.meta.url)(join(VENDOR, "sql-wasm.js"))({ locateFile: (f) => join(VENDOR, f) });
const engine = await import(join(JS, "engine.js"));
const { Session } = await import(join(JS, "oracle-session.js"));

// Une petite Airbase (même schéma que celle des TD1 et TD6).
const SCHEMA = `
CREATE TABLE Pilote (numPil INTEGER PRIMARY KEY, nomPil VARCHAR(25) NOT NULL,
  adresse VARCHAR(20) NOT NULL, salaire NUMERIC(8,2) NOT NULL);
CREATE TABLE Avion (numAv INTEGER PRIMARY KEY, nomAv VARCHAR(20) NOT NULL,
  capacite INTEGER NOT NULL, localisation VARCHAR(20) NOT NULL);
CREATE TABLE Vol (numVol INTEGER PRIMARY KEY, numPil INTEGER NOT NULL REFERENCES Pilote(numPil),
  numAv INTEGER NOT NULL REFERENCES Avion(numAv), villeDep VARCHAR(20) NOT NULL,
  villeArr VARCHAR(20) NOT NULL);`;
const INSERT = `
INSERT INTO Pilote VALUES (1, 'SERGE', 'NICE', 1000), (2, 'JEAN', 'PARIS', 2000);
INSERT INTO Avion VALUES (100, 'A300', 300, 'NICE');
INSERT INTO Vol VALUES (10, 1, 100, 'NICE', 'PARIS'), (11, 2, 100, 'PARIS', 'NICE');`;

const QUERIES = [
  // Colonnes et tables
  ["ambiguë", "SELECT numPil, nomPil FROM Pilote, Vol WHERE Pilote.numPil = Vol.numPil"],
  ["jointure entre parenthèses : colonne d'une sous-requête",
    "SELECT p.nomPil FROM ((SELECT numPil FROM Pilote) p JOIN Vol v ON p.numPil = v.numPil)"],
  ["jointure entre parenthèses : colonne d'une table",
    "SELECT p.ville FROM (Pilote p JOIN Vol v ON p.numPil = v.numPil)"],
  ["jointure entre parenthèses : alias inconnu",
    "SELECT x.nomPil FROM (Pilote p JOIN Vol v ON p.numPil = v.numPil)"],
  ["ambiguë (JOIN)", "SELECT numAv FROM Vol JOIN Avion ON Vol.numAv = Avion.numAv"],
  ["ambiguë (alias)", "SELECT numPil FROM Pilote P JOIN Vol V ON P.numPil = V.numPil"],
  ["ambiguë (auto-jointure)", "SELECT villeDep FROM Vol, Vol WHERE numVol = 10"],
  ["même alias deux fois", "SELECT * FROM Pilote P, Vol P"],
  ["ambiguë dans une sous-requête", "SELECT nomPil FROM Pilote WHERE numPil IN (SELECT numPil FROM Vol, Pilote P WHERE P.numPil = Vol.numPil)"],
  ["ambiguë dans une sous-requête de sous-requête", "SELECT nomPil FROM Pilote WHERE numPil IN (SELECT numPil FROM Vol WHERE numAv IN (SELECT numAv FROM Avion, Vol V2))"],
  ["colonne d'une table que le bloc ne lit pas", "SELECT nomPil FROM Pilote WHERE numPil IN (SELECT numPil FROM Vol) AND numVol = 10"],
  ["ambiguë dans la requête englobante (corrélée)", "SELECT nomPil FROM Pilote, Vol WHERE Pilote.numPil = Vol.numPil AND EXISTS (SELECT * FROM Avion WHERE numPil = 1)"],
  ["colonne mal écrite", "SELECT nomPilote FROM Pilote"],
  ["colonne d'une table absente du FROM", "SELECT nomAv FROM Pilote"],
  ["pas de FROM", "SELECT nomPil"],
  ["alias inconnu", "SELECT P.nomPil FROM Pilote"],
  ["nom de table masqué par son alias", "SELECT Pilote.nomPil FROM Pilote P"],
  ["colonne de l'autre table", "SELECT P.nomAv FROM Pilote P, Avion A"],
  ["colonne d'une sous-requête", "SELECT T.x FROM (SELECT numPil FROM Pilote) T"],
  ["table mal écrite", "SELECT * FROM Pilotes"],
  ["chaîne entre guillemets doubles", "SELECT * FROM Pilote WHERE adresse = \"NICE\""],
  // Agrégats et sous-requêtes
  ["agrégat dans WHERE", "SELECT nomPil FROM Pilote WHERE salaire = MAX(salaire)"],
  ["agrégats imbriqués sans GROUP BY", "SELECT MAX(COUNT(*)) FROM Vol"],
  ["sous-requête à plusieurs lignes (=)", "SELECT nomPil FROM Pilote WHERE numPil = (SELECT numPil FROM Vol)"],
  ["sous-requête à plusieurs lignes (SELECT)", "SELECT nomPil, (SELECT villeDep FROM Vol) FROM Pilote"],
  ["sous-requête à 2 colonnes (IN)", "SELECT nomPil FROM Pilote WHERE numPil IN (SELECT numPil, numAv FROM Vol)"],
  ["sous-requête à 2 colonnes (=)", "SELECT nomPil FROM Pilote WHERE numPil = (SELECT numPil, numAv FROM Vol)"],
  ["UNION de largeurs différentes", "SELECT numPil FROM Pilote UNION SELECT numPil, numAv FROM Vol"],
  ["MINUS de largeurs différentes", "SELECT numPil FROM Pilote MINUS SELECT numPil, numAv FROM Vol"],
  ["ORDER BY hors du SELECT", "SELECT nomPil FROM Pilote ORDER BY 3"],
  // Fonctions
  ["fonction d'un autre SGBD", "SELECT LEN(nomPil) FROM Pilote"],
  ["fonction inconnue", "SELECT SUBSTRNG(nomPil, 1, 2) FROM Pilote"],
  ["trop peu d'arguments", "SELECT SUBSTR(nomPil) FROM Pilote"],
  ["trop d'arguments", "SELECT SUBSTR(nomPil, 1, 2, 3) FROM Pilote"],
  ["arité fixe", "SELECT NVL(adresse) FROM Pilote"],
  ["COUNT(DISTINCT a, b)", "SELECT COUNT(DISTINCT villeDep, villeArr) FROM Vol"],
  // Syntaxe
  ["instruction mal écrite", "SELCT nomPil FROM Pilote"],
  ["FORM", "SELECT nomPil FORM Pilote"],
  ["WHER", "SELECT * FROM Pilote WHER adresse = 'NICE'"],
  ["GROUPE BY", "SELECT villeDep, COUNT(*) FROM Vol GROUPE BY villeDep"],
  ["alias ordre (pas une faute de frappe)", "SELECT villeDep AS ordre, COUNT(*) FROM Vol"],
  ["alias groupe sans AS", "SELECT COUNT(*) groupe, villeDep FROM Vol"],
  ["alias de table proche d'un mot-clé", "SELECT nomPil, COUNT(*) FROM Pilote groupe WHERE salaire > 0"],
  ["virgule en trop", "SELECT nomPil, FROM Pilote"],
  ["virgule manquante", "SELECT nomPil salaire adresse FROM Pilote"],
  ["WHERE avant FROM", "SELECT nomPil WHERE salaire > 1 FROM Pilote"],
  ["ORDER BY avant GROUP BY", "SELECT villeDep FROM Vol ORDER BY villeDep GROUP BY villeDep"],
  ["DISTINCT mal placé", "SELECT nomPil, DISTINCT adresse FROM Pilote"],
  ["IN sans parenthèses", "SELECT * FROM Pilote WHERE adresse IN 'NICE', 'PARIS'"],
  ["BETWEEN sans AND", "SELECT * FROM Pilote WHERE salaire BETWEEN 1000 OR 2000"],
  ["AND manquant", "SELECT * FROM Pilote WHERE salaire > 1000 adresse = 'NICE'"],
  ["parenthèse manquante", "SELECT nomPil FROM Pilote WHERE numPil IN (SELECT numPil FROM Vol"],
  ["parenthèse en trop", "SELECT nomPil FROM Pilote WHERE (salaire > 1000))"],
  ["requête interrompue", "SELECT * FROM Pilote WHERE"],
  ["apostrophe non fermée", "SELECT * FROM Pilote WHERE adresse = 'NICE"],
  ["guillemet double non fermé", "SELECT \"nomPil FROM Pilote"],
  ["apostrophe typographique", "SELECT * FROM Pilote WHERE adresse = ’NICE’"],
  ["guillemets typographiques", "SELECT * FROM Pilote WHERE adresse = « NICE »"],
  // CASE mal formé, agrégat mal placé
  ["CASE sans END", "SELECT CASE WHEN salaire > 1500 THEN 'A' ELSE 'B' FROM Pilote"],
  ["CASE sans END dans un agrégat", "SELECT SUM(CASE WHEN salaire > 1500 THEN 1 ELSE 0) FROM Pilote"],
  ["CASE sans THEN", "SELECT CASE WHEN salaire > 1500 'A' ELSE 'B' END FROM Pilote"],
  ["CASE : valeur manquante", "SELECT CASE WHEN salaire > 1500 THEN FROM Pilote"],
  ["CASE : condition manquante", "SELECT CASE WHEN THEN 'A' END FROM Pilote"],
  ["CASE : deux ELSE", "SELECT CASE WHEN salaire > 1500 THEN 'A' ELSE 'B' ELSE 'C' END FROM Pilote"],
  ["CASE : ELSIF", "SELECT CASE WHEN salaire > 1500 THEN 'A' ELSIF salaire > 500 THEN 'B' END FROM Pilote"],
  ["CASE : ELSE IF", "SELECT CASE WHEN salaire > 1500 THEN 'A' ELSE IF salaire > 500 THEN 'B' END FROM Pilote"],
  ["CASE sans WHEN", "SELECT CASE adresse THEN 'A' END FROM Pilote"],
  ["CASE imbriqué, un END oublié", "SELECT CASE WHEN salaire > 1500 THEN 'A' ELSE CASE WHEN salaire > 500 THEN 'B' END FROM Pilote"],
  ["CASE bien formé, faute ailleurs", "SELECT CASE WHEN salaire > 1500 THEN 'A' END FORM Pilote"],
  ["CASE bien formé, IS A SET, faute ailleurs", "SELECT CASE WHEN adresse IS A SET THEN 'A' END FORM Pilote"],
  ["CASE bien formé, OVER fenêtre, faute ailleurs", "SELECT CASE WHEN 1 = 1 THEN SUM(salaire) OVER w END FORM Pilote"],
  ["CASE bien formé, CONNECT_BY_ROOT, faute ailleurs", "SELECT CASE WHEN 1 = 1 THEN CONNECT_BY_ROOT adresse END FORM Pilote"],
  ["CASE bien formé, q'[…]', faute ailleurs", "SELECT CASE WHEN 1 = 1 THEN q'[x]' END FORM Pilote"],
  ["CASE : parenthèse oubliée dans la condition", "SELECT CASE WHEN (salaire > 1500 THEN 'A' END FROM Pilote"],
  ["agrégat dans WHERE, types différents", "SELECT nomPil FROM Pilote WHERE nomPil = 1 AND 'A' <= MAX(salaire)"],
  ["agrégat dans ON", "SELECT nomPil FROM Pilote P JOIN Vol V ON P.numPil = MAX(V.numPil)"],
  ["agrégat dans WHERE, colonne inconnue", "SELECT nomPilx FROM Pilote WHERE salaire = MAX(salaire)"],
  // Non simulé
  ["ROWNUM", "SELECT nomPil FROM Pilote WHERE ROWNUM <= 1"],
  ["(+)", "SELECT nomPil FROM Pilote P, Vol V WHERE P.numPil = V.numPil(+)"],
];

// Sous-requêtes scalaires en erreur : la traduction les enveloppe dans un CTE interne
// ([ora-01427 #N], oracle-scalar.js) ; l'explication doit être celle de la requête écrite.
const SCALAR = [
  ["sous-requête scalaire : colonne inconnue", "SELECT nomPil FROM Pilote WHERE numPil = (SELECT numPilx FROM Vol)"],
  ["sous-requête scalaire : colonne qualifiée inconnue", "SELECT nomPil FROM Pilote WHERE numPil = (SELECT V.numPilx FROM Vol V)"],
  ["sous-requête scalaire : colonne ambiguë", "SELECT nomPil FROM Pilote WHERE numPil = (SELECT numAv FROM Vol, Avion)"],
  ["sous-requête scalaire : table absente", "SELECT nomPil FROM Pilote WHERE numPil = (SELECT numPil FROM Vols)"],
  ["sous-requête scalaire : alias masquant la table", "SELECT nomPil FROM Pilote P WHERE salaire = (SELECT Vol.numPil FROM Vol V)"],
  ["sous-requête scalaire : arité", "SELECT nomPil, (SELECT SUBSTR(nomAv) FROM Avion) FROM Pilote"],
  ["sous-requête scalaire : agrégat dans WHERE", "SELECT nomPil FROM Pilote WHERE numPil = (SELECT numPil FROM Vol WHERE numVol = MAX(numVol))"],
  ["sous-requête scalaire : * dans le SELECT", "SELECT nomPil, (SELECT * FROM Avion) FROM Pilote"],
  ["sous-requête scalaire : t.* dans le SELECT", "SELECT nomPil, (SELECT A.* FROM Avion A) x FROM Pilote"],
  ["sous-requête scalaire : syntaxe", "SELECT nomPil FROM Pilote WHERE numPil = (SELECT numPil FORM Vol)"],
  ["sous-requête scalaire : imbriquée", "SELECT nomPil FROM Pilote WHERE numPil = (SELECT numPil FROM Vol WHERE villeDep = (SELECT localisationx FROM Avion))"],
];
QUERIES.push(...SCALAR,
  // Sans l'enveloppe, SQLite n'y voit qu'une « row value » : l'enveloppe donne le nombre de colonnes.
  ["sous-requête scalaire : * comparée par =", "SELECT nomPil FROM Pilote WHERE numPil = (SELECT * FROM Vol)"]);

const SESSION = `CREATE TABLE Client (idC NUMBER(4) PRIMARY KEY, nom VARCHAR2(10) NOT NULL,
  age NUMBER(3) CHECK (age >= 18), code VARCHAR2(4), CONSTRAINT uq_code UNIQUE (nom, code));
CREATE TABLE Resa (idR NUMBER(4) PRIMARY KEY, idC NUMBER(4) REFERENCES Client(idC), jour DATE);
INSERT INTO Client VALUES (1, 'DUPONT', 30, 'A');
INSERT INTO Client VALUES (1, 'MARTIN', 40, 'B');
INSERT INTO Client VALUES (2, 'DUPONT', 30, 'A');
INSERT INTO Client VALUES (3, NULL, 40, 'C');
INSERT INTO Client VALUES (4, 'DURAND', 12, 'D');
INSERT INTO Client VALUES (5, 'UNNOMBIENTROPLONG', 40, 'E');
INSERT INTO Client VALUES (6, 'X', 'abc', 'F');
INSERT INTO Client VALUES (7, 'Y', 1234, 'G');
INSERT INTO Client VALUES (8, 'Z');
INSERT INTO Client (idC, nom) VALUES (9, 'Z', 40);
INSERT INTO Client VALUES (10, 'A', 20, 'B', 99);
INSERT INTO Resa VALUES (1, 99, NULL);
INSERT INTO Resa VALUES (2, 1, 'pas une date');
INSERT INTO Resa VALUES (3, 1, NULL);
DELETE FROM Client WHERE idC = 1;
UPDATE Client SET nom = NULL WHERE idC = 1;
SELECT nom FROM Client, Resa WHERE Client.idC = Resa.idC;
SELECT nomm FROM Client;
SELECT nom FROM Client WHERE age = MAX(age);
SELECT nom, FROM Client;
SELECT nom FROM Client WHERE ROWNUM <= 1;
UPDATE Client SET age = (SELECT 20 FROM DUAL UNION SELECT 30 FROM DUAL);
INSERT INTO Clients VALUES (11, 'A', 20, 'H');
INSERT INTO Resa VALUES (4, (SELECT * FROM Client WHERE idC = 2), NULL);
UPDATE Resa SET idC = (SELECT * FROM Client WHERE idC = 2);
UPDATE Resa SET idC = (SELECT idCx FROM Client WHERE idC = 2);
DELETE FROM Resa WHERE idC = (SELECT idC FROM Clients);
SELECT nom, (SELECT * FROM Resa) FROM Client;
UPDATE Resa SET idC = (SELECT idC FROM Client WHERE nomx = 'A');
UPDATE Resa SET jour = NULL WHERE idC IN (SELECT idC FROM Client, Resa R2 WHERE R2.idR = 1);
INSERT INTO Resa (idR, idC) SELECT idR, idC FROM Client;
SELECT nom FROM Client WHERE idC IN (SELECT idC FROM Resa) AND age = (SELECT jourr FROM Client C2);
DELETE Client WHERE nomx = 'A';
SELECT nom FROM Client WHERE idC IN (SELECT idR FROM Resa) AND idR = 1;
INSERT INTO Resa VALUES (5, (SELECT idCx FROM Client WHERE nom = 'A'), NULL);
INSERT INTO Resa (idR, idC) SELECT idCx, idC FROM Client;
UPDATE Client SET agex = (SELECT COUNT(*) FROM Resa WHERE Resa.idC = Client.idC);
INSERT INTO Client (idC, nomx) VALUES (12, 'A');
UPDATE Client SET age = 20 WHERE nomx = 'A';
CREATE VIEW VR AS SELECT idR, jour FROM Resa;
ALTER TABLE Resa DROP COLUMN jour;
UPDATE Client SET age = (SELECT MAX(idRx) FROM Resa);
CREATE TABLE TV (a NUMBER, b NUMBER);
CREATE VIEW VV AS SELECT a, b FROM TV;
CREATE VIEW VVT AS SELECT a FROM VV;
ALTER TABLE TV DROP COLUMN b;
SELECT * FROM VV;
SELECT zz FROM VV;
SELECT * FROM VVT;
UPDATE VV SET a = 1;
CREATE VIEW V AS SELECT zz FROM Client;`;

const results = {};
globalThis.fetch = async (name) => ({ ok: true, text: async () => ({ schema: SCHEMA, insert: INSERT })[name] });
await engine.initEngine("schema", "insert", SQL);
for (const [label, sql] of QUERIES) results[`SQL - ${label}`] = { sql, error: engine.runQuery(sql, "sql").error ?? null };
const session = new Session(SQL);
for (const step of session.run(SESSION)) {
  if (step.error !== undefined) results[`Session - ${step.sql.split("\n")[0]}`] = { sql: step.sql, error: step.error };
}
session.close();

// ORA-00918 : début du message tel qu'Oracle 23ai l'écrit (relevé sous gvenzl/oracle-free:23.26.4).
// Oracle cite les deux dernières sources du FROM (éléments séparés par des virgules) qui ont la
// colonne, la dernière d'abord ; une jointure ANSI est une source sans nom, une vue en ligne aussi ;
// une jointure qui a elle-même deux tables avec la colonne donne « appears in  and ».
const APPEARS = [
  ["SELECT x FROM A1, B1", "appears in B1 and A1"],
  ["SELECT x FROM B1, A1", "appears in A1 and B1"],
  ["SELECT x FROM A1, B1, C1", "appears in C1 and B1"],
  ["SELECT x FROM A1, E1, B1", "appears in B1 and A1"],
  ["SELECT x FROM A1 P, B1 Q", "appears in B1 and A1"],
  ["SELECT x FROM A1, A1 Z", "appears in A1 and A1"],
  ["SELECT x FROM A1, \"Mix\"", "appears in Mix and A1"],
  ["SELECT x FROM A1 JOIN B1 ON A1.a = B1.b", "appears in  and "],
  ["SELECT x FROM A1 JOIN E1 ON A1.a = E1.e, B1", "appears in B1 and "],
  ["SELECT x FROM A1, E1 JOIN B1 ON E1.e = B1.b", "appears in  and A1"],
  ["SELECT x FROM A1 JOIN B1 ON A1.a = B1.b, C1", "appears in  and "],
  ["SELECT x FROM A1, B1, C1 JOIN E1 ON C1.c = E1.e", "appears in  and B1"],
  ["SELECT x FROM (SELECT x FROM A1) T, B1", "appears in B1 and "],
  ["WITH w AS (SELECT x FROM A1) SELECT x FROM w, B1", "appears in B1 and W"],
  ["SELECT x FROM VA, B1", "appears in B1 and VA"],
  ["SELECT 1 FROM A1, B1 WHERE A1.a = B1.b AND EXISTS (SELECT * FROM DUAL WHERE x = 1)", "appears in B1 and A1"],
  ["SELECT P.x FROM A1 P, B1 P, C1 P", "appears in C1 and B1"],
  ["SELECT x FROM (SELECT * FROM A1) T, B1", "appears in B1 and "],
  ["WITH w AS (SELECT * FROM A1) SELECT x FROM w, B1", "appears in B1 and W"],
  ["SELECT x FROM (SELECT A1.* FROM A1) T, B1", "appears in B1 and "],
  ["SELECT x FROM B1, (SELECT * FROM A1, E1) T", "appears in  and B1"],
];
const appears = new Session(SQL);
appears.run(`CREATE TABLE A1 (x NUMBER, a NUMBER);
CREATE TABLE B1 (x NUMBER, b NUMBER);
CREATE TABLE C1 (x NUMBER, c NUMBER);
CREATE TABLE E1 (e NUMBER);
CREATE TABLE "Mix" (x NUMBER);
CREATE VIEW VA AS SELECT x FROM A1;`);
let misordered = 0;
for (const [sql, oracle] of APPEARS) {
  const got = appears.run(sql).at(-1).error ?? "";
  const want = `ORA-00918: X: column ambiguously specified - ${oracle}`;
  if (!got.startsWith(want)) { misordered++; console.log(`✗ ${sql}\n    Oracle : ${want}\n    obtenu : ${got}`); }
}
appears.close();

// Aucun nom interne de la traduction ne doit atteindre l'étudiant.
const INTERNAL = /ora-01427_* #\d|\[ora-01427\]/i;
const leaks = Object.entries(results).filter(([, r]) => INTERNAL.test(r.error ?? ""));
for (const [key, r] of leaks) console.log(`✗ ${key} : nom interne dans le message\n    ${r.error}`);

// Sous-requête scalaire : même explication que la requête exécutée sans l'enveloppe ORA-01427.
const { translateOracle } = await import(join(JS, "oracle-translate.js"));
const { scalarHeader } = await import(join(JS, "oracle-scalar.js"));
const { setupOracle } = await import(join(JS, "oracle-install.js"));
const { explainError, schemaOf } = await import(join(JS, "error-explain.js"));
const bare = new SQL.Database();
setupOracle(bare);
bare.exec(SCHEMA + INSERT);
const sqliteError = (sql) => { try { bare.exec(sql); return null; } catch (e) { return e.message; } };
let unwrapped = 0;
for (const [label, sql] of SCALAR) {
  const translated = translateOracle(sql);
  if (!translated.includes("[ora-01427")) { unwrapped++; console.log(`✗ ${label} : sous-requête non enveloppée, cas sans objet`); continue; }
  const message = sqliteError(scalarHeader(translated));
  const want = message && explainError(sql, message, () => schemaOf(bare));
  const got = results[`SQL - ${label}`].error;
  if (got !== want) { unwrapped++; console.log(`✗ ${label} : explication différente de la requête sans enveloppe\n    attendu : ${want}\n    obtenu  : ${got}`); }
}
bare.close();

const EXPECTED = join(ROOT, "scripts/error-explain-expected.json");
if (process.argv.includes("--update")) {
  writeFileSync(EXPECTED, JSON.stringify(results, null, 1) + "\n");
  console.log(`Valeurs attendues réécrites : ${EXPECTED}`);
  process.exit(0);
}
const expected = existsSync(EXPECTED) ? JSON.parse(readFileSync(EXPECTED, "utf8")) : {};
let failures = leaks.length + unwrapped + misordered;
for (const [key, got] of Object.entries(results)) {
  const want = expected[key];
  if (!want || want.error !== got.error) {
    failures++;
    console.log(`✗ ${key}\n    attendu : ${want ? want.error : "(absent)"}\n    obtenu  : ${got.error}`);
  }
}
for (const key of Object.keys(expected)) {
  if (!(key in results)) { failures++; console.log(`✗ ${key} : cas disparu`); }
}
const total = Object.keys(results).length;
console.log(`${total - failures}/${total} OK - messages d'erreur expliqués`);
process.exit(failures ? 1 : 0);
