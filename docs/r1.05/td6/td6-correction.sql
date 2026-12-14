-- V1.0.2

-- @title Interrogation en SQL
-- @intro Formulez, en SQL, sur la base de données exemple, les requêtes d'interrogation suivantes.

-- @section Requêtes simples

-- Q1 - c:4, t:3
-- Donnez la liste des avions dont la capacité est strictement supérieure à 350 passagers.
-- @difficulty 1
-- @tags sélection
PROMPT "Q1";

SELECT *
FROM Avion
WHERE capacite > 350;

-- Q2 - c:2, t:2
-- Quels sont les numéros et noms des avions localisés à Nice ?
-- @difficulty 1
-- @tags projection, sélection
PROMPT "Q2";

SELECT numAv, nomAv
FROM Avion
WHERE localisation = 'NICE';

-- Q3 - c:2, t:10
-- Quels sont les numéros des pilotes en service et les villes de départ de leurs vols ?
-- @difficulty 1
-- @tags projection, distinct
PROMPT "Q3";

SELECT DISTINCT numPil, villeDep
FROM Vol;

-- Q4 - c:1, t:3
-- Quels sont les noms des pilotes domiciliés à Paris ayant un salaire d'au moins 5000 ?
-- @difficulty 1
-- @tags projection, sélection
PROMPT "Q4";

SELECT DISTINCT nomPil
FROM Pilote
WHERE
    adresse = 'PARIS'
    AND salaire >= 5000;

-- Q5 - c:2, t:3
-- Quels sont les numéros et noms d'avions localisés à Nice ou dont la capacité est strictement inférieure à 350 passagers ?
-- @difficulty 1
-- @tags sélection
PROMPT "Q5";

SELECT numAv, nomAv
FROM Avion
WHERE
    localisation = 'NICE'
    OR capacite < 350;

-- Version ensembliste.
PROMPT "Q5 - Version ensembliste";
-- @remark Version alternative, pas au programme mais plus fidèle à la requête correspondante en algèbre relationnelle.

SELECT numAv, nomAv
FROM Avion
WHERE localisation = 'NICE'
UNION
SELECT numAv, nomAv
FROM Avion
WHERE capacite < 350;

-- Q6 - c:7, t:3
-- Donnez la liste des vols au départ de Nice allant à Paris à partir de 18 heures.
-- @difficulty 1
-- @tags sélection
PROMPT "Q6";

SELECT *
FROM Vol
WHERE
    villeDep = 'NICE'
    AND villeArr = 'PARIS'
    AND heureDep >= TO_DATE('18', 'HH24');

-- @remark Oracle n'a pas de type « heure » : `heureDep` est de type `DATE` et se compare à une date, pas à une chaîne de caractères comme `'18:00'`. Sans jour précisé, `TO_DATE` prend le premier jour du mois courant, comme lors de l'insertion des vols.

-- Version avec conversion en texte.
PROMPT "Q6 - Version avec conversion en texte";
-- @remark `TO_CHAR` ne garde que l'heure : cette version ne dépend pas du jour enregistré avec elle.

SELECT *
FROM Vol
WHERE
    villeDep = 'NICE'
    AND villeArr = 'PARIS'
    AND TO_CHAR(heureDep, 'HH24:MI') >= '18:00';

-- Version ensembliste.
PROMPT "Q6 - Version ensembliste";
-- @remark Version alternative, pas au programme mais plus fidèle à la requête correspondante en algèbre relationnelle.

SELECT *
FROM Vol
WHERE villeDep = 'NICE'
INTERSECT
SELECT *
FROM Vol
WHERE villeArr = 'PARIS'
INTERSECT
SELECT *
FROM Vol
WHERE heureDep >= TO_DATE('18', 'HH24');

-- Q7 - c:2, t:5
-- Quels sont les numéros et villes de départ des vols effectués par les pilotes de numéro 100 ou 204 ?
-- @difficulty 1
-- @tags sélection
PROMPT "Q7";

