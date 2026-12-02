-- V1.0.0

-- SQL*Plus coupe sinon les requêtes à la ligne vide qui suit un CTE.
SET SQLBLANKLINES ON;

-- @title Vues, requêtes et tables système
-- @intro Formulez, en SQL, sur la base de données exemple, les créations de vues, les insertions et les requêtes d'interrogation suivantes.

-- @section Création et manipulation de vues
-- @instruction Répondez aux questions suivantes sous forme de requêtes de création de vues, avant de consulter chaque vue par une requête d'interrogation ou des tentatives d'insertion, une valide et une invalide, pour les vues de mise à jour. Les vues à créer ont pour objectifs de créer de nouvelles relations logiques répondant à des besoins fréquents, d'assurer la prise en compte des contraintes d'intégrité de la base ou de limiter la consultation des données pour certains utilisateurs.

-- noqa: disable=all

PROMPT "Suppression de toutes les vues";

DROP VIEW IF EXISTS Q1;
DROP VIEW IF EXISTS Q2;
DROP VIEW IF EXISTS Q3;
DROP VIEW IF EXISTS Q4;
DROP VIEW IF EXISTS Q51;
DROP VIEW IF EXISTS Q52;
DROP VIEW IF EXISTS Q6;
DROP VIEW IF EXISTS Q7;
DROP VIEW IF EXISTS Q8;

PROMPT "Suppression de toutes les autres éventuelles vues";

BEGIN
   FOR v IN (SELECT view_name FROM user_views)
   LOOP
      EXECUTE IMMEDIATE 'DROP VIEW "' || v.view_name || '"';
   END LOOP;
END;
/
-- noqa: enable=all

-- Q1 - c:3, t:9
-- Quels sont les numéros, noms et prénoms des professeurs de seconde année ? Nommez la vue `Q1`.
-- @difficulty 2
-- @tags vue, jointure, distinct
PROMPT "Q1";

CREATE OR REPLACE VIEW Q1 (numProf, nomProf, prenomProf) AS
SELECT DISTINCT P.numProf, nomProf, prenomProf
FROM Professeur P
    INNER JOIN Enseigne E
        ON P.numProf = E.numProf
    INNER JOIN Etudiant Et
        ON E.numEt = Et.numEt
WHERE anneeEt = 2;

SELECT *
FROM Q1;

-- @instruction Créez des vues supprimant les calculs complexes des questions correspondantes du TD5 : Interrogations avancées en SQL.

-- Q2 - c:1, t:1 (9)
-- À partir du nombre d'étudiants de chaque groupe d'étudiants de seconde année, donnez le nombre moyen d'étudiants par groupe. Nommez la vue `Q2`, de schéma `Q2 (groupeEt, nbEtudiants)`.
-- @difficulty 2
-- @tags vue, groupement, calcul-vertical
PROMPT "Q2";

CREATE OR REPLACE VIEW Q2 (groupeEt, nbEtudiants) AS
SELECT groupeEt, COUNT(*) -- noqa: AL03
FROM Etudiant
WHERE anneeEt = 2
GROUP BY groupeEt;

SELECT AVG(nbEtudiants)
FROM Q2;

-- Q3 - c:1, t:1 (45)
-- À partir du nombre d'étudiants à qui chaque professeur enseigne, quel est le plus grand nombre d'étudiants à qui un professeur enseigne ? Nommez la vue `Q3`, de schéma `Q3 (numProf, nbEtudiants)`.
-- @difficulty 2
-- @tags vue, groupement, calcul-vertical
PROMPT "Q3";

CREATE OR REPLACE VIEW Q3 (numProf, nbEtudiants) AS
SELECT numProf, COUNT(DISTINCT numEt) -- noqa: AL03
FROM Enseigne
GROUP BY numProf;

SELECT MAX(nbEtudiants)
FROM Q3;

-- Q4 - c:3, t:9
-- À partir de la somme des heures de CM prévues de chaque discipline, donnez les codes et libellés des modules dont la discipline et les heures de CM prévues sont renseignées, ainsi que le pourcentage de leurs heures de CM prévues par rapport au total des heures de CM prévues dans leur discipline. Nommez la vue `Q4`, de schéma `Q4 (discipline, total)` : elle donne la somme des heures de CM prévues de chaque discipline, y compris celle des modules sans discipline (ligne de discipline NULL, écartée ensuite par la jointure).
-- @difficulty 2
-- @tags vue, jointure, calcul-vertical, groupement
PROMPT "Q4";

