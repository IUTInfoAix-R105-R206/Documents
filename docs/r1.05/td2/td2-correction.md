---
title: "TD2 : Concepts relationnels et langage algébrique -- Corrigé"
course: "Introduction aux bases de données et SQL"
authors:
  - "Rosine Cicchetti"
  - "Lotfi Lakhal"
  - "Mickaël Martin Nevot"
license: "CC BY-NC-SA"
license-holder: "Rosine Cicchetti"
website: "www.mickael-martin-nevot.com"
---

\setcounter{secnumdepth}{-1}

# Objectifs

Cette deuxième séance de travaux dirigés est consacrée à l'expression de divisions et à la
compréhension des concepts relationnels.

# Exercice n° 1 : base de données AIRBASE

Considérons la base de données exemple AIRBASE (relations `PILOTE`, `AVION` et `VOL`), avec
les relations supplémentaires `FORMATION` et `STAGE` :

:::: schema-relationnel
`PILOTE` ([NUMPIL]{.pk} : D\_NUMPIL, NOMPIL : D\_NOMPIL, ADR : D\_VILLE, SALAIRE : D\_SAL)

`AVION` ([NUMAV]{.pk} : D\_NUMAV, NOMAV : D\_NOMAV, CAPACITE : D\_CAP, LOCALISATION : D\_VILLE)