SELECT numVol, villeDep
FROM Vol
WHERE
    numPil = 100
    OR numPil = 204;

-- Version alternative.
PROMPT "Q7 - Version alternative";

SELECT numVol, villeDep
FROM Vol
WHERE numPil IN (100, 204);

-- @remark Sous Oracle, `= ANY` est synonyme de `IN`, même pour une liste de valeurs (`WHERE numPil = ANY (100, 204)`), mais cette écriture n'est pas portable vers d'autres systèmes de gestion de bases de données : cette alternative n'est donc pas intéressante ici.

-- Version ensembliste.
PROMPT "Q7 - Version ensembliste";
-- @remark Version alternative, pas au programme mais plus fidèle à la requête correspondante en algèbre relationnelle.

SELECT numVol, villeDep
FROM Vol
WHERE numPil = 100
UNION
SELECT numVol, villeDep
FROM Vol
WHERE numPil = 204;

-- Q8 - c:1, t:1
-- Combien y a-t-il de vols à destination de Paris ?
-- @difficulty 1
-- @tags calcul-vertical
PROMPT "Q8";

SELECT COUNT(*)
FROM Vol
WHERE villeArr = 'PARIS';

-- Q9 - c:1, t:1
-- Donnez le nombre de pilotes effectuant un vol au départ de Paris.
-- @difficulty 1
-- @tags calcul-vertical, distinct
PROMPT "Q9";

SELECT COUNT(DISTINCT numPil)
FROM Vol
WHERE villeDep = 'PARIS';

-- Q10 - c:1, t:1
-- Quel est le salaire moyen des pilotes marseillais ?
-- @difficulty 1
-- @tags calcul-vertical
PROMPT "Q10";

SELECT AVG(salaire)
FROM Pilote
WHERE adresse = 'MARSEILLE';

-- @section Requêtes complexes
-- @instruction Quand cela est possible, formulez les requêtes suivantes de quatre manières différentes (algébrique, prédicative, imbriquée, existentielle).

-- Q11 - c:1, t:3
-- Donnez les numéros des vols effectués au départ de Nice par des pilotes parisiens.
-- @difficulty 2
-- @tags jointure, imbrication, semi-jointure, exists
-- Version algébrique.
PROMPT "Q11 - Version algébrique";

SELECT numVol
FROM Vol V
    INNER JOIN Pilote P ON V.numPil = P.numPil
WHERE
    villeDep = 'NICE'
    AND adresse = 'PARIS';

-- Version imbriquée.
PROMPT "Q11 - Version imbriquée";

SELECT numVol
FROM Vol
WHERE
    villeDep = 'NICE'
    AND numPil IN (
        SELECT numPil
        FROM Pilote
        WHERE adresse = 'PARIS'
    );

-- Version prédicative.
PROMPT "Q11 - Version prédicative";

SELECT numVol
FROM Vol V, Pilote P
WHERE
    V.numPil = P.numPil
    AND villeDep = 'NICE'
    AND adresse = 'PARIS';

-- Version existentielle.
PROMPT "Q11 - Version existentielle";

SELECT numVol
FROM Vol V
WHERE
    villeDep = 'NICE'
    AND EXISTS (
        SELECT *
        FROM Pilote P
        WHERE
            P.numPil = V.numPil -- noqa: RF03
            AND adresse = 'PARIS' -- noqa: RF03
    );

-- Q12 - c:3, t:12
-- Quels sont les numéros, villes de départ, et villes d'arrivée des vols effectués par un avion qui n'est pas localisé à Nice ?
-- @difficulty 2
-- @tags jointure, imbrication, semi-jointure, exists
-- Version algébrique.
PROMPT "Q12 - Version algébrique";

SELECT numVol, villeDep, villeArr
FROM Vol V
    INNER JOIN Avion A ON V.numAv = A.numAv
WHERE localisation <> 'NICE';

-- Version imbriquée.
PROMPT "Q12 - Version imbriquée";

SELECT numVol, villeDep, villeArr
FROM Vol
WHERE numAv IN (
    SELECT numAv
    FROM Avion
    WHERE localisation <> 'NICE'
);

