// test-oracle-compat.mjs - teste la couche de compatibilité Oracle des pages
// (templates/web-td/js/oracle-translate.js) :
//   1. traduction SQL des cas construits égale à celle de scripts/oracle-compat-expected.json ;
//   2. traduction idempotente, sur ces cas ET sur toutes les variantes de tous les corrigés
//      (docs/r*/td*/*-correction.sql) ;
//   3. résultat (valeur ou message d'erreur) de chaque fonction ORA_* égal à l'attendu ;
//   4. verdicts des contrôles stricts (checkOracle) : refus attendus des cas ciblés, AUCUN
//      refus sur les variantes des corrigés (toutes acceptées par Oracle).
// Les valeurs attendues ont été relevées avec l'ancien jumeau Python (oracle_compat.py) ; la
// conformité à Oracle lui-même est vérifiée à part (verify-oracle-parity.py, sondes
// oracle-compat-probes.json). Après une modification voulue, réécrire les valeurs attendues :
//   node scripts/test-oracle-compat.mjs --update
// puis relire la différence de scripts/oracle-compat-expected.json.
//   node scripts/test-oracle-compat.mjs
import { translateOracle } from "../templates/web-td/js/oracle-translate.js";
import { checkOracle } from "../templates/web-td/js/oracle-checks.js";
import { oracleHeaders } from "../templates/web-td/js/oracle-headers.js";
import { ORACLE_FUNCTIONS } from "../templates/web-td/js/oracle-install.js";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