CREATE OR REPLACE VIEW Q4 (discipline, total) AS
SELECT discipline, SUM(heureCMPrev) -- noqa: AL03
FROM Module
GROUP BY discipline;

SELECT code, libelle, 100 * heureCMPrev / total AS pourcentageDiscipline
FROM Module M
    INNER JOIN Q4
        ON M.discipline = Q4.discipline
WHERE heureCMPrev IS NOT NULL;

-- Q5 - c:3, t:6
-- À partir du nombre de professeurs qui enseignent chaque module d'une part, et de la moyenne de test maximale de chaque module noté d'autre part, donnez, pour chaque module à la fois enseigné et noté, son code, le nombre de professeurs qui l'enseignent et sa moyenne de test maximale. Nommez les vues `Q51` (nombre de professeurs), de schéma `Q51 (code, nbProfs)`, et `Q52` (moyenne maximale), de schéma `Q52 (code, moyMax)`.
-- @difficulty 2
-- @tags vue, groupement, calcul-vertical, distinct
PROMPT "Q5";

CREATE OR REPLACE VIEW Q51 (code, nbProfs) AS
SELECT code, COUNT(DISTINCT numProf) -- noqa: AL03
FROM Enseigne
GROUP BY code;

CREATE OR REPLACE VIEW Q52 (code, moyMax) AS
SELECT code, MAX(moyTest) -- noqa: AL03
FROM Note
GROUP BY code;

SELECT Q51.code, nbProfs, moyMax
FROM Q51
    INNER JOIN Q52
        ON Q51.code = Q52.code;

-- Q6 - c:3, t:29
-- À partir de la moins bonne et de la meilleure moyenne de test du module ACSI, donnez les numéros des étudiants notés en ACSI et les écarts respectifs entre leur éventuelle moyenne de test dans ce module et ces moyennes extrêmes. Nommez la vue `Q6`, de schéma `Q6 (moyMin, moyMax)`.
-- @difficulty 2
-- @tags vue, calcul-vertical, sous-requête
PROMPT "Q6";

CREATE OR REPLACE VIEW Q6 (moyMin, moyMax) AS
SELECT MIN(moyTest), MAX(moyTest) -- noqa: AL03
FROM Note
WHERE code = 'ACSI';

-- noqa: disable=AL03
SELECT numEt, moyTest - moyMin, moyTest - moyMax
FROM Note, Q6
WHERE code = 'ACSI';
-- noqa: enable=AL03

-- Q7
-- Créez une vue de mise à jour permettant d'assurer que les disciplines insérées ou modifiées ne peuvent être que Gestion, Informatique ou Maths. Nommez la vue `Q7` ; elle comporte tous les attributs de `Module`, dans l'ordre de la table.
-- @difficulty 2
-- @tags vue, dml
PROMPT "Q7";

-- noqa: disable=PRS
CREATE OR REPLACE VIEW Q7 AS
SELECT *
FROM Module
WHERE discipline IN ('INFORMATIQUE', 'GESTION', 'MATHS')
WITH CHECK OPTION;
-- noqa: enable=PRS

INSERT INTO Q7 (code, libelle, heureCMPrev, heureCMReal, heureTPPrev, heureTPReal, discipline, coefTest, coefCC, resp, codePere) VALUES ('DRO', 'DROIT', 30, NULL, 10, NULL, 'GESTION', 80, 20, 3, 'EGO');

-- Insertion invalide.
PROMPT "Q7 - Insertion invalide";

INSERT INTO Q7 (code, libelle, heureCMPrev, heureCMReal, heureTPPrev, heureTPReal, discipline, coefTest, coefCC, resp, codePere) VALUES ('COM', 'COMMUNICATION ECRITE', 20, NULL, 40, NULL, 'COMMUNICATION', 70, 30, 3, 'EGO');

-- @remark Cette insertion provoque une erreur.

-- @remark La vue double la contrainte `ck_discipline` de la table `Module` et interdit en plus une discipline NULL, que la table accepte : une insertion ou une modification sans discipline à travers la vue est refusée (ORA-01402). Elle masque aussi les 11 modules sans discipline sur les 31 de la base.

-- Q8
-- Créez une vue de mise à jour permettant d'assurer que les responsables d'un module inséré ou modifié doivent enseigner ce module. Nommez la vue `Q8` ; elle comporte tous les attributs de `Module`, dans l'ordre de la table.
-- @difficulty 3
-- @tags vue, dml, imbrication, transaction
PROMPT "Q8 - V1";