-- Version prédicative.
PROMPT "Q12 - Version prédicative";

SELECT numVol, villeDep, villeArr
FROM Vol V, Avion A
WHERE
    V.numAv = A.numAv
    AND localisation <> 'NICE';

-- Version existentielle.
PROMPT "Q12 - Version existentielle";

SELECT numVol, villeDep, villeArr
FROM Vol V
WHERE EXISTS (
    SELECT *
    FROM Avion A
    WHERE
        A.numAv = V.numAv -- noqa: RF03
        AND localisation <> 'NICE' -- noqa: RF03
);

-- Q13 - c:1, t:3
-- Quels sont les numéros des pilotes qui ne sont pas en service ?
-- @difficulty 2
-- @tags imbrication, anti-jointure, différence, not-exists
-- Version imbriquée.
PROMPT "Q13 - Version imbriquée";

SELECT numPil
FROM Pilote
WHERE numPil NOT IN (
    SELECT numPil
    FROM Vol
);

-- Version alternative.
PROMPT "Q13 - Version alternative";

SELECT numPil
FROM Pilote
WHERE numPil <> ALL(
    SELECT numPil
    FROM Vol
);

-- Version existentielle.
PROMPT "Q13 - Version existentielle";

SELECT numPil
FROM Pilote P
WHERE NOT EXISTS (
    SELECT *
    FROM Vol V
    WHERE V.numPil = P.numPil -- noqa: RF03
);

-- Version ensembliste.
PROMPT "Q13 - Version ensembliste";
-- @remark Version alternative, pas au programme mais plus fidèle à la requête correspondante en algèbre relationnelle.

SELECT numPil
FROM Pilote
EXCEPT
SELECT numPil
FROM Vol;

-- Q14 - c:2, t:4
-- Quels sont les noms et adresses des pilotes assurant au moins un vol au départ de Nice avec des avions de capacité de plus de 300 places ?
-- @difficulty 2
-- @tags jointure, imbrication, semi-jointure, exists
-- Version algébrique.
PROMPT "Q14 - Version algébrique";

SELECT DISTINCT nomPil, adresse
FROM Pilote P
    INNER JOIN Vol V ON P.numPil = V.numPil
    INNER JOIN Avion A ON V.numAv = A.numAv
WHERE
    villeDep = 'NICE'
    AND capacite > 300;

-- Version imbriquée.
PROMPT "Q14 - Version imbriquée";

SELECT DISTINCT nomPil, adresse
FROM Pilote
WHERE numPil IN (
    SELECT numPil
    FROM Vol
    WHERE
        villeDep = 'NICE'
        AND numAv IN (
            SELECT numAv
            FROM Avion
            WHERE capacite > 300
        )
);

-- Version prédicative.
PROMPT "Q14 - Version prédicative";

SELECT DISTINCT nomPil, adresse
FROM Pilote P, Vol V, Avion A
WHERE
    P.numPil = V.numPil
    AND V.numAv = A.numAv
    AND villeDep = 'NICE'
    AND capacite > 300;

-- Version existentielle.
PROMPT "Q14 - Version existentielle";

SELECT DISTINCT nomPil, adresse
FROM Pilote P
WHERE EXISTS (
    SELECT *
    FROM Vol V
        INNER JOIN Avion A ON V.numAv = A.numAv
    WHERE
        V.numPil = P.numPil -- noqa: RF03
        AND villeDep = 'NICE'
        AND capacite > 300
);

-- Q15 - c:1, t:1
-- Quels sont les noms des pilotes domiciliés à Paris assurant des vols au départ de Nice avec des A320 ?
-- @difficulty 2
-- @tags jointure, imbrication, semi-jointure, exists
-- Version algébrique.
PROMPT "Q15 - Version algébrique";

SELECT DISTINCT nomPil
FROM Pilote P
    INNER JOIN Vol V ON P.numPil = V.numPil
    INNER JOIN Avion A ON V.numAv = A.numAv