// Mois courant : une heure seule (TO_DATE('18', 'HH24')) tombe le 1er du mois courant, et
// certaines fonctions traitent à part les dates de ce jour-là. Les valeurs attendues
// l'écrivent @MOIS@ (AAAA-MM), @MON-RR@ (format Oracle par défaut, ex. DEC-26) et @ANNEE@
// (une valeur réduite à l'année courante).
const pad = (n) => String(n).padStart(2, "0");
const today = new Date();
const MOIS = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`;
const MON_RR = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ")[today.getMonth()] +
  "-" + pad(today.getFullYear() % 100);
const EXPECTED = new URL("./oracle-compat-expected.json", import.meta.url);

const FIXTURES = [
  // Arithmétique
  "SELECT dateDep, dateDep + duree AS dateRetour FROM Planning P INNER JOIN Voyage V ON P.idV = V.idV",
  "SELECT a - b - c, a + b * c / d - e, -a / -b, (a+b)/(c-d), 'x' || a + 1 FROM t",
  "SELECT AVG((COALESCE(moyCC, 0) * coefCC + COALESCE(moyTest, 0) * coefTest) / (coefCC + coefTest)) FROM Note",
  "SELECT x FROM t WHERE d BETWEEN TO_DATE('2004-06-01','YYYY-MM-DD') - 7 AND d + 1 ORDER BY 1",
  "SELECT CASE WHEN a > b - 1 THEN a / 2 ELSE -1 END, COUNT(*), t.*, s.a+1 FROM t, s",
  "SELECT 'a - b / c' AS lib, \"x-y\" - 1 FROM t -- commentaire a - b",
  "SELECT a /* c - d */ - b FROM t",
  "SELECT LPAD('-', 2 * (MAX(LEVEL) OVER () + 1 - LEVEL), '-') || libelle FROM MODULE",
  "SELECT SUM(x) OVER (PARTITION BY y ORDER BY z) / 2, COUNT(*) FILTER (WHERE a > 1) - 1 FROM t",
  "INSERT INTO t VALUES (2 - 1); SELECT a - 1 FROM t",
  "CREATE VIEW v AS SELECT a / 2 AS m FROM t",
  "SELECT 1e-5 - 2, x.5, a-1, 3/0 FROM t WHERE p.x = q.x(+)",
  "SELECT nom FROM Client WHERE numCl NOT IN (SELECT numCl FROM Reservation WHERE nbPers / 2 >= 1)",
  "SELECT x FROM t WHERE n >= ALL (SELECT n - 1 FROM t)",
  "WITH RECURSIVE r (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r WHERE n < 5) SELECT n FROM r",
  "SELECT T.\"a\" + 1, [b] - 2, `c` / 3 FROM T",
  "SELECT - - 1, + 2, 3 - - 4",
  // Fonctions
  "SELECT NVL(prix, 0), NVL2(prix, 'payant', 'gratuit'), DECODE(nbEtoiles, 5, 'LUXE', 4, 'BON', 'STD') FROM t",
  "SELECT DECODE(a, 1, 'un'), DECODE(a, NULL, 'nul', 'non'), DECODE(a, 1), GREATEST(a, b, c), LEAST(x), GREATEST(a)",
  "SELECT TO_CHAR(dateDep, 'YYYY'), TO_CHAR(dateDep), TO_DATE('01/06/2004', 'DD/MM/YYYY'), TO_DATE(x)",
  "SELECT EXTRACT(YEAR FROM dateDep), EXTRACT(MONTH FROM d + 1), EXTRACT(x), extract(day from d)",
  "SELECT LPAD(nom, 10), RPAD(nom, 10, '.'), SUBSTR(nom, 2), SUBSTR(nom, 2, 3), INSTR(nom, 'A'), INSTR(nom, 'A', -1, 2)",
  "SELECT nom FROM t WHERE REGEXP_LIKE(nom, '^D') AND NOT REGEXP_LIKE(nom, 'x', 'i')",
  "SELECT MOD(7, 2), TRUNC(x), TRUNC(d, 'MM'), ADD_MONTHS(d, 1), MONTHS_BETWEEN(a, b), LAST_DAY(d), INITCAP(nom)",
  "SELECT TO_NUMBER('12') + 1, t.NVL(1), NVL(1), NVL(1, 2, 3), nvl(a, b), Nvl (a, b), NVL(a, NVL(b, 0))",
  "SELECT COUNT(*) FROM t WHERE SUBSTR(nom, 1, 1) = 'A' AND NVL(cat, 'X') <> 'Y'",
  "SELECT ROUND(x), ROUND(x, 2), CAST(AVG(s) AS NUMBER(8,2)), CAST(x AS NUMBER(5)), CAST(x AS INTEGER), CAST(x AS NUMBER)",
  "SELECT CAST(x AS VARCHAR2(10)), CAST(x AS CHAR(3)), CAST(d AS DATE), CAST(x AS TIMESTAMP), CAST(a + 1 AS FLOAT)",
  // Comparaison à une date (ORA_AS_DATE), mais ni affectation ni différence de dates
  "SELECT h FROM Vol WHERE h >= TO_DATE('18', 'HH24') AND TO_DATE('20', 'HH24') > V.h AND h < SYSDATE AND d = DATE '2004-01-01'",
  "SELECT h FROM Vol WHERE h NOT BETWEEN TO_DATE('18', 'HH24') AND TO_DATE('20', 'HH24') OR h + 1 = TO_DATE('18', 'HH24')",
  "SELECT h FROM Vol WHERE 5 < TO_DATE(a) - TO_DATE(b) AND SYSDATE - d > 3 AND TO_DATE(h, 'HH24:MI') >= TO_DATE('18', 'HH24')",
  "UPDATE t SET d = TO_DATE('18', 'HH24'), e = SYSDATE WHERE d = TO_DATE('19', 'HH24'); SELECT 1 FROM t WHERE d = SYSDATE",
  "SELECT h FROM Vol WHERE h >= 18 AND -5 < V.n AND n NOT BETWEEN 1 AND 3 AND 1 = 1 AND n = 2 * 3 AND n + 1 <> 4",
  "SELECT n FROM t GROUP BY n HAVING COUNT(*) >= 2; UPDATE t SET a = 1, b = 2 WHERE a = 3",
  "SELECT h FROM Vol WHERE h >= '18:00' AND '18h' < V.h AND h NOT BETWEEN '18' AND '20' AND ville = 'PARIS' AND a || '18' = 'x'",
  "UPDATE t SET h = '18:00' WHERE h = '19:00' AND (SELECT MAX(h) FROM t) = '20:00' AND h IN ('18', '19') AND '18' = '18'",
  "SELECT h FROM Vol WHERE h LIKE '%18:%' OR V.h NOT LIKE '18%' AND UPPER(nom) LIKE 'A%' OR h IN ('18:30', '19h') AND h NOT IN ('18:00')",
  "SELECT h FROM Vol WHERE n IN ('18', '19') AND n IN (18, 19) AND h IN (SELECT h FROM t WHERE h LIKE 'x') AND v IN ('PARIS', '18:00')",
  // Littéraux, SYSDATE, chaîne vide, concaténation
  "SELECT SYSDATE, SYSDATE - 1, DATE '2004-06-01', '' , nom || '' || prenom, 'O''NEIL' || NULL FROM DUAL",
  "SELECT a || b || c, (a || b) || c, a || (b + 1) FROM t WHERE x = '' OR y <> ''",
  // Clauses
  "SELECT numPil FROM Pilote MINUS SELECT numPil FROM Vol",
  "SELECT a FROM t MINUS SELECT a FROM u ORDER BY 1",
  "SELECT a, b FROM t ORDER BY a, b DESC, c ASC, d NULLS FIRST, e DESC NULLS LAST",
  "SELECT a FROM t ORDER BY a OFFSET 2 ROWS FETCH NEXT 3 ROWS ONLY",
  "SELECT a FROM t ORDER BY a DESC FETCH FIRST 5 ROWS ONLY",
  // Sous-requêtes scalaires (ORA-01427) : enveloppées, sauf une ligne par construction
  "SELECT a FROM t WHERE a = (SELECT b FROM u) AND (SELECT c FROM v WHERE v.k = t.k) > 2",
  "SELECT a, (SELECT b FROM u WHERE u.k = t.k), NVL((SELECT c FROM v), 0) FROM t",
  "SELECT a FROM t WHERE a = (SELECT MAX(b) FROM u) AND a > (SELECT AVG(b) FROM u GROUP BY c)",
  "SELECT a FROM t WHERE a = (SELECT b FROM u UNION SELECT c FROM v) OR a IN (SELECT b FROM u)",
  "UPDATE t SET a = (SELECT b FROM u WHERE u.k = t.k) WHERE a > ANY (SELECT b FROM u)",
  "SELECT * FROM (SELECT a FROM t) x WHERE EXISTS (SELECT 1 FROM u) AND a = (SELECT CASE WHEN COUNT(*) = 0 THEN 1 END FROM u)",
  "SELECT a FROM t FETCH FIRST ROW ONLY",
  "SELECT a FROM t OFFSET 10 ROWS",
  "SELECT a FROM t ORDER BY a LIMIT 3 OFFSET 2",
  "SELECT ROW_NUMBER() OVER (ORDER BY x DESC) FROM t ORDER BY 1",
  // Requêtes hiérarchiques
  "SELECT idT, LEVEL FROM Theme START WITH idTPere IS NULL CONNECT BY NOCYCLE idTPere = PRIOR idT ORDER BY LEVEL, idT",
  "SELECT COUNT(*) FROM Theme CONNECT BY idTPere = PRIOR idT",
  "SELECT libelle FROM Theme T CONNECT BY PRIOR T.idT = T.idTPere AND LEVEL <= 2 START WITH T.idTPere IS NULL",
  "WITH x AS (SELECT 1 FROM DUAL) SELECT idT FROM Theme START WITH idT = 1 CONNECT BY idTPere = PRIOR idT",
  "SELECT idT FROM Theme T JOIN Traite TQ ON T.idT = TQ.idT START WITH idT = 1 CONNECT BY idTPere = PRIOR T.idT",
  "SELECT idT FROM Theme START WITH idT = 1 CONNECT BY idTPere = PRIOR idT ORDER SIBLINGS BY libelle",
  "SELECT PRIOR libelle FROM Theme START WITH idT = 1 CONNECT BY idTPere = PRIOR idT",
  "SELECT a FROM (SELECT a FROM t ORDER BY a) ORDER BY a DESC",
  "SELECT a FROM t WHERE ROWNUM <= 3",
  // Robustesse
  "SELECT 'non terminée - 1",
  "SELECT (1 + 2",
  "SELECT NVL(",
  "ORDER BY",
  "",
  "   ",
  "UPDATE t SET (a, b) = (SELECT a, b FROM u WHERE u.k = t.k)",
  "SELECT ALL (SELECT b FROM u), CASE (SELECT b FROM u) WHEN 1 THEN 2 END FROM t ORDER BY (SELECT b FROM u)",
  "SELECT a FROM t WHERE a = (/* commentaire */ SELECT b FROM u) AND (SELECT (WITH w AS (SELECT b FROM u) SELECT MAX(b) FROM w) FROM v) IS NULL",
  "SELECT a FROM t WHERE ABS(a) = (SELECT b FROM u) AND (a) = (SELECT b FROM u) AND (a, b) = (SELECT a, b FROM u) AND (SELECT a, b FROM u) = (a, b)",
  'WITH "ORA-01427 #1" AS (SELECT a FROM t) SELECT (SELECT a FROM "ORA-01427 #1") FROM dual',
  // Requêtes entre parenthèses (membres d'opération ensembliste, instruction entière)
  "SELECT a FROM t UNION ALL (SELECT a FROM u) ORDER BY 1",
  "(SELECT a FROM t) MINUS (SELECT a FROM u); ((SELECT a FROM t)) ORDER BY a",
  "SELECT a FROM t UNION (SELECT a FROM u MINUS SELECT a FROM v) INTERSECT (SELECT a FROM w ORDER BY a FETCH FIRST 2 ROWS ONLY)",
  "SELECT a FROM t WHERE a IN ((SELECT a FROM u) UNION (SELECT a FROM (WITH w AS (SELECT 1 AS a FROM DUAL) SELECT a FROM w)))",
  "SELECT a FROM t WHERE a IN (SELECT a FROM u) UNION SELECT a FROM v WHERE a IN ((SELECT MAX(a) FROM u), 2)",
  "SELECT a FROM v WHERE a >= ALL ((SELECT a FROM t) UNION ALL (SELECT a FROM u))",
  "SELECT a FROM v WHERE a >= ALL ((SELECT a FROM t MINUS SELECT a FROM u) UNION ALL (SELECT a FROM u)) AND a < ANY (SELECT * FROM u)",
  "SELECT a FROM v UNION ALL (SELECT a FROM t START WITH p IS NULL CONNECT BY PRIOR a = p) ORDER BY 1 FETCH FIRST 2 ROWS ONLY",
  "WITH Q_ AS (SELECT a FROM u), q_1 AS (SELECT a FROM t) SELECT a FROM v WHERE a >= ALL ((SELECT a FROM Q_ MINUS SELECT a FROM q_1) UNION ALL (SELECT * FROM q_))",
  // … sous EXISTS, source d'un INSERT, d'un CREATE VIEW ou d'un CREATE TABLE … AS ; ni une
  // définition de WITH, ni une liste de colonnes, ni une sous-requête scalaire n'en sont.
  "SELECT a FROM u WHERE EXISTS ((SELECT 1 FROM t WHERE t.a = u.a)) AND NOT EXISTS (((SELECT 1 FROM v WHERE v.a = u.a)))",
  "SELECT a FROM u WHERE EXISTS ((SELECT b FROM t ORDER BY b FETCH FIRST 1 ROWS ONLY)) OR EXISTS ((SELECT 1 FROM t) MINUS (SELECT 1 FROM v))",
  "INSERT INTO t (SELECT a FROM u); INSERT INTO t (a, b) ((SELECT a, b FROM u ORDER BY a FETCH FIRST 2 ROWS ONLY)); INSERT INTO \"T\" ((SELECT a FROM u) UNION (SELECT a FROM v))",
  "INSERT INTO t (a) SELECT a FROM u; INSERT INTO t (a, b) VALUES ((SELECT MAX(a) FROM u), 2)",
  "CREATE VIEW v AS (SELECT a FROM t); CREATE OR REPLACE VIEW w (x) AS (SELECT a FROM t ORDER BY a); CREATE TABLE z AS ((SELECT a FROM t))",
  "CREATE VIEW v AS (SELECT a FROM t) UNION (SELECT a FROM u); CREATE VIEW w AS WITH c AS (SELECT a FROM t) SELECT a FROM c WHERE a = ((SELECT MAX(a) FROM u))",
  "WITH w AS ((SELECT a FROM t)), x (b) AS (((SELECT a FROM u ORDER BY a FETCH FIRST 1 ROWS ONLY))) SELECT a FROM w WHERE CAST((SELECT b FROM x) AS NUMBER) = a",
  // CREATE TABLE … AS : la requête est traduite (FETCH, MINUS…), la définition de colonnes non.
  "CREATE TABLE z AS SELECT a FROM t ORDER BY a DESC FETCH FIRST 2 ROWS ONLY; CREATE TABLE y (b) AS SELECT a FROM t MINUS SELECT a FROM u",
  "INSERT INTO w SELECT NVL(a, 0) AS a FROM t FETCH FIRST 1 ROWS ONLY",
  // TRIM : syntaxe d'Oracle (mode, caractère, FROM) ; formes invalides : voir CHECKS.
  "SELECT TRIM(LEADING 'D' FROM nom), TRIM(TRAILING FROM nom), trim(both 'x' from nom), TRIM('x' FROM nom), TRIM(nom), TRIM(LEADING 0 FROM SUBSTR(nom, 2)) FROM t",
  // … sous-requête en argument : scalaire (ORA-01427) ; trim nom de table ou de CTE : pas un appel.
  "SELECT TRIM(LEADING 'x' FROM (SELECT s FROM t)), TRIM(LEADING (SELECT c FROM u) FROM 'xxA'), TRIM((SELECT s FROM t)) FROM dual",
  "WITH trim (a, b) AS (SELECT 1, 2 FROM dual) SELECT a, b FROM trim; INSERT INTO trim(a, b) VALUES (1, 2); INSERT INTO trim(a) VALUES (TRIM(LEADING 'x' FROM TRIM(' xA ')))",
  "CREATE TABLE IF NOT EXISTS trim(a INTEGER, b INTEGER); CREATE VIEW IF NOT EXISTS trim(v1, v2) AS SELECT a, b FROM t; CREATE INDEX ix ON trim(a, b); CREATE UNIQUE INDEX iy ON trim(a); SELECT a FROM t JOIN u ON TRIM(t.a) = u.a",
  "SELECT TRIM(LEADING 'x' FROM ((SELECT s FROM t))), TRIM(((SELECT s FROM t)) FROM 'xxA') FROM dual",
];

// Contrôles stricts : [requête, refus attendu ("ORA-xxxxx") ou null pour une requête valide].
const CHECKS = [
  ["SELECT adresse, COUNT(*) FROM Pilote GROUP BY adresse", null],
  ["SELECT P.adresse, COUNT(*) FROM Pilote P GROUP BY adresse", null],
  ["SELECT adresse a, COUNT(*) nb FROM Pilote GROUP BY adresse ORDER BY nb", null],
  ["SELECT adresse AS ville, AVG(salaire) AS moy FROM Pilote GROUP BY adresse HAVING COUNT(*) > 1", null],
  ["SELECT EXTRACT(YEAR FROM dateDep) + 1, COUNT(*) FROM Planning GROUP BY EXTRACT(YEAR FROM dateDep)", null],
  ["SELECT UPPER(adresse), MAX(salaire) - MIN(salaire) FROM Pilote GROUP BY adresse", null],
  ["SELECT COUNT(*), 'total', 42, SYSDATE FROM Pilote", null],
  ["SELECT CAST(AVG(salaire) AS NUMBER(8,2)) FROM Pilote", null],
  ["SELECT CASE WHEN COUNT(*) > 2 THEN 'beaucoup' ELSE 'peu' END FROM Pilote", null],
  ["SELECT CASE adresse WHEN 'PARIS' THEN 1 ELSE 0 END, COUNT(*) FROM Pilote GROUP BY adresse", null],
  ["SELECT nomPil, COUNT(*) OVER (PARTITION BY adresse) FROM Pilote", null],
  ["SELECT COUNT(*) AS \"Nombre\" FROM Pilote ORDER BY \"Nombre\"", null],
  ["SELECT nomPil \"Nom\" FROM Pilote", null],
  ["SELECT \"NUMPIL\" FROM Pilote", null],
  ["SELECT V.numPil FROM Vol V GROUP BY V.numPil HAVING COUNT(*) >= ALL (SELECT COUNT(*) FROM Vol GROUP BY numPil)", null],
  ["SELECT adresse, COUNT(*), (SELECT MAX(salaire) FROM Pilote) FROM Pilote GROUP BY adresse", null],
  ["SELECT P.numPil FROM Pilote P, Vol V WHERE P.numPil = V.numPil GROUP BY V.numPil", null],
  ["WITH T AS (SELECT adresse, COUNT(*) AS nb FROM Pilote GROUP BY adresse) SELECT adresse FROM T WHERE nb > 1", null],
  ["SELECT a, b, SUM(c) FROM t GROUP BY ROLLUP (a, b)", null],
  ["SELECT TRIM(LEADING '0' FROM '007'), COUNT(*) FROM Pilote", null],
  ["SELECT adresse, nomPil FROM Pilote GROUP BY adresse", "ORA-00979"],
  ["SELECT nomPil, COUNT(*) FROM Pilote", "ORA-00937"],
  ["SELECT adresse, COUNT(*) FROM Pilote GROUP BY adresse HAVING salaire > 5000", "ORA-00979"],
  ["SELECT P.numPil, nomPil, COUNT(*) FROM Pilote P JOIN Vol V ON P.numPil = V.numPil GROUP BY P.numPil", "ORA-00979"],
  ["SELECT CASE nomPil WHEN 'X' THEN 1 END, COUNT(*) FROM Pilote GROUP BY adresse", "ORA-00979"],
  ["SELECT V.numVol FROM Vol AS V WHERE numVol = 1", "ORA-03048"],
  // Mot réservé d'Oracle (V$RESERVED_WORDS, réservé ou semi-réservé) employé comme nom :
  // codes relevés sous Oracle 23ai. Les mots non réservés (FIRST, KEY, NEXT) restent admis.
  ["SELECT salaire AS rows FROM Pilote", "ORA-00923"],
  ["SELECT salaire rows FROM Pilote", "ORA-00923"],
  ["SELECT nomPil, salaire comment FROM Pilote", "ORA-00923"],
  ["SELECT nomPil FROM Pilote WHERE salaire >= ALL (SELECT salaire AS rows FROM Pilote)", "ORA-00923"],
  ["SELECT * FROM Pilote rows", "ORA-03048"],
  ["SELECT * FROM Pilote P JOIN Vol level ON P.numPil = level.numPil", "ORA-02000"],
  ["SELECT * FROM Pilote P LEFT JOIN (SELECT numPil FROM Vol) rows ON P.numPil = rows.numPil", "ORA-02000"],
  ["SELECT * FROM (SELECT nomPil FROM Pilote) session", "ORA-03048"],
  ["SELECT nomPil FROM a.b.c session", "ORA-03048"],
  ["SELECT nomPil FROM Pilote WHERE numPil IN (SELECT numPil FROM Vol rows)", "ORA-00907"],
  ["SELECT nomPil FROM Pilote WHERE EXISTS (SELECT 1 FROM Vol rows)", "ORA-00907"],
  ["CREATE VIEW V AS SELECT nomPil FROM Pilote WITH READ ONLY", null],
  // Après RETURNING, des colonnes (Oracle 23ai : ORA-00904), pas des relations.
  ['DELETE FROM Pilote RETURNING "nomPil" INTO :a', "ORA-00904"],
  ["CREATE VIEW V AS SELECT nomPil FROM Pilote WHERE salaire > 0 WITH CHECK OPTION", null],
  ["WITH rows AS (SELECT 1 x FROM DUAL) SELECT x FROM rows", "ORA-00903"],
  ["WITH w AS (SELECT 1 x FROM DUAL), file (y) AS (SELECT 2 FROM DUAL) SELECT x FROM w", "ORA-00903"],
  ["SELECT salaire AS first, salaire key, salaire next FROM Pilote", null],
  ['SELECT salaire AS "ROWS" FROM Pilote', null],
  ["SELECT CAST(salaire AS NUMBER), CAST(dateDep AS DATE) FROM Pilote", null],
  ["SELECT nomPil FROM Pilote P JOIN Vol V ON P.numPil = V.numPil AND V.villeDep IS NOT NULL", null],
  ["SELECT nomPil FROM Pilote WHERE adresse IS NULL ORDER BY nomPil DESC, salaire ASC", null],
  ["SELECT salaire IS NULL, ROWNUM, SYSDATE, USER FROM Pilote", null],
  // Requête hiérarchique incomplète (codes relevés sous Oracle 23ai) : LEVEL, PRIOR,
  // CONNECT_BY_… ou START WITH sans CONNECT BY dans le bloc ; PRIOR dans START WITH.
  ["SELECT LEVEL, ROWNUM FROM DUAL CONNECT BY LEVEL <= 2", null],
  ["SELECT LEVEL FROM DUAL", "ORA-01788"],
  ["SELECT COUNT(*) FROM Pilote WHERE LEVEL = 1", "ORA-01788"],
  ["SELECT CONNECT_BY_ROOT nomPil, CONNECT_BY_ISLEAF FROM Pilote", "ORA-01788"],
  ["SELECT nomPil FROM Pilote START WITH numPil = 1", "ORA-01788"],
  ["SELECT nomPil FROM Pilote START WITH PRIOR numPil = 1 CONNECT BY PRIOR numPil = numPil", "ORA-00976"],
  ["SELECT CONNECT_BY_ISCYCLE FROM DUAL CONNECT BY LEVEL <= 2", "ORA-30930"],
  ["SELECT nomPil FROM Pilote WHERE numPil IN (SELECT numPil FROM Pilote START WITH numPil = 1 " +
    "CONNECT BY PRIOR numPil = numPil AND LEVEL < 3)", null],
  // Ordre des clauses autour de la clause hiérarchique (messages relevés sous Oracle 23ai) :
  // WHERE la précède, ORDER BY et FETCH la suivent ; GROUP BY et HAVING de part et d'autre.
  ["SELECT numPil FROM Pilote START WITH numPil = 1 CONNECT BY PRIOR numPil = numPil WHERE salaire > 0",
    "ORA-03048: SQL reserved word 'WHERE' is not syntactically valid following '...START'"],
  ["SELECT numPil FROM Pilote CONNECT BY PRIOR numPil = numPil START WITH numPil = 1 WHERE salaire > 0",
    "ORA-03048: SQL reserved word 'WHERE' is not syntactically valid following '...CONNECT'"],
  ["SELECT numPil FROM Pilote GROUP BY numPil START WITH numPil = 1 CONNECT BY PRIOR numPil = numPil WHERE numPil > 0",
    "ORA-03048: SQL reserved word 'WHERE' is not syntactically valid following '...GROUP'"],
  ["SELECT numPil FROM Pilote CONNECT BY PRIOR numPil = numPil WHERE salaire > 0",
    "ORA-03048: SQL reserved word 'WHERE' is not syntactically valid following '...BY PRIOR numPil = numPil '"],
  ["SELECT numPil FROM Pilote START WITH numPil = 1 WHERE salaire > 0 CONNECT BY PRIOR numPil = numPil", "ORA-01788"],
  ["SELECT numPil FROM Pilote ORDER BY 1 CONNECT BY PRIOR numPil = numPil",
    "ORA-03048: SQL reserved word 'CONNECT' is not syntactically valid following '...numPil FROM Pilote ORDER BY 1 '"],
  ["SELECT numPil FROM Pilote CONNECT BY PRIOR numPil = numPil ORDER BY 1 START WITH numPil = 1",
    "ORA-03048: SQL reserved word 'START' is not syntactically valid following '...numPil = numPil ORDER BY 1 '"],
  ["SELECT numPil FROM Pilote FETCH FIRST 2 ROWS ONLY CONNECT BY PRIOR numPil = numPil",
    "ORA-03048: SQL reserved word 'CONNECT' is not syntactically valid following '...FETCH FIRST 2 ROWS ONLY '"],
  ["SELECT numPil FROM Pilote START WITH numPil = 1 CONNECT BY PRIOR numPil = numPil START WITH numPil = 2", "ORA-01787"],
  ["SELECT numPil FROM Pilote WHERE numPil > 0 START WITH numPil = 1 CONNECT BY PRIOR numPil = numPil WHERE numPil > 1",
    "ORA-03048: SQL reserved word 'WHERE' is not syntactically valid following '...START'"],
  ["SELECT numPil FROM Pilote WHERE numPil IN (SELECT numPil FROM Vol WHERE numVol > 0) START WITH numPil = 1 " +
    "CONNECT BY PRIOR numPil = numPil", null],
  ["SELECT COUNT(*) FROM Pilote GROUP BY numPil HAVING COUNT(*) > 0 START WITH numPil = 1 CONNECT BY PRIOR numPil = numPil", null],
  // Agrégats imbriqués (codes relevés sous Oracle 23ai) : GROUP BY obligatoire ; à côté, une
  // colonne nue est refusée (même groupée), un agrégat simple porte sur une colonne groupée.
  ["SELECT MAX(COUNT(*)) FROM Vol", "ORA-00978"],
  ["SELECT numPil, MAX(COUNT(*)) FROM Vol GROUP BY numPil", "ORA-00937"],
  ["SELECT villeDep, MAX(COUNT(*)) FROM Vol GROUP BY numPil", "ORA-00937"],
  ["SELECT MAX(MAX(MAX(numVol))) FROM Vol GROUP BY numPil", "ORA-00935"],
  ["SELECT numPil FROM Vol GROUP BY numPil HAVING COUNT(*) = MAX(COUNT(*))", "ORA-00935"],
  ['SELECT SUM(numVol), MAX(COUNT(*)) FROM Vol GROUP BY numPil', 'ORA-00979: "NUMVOL"'],
  ['SELECT MAX(numVol + COUNT(*)) FROM Vol GROUP BY numPil', 'ORA-00979: "NUMVOL"'],
  ["SELECT MAX(numPil + COUNT(*)), SUM(V.numPil), COUNT(*), 'x', ROUND(AVG(COUNT(DISTINCT villeDep)), 2) " +
    "FROM Vol V GROUP BY V.numPil HAVING COUNT(*) > 1 ORDER BY villeDep", null],
  ["SELECT DISTINCT AVG(COUNT(*)) OVER () FROM Vol GROUP BY numPil", null],
  ["SELECT MAX(numPil + COUNT(*) + INTERVAL '1' DAY), MAX(CASE WHEN numPil = 1 THEN COUNT(*) END) FROM Vol GROUP BY numPil", null],
  ["SELECT numPil FROM Vol GROUP BY numPil ORDER BY MAX(COUNT(*))", "ORA-00937"],
  ["CREATE VIEW V AS SELECT nomPil FROM Pilote", null],
  ["SELECT * FROM (SELECT adresse FROM Pilote) AS X", "ORA-03048"],
  ["SELECT COUNT(*) FROM Pilote WHERE nomPil = \"Martin\"", "ORA-00904"],
  // Préfixe de schéma : un autre schéma n'existe pas pour l'étudiant (Oracle : ORA-01918 à la
  // création, ORA-00942 ailleurs, avec le nom complet).
  ["CREATE TABLE \"App\".\"Tq\" (a INTEGER)", "ORA-01918: user 'App' does not exist"],
  ["CREATE TABLE app.\"Tq\" (a INTEGER)", "ORA-01918: user 'APP' does not exist"],
  ["CREATE OR REPLACE VIEW \"App\".\"V\" AS SELECT 1 x FROM dual", "ORA-01918: user 'App' does not exist"],
  ["CREATE INDEX \"App\".\"Ix\" ON Pilote (nomPil)", "ORA-01918: user 'App' does not exist"],
  ["CREATE INDEX ix ON \"App\".\"Tq\" (a)", "ORA-00942: table or view \"App\".\"Tq\" does not exist"],
  ["SELECT * FROM \"App\".\"Tq\"", "ORA-00942: table or view \"App\".\"Tq\" does not exist"],
  ["SELECT * FROM \"App\".Pilote", "ORA-00942: table or view \"App\".\"PILOTE\" does not exist"],
  ["SELECT * FROM app.Pilote", "ORA-00942: table or view \"APP\".\"PILOTE\" does not exist"],
  ["SELECT P.nomPil FROM Pilote P, \"Testuser\".Pilote Q", "ORA-00942: table or view \"Testuser\".\"PILOTE\" does not exist"],
  ["SELECT * FROM Pilote P JOIN app.Vol V ON P.numPil = V.numPil", "ORA-00942: table or view \"APP\".\"VOL\" does not exist"],
  ["SELECT * FROM Pilote P JOIN Vol V ON P.numPil = V.numPil, app.Avion A", "ORA-00942: table or view \"APP\".\"AVION\" does not exist"],
  ["SELECT \"App\".\"Tq\".a FROM \"App\".\"Tq\"", "ORA-00942: table or view \"App\".\"Tq\" does not exist"],
  ["INSERT INTO \"App\".\"Tq\" VALUES (1)", "ORA-00942: table or view \"App\".\"Tq\" does not exist"],
  ["UPDATE app.Pilote SET salaire = 0", "ORA-00942: table or view \"APP\".\"PILOTE\" does not exist"],
  ["DELETE FROM app.Pilote", "ORA-00942: table or view \"APP\".\"PILOTE\" does not exist"],
  ["DROP TABLE \"App\".\"Tq\"", "ORA-00942: table or view \"App\".\"Tq\" does not exist"],
  ["CREATE TABLE IF NOT EXISTS app.T2 (n INTEGER)", "ORA-01918: user 'APP' does not exist"],
  ["CREATE VIEW IF NOT EXISTS app.V AS SELECT nomPil FROM Pilote", "ORA-01917: user or role 'APP' does not exist"],
  ["CREATE GLOBAL TEMPORARY TABLE app.T2 (n INTEGER)", "ORA-01918: user 'APP' does not exist"],
  ["DELETE app.Pilote WHERE numPil = 1", "ORA-00942: table or view \"APP\".\"PILOTE\" does not exist"],
  ["DROP TABLE IF EXISTS \"App\".\"Tq\"", null],
  ["SELECT P.nomPil FROM Pilote P JOIN Vol V ON P.numPil = V.numPil", null],
  ["SELECT P.nomPil FROM Pilote P WHERE P.numPil IN (SELECT V.numPil FROM Vol V)", null],
  ["SELECT EXTRACT(YEAR FROM V.heureDep) FROM Vol V", null],
  ["SELECT TRIM(LEADING '0' FROM P.nomPil) FROM Pilote P", null],
  ["CREATE INDEX ix ON Pilote (nomPil)", null],
  // Alias de colonne : admis dans GROUP BY, HAVING et ORDER BY de son bloc (Oracle 23ai),
  // refusés dans WHERE, ON, START WITH / CONNECT BY et dans les sous-requêtes ; un nom de
  // vraie colonne (table, table dérivée, WITH, LDD du texte) reste la colonne.
  ["SELECT nomPil N FROM Pilote WHERE N = 'LEROY'", "ORA-00904"],
  ["SELECT nomPil \"Nom\" FROM Pilote WHERE \"Nom\" = 'LEROY'", "ORA-00904"],
  ["SELECT salaire * 2 AS double_sal FROM Pilote WHERE double_sal > 10000", "ORA-00904"],
  ["SELECT nomPil N FROM Pilote WHERE UPPER(N) LIKE 'L%'", "ORA-00904"],
  ["SELECT P.nomPil N FROM Pilote P JOIN Vol V ON N = 'LEROY'", "ORA-00904"],
  ["SELECT nomPil N FROM Pilote P WHERE EXISTS (SELECT 1 FROM Vol V WHERE V.numPil = P.numPil AND N = 'LEROY')", "ORA-00904"],
  ["SELECT nomPil N FROM Pilote WHERE salaire > 0 UNION SELECT nomAv FROM Avion WHERE N = 'X'", null],
  ["SELECT adresse ville, COUNT(*) FROM Pilote GROUP BY ville", null],
  ["SELECT adresse, COUNT(*) nb FROM Pilote GROUP BY adresse HAVING nb > 1", null],
  ["SELECT adresse ville, COUNT(*) FROM Pilote GROUP BY adresse HAVING ville <> 'PARIS'", null],
  ["SELECT adresse \"Ville\", COUNT(*) \"Nb\" FROM Pilote GROUP BY \"Ville\" HAVING \"Nb\" > 1", null],
  ["SELECT nomPil N FROM Pilote ORDER BY N", null],
  ["SELECT salaire nomPil FROM Pilote WHERE nomPil = 'LEROY'", null],
  ["SELECT nomPil AS villeDep FROM Pilote WHERE villeDep = 'X'", "ORA-00904"],
  ["SELECT nomPil villeDep FROM Pilote P WHERE EXISTS (SELECT 1 FROM Avion A WHERE villeDep = 'X')", "ORA-00904"],
  ["SELECT nomPil villeDep FROM Vol V, Pilote P WHERE EXISTS (SELECT 1 FROM Avion A WHERE villeDep = 'X')", null],
  ["SELECT P.nomPil villeDep FROM Pilote P JOIN Vol V ON villeDep = 'X'", null],
  ["SELECT nomPil nom FROM Pilote WHERE nomPil = :nom", null],
  ["SELECT P.nomPil numVol FROM Pilote P, Vol V WHERE P.numPil = V.numPil AND numVol = 1", null],
  ["SELECT N FROM (SELECT nomPil N FROM Pilote) WHERE N = 'LEROY'", null],
  ["SELECT N M FROM (SELECT nomPil N FROM Pilote) WHERE N = 'LEROY'", null],
  ["WITH r (n) AS (SELECT 1 FROM DUAL UNION ALL SELECT n + 1 FROM r WHERE n < 3) SELECT n FROM r", null],
  ["WITH c AS (SELECT nomPil N FROM Pilote) SELECT N X FROM c WHERE N = 'LEROY'", null],
  ["SELECT nomPil upper FROM Pilote WHERE UPPER(nomPil) = 'LEROY'", null],
  ["SELECT nomPil N FROM Pilote WHERE nomPil = 'N'", null],
  ["CREATE TABLE T2 (n INTEGER); SELECT 1 n FROM T2 WHERE n = 1", null],
  ["CREATE VIEW V2 AS SELECT nomPil N FROM Pilote; SELECT 1 N FROM V2 WHERE N = 'X'", null],
  ["SELECT \"numPil\" FROM Pilote", "ORA-00904"],
  // Noms définis dans la requête même : valides avec leur casse exacte entre guillemets.
  ["WITH \"ora-01427 #1\" AS (SELECT a FROM t WHERE a=2) SELECT (SELECT a FROM \"ora-01427 #1\") x FROM dual", null],
  ["WITH \"Lyonnais\" AS (SELECT nomPil FROM Pilote WHERE adresse = 'LYON') SELECT \"Lyonnais\".nomPil FROM \"Lyonnais\"", null],
  ["WITH T AS (SELECT 1 x FROM dual), \"Paris\" AS (SELECT 2 y FROM dual) SELECT y FROM \"Paris\"", null],
  ["WITH \"Villes\"(\"Ville\", \"Nb\") AS (SELECT adresse, COUNT(*) FROM Pilote GROUP BY adresse) SELECT \"Ville\", \"Nb\" FROM \"Villes\"", null],
  ["SELECT \"p\".nomPil FROM Pilote \"p\" WHERE \"p\".salaire > 5000", null],
  ["SELECT \"p\".nomPil FROM Pilote \"p\" JOIN Vol \"v\" ON \"p\".numPil = \"v\".numPil", null],
  ["SELECT \"Total\" FROM (SELECT COUNT(*) \"Total\" FROM Pilote)", null],
  ["SELECT nomPil \"Nom\" FROM Pilote ORDER BY \"Nom\"", null],
  ["SELECT CASE WHEN salaire > 5000 THEN 'oui' ELSE 'non' END \"Riche\" FROM Pilote ORDER BY \"Riche\"", null],
  ["SELECT nomPil \"Nom\" FROM Pilote UNION SELECT nomAv FROM Avion ORDER BY \"Nom\"", null],
  ["SELECT \"Nom\" FROM Pilote \"p\"", "ORA-00904"],
  ["SELECT nomPil FROM Pilote WHERE adresse = \"Lyon\"", "ORA-00904"],
  ["WITH \"Lyonnais\" AS (SELECT nomPil FROM Pilote) SELECT nomPil FROM \"lyonnais\"", "ORA-00942"],
  // Chaque nom garde son rôle : relation (sous-requête du WITH, alias de table) ou colonne.
  ["WITH X(\"a\") AS (SELECT 1 FROM dual) SELECT \"a\" FROM X", null],
  ["WITH \"Lyonnais\" AS (SELECT nomPil FROM Pilote) SELECT P.nomPil FROM Pilote P, \"Lyonnais\" L WHERE P.nomPil = L.nomPil", null],
  ["SELECT \"a\" FROM t WHERE EXISTS (SELECT 1 FROM u \"a\" WHERE 1=1)", "ORA-00904"],
  ["WITH \"a\" AS (SELECT 1 FROM dual) SELECT \"a\" FROM t", "ORA-00904"],
  ["SELECT \"Nom\".x FROM (SELECT nomPil \"Nom\" FROM Pilote)", "ORA-00904"],
  ["SELECT EXTRACT(YEAR FROM \"d\") FROM (SELECT DATE '2020-01-01' AS \"d\" FROM dual)", null],
  ["SELECT TRIM(LEADING '0' FROM \"n\") FROM (SELECT '007' \"n\" FROM dual)", null],
  ["WITH \"cte\" AS (SELECT 1 AS c FROM dual) SELECT t.a FROM t JOIN u ON t.a=u.b, \"cte\"", null],
  ["WITH \"cte\" AS (SELECT 1 AS c FROM dual) SELECT a FROM t JOIN t u USING (a), \"cte\"", null],
  // Portée : un alias de colonne ne vaut que dans son bloc ; une table dérivée ou une
  // sous-requête du WITH expose ses colonnes ; un alias de table vaut aussi dans les
  // sous-requêtes corrélées.
  ["SELECT nomPil FROM Pilote WHERE numPil IN (SELECT numPil \"Num\" FROM Vol) ORDER BY \"Num\"", "ORA-00904"],
  ["SELECT nomPil \"Nom\" FROM Pilote P WHERE EXISTS (SELECT 1 FROM Vol V WHERE \"Nom\" = 'X')", "ORA-00904"],
  ["SELECT \"a\".nomPil FROM Pilote WHERE EXISTS (SELECT 1 FROM Vol \"a\")", "ORA-00904"],
  ["SELECT (SELECT COUNT(*) \"Nb\" FROM Vol) FROM Pilote ORDER BY \"Nb\"", "ORA-00904"],
  ["SELECT (SELECT COUNT(*) FROM Vol) \"Nb\" FROM Pilote ORDER BY \"Nb\"", null],
  ["SELECT nomPil \"Nom\" FROM Pilote ORDER BY UPPER(\"Nom\")", null],
  ["(SELECT nomPil \"Nom\" FROM Pilote) UNION (SELECT nomAv FROM Avion) ORDER BY \"Nom\"", null],
  ["SELECT nomPil FROM Pilote WHERE numPil > ALL (SELECT numPil \"Num\" FROM Vol) ORDER BY \"Num\"", "ORA-00904"],
  ["SELECT nomPil FROM Pilote WHERE numPil IN ((SELECT numPil \"Num\" FROM Vol) UNION (SELECT numPil FROM Vol)) ORDER BY \"Num\"", "ORA-00904"],
  ["SELECT nomPil FROM Pilote UNION SELECT nomAv \"Nom\" FROM Avion ORDER BY \"Nom\"", "ORA-00904"],
  ["(SELECT nomPil FROM Pilote) UNION (SELECT nomAv \"Nom\" FROM Avion) ORDER BY \"Nom\"", "ORA-00904"],
  ["SELECT nomPil \"Nom\" FROM Pilote UNION ALL SELECT nomAv FROM Avion ORDER BY \"Nom\"", null],
  ["(SELECT nomPil \"Nom\" FROM Pilote) UNION ALL (SELECT nomAv FROM Avion) ORDER BY \"Nom\"", null],
  // Instruction entière entre parenthèses ; plusieurs instructions séparées par « ; ».
  ["(SELECT nomPil \"Nom\" FROM Pilote) ORDER BY \"Nom\"", null],
  ["((SELECT nomPil \"Nom\" FROM Pilote)) ORDER BY \"Nom\"", null],
  ["(SELECT nomPil \"Nom\" FROM Pilote UNION SELECT nomAv FROM Avion) ORDER BY \"Nom\"", null],
  ["SELECT * FROM ((SELECT nomPil \"Nom\" FROM Pilote)) ORDER BY \"Nom\"", null],
  ["SELECT nomPil \"Nom\" FROM Pilote UNION SELECT nomAv FROM Avion; SELECT nomAv \"Av\" FROM Avion ORDER BY \"Av\"", null],
  ["SELECT nomPil; (SELECT nomPil \"Nom\" FROM Pilote) ORDER BY \"Nom\"", null],
  ["SELECT nomPil FROM Pilote WHERE numPil IN ((SELECT numPil \"Num\" FROM Vol)) ORDER BY \"Num\"", "ORA-00904"],
  // Instructions isolées : un alias ou un WITH ne vaut que dans son instruction ; les noms
  // créés par le LDD (table, vue, colonnes, contraintes) valent pour les instructions suivantes.
  ["SELECT nomPil \"Nom\" FROM Pilote; SELECT \"Nom\" FROM Avion", "ORA-00904"],
  ["WITH \"Ly\" AS (SELECT nomPil FROM Pilote) SELECT * FROM \"Ly\"; SELECT * FROM \"Ly\"", "ORA-00942"],
  ["SELECT \"p\".nomPil FROM Pilote \"p\"; SELECT \"p\".nomPil FROM Pilote", "ORA-00904"],
  ["SELECT \"Col\" FROM \"Tq\"; CREATE TABLE \"Tq\" (\"Col\" INTEGER)", "ORA-00942"],
  ["CREATE VIEW \"Vue\" AS SELECT nomPil \"Nom\" FROM Pilote \"p\"; SELECT \"p\".nomPil FROM Pilote", "ORA-00904"],
  ["CREATE TABLE \"Tq\" (\"Col\" INTEGER, b INTEGER); INSERT INTO \"Tq\" (\"Col\", b) VALUES (1, 2); SELECT \"Col\" FROM \"Tq\"", null],
  ["CREATE TABLE \"Tq\" (\"Col\" INTEGER CONSTRAINT \"ck_col\" CHECK (\"Col\" > 0)); UPDATE \"Tq\" SET \"Col\" = 1", null],
  ["CREATE TABLE \"Pa\" (id INTEGER PRIMARY KEY); CREATE TABLE \"En\" (id INTEGER, CONSTRAINT \"fk_pa\" FOREIGN KEY (id) REFERENCES \"Pa\" (id)); DELETE FROM \"En\"", null],
  ["CREATE VIEW \"Vue\" AS SELECT nomPil \"Nom\" FROM Pilote; SELECT \"Nom\" FROM \"Vue\"", null],
  ["CREATE OR REPLACE VIEW V (\"Nom\", \"Ad\") AS SELECT nomPil, adresse FROM Pilote; SELECT \"Nom\", \"Ad\" FROM V", null],
  ["CREATE TABLE \"Copie\" AS SELECT nomPil \"Nom\" FROM Pilote; SELECT \"Nom\" FROM \"Copie\"", null],
  ["CREATE TABLE \"Tq\" (a INTEGER); ALTER TABLE \"Tq\" ADD (\"Col\" INTEGER); SELECT \"Col\" FROM \"Tq\"", null],
  ["CREATE TABLE \"Tq\" (a INTEGER); ALTER TABLE \"Tq\" ADD \"Col\" INTEGER; SELECT \"Col\" FROM \"Tq\"", null],
  ["CREATE TABLE \"Tq\" (a INTEGER); ALTER TABLE \"Tq\" RENAME COLUMN a TO \"Col\"; SELECT \"Col\" FROM \"Tq\"", null],
  ["CREATE TABLE T (a INTEGER); ALTER TABLE T RENAME TO \"Tq\"; SELECT a FROM \"Tq\"", null],
  ["CREATE TABLE TQ (\"MiXeD\" INTEGER, b INTEGER); CREATE VIEW VQ AS SELECT numVol AS \"MiXeD\", numVol + 1 n FROM Vol; SELECT TQ.*, VQ.* FROM TQ, VQ", null],
  ["CREATE TABLE \"Tq\" (a INTEGER CONSTRAINT \"ck_a\" CHECK (a > 0)); ALTER TABLE \"Tq\" DROP CONSTRAINT \"ck_a\"", null],
  ["CREATE TABLE \"Tq\" (a INTEGER); ALTER TABLE \"Tq\" ADD CONSTRAINT \"ck_a\" CHECK (a > 0); ALTER TABLE \"Tq\" DROP CONSTRAINT \"ck_a\"", null],
  ["CREATE TABLE \"Tq\" (\"Col\" INTEGER); CREATE INDEX \"Ix\" ON \"Tq\" (\"Col\"); DROP INDEX \"Ix\"", null],
  ["CREATE TABLE \"Tq\" (\"Col\" INTEGER); CREATE UNIQUE INDEX ix ON \"Tq\" (\"Col\")", null],
  ["CREATE TABLE \"Tq\" (a INTEGER CONSTRAINT \"Pk\" PRIMARY KEY); ALTER TABLE \"Tq\" RENAME CONSTRAINT \"Pk\" TO \"Pk2\"; ALTER TABLE \"Tq\" DROP CONSTRAINT \"Pk2\"", null],
  ["CREATE TABLE \"Tq\" (a INTEGER); DROP INDEX \"Ix\"", "ORA-01418"],
  // Nom qualifié par un schéma (app."Tq") : le schéma APP n'existe pas, comme sous Oracle.
  ["CREATE TABLE app.\"Tq\" (\"Col\" INTEGER); INSERT INTO app.\"Tq\" (\"Col\") VALUES (1); UPDATE app.\"Tq\" SET \"Col\" = 2; SELECT \"Col\" FROM app.\"Tq\"", "ORA-01918: user 'APP' does not exist"],
  ["CREATE VIEW app.\"Vq\" AS SELECT nomPil \"Nom\" FROM Pilote; SELECT \"Nom\" FROM app.\"Vq\"", "ORA-01918: user 'APP' does not exist"],
  ["CREATE TABLE \"Tq\" (\"Col\" INTEGER); CREATE INDEX app.\"Ix\" ON app.\"Tq\" (\"Col\"); DROP INDEX app.\"Ix\"", "ORA-01918: user 'APP' does not exist"],
  ["CREATE TABLE \"Tq\" (a INTEGER); CREATE INDEX \"Ix\" ON app.\"Tq\" (a)", "ORA-00942: table or view \"APP\".\"Tq\" does not exist"],
  ["CREATE TABLE \"Tq\" (a INTEGER); ALTER TABLE app.\"Tq\" ADD \"Col\" INTEGER", "ORA-00942: table or view \"APP\".\"Tq\" does not exist"],
  ["INSERT INTO app.\"Tq\" (a) VALUES (1)", "ORA-00942"],
  ["CREATE VIEW \"Vue\" AS (SELECT nomPil \"Nom\" FROM Pilote); SELECT \"Nom\" FROM \"Vue\"", null],
  ["CREATE TABLE \"Copie\" AS (SELECT nomPil \"Nom\" FROM Pilote); SELECT \"Nom\" FROM \"Copie\"", null],
  ["CREATE TABLE \"Tq\" (\"Col\" INTEGER; SELECT \"Col\" FROM \"Tq\"", "ORA-"],
  ["SELECT \"Nom\" FROM (SELECT nomPil \"Nom\" FROM Pilote; SELECT 1 FROM dual", "ORA-00907"],
  ["SELECT \"Nom\" FROM (SELECT * FROM (SELECT nomPil \"Nom\" FROM Pilote))", null],
  ["SELECT D.\"Nom\" FROM (SELECT nomPil \"Nom\" FROM Pilote) D WHERE EXISTS (SELECT 1 FROM Vol V WHERE D.\"Nom\" = 'X')", null],
  ["SELECT \"Nom\" FROM Pilote P JOIN (SELECT numPil, nomPil \"Nom\" FROM Pilote) D ON P.numPil = D.numPil", null],
  ["WITH C AS (SELECT nomPil \"Nom\" FROM Pilote) SELECT nomPil FROM Pilote WHERE nomPil IN (SELECT \"Nom\" FROM C)", null],
  ["SELECT P.nomPil FROM Pilote \"p2\", Pilote P WHERE EXISTS (SELECT 1 FROM Vol V WHERE V.numPil = \"p2\".numPil)", null],
  // TRIM : formes refusées par Oracle (SQLite accepte TRIM(s, c)).
  ["SELECT TRIM(nomPil, 'D') FROM Pilote", "ORA-00907: missing right parenthesis"],
  ["SELECT nomPil FROM Pilote WHERE TRIM(nomPil, 'D') = 'UPRE'", "ORA-00907: missing right parenthesis"],
  ["SELECT TRIM(FROM nomPil) FROM Pilote", "ORA-30000: missing either trim specification or char expression in TRIM"],
  ["SELECT TRIM(LEADING nomPil) FROM Pilote", "ORA-00923: FROM keyword not found where expected"],
  ["SELECT TRIM(LEADING 'x' FROM nomPil, 'y') FROM Pilote", "ORA-00907: missing right parenthesis"],
  ["CREATE INDEX IF NOT EXISTS i ON trim(a, b)", null],
  ["CREATE UNIQUE INDEX IF NOT EXISTS app_i ON trim(a, b)", null],
  ["SELECT TRIM(LEADING 'D' FROM nomPil), TRIM(nomPil), TRIM(SUBSTR(nomPil, 1, 2)), TRIM(LEADING FROM nomPil) FROM Pilote", null],
  // Opérateurs d'autres langages (relevés sous Oracle 23ai) : == et === (SQLite accepte ==),
  // % (pourcentage ou reste de la division) refusé dès la lecture, selon ce qui le précède.
  ["SELECT * FROM Pilote WHERE salaire == 1", "ORA-00936: missing expression - "],
  ["SELECT salaire == 1 FROM Pilote", "ORA-00936: missing expression - "],
  ["SELECT * FROM Pilote WHERE salaire === 1", "ORA-00936: missing expression - "],
  ["DELETE FROM Pilote WHERE numPil == 1", "ORA-00936: missing expression - "],
  ["UPDATE Pilote SET salaire == 1", "ORA-00936: missing expression - "],
  ["UPDATE Pilote SET salaire = salaire - 50%", "ORA-00911: %: invalid character after <number> - "],
  ["SELECT salaire * 0.5% FROM Pilote", "ORA-00911: %: invalid character after <number> - "],
  ["SELECT salaire % 2 FROM Pilote", "ORA-00911: %: invalid character after <identifier> - "],
  ["SELECT (salaire) % 2 FROM Pilote", "ORA-00911: %: invalid character after ) - "],
  ["SELECT '50%' FROM Pilote WHERE nomPil LIKE '%A%' AND salaire <> 1 AND salaire != 2", null],
  // INSERT INTO table alias (colonnes) : l'alias n'est pas un appel de fonction.
  ["INSERT INTO Pilote P (P.numPil, P.nomPil) VALUES (1, 'X')", null],
];

// [fonction, ...arguments] (SYSDATE exclue : non déterministe).
const CALLS = [
  ["ORA_ADD", "2004-04-05", 4], ["ORA_ADD", 4, "2004-04-05"], ["ORA_SUB", "2004-04-05", 1],
  ["ORA_SUB", "2004-06-20", "2004-03-25"], ["ORA_SUB", "2004-03-25 06:00:00", "2004-03-24 18:00:00"],
  ["ORA_ADD", "2004-02-28", 1], ["ORA_ADD", "2003-02-28", 1], ["ORA_ADD", "2004-12-31", 0.5],
  ["ORA_ADD", "2004-12-31 23:59:59", 1 / 86400], ["ORA_SUB", "2004-01-01", 0.25], ["ORA_ADD", "2004-02-30", 1],
  ["ORA_ADD", "0001-01-01", 1], ["ORA_SUB", "0001-01-01", 1], ["ORA_ADD", "9999-12-31", 1],
  ["ORA_DIV", 7, 2], ["ORA_DIV", 13, 8], ["ORA_DIV", 6, 2], ["ORA_DIV", -7, 2],
  ["ORA_DIV", 1, 3], ["ORA_DIV", 2.5, 0.5], ["ORA_DIV", 1, 0], ["ORA_DIV", "10", "4"], ["ORA_DIV", "2004-01-01", 2],
  ["ORA_MUL", 3, 4], ["ORA_MUL", 0.1, 3], ["ORA_MUL", 4.35, 100], ["ORA_MUL", "12", 2], ["ORA_MUL", "ABC", 2],
  ["ORA_MUL", null, 2], ["ORA_MUL", "2004-01-01", 2], ["ORA_MUL", 1 / 3, 3], ["ORA_MUL", 1e200, 1e-210],
  ["ORA_SNAP", 21.189999999999998], ["ORA_SNAP", 1 / 3], ["ORA_SNAP", 12], ["ORA_SNAP", null], ["ORA_SNAP", Math.SQRT2], ["ORA_SNAP", 1 / 27], ["ORA_MUL", 1e100, 1e100],
  ["ORA_MUL", 3, 1e18], ["ORA_ADD", 1e15, 0.1], ["ORA_MOD", -4, 2],
  ["ORA_SUB", 1000.1, 1000], ["ORA_DIV", 0.3, 0.1], ["ORA_MOD", 1.1, 0.1], ["ORA_DATE_TEXT", 3],
  ["ORA_ADD", 0.1, 0.2], ["ORA_SUB", 1, 2], ["ORA_ADD", "10", 1], ["ORA_ADD", " 12 ", ".5"], ["ORA_ADD", "ABC", 1],
  ["ORA_ADD", "", 1], ["ORA_ADD", null, 1], ["ORA_SUB", 1, null], ["ORA_DIV", null, 0],
  ["ORA_ADD", "2004-01-01", "2004-01-02"], ["ORA_SUB", 5, "2004-01-01"], ["ORA_ADD", "1e3", 1], ["ORA_ADD", "12:00", 1],
  ["ORA_CONCAT", "A", null], ["ORA_CONCAT", null, null], ["ORA_CONCAT", null, "B"], ["ORA_CONCAT", 1, 0.5],
  ["ORA_CONCAT", "x", -0.25], ["ORA_CONCAT", 3, 2.0], ["ORA_CONCAT", "n=", 1e21], ["ORA_CONCAT", "n=", 1e-7],
  ["ORA_NVL", null, 0], ["ORA_NVL", 5, 0], ["ORA_NVL2", null, "a", "b"], ["ORA_NVL2", 1, "a", "b"],
  ["ORA_MOD", 11, 4], ["ORA_MOD", -11, 4], ["ORA_MOD", 11, -4], ["ORA_MOD", 7.5, 2], ["ORA_MOD", 7, 0],
  ["ORA_MOD", null, 2], ["ORA_MOD", "9", "4"],
  ["ORA_LPAD", "7", 3, "0"], ["ORA_LPAD", "abc", 2, " "], ["ORA_LPAD", "ab", 7, "xyz"], ["ORA_LPAD", "a", 0, " "],
  ["ORA_LPAD", 42, 5, "*"], ["ORA_RPAD", "AB", 5, "xy"], ["ORA_RPAD", "AB", 5, null], ["ORA_RPAD", null, 5, " "],
  ["ORA_INITCAP", "jean-paul DUPONT"], ["ORA_INITCAP", "o'neil mcdonald3x"], ["ORA_INITCAP", null],
  ["ORA_SUBSTR", "BARBIER", 0, 3], ["ORA_SUBSTR", "BARBIER", 1, 3], ["ORA_SUBSTR", "BARBIER", -3, null],
  ["ORA_SUBSTR", "BARBIER", 3, null], ["ORA_SUBSTR", "BARBIER", 10, null], ["ORA_SUBSTR", "BARBIER", -10, null],
  ["ORA_SUBSTR", "BARBIER", 2, 0], ["ORA_SUBSTR", "BARBIER", 2.7, 2.9], ["ORA_SUBSTR", 12345, 2, 2],
  // REGEXP_LIKE : motif POSIX et options
  ["ORA_REGEXP_LIKE", "01-23-45-67-89", "[0-9][0-9]-[0-9][0-9]-[0-9][0-9]-[0-9][0-9]-[0-9][0-9]", null],
  ["ORA_REGEXP_LIKE", "abc", "[0-9][0-9]-[0-9][0-9]-[0-9][0-9]-[0-9][0-9]-[0-9][0-9]", null],
  ["ORA_REGEXP_LIKE", "xxabcxx", "abc", null],
  ["ORA_REGEXP_LIKE", "Dupond", "^dup", null],
  ["ORA_REGEXP_LIKE", "Dupond", "^dup", "i"],
  ["ORA_REGEXP_LIKE", "DUPOND", "^dup", "ic"],
  ["ORA_REGEXP_LIKE", "a1", "^[[:alpha:]][[:digit:]]$", null],
  ["ORA_REGEXP_LIKE", "Éa", "^[[:upper:]][[:lower:]]$", null],
  ["ORA_REGEXP_LIKE", "Dupond", "^(Dup|Dur)on?d$", null],
  ["ORA_REGEXP_LIKE", null, "a", null],
  ["ORA_REGEXP_LIKE", "a", null, null],
  ["ORA_REGEXP_LIKE", "a", "[", null],
  ["ORA_REGEXP_LIKE", "a", "(a", null],
  ["ORA_REGEXP_LIKE", "a", "a)", null],
  ["ORA_REGEXP_LIKE", "a", "[[:foo:]]", null],
  ["ORA_REGEXP_LIKE", "aaa", "^a{2,3}$", null],
  ["ORA_REGEXP_LIKE", "a", "a{3,2}", null],
  ["ORA_REGEXP_LIKE", "a{,2}", "^a{,2}$", null],
  ["ORA_REGEXP_LIKE", "a b_1", "^\\w\\s\\w\\W?_\\d$", null],
  ["ORA_REGEXP_LIKE", "a\\b", "^a[\\]b$", null],
  ["ORA_REGEXP_LIKE", "]", "^[]]$", null],
  ["ORA_REGEXP_LIKE", "a]", "^[^]]$", null],
  ["ORA_REGEXP_LIKE", "a-b", "^a[a-]b$", null],
  ["ORA_REGEXP_LIKE", "a", "[b-a]", null],
  ["ORA_REGEXP_LIKE", "abab", "^(ab)\\1$", null],
  ["ORA_REGEXP_LIKE", "a", "\\1", null],
  ["ORA_REGEXP_LIKE", "a", "a", "z"],
  ["ORA_REGEXP_LIKE", "a\nb", "^a.b$", null],
  ["ORA_REGEXP_LIKE", "a\nb", "^a.b$", "n"],
  ["ORA_REGEXP_LIKE", "a\nb", "^b$", null],
  ["ORA_REGEXP_LIKE", "a\nb", "^b$", "m"],
  ["ORA_REGEXP_LIKE", "a\n", "^a$", null],
  ["ORA_REGEXP_LIKE", "a", "*a", null],
  ["ORA_REGEXP_LIKE", "a", "a**", null],
  ["ORA_REGEXP_LIKE", "aaa", "^a+?$", null],
  ["ORA_REGEXP_LIKE", "a.c", "^a\\.c$", null],
  ["ORA_REGEXP_LIKE", "ab", "^a b$", "x"],
  ["ORA_REGEXP_LIKE", "a(b", "a[(]b", null],
  ["ORA_REGEXP_LIKE", "a", "(?:a)", null],
  ["ORA_REGEXP_LIKE", "a/b-c#d~", "^a/b-c#d~$", null],
  ["ORA_REGEXP_LIKE", "a", "a\\", null],
  ["ORA_REGEXP_LIKE", 12, "^1[[:digit:]]$", null],
  ["ORA_REGEXP_LIKE", "aa", "^(a|)*$", null],
  ["ORA_INSTR", "BANANA", "AN", 1, 1], ["ORA_INSTR", "BANANA", "AN", 1, 2], ["ORA_INSTR", "BANANA", "AN", -1, 1],
  ["ORA_INSTR", "BANANA", "AN", -1, 2], ["ORA_INSTR", "BANANA", "AN", 3, 2], ["ORA_INSTR", "BANANA", "X", 1, 1],
  ["ORA_INSTR", "BANANA", "A", 0, 1], ["ORA_INSTR", "BANANA", "A", 1, 0], ["ORA_INSTR", "BANANA", "A", -2, 1],
  ["ORA_TO_NUMBER", "12.5"], ["ORA_TO_NUMBER", " -3 "], ["ORA_TO_NUMBER", "1,5"], ["ORA_TO_NUMBER", null],
  ["ORA_TO_CHAR", "2004-04-05", null], ["ORA_TO_CHAR", "2004-04-05", "YYYY-MM-DD"],
  ["ORA_TO_CHAR", "2004-04-05", "Day DD Month YYYY"], ["ORA_TO_CHAR", "2004-04-05", "fmDay DD fmMonth YYYY"],
  ["ORA_TO_CHAR", "2004-04-05", "DY dd mon yy Q DDD D J RM"], ["ORA_TO_CHAR", "2004-12-31 15:07:09", "HH24:MI:SS HH12 AM a.m."],
  ["ORA_TO_CHAR", "2004-12-31 00:30:00", "HH:MI pm"], ["ORA_TO_CHAR", "2004-04-05", "\"le\" DD \"du mois\""],
  ["ORA_TO_CHAR", "2004-04-05", "YYYY XX"], ["ORA_TO_CHAR", 0.5, null], ["ORA_TO_CHAR", -0.5, null],
  ["ORA_TO_CHAR", 1234, null], ["ORA_TO_CHAR", "texte", null], ["ORA_TO_CHAR", null, "YYYY"],
  // Formats numériques (règles validées sur 899 cas relevés sur Oracle)
  ["ORA_TO_CHAR", 1234, "9999"], ["ORA_TO_CHAR", 1234.5, "9999.99"], ["ORA_TO_CHAR", -5, "999"],
  ["ORA_TO_CHAR", 0, "999"], ["ORA_TO_CHAR", 0, "999.99"], ["ORA_TO_CHAR", -0.004, "999.99"],
  ["ORA_TO_CHAR", 12345, "999"], ["ORA_TO_CHAR", 5, "9099"], ["ORA_TO_CHAR", 12, "9,999"],
  ["ORA_TO_CHAR", 1234.567, "$9,999.99"], ["ORA_TO_CHAR", -0.5, "FM$9,999.99"], ["ORA_TO_CHAR", 1234, "FM9999.99"],
  ["ORA_TO_CHAR", 0, "FM9999.99"], ["ORA_TO_CHAR", 0.5, "FM999.00"], ["ORA_TO_CHAR", -7, "S9999"],
  ["ORA_TO_CHAR", -7, "9999S"], ["ORA_TO_CHAR", 7, "9999MI"], ["ORA_TO_CHAR", -7, "9999PR"],
  ["ORA_TO_CHAR", 7, "9999PR"], ["ORA_TO_CHAR", 0, "B9,999.99"], ["ORA_TO_CHAR", 0.05, "FMB999"],
  ["ORA_TO_CHAR", 999.995, "9.99EEEE"], ["ORA_TO_CHAR", 0, "9.99EEEE"], ["ORA_TO_CHAR", 12, "FM9.99EEEE"],
  ["ORA_TO_CHAR", 0.0000123, "0.00EEEE"], ["ORA_TO_CHAR", 2.675, "9.99"], ["ORA_TO_CHAR", 5, ".99"],
  ["ORA_TO_CHAR", "12", "999"], ["ORA_TO_CHAR", 5, "9.9.9"], ["ORA_TO_CHAR", 5, "9X9"], ["ORA_TO_CHAR", 5, "99EEEE"],
  ["ORA_TO_DATE", "2004-06-01", "YYYY-MM-DD"], ["ORA_TO_DATE", "01/06/2004", "DD/MM/YYYY"],
  ["ORA_TO_DATE", "01-JUN-04", null], ["ORA_TO_DATE", "1-jun-2004", null], ["ORA_TO_DATE", "05-APR-99", "DD-MON-RR"],
  ["ORA_TO_DATE", "05-APR-49", "DD-MON-RR"], ["ORA_TO_DATE", "05 april 2004", "DD MONTH YYYY"],
  ["ORA_TO_DATE", "20040405", "YYYYMMDD"], ["ORA_TO_DATE", 20040405, "YYYYMMDD"],
  ["ORA_TO_DATE", "2004-04-05 18:30:15", "YYYY-MM-DD HH24:MI:SS"], ["ORA_TO_DATE", "05/04/2004 06:30 PM", "DD/MM/YYYY HH:MI AM"],
  ["ORA_TO_DATE", "05/04/2004 12:00 AM", "DD/MM/YYYY HH12:MI AM"], ["ORA_TO_DATE", "Monday 05/04/2004", "DAY DD/MM/YYYY"],
  ["ORA_TO_DATE", "le 05/04/2004", "\"le\" DD/MM/YYYY"], ["ORA_TO_DATE", "2004-04-05", null],
  ["ORA_TO_DATE", "31/02/2004", "DD/MM/YYYY"], ["ORA_TO_DATE", "01/13/2004", "DD/MM/YYYY"],
  ["ORA_TO_DATE", "01/06/2004 extra", "DD/MM/YYYY"], ["ORA_TO_DATE", "01/06", "DD/MM/YYYY"],
  ["ORA_TO_DATE", "01/xx/2004", "DD/MM/YYYY"], ["ORA_TO_DATE", "05/04/2004 25:00", "DD/MM/YYYY HH24:MI"],
  ["ORA_TO_DATE", "05/04/2004 13:00", "DD/MM/YYYY HH:MI"], ["ORA_TO_DATE", "0000-01-01", "YYYY-MM-DD"],
  ["ORA_TO_DATE", "2004-04-05", "YYYY-MM-DD J"], ["ORA_TO_DATE", null, "YYYY"],
  ["ORA_ADD_MONTHS", "2004-01-31", 1], ["ORA_ADD_MONTHS", "2004-02-29", 12], ["ORA_ADD_MONTHS", "2004-02-28", 1],
  ["ORA_ADD_MONTHS", "2004-03-15 10:00:00", -14], ["ORA_ADD_MONTHS", "2004-01-15", 1.9], ["ORA_ADD_MONTHS", 5, 1],
  ["ORA_MONTHS_BETWEEN", "2004-06-20", "2004-03-25"], ["ORA_MONTHS_BETWEEN", "2004-06-20", "2004-03-20"],
  ["ORA_MONTHS_BETWEEN", "2004-02-29", "2004-01-31"], ["ORA_MONTHS_BETWEEN", "2004-01-01 12:00:00", "2004-02-15"],
  ["ORA_LAST_DAY", "2004-02-10"], ["ORA_LAST_DAY", "2003-02-10 08:00:00"], ["ORA_LAST_DAY", "2004-12-31"],
  ["ORA_TRUNC", 2.57, 1], ["ORA_TRUNC", 0.29, 2], ["ORA_TRUNC", 1234.5, -2], ["ORA_TRUNC", -7.9, null],
  ["ORA_TRUNC", 15, -1], ["ORA_TRUNC", 99, -2], ["ORA_TRUNC", 1e-7, 3], ["ORA_TRUNC", 123456789.987, 1],
  ["ORA_TRUNC", "2004-04-05 18:30:00", null], ["ORA_TRUNC", "2004-04-05", "MM"], ["ORA_TRUNC", "2004-08-05", "Q"],
  ["ORA_TRUNC", "2004-04-05", "YYYY"], ["ORA_TRUNC", "2004-04-07", "DAY"], ["ORA_TRUNC", "2004-04-05 18:30:00", "HH24"],
  ["ORA_TRUNC", "2004-04-05 18:30:45", "MI"], ["ORA_TRUNC", "2004-04-05", "XX"],
  ["ORA_ROUND", 2.675, 2], ["ORA_ROUND", -2.5, null], ["ORA_ROUND", 2.5, null], ["ORA_ROUND", 1234.567, -2],
  ["ORA_ROUND", 1250, -2], ["ORA_ROUND", -0.004, 2], ["ORA_ROUND", 5666.666666666667, 2], ["ORA_ROUND", 0.125, 2],
  ["ORA_ROUND", 999.995, 2], ["ORA_ROUND", 7, 1.9], ["ORA_ROUND", "12.345", "1"], ["ORA_ROUND", null, 2],
  ["ORA_ROUND", "2004-04-05 11:59:59", null], ["ORA_ROUND", "2004-04-05 12:00:00", null], ["ORA_ROUND", "2004-04-05", "MM"],
  ["ORA_CAST_DATE", "2004-04-05"], ["ORA_CAST_DATE", "05-APR-04"], ["ORA_CAST_DATE", "2004/04/05"], ["ORA_CAST_DATE", null],
  ["ORA_AS_DATE", "2004-04-05 18:00:00"], ["ORA_AS_DATE", "18:30"], ["ORA_AS_DATE", "05-APR-04"], ["ORA_AS_DATE", "PARIS"],
  ["ORA_AS_DATE", 18], ["ORA_AS_DATE", null],
  ["ORA_HOUR_TEXT", "18:00", `${MOIS}-01 18:30:00`], ["ORA_HOUR_TEXT", "18", 5], ["ORA_HOUR_TEXT", "18h", 5],
  ["ORA_HOUR_TEXT", "18", "19"], ["ORA_HOUR_TEXT", "18", null],
  ["ORA_DATE_TEXT", `${MOIS}-01 18:30:00`], ["ORA_DATE_TEXT", `${MOIS}-01`], ["ORA_DATE_TEXT", 5], ["ORA_DATE_TEXT", null],
  ["ORA_NOT_DATE", `${MOIS}-01 18:30:00`, "18:30"], ["ORA_NOT_DATE", "PARIS", "18:30"], ["ORA_NOT_DATE", null, "18:30"],
  ["ORA_SUBSTR", `${MOIS}-01 18:30:00`, 1, 2], ["ORA_CONCAT", "le ", `${MOIS}-01 18:30:00`], ["ORA_SUBSTR", `${MOIS}-01`, 1, 4],
  ["ORA_AS_NUM", 18], ["ORA_AS_NUM", 1.5], ["ORA_AS_NUM", " 18 "], ["ORA_AS_NUM", "18:30"], ["ORA_AS_NUM", "2004-04-05"], ["ORA_AS_NUM", null],
  ["ORA_EXTRACT", "YEAR", "2004-04-05"], ["ORA_EXTRACT", "MONTH", "2004-04-05"], ["ORA_EXTRACT", "DAY", "2004-04-05"],
  ["ORA_EXTRACT", "HOUR", "2004-04-05 10:00:00"], ["ORA_EXTRACT", "YEAR", 2004], ["ORA_EXTRACT", "YEAR", null],
  // TRIM(mode, caractère, chaîne), valeurs relevées sous Oracle 23ai
  ["ORA_TRIM", "LEADING", "x", "xxAxx"], ["ORA_TRIM", "TRAILING", "x", "xxAxx"], ["ORA_TRIM", "BOTH", "x", "xxAxx"],
  ["ORA_TRIM", "LEADING", " ", "  A  "], ["ORA_TRIM", "BOTH", " ", "   "], ["ORA_TRIM", "BOTH", "x", "xxx"],
  ["ORA_TRIM", "BOTH", null, "a"], ["ORA_TRIM", "BOTH", "a", null], ["ORA_TRIM", "BOTH", "xy", "xyAxy"],
  ["ORA_TRIM", "LEADING", 0, 120], ["ORA_TRIM", "LEADING", 1, 1120], ["ORA_TRIM", "BOTH", 1, 11.5],
  ["ORA_TRIM", "LEADING", "😀", "😀😀abc😀"], ["ORA_TRIM", "BOTH", "😀", "😀a😀"],
];

// Variantes des corrigés, découpées par td_correction.py (lecture des corrigés, côté Python).
const corpus = JSON.parse(execFileSync("python3", ["-c", `
import sys, json, glob
sys.path.insert(0, 'scripts')
import td_correction
corpus = []
for path in sorted(glob.glob('docs/r*/td*/*-correction.sql')):
    for s in td_correction.parse_sql(path)['sections']:
        for q in s['items']:
            for v in q.get('variants', []):
                if v.get('sql', '').strip():
                    corpus.append(td_correction._strip_noqa(v['sql']).strip().rstrip(';'))