-- noqa: disable=LT02,RF03,PRS
CREATE OR REPLACE VIEW Q8 AS
SELECT *
FROM Module M
WHERE RESP IN (
    SELECT numProf
    FROM Enseigne E
    WHERE M.code = E.code
)
WITH CHECK OPTION;
-- noqa: enable=LT02,RF03,PRS

PROMPT "Q8 - V2";

-- noqa: disable=PRS
CREATE OR REPLACE VIEW Q8 AS
SELECT *
FROM Module M
WHERE (code, RESP) IN (
    SELECT code, numProf
    FROM Enseigne
)
WITH CHECK OPTION;
-- noqa: enable=PRS

-- noqa: disable=all
ALTER TABLE Enseigne DROP CONSTRAINT fk_Enseignt_code;

ALTER TABLE Enseigne ADD CONSTRAINT fk_Enseignt_code FOREIGN KEY (code) REFERENCES Module(code) DEFERRABLE INITIALLY DEFERRED;

BEGIN
    INSERT INTO Enseigne (code, numProf, numEt) VALUES ('FDD', 3, 2317);

    INSERT INTO Q8 (code, libelle, heureCMPrev, heureCMReal, heureTPPrev, heureTPReal, discipline, coefTest, coefCC, resp, codePere) VALUES ('FDD', 'FOUILLE DE DONNEES', 20, NULL, 40, NULL, 'INFORMATIQUE', 40, 60, 3, 'OMGL2');
END;
/
-- noqa: enable=all

-- @remark Il est nécessaire de faire l'insertion de l'enseignement avant l'insertion du module avec le responsable devant enseigner ce module, et cela n'est possible qu'en faisant une transaction et en modifiant la contrainte de clef étrangère afin qu'elle ne soit vérifiée qu'à la fin de la transaction.

-- Insertion invalide.
PROMPT "Q8 - Insertion invalide";

INSERT INTO Q8 (code, libelle, heureCMPrev, heureCMReal, heureTPPrev, heureTPReal, discipline, coefTest, coefCC, resp, codePere) VALUES ('EDD', 'ENTREPOTS DE DONNEES', 20, NULL, 40, NULL, 'INFORMATIQUE', 40, 60, 1, 'OMGL2');

-- @remark Cette insertion provoque une erreur : le professeur numéro 1 existe, mais n'enseigne pas le module EDD. Seule la vue la refuse (ORA-01402), la table `Module` l'accepterait.

-- @remark La vue ne montre que 4 des 31 modules de la base (ceux dont le responsable enseigne le module) et interdit tout module sans responsable (`resp` NULL), que la table accepte.

-- @section Requêtes complexes
-- @instruction Répondez aux questions suivantes sur les données d'origine : rechargez auparavant la base de données exemple.

-- noqa: disable=all
-- Nettoyage : supprimer les vues et données créées par les questions précédentes
-- pour que les questions suivantes portent sur les données d'origine.
PROMPT "Retour aux données d'origine";

BEGIN
   FOR v IN (SELECT view_name FROM user_views)
   LOOP
      EXECUTE IMMEDIATE 'DROP VIEW "' || v.view_name || '"';
   END LOOP;
END;
/
-- noqa: enable=all

-- noqa: disable=LT14
DELETE FROM Enseigne WHERE code = 'FDD';
DELETE FROM Module WHERE code IN ('DRO', 'FDD');
-- noqa: enable=LT14

-- noqa: disable=all
ALTER TABLE Enseigne DROP CONSTRAINT fk_Enseignt_code;
ALTER TABLE Enseigne ADD CONSTRAINT fk_Enseignt_code FOREIGN KEY (code) REFERENCES Module(code);
-- noqa: enable=all

-- Q9 - c:3, t:19
-- Quels sont les numéros, noms et prénoms des étudiants ayant eu une note dans le module Principes des BD ou dans un de ses sous-modules, directs ou non ?
-- @difficulty 3
-- @tags récursion, jointure, imbrication, semi-jointure
PROMPT "Q9";

SELECT DISTINCT Et.numEt, nomEt, prenomEt
FROM Etudiant Et
    INNER JOIN Note N
        ON
            Et.numEt = N.numEt
            AND code IN (
                SELECT code
                FROM Module
                START WITH libelle = 'PRINCIPES DES BD'
                CONNECT BY codePere = PRIOR code
            );

-- Version CTE récursive.
PROMPT "Q9 - Version CTE récursive";