WHERE
    adresse = 'PARIS'
    AND villeDep = 'NICE'
    AND nomAv = 'A320';

-- Version imbriquée.
PROMPT "Q15 - Version imbriquée";

SELECT DISTINCT nomPil
FROM Pilote
WHERE
    adresse = 'PARIS'
    AND numPil IN (
        SELECT numPil
        FROM Vol
        WHERE
            villeDep = 'NICE'
            AND numAv IN (
                SELECT numAv
                FROM Avion
                WHERE nomAv = 'A320'
            )
    );

-- Version prédicative.
PROMPT "Q15 - Version prédicative";

SELECT DISTINCT nomPil
FROM Pilote P, Vol V, Avion A
WHERE
    P.numPil = V.numPil
    AND V.numAv = A.numAv
    AND adresse = 'PARIS'
    AND villeDep = 'NICE'
    AND nomAv = 'A320';

-- Version existentielle.
PROMPT "Q15 - Version existentielle";

SELECT DISTINCT nomPil
FROM Pilote P
WHERE
    adresse = 'PARIS'
    AND EXISTS (
        SELECT *
        FROM Vol V
            INNER JOIN Avion A ON V.numAv = A.numAv
        WHERE
            V.numPil = P.numPil -- noqa: RF03
            AND villeDep = 'NICE'
            AND nomAv = 'A320'
    );

-- Q16 - c:1, t:1
-- Quels sont les numéros des vols effectués par des pilotes niçois au départ ou à l'arrivée de Nice avec des avions localisés à Paris ?
-- @difficulty 3
-- @tags jointure, imbrication, semi-jointure, exists
-- Version algébrique.
PROMPT "Q16 - Version algébrique";

SELECT numVol
FROM Vol V
    INNER JOIN Pilote P ON V.numPil = P.numPil
    INNER JOIN Avion A ON V.numAv = A.numAv
WHERE
    (villeDep = 'NICE' OR villeArr = 'NICE')
    AND adresse = 'NICE'
    AND localisation = 'PARIS';

-- Version imbriquée.
PROMPT "Q16 - Version imbriquée";

SELECT numVol
FROM Vol
WHERE
    (villeDep = 'NICE' OR villeArr = 'NICE')
    AND numPil IN (
        SELECT numPil
        FROM Pilote
        WHERE adresse = 'NICE'
    )
    AND numAv IN (
        SELECT numAv
        FROM Avion
        WHERE localisation = 'PARIS'
    );

-- Version prédicative.
PROMPT "Q16 - Version prédicative";

SELECT numVol
FROM Vol V, Pilote P, Avion A
WHERE
    V.numPil = P.numPil
    AND V.numAv = A.numAv
    AND (villeDep = 'NICE' OR villeArr = 'NICE')
    AND adresse = 'NICE'
    AND localisation = 'PARIS';

-- Version existentielle.
PROMPT "Q16 - Version existentielle";

SELECT numVol
FROM Vol V
WHERE
    (villeDep = 'NICE' OR villeArr = 'NICE')
    AND EXISTS (
        SELECT *
        FROM Pilote P
        WHERE
            P.numPil = V.numPil -- noqa: RF03
            AND adresse = 'NICE' -- noqa: RF03
    )
    AND EXISTS (
        SELECT *
        FROM Avion A
        WHERE
            A.numAv = V.numAv -- noqa: RF03
            AND localisation = 'PARIS' -- noqa: RF03
    );

-- Q17 - c:1, t:5
-- Quels sont, à l'exception des pilotes nommés Durand, les noms de pilotes en service ?
-- @difficulty 2
-- @tags jointure, imbrication, semi-jointure, exists
-- Version algébrique.
PROMPT "Q17 - Version algébrique";

SELECT DISTINCT nomPil
FROM Pilote P
    INNER JOIN Vol V ON P.numPil = V.numPil
WHERE nomPil <> 'DURAND';

-- Version imbriquée.
PROMPT "Q17 - Version imbriquée";