print(json.dumps(corpus))
`], { encoding: "utf-8", maxBuffer: 64 << 20 }));

function jsCall(name, ...args) {
  try { return { ok: ORACLE_FUNCTIONS[name](...args) }; } catch (e) { return { err: String(e) }; }
}
// Valeurs écrites sans le mois courant (voir MOIS).
const portable = (v) => JSON.parse(JSON.stringify(v).split(MOIS).join("@MOIS@").split(MON_RR).join("@MON-RR@")
  .split(`"${today.getFullYear()}"`).join('"@ANNEE@"'));

const actual = {
  translations: FIXTURES.map(translateOracle),
  calls: CALLS.map((c) => portable(jsCall(...c))),
  checks: FIXTURES.map(checkOracle),
};
if (process.argv.includes("--update")) {
  writeFileSync(EXPECTED, JSON.stringify(actual, null, 1) + "\n");
  console.log(`Valeurs attendues réécrites : ${EXPECTED.pathname}`);
  process.exit(0);
}
const expected = JSON.parse(readFileSync(EXPECTED, "utf-8"));

let ok = 0, ko = 0;
FIXTURES.forEach((sql, i) => {
  const js = actual.translations[i];
  const problems = [];
  if (js !== expected.translations[i]) problems.push(`traduction inattendue\n  obtenue : ${js}\n  attendue : ${expected.translations[i]}`);
  if (actual.checks[i] !== expected.checks[i]) problems.push(`contrôle strict ${JSON.stringify(actual.checks[i])}, attendu ${JSON.stringify(expected.checks[i])}`);
  if (problems.length) { ko++; console.log(`✗ cas ${i}: ${sql.slice(0, 80)}\n  ${problems.join("\n  ")}`); }
  else ok++;
});
FIXTURES.concat(corpus).forEach((sql, i) => {
  const js = translateOracle(sql);
  if (translateOracle(js) === js) ok++;
  else { ko++; console.log(`✗ requête ${i} non idempotente: ${sql.slice(0, 80)}\n  1× : ${js}\n  2× : ${translateOracle(js)}`); }
});
CALLS.forEach((c, i) => {
  const got = JSON.stringify(actual.calls[i]), want = JSON.stringify(expected.calls[i]);
  if (got === want) ok++;
  else { ko++; console.log(`✗ ${c[0]}(${c.slice(1).map((x) => JSON.stringify(x)).join(", ")}) : ${got}, attendu ${want}`); }
});
// Colonnes de toutes les bases (docs/shared/data/*/schema.sql) : le contrôle des alias de
// colonne hors de leur clause (WHERE, ON…) ne refuse jamais un nom de vraie colonne.
const ALL_COLUMNS = JSON.parse(execFileSync("python3", ["-c", `
import glob, json, sqlite3, sys
sys.path.insert(0, 'scripts')
from sqlite_compat import filter_schema
out = {}
for path in sorted(glob.glob('docs/shared/data/*/schema.sql')):
    db = sqlite3.connect(':memory:')
    try:
        db.executescript(filter_schema(open(path).read()))
    except sqlite3.Error:
        continue
    for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')"):
        out.setdefault(name, set()).update(r[1] for r in db.execute(f'PRAGMA table_info("{name}")'))