WITH
    DescModule (code) AS (
        SELECT code
        FROM Module
        WHERE libelle = 'PRINCIPES DES BD'
        UNION ALL
        SELECT M.code
        FROM Module M
            INNER JOIN DescModule D ON M.codePere = D.code
    )

SELECT DISTINCT Et.numEt, nomEt, prenomEt
FROM Etudiant Et
    INNER JOIN Note N
        ON
            Et.numEt = N.numEt
            AND code IN (SELECT code FROM DescModule);

-- Q10 - c:2, t:30
-- Donnez les libellés des modules et les libellés des modules d'où ils sont directement issus.
-- @difficulty 2
-- @tags jointure
PROMPT "Q10";

SELECT M.libelle, MPere.libelle AS libellePere
FROM Module M, Module MPere
WHERE MPere.code = M.codePere;

-- Q11 - c:1, t:1 (4)
-- Quels sont les groupes de seconde année, dans lesquels un étudiant a obtenu, pour le module Conception de SI, une meilleure note de test que le meilleur étudiant du groupe d'étudiants 3 de seconde année dans le même module ?
-- @difficulty 3
-- @tags jointure, imbrication, groupement, calcul-vertical, sous-requête
PROMPT "Q11 - V1";

-- noqa: disable=LT02
WITH T (anneeEt, groupeEt, moyTest, libelle) AS (
    SELECT anneeEt, groupeEt, moyTest, libelle
    FROM Etudiant Et
        INNER JOIN Note N
            ON Et.numEt = N.numEt
        INNER JOIN Module M
            ON N.code = M.code
    WHERE
        libelle = 'CONCEPTION DE SI'
        AND Et.anneeEt = 2
)

SELECT groupeEt
FROM Etudiant
WHERE
    anneeEt = 2
    AND groupeEt IN (
        SELECT groupeEt
        FROM T
        WHERE moyTest > (
            SELECT MAX(moyTest)
            FROM T
            WHERE
                anneeEt = 2
                AND groupeEt = 3
        )
    )
GROUP BY groupeEt;
-- noqa: enable=LT02

PROMPT "Q11 - V2";

-- noqa: disable=LT02
WITH T (anneeEt, groupeEt, moyTest, libelle) AS (
    SELECT anneeEt, groupeEt, moyTest, libelle
    FROM Etudiant Et
        INNER JOIN Note N
            ON Et.numEt = N.numEt
        INNER JOIN Module M
            ON N.code = M.code
    WHERE
        libelle = 'CONCEPTION DE SI'
        AND Et.anneeEt = 2
)

SELECT groupeEt
FROM Etudiant
WHERE
    anneeEt = 2
    AND groupeEt IN (
        SELECT groupeEt
        FROM T
        GROUP BY groupeEt
        HAVING MAX(moyTest) > (
            SELECT MAX(moyTest)
            FROM T
            WHERE
                anneeEt = 2
                AND groupeEt = 3
        )
    )
GROUP BY groupeEt;
-- noqa: enable=LT02

-- @section Consultation des tables systèmes
-- @text En lieu et place du schéma relationnel de la base de données exemple, focalisons-nous plutôt à présent sur les vues système suivantes issues du dictionnaire de données Oracle dont un extrait est présenté ci-après :
-- @text :::: schema-relationnel
-- @+
-- @+ `User_Tables` (table\_Name, tablespace\_Name, ...)
-- @+
-- @+ `User_Tab_Columns` (table\_Name, column\_Name, data\_Type, ..., data\_Length, ...)
-- @+
-- @+ `User_Cons_Columns` (..., constraint\_Name, table\_Name, column\_Name, ...)
-- @+
-- @+ `User_Constraints` (..., constraint\_Name, constraint\_Type, table\_Name, ...)
-- @+
-- @+ `User_Objects` (object\_Name, ..., object\_Type, ...)
-- @+
-- @+ ::::
-- @text ::: remarques
-- @+
-- @+ Les valeurs de l'attribut `data_Type` correspondent aux types de données Oracle : `VARCHAR2`, `NUMBER`, `DATE`, etc.
-- @+
-- @+ La valeur de l'attribut `constraint_Type` peut être `P`, pour `PRIMARY KEY`, `R`, pour `REFERENCES`, `C` pour `CHECK`, etc.
-- @+
-- @+ La valeur de l'attribut `object_Type` peut être `TABLE`, `VIEW`, `FUNCTION`, `PROCEDURE`, `TRIGGER`, `INDEX`, etc.
-- @+
-- @+ :::
-- @text Effectuez les requêtes sur les relations actuelles, pas celles éventuellement dans la corbeille : les tables supprimées sans `PURGE` et leurs contraintes y restent, sous un nom commençant par `BIN$`. N'exécutez qu'une seule requête à la fois.
-- @instruction En cas de doute ou de curiosité, n'oubliez pas d'utiliser la commande `DESCRIBE`.