SELECT DISTINCT nomPil
FROM Pilote P
WHERE
    nomPil <> 'DURAND'
    AND numPil IN (
        SELECT numPil
        FROM Vol
    );

-- Version prédicative.
PROMPT "Q17 - Version prédicative";

SELECT DISTINCT nomPil
FROM Pilote P, Vol V
WHERE
    P.numPil = V.numPil
    AND nomPil <> 'DURAND';

-- Version existentielle.
PROMPT "Q17 - Version existentielle";

SELECT DISTINCT nomPil
FROM Pilote P
WHERE
    nomPil <> 'DURAND'
    AND EXISTS (
        SELECT *
        FROM Vol V
        WHERE V.numPil = P.numPil -- noqa: RF03
    );

-- Q18 - c:1, t:8
-- Quels sont les horaires de départ des vols partant des villes d'arrivée des vols au départ de Paris ?
-- @difficulty 3
-- @tags jointure, imbrication, semi-jointure, exists
-- Version algébrique.
PROMPT "Q18 - Version algébrique";

SELECT DISTINCT VolCor.heureDep
FROM Vol VolPar
    INNER JOIN Vol VolCor ON VolPar.villeArr = VolCor.villeDep
WHERE VolPar.villeDep = 'PARIS';

-- Version imbriquée.
PROMPT "Q18 - Version imbriquée";

SELECT DISTINCT heureDep
FROM Vol
WHERE villeDep IN (
    SELECT villeArr
    FROM Vol
    WHERE villeDep = 'PARIS'
);

-- Version prédicative.
PROMPT "Q18 - Version prédicative";

SELECT DISTINCT VolCor.heureDep
FROM Vol VolPar, Vol VolCor
WHERE
    VolPar.villeArr = VolCor.villeDep
    AND VolPar.villeDep = 'PARIS';

-- Version existentielle.
PROMPT "Q18 - Version existentielle";

SELECT DISTINCT heureDep
FROM Vol V1
WHERE EXISTS (
    SELECT *
    FROM Vol V2
    WHERE
        V2.villeArr = V1.villeDep -- noqa: RF03
        AND V2.villeDep = 'PARIS'
);

-- Q19 - c:2, t:4
-- Quels sont les numéros et noms des pilotes habitant dans les mêmes villes que les pilotes nommés Martin (ces derniers exclus) ?
-- @difficulty 3
-- @tags jointure, imbrication, semi-jointure, exists
PROMPT "Q19 - Version algébrique";

SELECT DISTINCT Px.numPil, Px.nomPil
FROM Pilote Px
    INNER JOIN Pilote PMar ON Px.adresse = PMar.adresse
WHERE
    Px.nomPil <> 'MARTIN'
    AND PMar.nomPil = 'MARTIN';

-- Version imbriquée.
PROMPT "Q19 - Version imbriquée";

SELECT numPil, nomPil
FROM Pilote
WHERE
    nomPil <> 'MARTIN'
    AND adresse IN (
        SELECT adresse
        FROM Pilote
        WHERE nomPil = 'MARTIN'
    );

-- Version prédicative.
PROMPT "Q19 - Version prédicative";

SELECT DISTINCT Px.numPil, Px.nomPil
FROM Pilote Px, Pilote PMar
WHERE
    Px.adresse = PMar.adresse
    AND Px.nomPil <> 'MARTIN'
    AND PMar.nomPil = 'MARTIN';

-- Version existentielle.
PROMPT "Q19 - Version existentielle";

SELECT numPil, nomPil
FROM Pilote Px
WHERE
    nomPil <> 'MARTIN'
    AND EXISTS (
        SELECT *
        FROM Pilote PMar
        WHERE
            PMar.adresse = Px.adresse -- noqa: RF03
            AND PMar.nomPil = 'MARTIN'
    );

-- Q20 - c:1, t:1
-- Quels sont les numéros des avions localisés dans la même ville que l'avion numéro 100 (celui-ci exclu) ?
-- @difficulty 2
-- @tags jointure, imbrication, semi-jointure, exists
PROMPT "Q20 - Version algébrique";