`VOL` ([NUMVOL]{.pk} : D\_NUMVOL, [*NUMPIL#*]{.fk} : D\_NUMPIL, [*NUMAV#*]{.fk} : D\_NUMAV, VILLE\_DEP : D\_VILLE, VILLE\_ARR : D\_VILLE)

`FORMATION` ([*NUMPIL#*]{.pkfk} : D\_NUMPIL, [DATE]{.pk} : D\_DATE,\newline APPRECIATION : D\_APPRECIATION, [*TYPE\_F#*]{.fk} : D\_TYPE\_F)

`STAGE` ([TYPE\_F]{.pk} : D\_TYPE\_F, NOMAV : D\_NOMAV, CATEGORIE : D\_CATEGORIE)
::::

où les clefs primaires sont soulignées et les clefs étrangères en italique suivies d'un #.
Le jeu de données de cet exercice (page web du TD) est propre au TD2 : ses attributs sont nommés
en majuscules (`NUMPIL`, `ADR`, `VILLE_DEP`…) et ses valeurs diffèrent de celles du TD1.

La relation `FORMATION` permet de stocker les différentes formations effectuées par les
pilotes de la compagnie. Le couple (`NUMPIL`, `DATE`) constitue la clef primaire de cette
relation. En effet, l'attribut `DATE` correspond à la date de début de la formation, or à une
date donnée, un pilote ne peut effectuer (au plus) qu'une formation.

La relation `STAGE` répertorie les types de formations proposées aux pilotes. Un stage est
caractérisé par le type d'appareil (`NOMAV`) sur lequel il se déroule et par une catégorie dont
les valeurs peuvent être : \{'JOUR', 'NUIT', 'INSTRUMENTS', …\}.

D'après la **structure du schéma relationnel** donné, on vous demande de répondre aux
questions suivantes et de **justifier vos réponses** :

Q1
: Est-il possible qu'un même pilote effectue plusieurs fois une formation sur le même
type d'appareil ?

Il n'existe dans le schéma aucune contrainte interdisant qu'un même pilote fasse plusieurs
formations sur le même type d'appareil ou même fasse plusieurs fois le même stage de
formation (mais à des dates différentes).

Q2
: Plusieurs pilotes peuvent-ils suivre la même formation (même type de formation à
la même date) ?

Oui car l'attribut `NUMPIL` faisant partie de la clef primaire, les tuples décrivant le suivi
d'une même formation par plusieurs pilotes différents seront de toutes façons distincts (ils
diffèrent par la valeur de `NUMPIL`).

Q3
: Quelles sont toutes les contraintes d'intégrité structurelles mises en jeu lors d'une
opération d'insertion dans la relation `FORMATION` ?

Lors de l'insertion d'un nouveau tuple dans la relation, il faut :

- que la valeur donnée à chaque attribut soit une valeur admissible pour cet attribut, i.e.
  elle doit appartenir à son domaine sémantique (CI de domaine) ;
- que le couple de valeurs attribuées à (`NUMPIL`, `DATE`) n'existe pas déjà dans la relation
  et que les valeurs de ces deux attributs soient spécifiées, i.e. les valeurs manquantes ou
  nulles sont interdites (CI de relation) ;
- que la valeur attribuée à `NUMPIL` existe déjà dans la relation `PILOTE` (le pilote doit être
  créé) et que celle de `TYPE_F` existe dans la relation `STAGE` (CI de référence).

Formulez les requêtes suivantes en langage algébrique :

Q4
: Donnez le numéro et le nom des avions conduits par tous les pilotes de la
compagnie.

```
R4.1 := PROJECTION (PILOTE / NUMPIL)
R4.2 := PROJECTION (VOL / NUMPIL, NUMAV)
R4.3 := DIVISION (R4.2, R4.1)
R4.4 := JOINTURE_NATURELLE (R4.3, AVION)
R4.5 := PROJECTION (R4.4 / NUMAV, NOMAV)
```

Q5
: Existe-t-il des villes desservies par tous les types d'appareil (`NOMAV`) ? Si oui, donnez
le nom de ces villes.

```
R5.1 := PROJECTION (AVION / NOMAV)
R5.2 := JOINTURE (VOL, AVION / NUMAV = NUMAV)
R5.3 := PROJECTION (R5.2 / VILLE_ARR, NOMAV)
R5.4 := DIVISION (R5.3, R5.1)
```

Q6
: Sur quels types d'appareil (`NOMAV`) le pilote Dupont a-t-il reçu une formation ?

```
R6.1 := SELECTION (PILOTE / NOMPIL = 'DUPONT')
R6.2 := JOINTURE (FORMATION, R6.1 / NUMPIL = NUMPIL)
R6.3 := JOINTURE (STAGE, R6.2 / TYPE_F = TYPE_F)
R6.4 := PROJECTION (R6.3 / NOMAV)
```

Q7
: Quel est le nom des pilotes ayant eu une formation pour tous les types d'appareil ?

```
R7.1 := PROJECTION (AVION / NOMAV)
R7.2 := JOINTURE (FORMATION, STAGE / TYPE_F = TYPE_F)
R7.3 := PROJECTION (R7.2 / NUMPIL, NOMAV)
R7.4 := DIVISION (R7.3, R7.1)
R7.5 := JOINTURE (PILOTE, R7.4 / NUMPIL = NUMPIL)
R7.6 := PROJECTION (R7.5 / NOMPIL)
```

Q8
: Existe-t-il des villes desservies à partir de n'importe quelle ville de départ ?

```
R8.1 := PROJECTION (VOL / VILLE_DEP)
R8.2 := PROJECTION (VOL / VILLE_DEP, VILLE_ARR)
R8.3 := DIVISION (R8.2, R8.1)
```

Remarque : diviser par l'ensemble de **toutes** les villes de départ exclut toute ville qui
est elle-même une ville de départ, puisqu'aucun vol ne relie une ville X à elle-même. Le
résultat est donc \{NICE\}. Si l'on comprenait « à partir de toute **autre** ville de
départ », on obtiendrait \{NICE, PARIS, LYON\} (PARIS est desservie depuis LYON, seule
autre ville de départ, et LYON depuis PARIS).

Q9
: Quels sont les noms et adresses des pilotes ayant reçu des formations sur, au moins,
les mêmes appareils que le pilote 104 (celui-ci compris) ?

```
R9.1 := SELECTION (FORMATION / NUMPIL = 104)
R9.2 := JOINTURE (R9.1, STAGE / TYPE_F = TYPE_F)
R9.3 := PROJECTION (R9.2 / NOMAV)
R9.4 := JOINTURE (FORMATION, STAGE / TYPE_F = TYPE_F)
R9.5 := PROJECTION (R9.4 / NUMPIL, NOMAV)
R9.6 := DIVISION (R9.5, R9.3)
R9.7 := JOINTURE (PILOTE, R9.6 / NUMPIL = NUMPIL)
R9.8 := PROJECTION (R9.7 / NOMPIL, ADR)
```

Q10
: Quels sont les noms et adresses des pilotes n'ayant pas reçu de formation ?

```
R10.1 := PROJECTION (FORMATION / NUMPIL)
R10.2 := PROJECTION (PILOTE / NUMPIL)
R10.3 := DIFFERENCE (R10.2, R10.1)
R10.4 := JOINTURE (R10.3, PILOTE / NUMPIL = NUMPIL)
R10.5 := PROJECTION (R10.4 / NOMPIL, ADR)
```

# Exercice n° 2 : agence immobilière

Une agence assure la gestion et la location des appartements que lui confient des
propriétaires. Elle doit gérer essentiellement des informations sur les propriétaires, les
locataires et les appartements.

Outre la gestion administrative et financière, une tâche importante est de pouvoir,
lorsqu'un client se présente, lui proposer l'ensemble des appartements vacants répondant
à ses critères de choix (e.g. type, localisation, loyer…).

Pour assurer sa gestion, l'agence utilise une base de données relationnelle dont une partie
du schéma vous est donnée ci-après.

*Définition des domaines*

| NOM DOMAINE | SIGNIFICATION | TYPE SYNTAXIQUE |
|---|---|---|
| D\_NUM | Identifiant des appartements | valeurs entières |
| D\_TYPE | Type des appartements | chaînes parmi : \{STUDIO, VILLA, T1, T2, T3, …\} |
| D\_ADR | Adresse des appartements | chaînes |
| D\_VILLE | Ville des appartements | chaînes |
| D\_SURFACE | Surface en m² des appartements | valeurs entières |
| D\_LOYER | Montant du loyer des appartements | valeurs réelles |
| D\_CODE | Identifiant des contacts de l'agence | valeurs entières |
| D\_NOM | Nom des contacts de l'agence | chaînes |
| D\_PRENOM | Prénom des contacts de l'agence | chaînes |

*Définition des relations :*

:::: schema-relationnel
`APPART` ([NUM]{.pk} : D\_NUM, TYPE : D\_TYPE, ADR : D\_ADR, VILLE : D\_VILLE, SURFACE : D\_SURFACE, LOYER : D\_LOYER, [*CODE#*]{.fk} : D\_CODE)

`PROPRIO` ([CODEP]{.pk} : D\_CODE, NOM : D\_NOM, PRENOM : D\_PRENOM)

`LOCATAIRE` ([CODEL]{.pk} : D\_CODE, NOM : D\_NOM, PRENOM : D\_PRENOM, [*NUM#*]{.fk} : D\_NUM)
::::

::: remarques
- Les clefs primaires sont soulignées et les clefs étrangères en italique suivies d'un #.
- L'attribut `CODE` dans la relation `APPART` référence la clef primaire de la relation
  `PROPRIO`.
- Toute personne en contact avec l'agence, qu'elle soit propriétaire et/ou locataire, se
  voit attribuer un code unique qui l'identifie.
:::

Q11
: Avec la modélisation relationnelle proposée, un locataire peut-il louer plusieurs
appartements différents ? Pourquoi ?

Non. `CODEL` étant la clef primaire de `LOCATAIRE`, un locataire est décrit par un seul
tuple de cette relation, donc par une seule valeur de `NUM` (le numéro de l'appartement
loué) : un attribut ne peut admettre qu'une valeur par tuple (Cf. Première forme normale).
Un locataire ne peut donc louer qu'un seul appartement.

Q12
: Existe-t-il des opérations de mise à jour sur la relation `PROPRIO` pouvant remettre
en cause l'intégrité de référence ? Si oui, donnez-en un exemple précis, pour chaque
type d'opération.

Oui. La relation `PROPRIO` ne contient aucune clef étrangère, mais sa clef primaire `CODEP`
est référencée par la clef étrangère `CODE` de la relation `APPART`. Dans le jeu de données
du TD, le propriétaire 1 (Jean Martin) possède les appartements 101, 102 et 103.

- **Insertion** : sans risque pour l'intégrité de référence, car `PROPRIO` n'a pas de clef
  étrangère (un nouveau propriétaire n'est encore référencé par aucun appartement).
- **Suppression** : supprimer le propriétaire 1 alors que l'appartement 101 a `CODE` = 1
  laisserait cet appartement rattaché à un propriétaire inexistant. Avant de supprimer un
  propriétaire, il faut s'assurer qu'aucun appartement de `APPART` ne lui appartient.
- **Modification** : remplacer la valeur 1 de `CODEP` par 10 rend orphelins les
  appartements 101, 102 et 103, dont le `CODE` vaut toujours 1. Seule la modification
  d'attributs non clefs (`NOM`, `PRENOM`) est sans risque.

Q13
: Tel que le schéma relationnel est défini, la base peut-elle contenir des redondances
de données ? Si oui, lesquelles ?

Oui. En fait la base peut contenir des redondances lorsqu'une même personne est à la fois
locataire et propriétaire. Dans ce cas, ses nom et prénom seront dupliqués dans les
relations `PROPRIO` et `LOCATAIRE`.

Formulez en langage algébrique les requêtes suivantes :

Q14
: Quels sont les appartements (numéro et type) du propriétaire Jean Martin ?

```
R14.1 := SELECTION (PROPRIO / NOM = 'MARTIN')
R14.2 := SELECTION (R14.1 / PRENOM = 'JEAN')
R14.3 := JOINTURE (R14.2, APPART / CODEP = CODE)
R14.4 := PROJECTION (R14.3 / NUM, TYPE)
```

Q15
: Y a-t-il un locataire qui soit en même temps propriétaire ? Si oui donnez son nom.

```
R15.1 := RENOMMAGE (PROPRIO / NOM -> NOMP, PRENOM -> PRENOMP)
R15.2 := JOINTURE (LOCATAIRE, R15.1 / CODEL = CODEP)
R15.3 := PROJECTION (R15.2 / NOM)
```

Variante par intersection :

```
R15.1 := PROJECTION (LOCATAIRE / CODEL, NOM, PRENOM)
R15.2 := INTERSECTION (R15.1, PROPRIO)
R15.3 := PROJECTION (R15.2 / NOM)
```

Remarque : l'intersection compare les tuples entiers (code, nom et prénom). Elle suppose que
le nom et le prénom d'une personne à la fois locataire et propriétaire sont saisis à
l'identique dans les deux relations : c'est la redondance relevée en Q13, et une saisie
divergente (faute de frappe, nom d'usage…) la fait échouer. La jointure sur le seul code
(`CODEL` = `CODEP`), qui identifie la personne, n'a pas ce défaut.

Q16
: Quels sont les propriétaires (code et nom) n'ayant aucun appartement à Aix ?

```
R16.1 := SELECTION (APPART / VILLE = 'AIX')
R16.2 := PROJECTION (R16.1 / CODE)
R16.3 := PROJECTION (PROPRIO / CODEP)
R16.4 := DIFFERENCE (R16.3, R16.2)
R16.5 := RENOMMAGE (PROPRIO / CODEP -> CODEP2)
R16.6 := JOINTURE (R16.4, R16.5 / CODEP = CODEP2)
R16.7 := PROJECTION (R16.6 / CODEP, NOM)
```

Q17
: Donnez toutes les informations sur les appartements inoccupés.

```
R17.1 := PROJECTION (LOCATAIRE / NUM)
R17.2 := PROJECTION (APPART / NUM)
R17.3 := DIFFERENCE (R17.2, R17.1)
R17.4 := JOINTURE_NATURELLE (APPART, R17.3)
```

Q18
: Quels sont les propriétaires (nom, prénom) qui ont des appartements de tous les
types ?

```
R18.1 := PROJECTION (APPART / TYPE)
R18.2 := PROJECTION (APPART / CODE, TYPE)
R18.3 := DIVISION (R18.2, R18.1)
R18.4 := JOINTURE (PROPRIO, R18.3 / CODEP = CODE)
R18.5 := PROJECTION (R18.4 / NOM, PRENOM)
```

Q19
: Quels sont les locataires (code) qui ne sont pas propriétaires ?

```
R19.1 := PROJECTION (LOCATAIRE / CODEL)
R19.2 := PROJECTION (PROPRIO / CODEP)
R19.3 := DIFFERENCE (R19.1, R19.2)
```