-- Q12 - c:1, t:7
-- Quels sont les noms des attributs de la relation Professeur ?
-- @difficulty 1
-- @tags projection, sélection
PROMPT "Q12";

SELECT column_Name
FROM User_Tab_Columns
WHERE table_Name = 'PROFESSEUR';

-- Q13 - c:1, t:5
-- Quelles sont les tables ?
-- @difficulty 1
-- @tags projection, sélection
PROMPT "Q13 - V1";

SELECT table_Name
FROM User_Tables
WHERE table_Name NOT LIKE 'BIN$%';

PROMPT "Q13 - V2";

SELECT object_Name
FROM User_Objects
WHERE
    object_Type = 'TABLE'
    AND object_Name NOT LIKE 'BIN$%';

-- Q14 - c:1, t:21
-- Quels sont les noms des contraintes d'intégrité ?
-- @difficulty 1
-- @tags projection
PROMPT "Q14";

SELECT constraint_Name
FROM User_Constraints
WHERE constraint_Name NOT LIKE 'BIN$%';

-- Q15 - c:1, t:14
-- Quels sont les noms des contraintes d'intégrité définies sur des relations ayant au moins un attribut de type VARCHAR2 de 20 caractères ou plus ?
-- @difficulty 2
-- @tags imbrication, sélection
PROMPT "Q15";

SELECT constraint_Name
FROM User_Constraints
WHERE
    constraint_Name NOT LIKE 'BIN$%'
    AND table_Name IN (
        SELECT table_Name
        FROM User_Tab_Columns
        WHERE
            data_Type = 'VARCHAR2'
            AND data_Length >= 20
    );

-- Q16 - c:2, t:15
-- Quelles sont, pour les attributs de type NUMBER, les noms des contraintes et les noms des attributs sur lesquels elles portent ?
-- @difficulty 2
-- @tags jointure, sélection, distinct
PROMPT "Q16";

SELECT DISTINCT UCC.constraint_Name, UCC.column_Name
FROM User_Cons_Columns UCC
    INNER JOIN User_Tab_Columns UTC
        ON
            UCC.column_Name = UTC.column_Name
            AND UCC.table_Name = UTC.table_Name
WHERE
    data_Type = 'NUMBER'
    AND UCC.constraint_Name NOT LIKE 'BIN$%';

-- Q17 - c:3, t:27
-- Quels sont les noms des contraintes, les noms des attributs sur lesquels elles portent et le type de ces attributs, pour les relations ayant au moins un attribut de type NUMBER ?
-- @difficulty 2
-- @tags jointure, imbrication, sélection
PROMPT "Q17";

SELECT UCC.constraint_Name, UCC.column_Name, data_Type
FROM User_Cons_Columns UCC
    INNER JOIN User_Tab_Columns UTC
        ON
            UCC.column_Name = UTC.column_Name
            AND UCC.table_Name = UTC.table_Name
WHERE
    UCC.constraint_Name NOT LIKE 'BIN$%'
    AND UCC.table_Name IN (
        SELECT table_Name
        FROM User_Tab_Columns
        WHERE data_Type = 'NUMBER'
    );

-- Q18 - c:1, t:5
-- Quels sont les noms des contraintes de clefs primaires ?
-- @difficulty 1
-- @tags projection, sélection
PROMPT "Q18";

SELECT constraint_Name
FROM User_Constraints
WHERE
    constraint_Type = 'P'
    AND constraint_Name NOT LIKE 'BIN$%';

-- Q19 - c:3, t:7
-- Quels sont les noms des attributs, et leurs relations correspondantes, d'attributs portant le même nom dans des relations différentes ?
-- @difficulty 2
-- @tags jointure
PROMPT "Q19";

SELECT UTC1.column_Name, UTC1.table_Name AS Relation1, UTC2.table_Name AS Relation2
FROM User_Tab_Columns UTC1
    INNER JOIN User_Tab_Columns UTC2
        ON
            UTC1.column_Name = UTC2.column_Name
            AND UTC1.table_Name < UTC2.table_Name;