SELECT Ax.numAv
FROM Avion Ax
    INNER JOIN Avion A100 ON Ax.localisation = A100.localisation
WHERE
    Ax.numAv <> 100
    AND A100.numAv = 100;

-- Version imbriquée.
PROMPT "Q20 - Version imbriquée";

SELECT numAv
FROM Avion
WHERE
    numAv <> 100
    AND localisation IN (
        SELECT localisation
        FROM Avion
        WHERE numAv = 100
    );

-- Version prédicative.
PROMPT "Q20 - Version prédicative";

SELECT Ax.numAv
FROM Avion Ax, Avion A100
WHERE
    Ax.localisation = A100.localisation
    AND Ax.numAv <> 100
    AND A100.numAv = 100;

-- Version existentielle.
PROMPT "Q20 - Version existentielle";

SELECT numAv
FROM Avion Ax
WHERE
    numAv <> 100
    AND EXISTS (
        SELECT *
        FROM Avion A100
        WHERE
            A100.localisation = Ax.localisation -- noqa: RF03
            AND A100.numAv = 100
    );

-- Q21 - c:1, t:1
-- Quelles sont les villes de départ de vols dans lesquelles ne réside aucun pilote ?
-- @difficulty 2
-- @tags imbrication, anti-jointure, différence, not-exists
-- Version imbriquée.
PROMPT "Q21 - Version imbriquée";

SELECT DISTINCT villeDep
FROM Vol
WHERE villeDep NOT IN (
    SELECT adresse
    FROM Pilote
);

-- Version alternative.
PROMPT "Q21 - Version alternative";

SELECT DISTINCT villeDep
FROM Vol
WHERE villeDep <> ALL(
    SELECT adresse
    FROM Pilote
);

-- Version existentielle.
PROMPT "Q21 - Version existentielle";

SELECT DISTINCT villeDep
FROM Vol V
WHERE NOT EXISTS (
    SELECT *
    FROM Pilote P
    WHERE P.adresse = V.villeDep -- noqa: RF03
);

-- Version ensembliste.
PROMPT "Q21 - Version ensembliste";
-- @remark Version alternative, pas au programme mais plus fidèle à la requête correspondante en algèbre relationnelle.

SELECT villeDep
FROM Vol
EXCEPT
SELECT adresse
FROM Pilote;

-- Q22 - c:1, t:7
-- Quels sont les noms des pilotes n'effectuant pas de vol au départ de Lyon ?
-- @difficulty 2
-- @tags imbrication, anti-jointure, différence, not-exists
-- Version imbriquée.
PROMPT "Q22 - Version imbriquée";

SELECT DISTINCT nomPil
FROM Pilote
WHERE numPil NOT IN (
    SELECT numPil
    FROM Vol
    WHERE villeDep = 'LYON'
);

-- Version alternative.
PROMPT "Q22 - Version alternative";

SELECT DISTINCT nomPil
FROM Pilote
WHERE numPil <> ALL(
    SELECT numPil
    FROM Vol
    WHERE villeDep = 'LYON'
);

-- Version existentielle.
PROMPT "Q22 - Version existentielle";

SELECT DISTINCT nomPil
FROM Pilote P
WHERE NOT EXISTS (
    SELECT *
    FROM Vol V
    WHERE
        V.numPil = P.numPil -- noqa: RF03
        AND V.villeDep = 'LYON' -- noqa: RF03
);

-- Version ensembliste.
PROMPT "Q22 - Version ensembliste";
-- @remark Version alternative, pas au programme mais plus fidèle à la requête correspondante en algèbre relationnelle. La différence porte sur `numPil` (clef) et non sur `nomPil` : sur les noms, un pilote serait éliminé dès qu'un homonyme part de Lyon.

SELECT DISTINCT nomPil
FROM Pilote P
    INNER JOIN (
        SELECT numPil
        FROM Pilote
        EXCEPT
        SELECT numPil
        FROM Vol
        WHERE villeDep = 'LYON'
    ) R ON P.numPil = R.numPil;