print(json.dumps({k: sorted(v) for k, v in out.items()}))
`], { encoding: "utf8" }));
// Base airbase des cas ciblés (Pilote, Vol, Avion), et t(a), u(b) des cas abstraits.
const AIRBASE = {
  Pilote: ["numPil", "nomPil", "adresse", "salaire"], Avion: ["numAv", "nomAv", "capacite", "localisation"],
  Vol: ["numVol", "numPil", "numAv", "villeDep", "villeArr", "heureDep", "heureArr"], t: ["a", "b", "c"], u: ["b"],
};
corpus.forEach((sql) => {
  const js = checkOracle(sql, null, () => ALL_COLUMNS);
  if (js === null) ok++;
  else { ko++; console.log(`✗ refus d'une variante de corrigé acceptée par Oracle : ${js}\n  ${sql.slice(0, 120)}`); }
});
CHECKS.forEach(([sql, want]) => {
  const js = checkOracle(sql, null, () => AIRBASE);
  const problem = want === null ? (js !== null ? `refus à tort : ${js}` : null)
    : (!(js || "").startsWith(want) ? `${want} attendu, obtenu ${js}` : null);
  if (problem) { ko++; console.log(`✗ contrôle : ${sql.slice(0, 80)}\n  ${problem}`); }
  else ok++;
});
// En-têtes (oracleHeaders) : requête de l'étudiant, noms donnés par SQLite → en-têtes d'Oracle.
// Valeurs relevées sous Oracle 23ai ; la session les vérifie aussi de bout en bout.
const HEADERS = [
  ["SELECT NVL(a,0), a+1, LEVEL FROM t", ["ORA_NVL(a, 0)", "ORA_ADD(a, 1)", "LEVEL_"], ["NVL(A,0)", "A+1", "LEVEL"]],
  ["SELECT PRIOR nom, x.nom n FROM t", ["nom", "n"], ["PRIORNOM", "N"]],
  // * : noms de SQLite en majuscules ; les éléments autour gardent leur position.
  ["SELECT a + 1, t.*, u.*, b * 2 FROM t, u", ["ORA_ADD(a, 1)", "x", "y", "z", "b * 2"], ["A+1", "X", "Y", "Z", "B*2"]],
  // Dernière instruction, WITH, parenthèses, union : premier SELECT.
  ["SELECT 1 FROM DUAL; SELECT nvl(a, 1) FROM t;", ["ORA_NVL(a, 1)"], ["NVL(A,1)"]],
  // Sans schéma, * entre deux * : positions inconnues, noms de SQLite en majuscules.
  ["SELECT t.*, a + 1, u.* FROM t, u", ["x", "ORA_ADD(a, 1)", "y"], ["X", "ORA_ADD(A, 1)", "Y"]],
  ["WITH c (x) AS (SELECT a FROM t) (SELECT x + 0 FROM c) UNION SELECT 1 FROM DUAL", ["ORA_ADD(x, 0)"], ["X+0"]],
  ["((SELECT a - 1 FROM t)) MINUS SELECT 2 FROM DUAL", ["ORA_SUB(a, 1)"], ["A-1"]],
  // Sous-requête scalaire : texte de l'étudiant, sans l'enveloppe ORA-01427.
  ["SELECT (SELECT b FROM u WHERE u.a = t.a) FROM t",
    ["(WITH [ora-01427 #1]([ora-01427]) AS (SELECT b FROM u WHERE u.a = t.a) SELECT [ora-01427] FROM [ora-01427 #1] WHERE ORA_SINGLE((SELECT COUNT(*) FROM [ora-01427 #1])))"],
    ["(SELECTBFROMUWHEREU.A=T.A)"]],
  // Lecture incertaine (nombre de colonnes différent, pas de SELECT) : noms de SQLite.
  ["SELECT a, b FROM t", ["a"], ["a"]],
  ["VALUES (1)", ["column1"], ["column1"]],
];
const TABLES = { T: ["A", "B"], U: ["C"] };
HEADERS.push(["SELECT t.*, a + 1, u.* FROM t, u", ["a", "b", "ORA_ADD(a, 1)", "c"], ["A", "B", "A+1", "C"], TABLES]);
HEADERS.forEach(([sql, names, want, tables]) => {
  const got = oracleHeaders(sql, names, tables && ((name) => tables[name] ?? null));
  if (JSON.stringify(got) === JSON.stringify(want)) ok++;
  else { ko++; console.log(`✗ en-têtes : ${sql}\n  obtenus ${JSON.stringify(got)}, attendus ${JSON.stringify(want)}`); }
});
if (process.argv.includes("--show")) {
  CALLS.forEach((c, i) => console.log(`${c[0]}(${c.slice(1).map((x) => JSON.stringify(x)).join(", ")}) = ${JSON.stringify(actual.calls[i])}`));
}
console.log(`${ok}/${ok + ko} OK - ${FIXTURES.length} cas construits + ${corpus.length} variantes de corrigés ` +
  `(traduction attendue, idempotence) + ${CALLS.length} appels de fonctions + contrôles stricts ` +
  `(${CHECKS.length} cas ciblés, aucun refus sur les corrigés) + ${HEADERS.length} en-têtes`);
process.exit(ko === 0 ? 0 : 1);