-- Q23 - c:2, t:2
-- Donnez les numéros et noms des pilotes homonymes.
-- @difficulty 3
-- @tags jointure, exists
PROMPT "Q23 - Version algébrique";

SELECT DISTINCT P1.numPil, P1.nomPil
FROM Pilote P1
    INNER JOIN Pilote P2
        ON
            P1.nomPil = P2.nomPil
            AND P1.numPil <> P2.numPil;

-- Version imbriquée.
-- @remark Il n'y a pas de version imbriquée non corrélée avec les opérateurs vus jusqu'ici : la condition de jointure utilise l'opérateur `<>`, que `IN` ne permet pas d'exprimer (la version existentielle, corrélée, le permet).

-- Version prédicative.
PROMPT "Q23 - Version prédicative";

SELECT DISTINCT P1.numPil, P1.nomPil
FROM Pilote P1, Pilote P2
WHERE
    P1.nomPil = P2.nomPil
    AND P1.numPil <> P2.numPil;

-- Version existentielle.
PROMPT "Q23 - Version existentielle";

SELECT numPil, nomPil
FROM Pilote P1
WHERE EXISTS (
    SELECT *
    FROM Pilote P2
    WHERE
        P2.nomPil = P1.nomPil -- noqa: RF03
        AND P2.numPil <> P1.numPil -- noqa: RF03
);

-- Q24 - c:1, t:4
-- Quelles sont les villes où habitent des pilotes et où sont localisés des avions ?
-- @difficulty 2
-- @tags jointure, intersection, imbrication, semi-jointure, exists
-- Version algébrique.
PROMPT "Q24 - Version algébrique";

SELECT DISTINCT adresse
FROM Pilote P
    INNER JOIN Avion A ON P.adresse = A.localisation;

-- Version imbriquée.
PROMPT "Q24 - Version imbriquée";

SELECT DISTINCT adresse
FROM Pilote
WHERE adresse IN (
    SELECT localisation
    FROM Avion
);

-- Version existentielle.
PROMPT "Q24 - Version existentielle";

SELECT DISTINCT adresse
FROM Pilote P
WHERE EXISTS (
    SELECT *
    FROM Avion A
    WHERE A.localisation = P.adresse -- noqa: RF03
);

-- Version ensembliste.
PROMPT "Q24 - Version ensembliste";
-- @remark Version alternative, pas au programme mais plus fidèle à la requête correspondante en algèbre relationnelle.

SELECT adresse
FROM Pilote
INTERSECT
SELECT localisation
FROM Avion;

-- Q25 - c:1, t:4
-- Quels sont les noms des pilotes qui effectuent des vols au départ de leur ville de résidence ?
-- @difficulty 3
-- @tags jointure, imbrication, semi-jointure, exists
PROMPT "Q25 - Version algébrique";

SELECT DISTINCT nomPil
FROM Pilote P
    INNER JOIN Vol V
        ON
            P.numPil = V.numPil
            AND adresse = villeDep;

-- Version imbriquée.
PROMPT "Q25 - Version imbriquée";

SELECT DISTINCT nomPil
FROM Pilote
WHERE (numPil, adresse) IN (
    SELECT numPil, villeDep
    FROM Vol
);

-- Version prédicative.
PROMPT "Q25 - Version prédicative";

SELECT DISTINCT nomPil
FROM Pilote P, Vol V
WHERE
    P.numPil = V.numPil
    AND adresse = villeDep;

-- Version existentielle.
PROMPT "Q25 - Version existentielle";

SELECT DISTINCT nomPil
FROM Pilote P
WHERE EXISTS (
    SELECT *
    FROM Vol V
    WHERE
        V.numPil = P.numPil -- noqa: RF03
        AND V.villeDep = P.adresse -- noqa: RF03
);

-- Q26 - c:3, t:1
-- Quels sont les numéros, noms et salaires des pilotes dont le salaire est strictement supérieur à celui d'au moins un pilote nommé Martin habitant la même ville qu'eux (un pilote nommé Martin pouvant lui-même faire partie du résultat) ?
-- @difficulty 3
-- @tags jointure, exists
PROMPT "Q26 - Version algébrique";

SELECT DISTINCT Px.numPil, Px.nomPil, Px.salaire
FROM Pilote Px
    INNER JOIN Pilote PMar
        ON
            Px.adresse = PMar.adresse
            AND Px.salaire > PMar.salaire
WHERE PMar.nomPil = 'MARTIN';

-- Version imbriquée.
-- @remark Il n'y a pas de version imbriquée non corrélée avec les opérateurs vus jusqu'ici : la condition de jointure utilise l'opérateur `>`, que `IN` ne permet pas d'exprimer (la version existentielle, corrélée, le permet).

-- Version prédicative.
PROMPT "Q26 - Version prédicative";

SELECT DISTINCT Px.numPil, Px.nomPil, Px.salaire
FROM Pilote Px, Pilote PMar
WHERE
    Px.adresse = PMar.adresse
    AND Px.salaire > PMar.salaire
    AND PMar.nomPil = 'MARTIN';

-- Version existentielle.
PROMPT "Q26 - Version existentielle";

SELECT numPil, nomPil, salaire
FROM Pilote Px
WHERE EXISTS (
    SELECT *
    FROM Pilote PMar
    WHERE
        PMar.nomPil = 'MARTIN' -- noqa: RF03
        AND PMar.adresse = Px.adresse -- noqa: RF03
        AND Px.salaire > PMar.salaire -- noqa: RF03
);

-- Q27 - c:2, t:1
-- Quels sont les numéros et villes d'arrivée des vols dont l'horaire de départ est le plus tardif ?
-- @difficulty 2
-- @tags imbrication, calcul-vertical, extrémum, not-exists
-- Version imbriquée.
PROMPT "Q27 - Version imbriquée";

SELECT numVol, villeArr
FROM Vol
WHERE heureDep = (
    SELECT MAX(heureDep)
    FROM Vol
);

-- Version alternative.
PROMPT "Q27 - Version alternative";

SELECT numVol, villeArr
FROM Vol
WHERE heureDep >= ALL(
    SELECT heureDep
    FROM Vol
);

-- Version existentielle.
PROMPT "Q27 - Version existentielle";

SELECT numVol, villeArr
FROM Vol V1
WHERE NOT EXISTS (
    SELECT *
    FROM Vol V2
    WHERE V2.heureDep > V1.heureDep -- noqa: RF03
);

-- Q28 - c:1, t:1
-- Donnez le nombre de vols effectués par les pilotes ayant le plus petit salaire.
-- @difficulty 3
-- @tags jointure, imbrication, semi-jointure, calcul-vertical, extrémum, exists
-- Version imbriquée.
PROMPT "Q28 - Version imbriquée";

SELECT COUNT(*)
FROM Vol
WHERE numPil IN (
    SELECT numPil
    FROM Pilote
    WHERE salaire = (
        SELECT MIN(salaire)
        FROM Pilote
    )
);

-- Version algébrique.
PROMPT "Q28 - Version algébrique";

SELECT COUNT(*)
FROM Vol V
    INNER JOIN Pilote P ON V.numPil = P.numPil
WHERE salaire = (
    SELECT MIN(salaire)
    FROM Pilote
);

-- Version alternative.
PROMPT "Q28 - Version alternative";

SELECT COUNT(*)
FROM Vol V
    INNER JOIN Pilote P ON V.numPil = P.numPil
WHERE salaire <= ALL(
    SELECT salaire
    FROM Pilote
);

-- Version existentielle.
PROMPT "Q28 - Version existentielle";

SELECT COUNT(*)
FROM Vol V
WHERE EXISTS (
    SELECT *
    FROM Pilote P
    WHERE
        P.numPil = V.numPil -- noqa: RF03
        AND salaire = ( -- noqa: RF03
            SELECT MIN(salaire)
            FROM Pilote
        )
);
