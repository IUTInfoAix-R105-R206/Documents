---
title: "TD3 : Dépendances fonctionnelles et normalisation -- Corrigé"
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

# Rappels

On considère une relation de schéma R(U), où U est l'ensemble de ses attributs, et un ensemble F
de dépendances fonctionnelles (DF) valides sur R. Les lettres A, B… désignent des attributs, les
lettres X, Y, Z, W des ensembles d'attributs ; XY note l'union X $\cup$ Y.

**Dépendance fonctionnelle.** La DF X $\to$ Y est valide sur R si, pour tout couple de tuples
t~1~, t~2~ de R : t~1~[X] = t~2~[X] $\Rightarrow$ t~1~[Y] = t~2~[Y]. Une DF exprime une propriété
du monde réel : une extension peut **réfuter** une DF (deux tuples égaux sur X et différents sur
Y), elle ne peut jamais la **prouver**.

**Axiomes d'Armstrong** (corrects et complets : toute DF déductible de F s'obtient par eux) :

- *réflexivité* : si Y $\subseteq$ X, alors X $\to$ Y ;
- *augmentation* : si X $\to$ Y, alors XZ $\to$ YZ ;
- *transitivité* : si X $\to$ Y et Y $\to$ Z, alors X $\to$ Z.

Règles dérivées des axiomes :

- *union* : si X $\to$ Y et X $\to$ Z, alors X $\to$ YZ ;
- *décomposition* : si X $\to$ YZ, alors X $\to$ Y et X $\to$ Z ;
- *pseudo-transitivité* : si X $\to$ Y et WY $\to$ Z, alors WX $\to$ Z.

**Fermeture d'un ensemble d'attributs.** X^+^ est l'ensemble des attributs A tels que X $\to$ A
se déduit de F. On la calcule en partant de X et en ajoutant la partie droite de toute DF de F
dont la partie gauche est incluse dans l'ensemble courant, jusqu'à stabilité.

**Clefs.** X est une *surclef* de R si X^+^ = U. Une *clef candidate* (minimale) est une surclef
dont aucun sous-ensemble strict n'est une surclef. La *clef primaire* est une clef candidate
choisie parmi les autres.

**Propriété utile.** Un attribut qui n'apparaît dans **aucune partie droite** des DF de F
appartient à **toute** clef candidate : le calcul d'une fermeture n'ajoute que des attributs de
parties droites, il ne peut donc pas l'atteindre s'il n'est pas déjà dans X.

**DF élémentaire.** X $\to$ A est élémentaire si A est un attribut unique, A $\notin$ X, et
aucun sous-ensemble strict X' de X ne vérifie X' $\to$ A. Une *couverture minimale* de F est un
ensemble de DF élémentaires, équivalent à F, dont aucune DF ne se déduit des autres.

**Formes normales.** Comme dans le cours, « clef » désigne ici la **clef primaire** et un
attribut « non clef » est un attribut qui n'appartient pas à la clef primaire.

- **1NF** : tous les attributs de R sont atomiques (mono-valués).
- **2NF** : R est en 1NF et aucun attribut non clef ne dépend d'une **partie stricte** de la
  clef (pas de DF X $\to$ A avec X $\subset$ clef, X $\neq$ clef, A non clef). Tout attribut non
  clef est en dépendance *totale* avec la clef.
- **3NF** : R est en 2NF et aucun attribut non clef ne dépend d'un ensemble d'attributs qui
  n'est pas une surclef (pas de DF X $\to$ A avec X non surclef, A non clef, A $\notin$ X).
  Il n'existe donc pas de dépendance *transitive* clef $\to$ X $\to$ A.

**Théorème de décomposition.** Si X $\to$ Y est valide sur R(X, Y, Z), alors R est égale à la
jointure naturelle de ses projections R[X, Y] et R[X, Z] : la décomposition est **sans perte
d'information**. Normaliser consiste à isoler une DF X $\to$ Y gênante dans une nouvelle relation
(X, Y) de clef X, à retirer Y de la relation de départ et à y garder X comme clef étrangère.
Une bonne décomposition est sans perte et **préserve les DF** : chaque DF de F (ou d'une
couverture minimale) se retrouve dans l'une des relations obtenues.

::: remarques
Dans la définition usuelle, un attribut « non clef » est un attribut qui n'appartient à
**aucune** clef candidate (attribut non premier). Les deux définitions coïncident quand la
relation n'a qu'une clef candidate ; elles peuvent différer sinon (exercices 3 et 4). La
convention du cours, plus exigeante, évite certaines redondances.
:::

# Exercice n° 1 : clefs candidates

| `R` | A  | B  | C  | D  |
|:---:|:--:|:--:|:--:|:--:|
| t~1~ | a1 | b1 | c1 | d1 |
| t~2~ | a1 | b2 | c1 | d2 |
| t~3~ | a2 | b2 | c2 | d3 |
| t~4~ | a3 | b1 | c1 | d2 |
| t~5~ | a4 | b4 | c3 | d2 |

Q1
: L'un des attributs A, B, C ou D peut-il jouer le rôle de clef primaire ?

Non. Une clef ne peut pas prendre deux fois la même valeur dans une extension (sinon elle ne
déterminerait pas les autres attributs). Or chaque attribut prend au moins deux fois la même
valeur, associée à des valeurs différentes des autres attributs :

| Attribut | Tuples | Valeur commune | Contre-exemple |
|:--------:|:------:|:--------------:|:---------------|
| A | t~1~, t~2~ | a1 | associée à b1 et à b2 |
| B | t~1~, t~4~ | b1 | associée à a1 et à a3 |
| C | t~1~, t~2~ | c1 | associée à b1 et à b2 |
| D | t~2~, t~4~ | d2 | associée à a1 et à a3 |

Aucune des DF A $\to$ B, B $\to$ A, C $\to$ B, D $\to$ A n'est valide sur cette extension, donc
aucun attribut seul n'est une clef.

Q2
: Quelles sont les combinaisons « minimales » d'attributs qui pourraient avoir un rôle
de clef primaire dans la relation (les clefs candidates minimales) telle qu'elle est
donnée ?

Aucun attribut seul n'étant une clef (Q1), on examine les six couples. Un couple est une clef de
l'extension si ses cinq valeurs sont toutes distinctes :

| Couple | Doublon | Clef ? |
|:------:|:--------|:------:|
| (A, B) | aucun : (a1, b1), (a1, b2), (a2, b2), (a3, b1), (a4, b4) | oui |
| (A, C) | (a1, c1) dans t~1~ et t~2~ | non |
| (A, D) | aucun : (a1, d1), (a1, d2), (a2, d3), (a3, d2), (a4, d2) | oui |
| (B, C) | (b1, c1) dans t~1~ et t~4~ | non |
| (B, D) | aucun : (b1, d1), (b2, d2), (b2, d3), (b1, d2), (b4, d2) | oui |
| (C, D) | (c1, d2) dans t~2~ et t~4~ | non |

Les clefs candidates minimales de cette extension sont donc **(A, B)**, **(A, D)** et
**(B, D)** : elles sont minimales puisque aucun attribut seul n'est une clef. Tout triplet
contient l'un de ces couples ((A, B, C) et (A, B, D) contiennent (A, B), (A, C, D) contient
(A, D), (B, C, D) contient (B, D)) : il n'est donc pas minimal.

::: remarques
- Ces clefs ne sont valables que pour **cette** extension : l'ajout d'un tuple peut les
  invalider. Seule la connaissance de l'univers réel permet de fixer les clefs d'un schéma.
- L'extension vérifie aussi la DF A $\to$ C (a1 est toujours associé à c1). Les couples (A, B)
  et (A, D) déterminent donc C à travers A seul.
:::

# Exercice n° 2 : dépendances fonctionnelles

> `PIECES` (`NUM_PIECE`, `PRIX`, `TAUX_TVA`, `LIBELLE`, `CATEGORIE`)
>
> F = \{NUM\_PIECE $\to$ PRIX ; NUM\_PIECE $\to$ LIBELLE ;\
> CATEGORIE $\to$ TAUX\_TVA ; LIBELLE $\to$ CATEGORIE\}

Q3
: Donnez les dépendances fonctionnelles qui peuvent être déduites de l'ensemble F
en appliquant la propriété de transitivité.

La transitivité s'applique à chaque chaîne X $\to$ Y, Y $\to$ Z. Les seules chaînes de F
passent par LIBELLE et CATEGORIE :

| N° | Prémisses | DF déduite |
|:--:|:----------------------------------------------|:------------------------------|
| 1 | NUM\_PIECE $\to$ LIBELLE et LIBELLE $\to$ CATEGORIE | **NUM\_PIECE $\to$ CATEGORIE** |
| 2 | LIBELLE $\to$ CATEGORIE et CATEGORIE $\to$ TAUX\_TVA | **LIBELLE $\to$ TAUX\_TVA** |
| 3 | NUM\_PIECE $\to$ CATEGORIE (1) et CATEGORIE $\to$ TAUX\_TVA | **NUM\_PIECE $\to$ TAUX\_TVA** |

La DF 3 s'obtient aussi à partir de NUM\_PIECE $\to$ LIBELLE et de la DF 2.

Il n'y en a pas d'autre : PRIX et TAUX\_TVA ne sont source d'aucune DF.

Q4
: Donnez un exemple de dépendance déduite de F en utilisant la propriété d'union.

NUM\_PIECE $\to$ PRIX et NUM\_PIECE $\to$ LIBELLE ont la même partie gauche ; par union :
**NUM\_PIECE $\to$ PRIX, LIBELLE**.

En combinant avec les DF de Q3, on obtient aussi
NUM\_PIECE $\to$ PRIX, LIBELLE, CATEGORIE, TAUX\_TVA.

Q5
: Quelle est la clef primaire de la relation `PIECES` ?

- NUM\_PIECE n'apparaît dans aucune partie droite de F : il appartient à toute clef candidate.
- Fermeture : à partir de NUM\_PIECE, on atteint PRIX et LIBELLE par F, puis CATEGORIE et
  TAUX\_TVA par les DF de Q3. La fermeture \{NUM\_PIECE\}^+^ contient donc tous les attributs :
  NUM\_PIECE est une surclef, minimale car réduite à un attribut.

NUM\_PIECE est donc l'**unique** clef candidate, et par conséquent la clef primaire :

:::: schema-relationnel
`PIECES` ([NUM\_PIECE]{.pk}, PRIX, TAUX\_TVA, LIBELLE, CATEGORIE)
::::

# Exercice n° 3 : axiomes d'Armstrong

> R (B, O, I, S, Q, D) avec F = \{S $\to$ D ; I $\to$ B ; I, S $\to$ Q ; B $\to$ O ; D $\to$ S\}

Q6
: Quelles sont les clefs candidates minimales ? Justifiez votre réponse en utilisant les
Axiomes d'Armstrong.

**Attributs obligatoires.** Les parties droites de F sont D, B, Q, O et S : I n'apparaît dans
aucune, il appartient donc à toute clef candidate. Or $\{I\}^+ = \{I, B, O\}$ : I seul n'est pas
une clef.

**(I, S) est une surclef.** Dérivation par les axiomes d'Armstrong :

| N° | DF obtenue | Justification |
|:--:|:-----------|:--------------|
| 1 | I $\to$ B | F |
| 2 | B $\to$ O | F |
| 3 | I $\to$ O | transitivité (1, 2) |
| 4 | I, S $\to$ B, S | augmentation de (1) par S |
| 5 | I, S $\to$ B | décomposition (4) |
| 6 | I, S $\to$ O | transitivité (5, 2) |
| 7 | I, S $\to$ S | réflexivité |
| 8 | I, S $\to$ D | transitivité (7) et S $\to$ D (F) |
| 9 | I, S $\to$ Q | F |
| 10 | I, S $\to$ I, S | réflexivité |
| 11 | I, S $\to$ B, O, I, S, Q, D | union (5, 6, 8, 9, 10) |

**(I, D) est une surclef.**

| N° | DF obtenue | Justification |
|:--:|:-----------|:--------------|
| 12 | I, D $\to$ I, S | augmentation de D $\to$ S (F) par I |
| 13 | I, D $\to$ B, O, I, S, Q, D | transitivité (12, 11) |

**Minimalité.** $\{I\}^+ = \{I, B, O\}$, $\{S\}^+ = \{S, D\}$ et $\{D\}^+ = \{D, S\}$ : aucun
attribut seul n'est une clef, donc (I, S) et (I, D) sont minimales.

**Il n'y en a pas d'autre.** Toute clef contient I. Sans S ni D, le plus grand ensemble possible est
$\{I, B, O, Q\}$, dont la fermeture $\{I, B, O, Q\}^+ = \{I, B, O, Q\}$ n'est pas U : toute clef contient donc I et S, ou
I et D, c'est-à-dire l'une des deux clefs trouvées.

Les clefs candidates minimales de R sont **(I, S)** et **(I, D)**.

::: remarques
**Méthode par simplification.** On part de la DF triviale U $\to$ U et on retire de la partie
gauche tout attribut déterminé par les attributs restants : B (car I $\to$ B), O (car I $\to$ O),
Q (car I, S $\to$ Q), puis D (car S $\to$ D). Il reste I, S $\to$ U. En retirant S plutôt que D
(car D $\to$ S), on obtient I, D $\to$ U.
:::

Q7
: Choisir une clef primaire puis trouver une décomposition en 3NF de R. Sur le
schéma obtenu, préciser les clefs primaires et étrangères.

On choisit **(I, S)** comme clef primaire : R ([I]{.pk}, [S]{.pk}, B, O, Q, D). Les attributs non
clef sont B, O, Q et D. F est déjà une couverture minimale (DF élémentaires, aucune n'est
déductible des autres).

**1NF.** R est en 1NF : ses attributs sont atomiques.

**2NF.** R n'est pas en 2NF : des attributs non clef dépendent d'une partie stricte de la clef.

- I $\to$ B et I $\to$ O (Q6, ligne 3) : B et O dépendent de I seul.
- S $\to$ D : D dépend de S seul.

On isole chacune de ces DF (théorème de décomposition) :

:::: schema-relationnel
`RI` ([I]{.pk}, B, O) -- issue de I $\to$ B, O

`RS` ([S]{.pk}, D) -- issue de S $\to$ D

`R'` ([I]{.pk}, [S]{.pk}, Q) -- ce qui reste de R
::::

**3NF.**

- R' est en 3NF : son seul attribut non clef, Q, dépend de toute la clef (I, S $\to$ Q).
- RS est en 3NF : son seul attribut non clef, D, dépend de la clef. La DF D $\to$ S n'est pas
  interdite car S appartient à la clef.
- RI n'est pas en 3NF : B $\to$ O avec B non clef (dépendance transitive I $\to$ B $\to$ O).
  On isole B $\to$ O : RI est décomposée en R2 (I, B) et R3 (B, O).

Le schéma 3NF obtenu (clefs primaires soulignées, clefs étrangères en italique suivies de `#`) :

:::: schema-relationnel
`R1` ([*I#*]{.pkfk}, [*S#*]{.pkfk}, Q)

`R2` ([I]{.pk}, [*B#*]{.fk})

`R3` ([B]{.pk}, O)

`R4` ([S]{.pk}, D) -- D est aussi clef candidate (D $\to$ S) : contrainte d'unicité sur D
::::

- R1.I fait référence à R2.I ; R1.S fait référence à R4.S ; R2.B fait référence à R3.B.
- La décomposition est **sans perte** : chaque étape isole une DF dont la source devient clef de
  la nouvelle relation.
- Elle **préserve les DF** : S $\to$ D et D $\to$ S sont dans R4, I $\to$ B dans R2,
  B $\to$ O dans R3, I, S $\to$ Q dans R1.

::: remarques
Garder D avec I, S et Q, par exemple R1 (I, S, D, Q), laisse la redondance S $\to$ D : le couple
(S, D) est répété pour chaque valeur de I. Séparer S de D sans que l'attribut commun soit une
clef, par exemple (I, S) et (I, D, Q) : l'attribut commun I n'est la clef d'aucune des deux
relations ($\{I\}^+ = \{I, B, O\}$), la décomposition est avec perte, et S $\to$ D n'est plus
vérifiable.
:::

Q8
: Existe-t-il d'autre décomposition en 3NF de R ?

Oui. En choisissant **(I, D)** comme clef primaire, le même raisonnement (D $\to$ S isolée en 2NF
au lieu de S $\to$ D) conduit à :

:::: schema-relationnel
`R1` ([*I#*]{.pkfk}, [*D#*]{.pkfk}, Q)

`R2` ([I]{.pk}, [*B#*]{.fk})

`R3` ([B]{.pk}, O)

`R4` ([D]{.pk}, S) -- S est aussi clef candidate : contrainte d'unicité sur S
::::

Les deux schémas ne diffèrent que par l'attribut, S ou D, qui sert de clef dans R4 et de
référence dans R1.

# Exercice n° 4 : notes et normalisation

| `R` | CODE\_MAT | NOM\_MAT | NUM\_ETUD | NOM\_ETUD | MOYENNE |
|:---:|:---------:|:--------:|:---------:|:---------:|:-------:|
| t~1~ | 1 | Math    | 100 | Dupont | 10 |
| t~2~ | 1 | Math    | 200 | Durand | 15 |
| t~3~ | 1 | Math    | 300 | Dupont | 10 |
| t~4~ | 2 | BD      | 100 | Dupont | 10 |
| t~5~ | 2 | BD      | 200 | Durand | 10 |
| t~6~ | 2 | BD      | 300 | Dupont | 12 |
| t~7~ | 3 | Anglais | 100 | Dupont | 16 |
| t~8~ | 3 | Anglais | 300 | Dupont | 10 |

Q9
: Quelles sont les dépendances fonctionnelles minimales existant dans R ?

On cherche les DF élémentaires valides sur l'extension et conformes au sens des données :

| DF | Signification |
|:--------------------------------------------|:-----------------------------------|
| f1 : CODE\_MAT $\to$ NOM\_MAT | une matière a un seul nom |
| f2 : NOM\_MAT $\to$ CODE\_MAT | deux matières n'ont pas le même nom |
| f3 : NUM\_ETUD $\to$ NOM\_ETUD | un étudiant a un seul nom |
| f4 : CODE\_MAT, NUM\_ETUD $\to$ MOYENNE | un étudiant a une seule moyenne par matière |
| f5 : NOM\_MAT, NUM\_ETUD $\to$ MOYENNE | idem, la matière étant désignée par son nom |

Elles sont élémentaires : MOYENNE ne dépend ni de la matière seule (la matière 1 a les moyennes
10 et 15) ni de l'étudiant seul (l'étudiant 100 a les moyennes 10 et 16). Ce sont les seules
DF élémentaires valides sur l'extension. En particulier NOM\_ETUD ne détermine pas NUM\_ETUD
(homonymes 100 et 300, tous deux Dupont).

f5 se déduit de f2 et f4 par pseudo-transitivité (NOM\_MAT $\to$ CODE\_MAT et
CODE\_MAT, NUM\_ETUD $\to$ MOYENNE donnent NOM\_MAT, NUM\_ETUD $\to$ MOYENNE) :
\{f1, f2, f3, f4\} est une couverture minimale.

Q10
: Quelles sont les clefs candidates minimales ?

- NUM\_ETUD n'apparaît dans aucune partie droite : il appartient à toute clef candidate. Or
  \{NUM\_ETUD\}^+^ = \{NUM\_ETUD, NOM\_ETUD\} : il ne suffit pas.
- \{CODE\_MAT, NUM\_ETUD\}^+^ : f1 ajoute NOM\_MAT, f3 NOM\_ETUD, f4 MOYENNE : tous les
  attributs.
- \{NOM\_MAT, NUM\_ETUD\}^+^ : f2 ajoute CODE\_MAT, f3 NOM\_ETUD, f5 MOYENNE : tous les
  attributs.
- La fermeture de \{NUM\_ETUD, NOM\_ETUD, MOYENNE\} est l'ensemble lui-même : sans CODE\_MAT
  ni NOM\_MAT, on n'atteint pas la matière.

Les clefs candidates minimales sont **(CODE\_MAT, NUM\_ETUD)** et **(NOM\_MAT, NUM\_ETUD)**,
minimales puisque NUM\_ETUD seul n'est pas une clef, ni CODE\_MAT ou NOM\_MAT seul (la matière 1
apparaît trois fois).

Q11
: Choisir la meilleure clef primaire en justifiant votre choix.

On choisit **(CODE\_MAT, NUM\_ETUD)** :

- un code numérique est plus court et plus rapide à comparer qu'un libellé ;
- un code est stable, alors qu'un intitulé de matière peut être modifié (il faudrait alors mettre
  à jour toutes les références) ;
- le code est conçu pour identifier, le nom pour être lu.

L'autre clef candidate, (NOM\_MAT, NUM\_ETUD), reste une contrainte d'unicité.

Q12
: On considère les projections de R suivantes :

    R1 = Projection(R / CODE\_MAT, NOM\_MAT, NOM\_ETUD)

    R2 = Projection(R / NUM\_ETUD, NOM\_ETUD, MOYENNE)

    Sur quel attribut peut être réalisée la jointure entre R1 et R2 ?
    Donnez le résultat d'une telle jointure (avec égalité entre les deux attributs) en
    indiquant l'ensemble des tuples engendrés. Que constatez-vous ?

**Attribut de jointure.** NOM\_ETUD est le seul attribut commun aux deux relations.

**Extensions.** La projection élimine les doublons :

| `R1` | CODE\_MAT | NOM\_MAT | NOM\_ETUD |
|:---:|:---:|:---:|:---:|
| | 1 | Math | Dupont |
| | 1 | Math | Durand |
| | 2 | BD | Dupont |
| | 2 | BD | Durand |
| | 3 | Anglais | Dupont |

| `R2` | NUM\_ETUD | NOM\_ETUD | MOYENNE |
|:---:|:---:|:---:|:---:|
| | 100 | Dupont | 10 |
| | 100 | Dupont | 16 |
| | 200 | Durand | 10 |
| | 200 | Durand | 15 |
| | 300 | Dupont | 10 |
| | 300 | Dupont | 12 |

- R1 n'a que 5 tuples : les étudiants 100 et 300, homonymes, ne forment plus qu'un seul
  « Dupont » par matière.
- R2 n'a que 6 tuples : l'étudiant 100 a 10 en Math et en BD, l'étudiant 300 a 10 en Math et en
  Anglais ; on ne sait plus à quelle matière correspond chaque note.

**Jointure** R1 $\bowtie$ R2 sur NOM\_ETUD : chaque tuple « Dupont » de R1 (3) se combine avec
chaque tuple « Dupont » de R2 (4), et chaque « Durand » de R1 (2) avec chaque « Durand » de
R2 (2), soit 3 $\times$ 4 + 2 $\times$ 2 = **16 tuples** :

| CODE\_MAT | NOM\_MAT | NOM\_ETUD | NUM\_ETUD | MOYENNE | Dans R ? |
|:---:|:---:|:---:|:---:|:---:|:---:|
| 1 | Math | Dupont | 100 | 10 | oui (t~1~) |
| 1 | Math | Dupont | 100 | 16 | **non** |
| 1 | Math | Dupont | 300 | 10 | oui (t~3~) |
| 1 | Math | Dupont | 300 | 12 | **non** |
| 1 | Math | Durand | 200 | 10 | **non** |
| 1 | Math | Durand | 200 | 15 | oui (t~2~) |
| 2 | BD | Dupont | 100 | 10 | oui (t~4~) |
| 2 | BD | Dupont | 100 | 16 | **non** |
| 2 | BD | Dupont | 300 | 10 | **non** |
| 2 | BD | Dupont | 300 | 12 | oui (t~6~) |
| 2 | BD | Durand | 200 | 10 | oui (t~5~) |
| 2 | BD | Durand | 200 | 15 | **non** |
| 3 | Anglais | Dupont | 100 | 10 | **non** |
| 3 | Anglais | Dupont | 100 | 16 | oui (t~7~) |
| 3 | Anglais | Dupont | 300 | 10 | oui (t~8~) |
| 3 | Anglais | Dupont | 300 | 12 | **non** |

**Constat.** On retrouve les 8 tuples de R, mais aussi **8 tuples parasites** (par exemple :
l'étudiant 100 aurait 16 en Math). La jointure des projections contient toujours R, mais ici
elle ne lui est pas égale : la décomposition est **avec perte d'information**, puisqu'on ne
peut plus distinguer les vrais tuples des faux.

La cause : le théorème de décomposition exige que l'attribut commun détermine l'une des deux
parties. Or NOM\_ETUD ne détermine ni (CODE\_MAT, NOM\_MAT), ni (NUM\_ETUD, MOYENNE) : ce n'est
la clef ni de R1, ni de R2.

Q13
: En quelle forme normale est R ? Justifiez votre réponse.

Avec la clef primaire (CODE\_MAT, NUM\_ETUD) choisie en Q11, les attributs non clef sont
NOM\_MAT, NOM\_ETUD et MOYENNE.

- **1NF** : oui, tous les attributs sont atomiques.
- **2NF** : non, des attributs non clef dépendent d'une partie stricte de la clef :
  NOM\_MAT de CODE\_MAT (f1), NOM\_ETUD de NUM\_ETUD (f3).

R est donc en **1NF**.

::: remarques
Avec la définition usuelle, NOM\_MAT n'est pas un attribut « non clef » : il appartient à la
clef candidate formée de NOM\_MAT et NUM\_ETUD, et f1 n'est donc pas interdite ; f3 l'est dans les deux cas, et la conclusion est la même.
:::

Q14
: Trouvez une décomposition 3NF de R.

**2NF.** On isole les deux dépendances partielles f1 et f3, en retirant leur cible de R :

:::: schema-relationnel
`MATIERE` ([CODE\_MAT]{.pk}, NOM\_MAT) -- issue de f1

`ETUDIANT` ([NUM\_ETUD]{.pk}, NOM\_ETUD) -- issue de f3

`NOTE` ([*CODE\_MAT#*]{.pkfk}, [*NUM\_ETUD#*]{.pkfk}, MOYENNE) -- ce qui reste de R
::::

**3NF.** Chacune des trois relations n'a qu'un attribut non clef, qui dépend de toute la clef :
aucune dépendance transitive n'est possible. Le schéma est en 3NF.

- Dans NOTE, CODE\_MAT fait référence à MATIERE et NUM\_ETUD à ETUDIANT.
- NOM\_MAT est une clef candidate de MATIERE (f2) : contrainte d'unicité.
- Les DF sont préservées : f1 et f2 dans MATIERE, f3 dans ETUDIANT, f4 dans NOTE ; f5 se
  déduit de f2 et f4 (Q9).
- La décomposition est sans perte : on retrouve R par NOTE $\bowtie$ MATIERE $\bowtie$ ETUDIANT.

# Exercice n° 5 : degré de normalité

:::: schema-relationnel
`R1` ([A]{.pk}, [B]{.pk}, C, D, E, F) - \{B $\to$ C ; D $\to$ E ; D $\to$ F\}

`R2` ([G]{.pk}, [H]{.pk}, [I]{.pk}, [J]{.pk}, K, L, M, N) - \{M $\to$ N ; I, J $\to$ K\}
::::

Les DF de source la clef (A, B $\to$ C, D, E, F et G, H, I, J $\to$ K, L, M, N) sont sous-entendues.

Q15
: Quel est le degré de normalité des deux relations R1 et R2 ?

**Clefs.** A et B n'apparaissent dans aucune partie droite : ils appartiennent à toute clef de
R1, et (A, B) en est une : c'est l'unique clef candidate. De même, G, H, I et J n'apparaissent
dans aucune partie droite : (G, H, I, J) est l'unique clef candidate de R2.

**R1.**

- 1NF : oui, attributs atomiques.
- 2NF : non, B $\to$ C, où B est une partie stricte de la clef et C un attribut non clef
  (dépendance partielle).
- (3NF : non plus, D $\to$ E et D $\to$ F sont des dépendances transitives.)

R1 est en **1NF**.

**R2.**

- 1NF : oui, attributs atomiques.
- 2NF : non, I, J $\to$ K, où (I, J) est une partie stricte de la clef (G, H, I, J) et K un
  attribut non clef (dépendance partielle).
- (3NF : non plus, M $\to$ N est une dépendance transitive.)

R2 est en **1NF**.

Q16
: On décompose la relation R1 en R11 et R12, et la relation R2 en R21 et R22 :

    `R11` ([A]{.pk}, [B]{.pk}, D, E, F) et `R12` ([B]{.pk}, C)

    `R21` ([G]{.pk}, [H]{.pk}, J, K, L) et `R22` ([I]{.pk}, [J]{.pk}, M, N)

    Quel est le degré de normalité de ces quatre relations ?

On raisonne sur les DF de F qui restent valides dans chaque relation (projection de F) et sur la
clef imposée par l'énoncé. Les quatre relations sont en 1NF (attributs atomiques).

| Relation | DF (hors clef) | 2NF ? | 3NF ? | Degré |
|:--------:|:--------------|:-----:|:-----:|:-----:|
| R11 (A, B, D, E, F) | D $\to$ E ; D $\to$ F | oui | non | **2NF** |
| R12 (B, C) | aucune | oui | oui | **3NF** |
| R21 (G, H, J, K, L) | aucune | oui | oui | **3NF** |
| R22 (I, J, M, N) | M $\to$ N | oui | non | **2NF** |

- **R11** : ni A ni B ne détermine seul un autre attribut (B $\to$ C ne concerne plus R11) :
  2NF. Mais D, non clef, détermine E et F (A, B $\to$ D $\to$ E, F) : pas 3NF.
- **R12** : clef réduite à un attribut, donc 2NF ; un seul attribut non clef, donc 3NF.
- **R21** : I, J $\to$ K ne s'applique plus (I est absent de R21), M $\to$ N non plus : seule
  la clef (G, H) est source de DF. R21 est en 3NF.
- **R22** : ni I ni J ne détermine seul un autre attribut : 2NF. Mais M n'est **pas** une partie
  de la clef (I, J) : M $\to$ N est une dépendance transitive (I, J $\to$ M $\to$ N), et R22
  n'est pas en 3NF.

::: remarques
La décomposition de R1 est sans perte : l'attribut commun B est la clef de R12 (B $\to$ C).
Celle de R2 ne l'est pas : l'attribut commun J n'est la clef ni de R21 ni de R22, et les DF
I, J $\to$ K et G, H, I, J $\to$ L sont perdues. Les clefs (G, H) et (I, J) imposées par
l'énoncé ne se déduisent d'ailleurs pas de F : la question porte sur le degré de normalité, pas
sur la qualité de la décomposition.
:::

Q17
: Donner une décomposition en 3NF de R1 et R2.

**R1 ([A]{.pk}, [B]{.pk}, C, D, E, F).**

- 2NF : on isole la dépendance partielle B $\to$ C. R1 devient S1 (A, B, D, E, F) et S2 (B, C).
- 3NF : S2 est en 3NF (Q16, R12). S1 contient la dépendance transitive D $\to$ E, F, qu'on
  isole : S1 devient T1 (A, B, D) et T2 (D, E, F).

:::: schema-relationnel
`T1` ([A]{.pk}, [*B#*]{.pkfk}, [*D#*]{.fk})

`T2` ([D]{.pk}, E, F)

`S2` ([B]{.pk}, C)
::::

T1.B fait référence à S2.B, T1.D à T2.D. Les DF B $\to$ C, D $\to$ E, D $\to$ F et
A, B $\to$ D sont préservées.

**R2 ([G]{.pk}, [H]{.pk}, [I]{.pk}, [J]{.pk}, K, L, M, N).**

- 2NF : on isole la dépendance partielle I, J $\to$ K. R2 devient U1 (G, H, I, J, L, M, N) et
  U2 (I, J, K).
- 3NF : U2 est en 3NF (un seul attribut non clef). U1 contient la dépendance transitive
  M $\to$ N, qu'on isole : U1 devient V1 (G, H, I, J, L, M) et V2 (M, N).

:::: schema-relationnel
`V1` ([G]{.pk}, [H]{.pk}, [*I#*]{.pkfk}, [*J#*]{.pkfk}, L, [*M#*]{.fk})

`V2` ([M]{.pk}, N)

`U2` ([I]{.pk}, [J]{.pk}, K)
::::

Le couple (I, J) de V1 est une clef étrangère qui fait référence à U2 ; V1.M fait référence à
V2.M. Les DF I, J $\to$ K, M $\to$ N et G, H, I, J $\to$ L, M sont préservées.

# Exercice n° 6 : agence immobilière

:::: schema-relationnel
`APPART` ([NUM]{.pk}, TYPE, ADR, VILLE, SURFACE, LOYER, [*CODEPROP#*]{.fk})

`PERSONNE` ([CODE]{.pk}, NOM, PRENOM)

`LOCATION` ([*CODELOC#*]{.pkfk}, [*NUM#*]{.pkfk})
::::

Q18
: On désire intégrer dans la relation `PERSONNE`, un attribut `CATEGORIE` dont le
domaine comprendrait les valeurs : \{PROPRIETAIRE, LOCATAIRE, AGENCE, …\}.
Quelle solution proposez-vous ? Justifiez votre réponse.

Une même personne peut appartenir à **plusieurs** catégories : elle peut être propriétaire d'un
appartement et locataire d'un autre. L'attribut CATEGORIE serait donc **multivalué** pour une
personne : l'ajouter tel quel dans PERSONNE violerait la 1NF.

On crée une nouvelle relation, « toute clef », qui associe une personne à chacune de ses
catégories :

:::: schema-relationnel
`PERSONNE` ([CODE]{.pk}, NOM, PRENOM)

`CATEGORIE_PERS` ([*CODE#*]{.pkfk}, [CATEGORIE]{.pk})
::::

- CATEGORIE\_PERS.CODE fait référence à PERSONNE.CODE.
- La clef (CODE, CATEGORIE) permet autant de catégories que nécessaire par personne et
  interdit d'enregistrer deux fois la même. La relation est en 3NF (aucun attribut non clef).
- Le domaine de CATEGORIE se contrôle par une contrainte de domaine (liste de valeurs), ou par
  une relation de référence CATEGORIE ([CATEGORIE]{.pk}) si la liste doit pouvoir évoluer.

La solution « plusieurs attributs » PERSONNE (CODE, NOM, PRENOM, CATEGORIE1, CATEGORIE2, …) est
à écarter : elle fixe un nombre maximal de catégories, laisse des valeurs nulles et complique les
requêtes (« qui est locataire ? » doit tester chaque colonne).

::: remarques
Les catégories PROPRIETAIRE et LOCATAIRE se **déduisent** déjà de la base : une personne est
propriétaire si son code apparaît dans APPART.CODEPROP, locataire s'il apparaît dans
LOCATION.CODELOC. Les stocker crée une redondance qui peut devenir incohérente. Il est préférable
de ne stocker que les catégories qui ne se déduisent pas des données (AGENCE…).
:::

Q19
: On voudrait, pour les différents appartements, connaître non seulement le loyer
mensuel mais également le montant prévu des charges.
En fait, ce montant est calculé en appliquant un certain coefficient (`COEF`) au loyer et
ce coefficient est défini en fonction uniquement de la ville et de la surface de
l'appartement. Quelle solution proposez-vous ? Justifiez votre réponse.

**Données à conserver.** Les charges valent LOYER $\times$ COEF : il suffit de conserver COEF,
et de calculer les charges à la demande. Stocker un attribut CHARGES créerait une redondance
(sa valeur se déduit de LOYER et de COEF).

**Première idée.** Ajouter COEF à APPART :
APPART ([NUM]{.pk}, TYPE, ADR, VILLE, SURFACE, LOYER, [*CODEPROP#*]{.fk}, COEF).

L'énoncé donne la DF **VILLE, SURFACE $\to$ COEF**. APPART est en 1NF (attributs atomiques) et en
2NF (clef réduite à un attribut), mais **pas en 3NF** : NUM $\to$ VILLE, SURFACE et
VILLE, SURFACE $\to$ COEF forment une dépendance transitive. Le coefficient serait répété pour
chaque appartement de même ville et de même surface, avec un risque d'incohérence lors d'une
mise à jour.

**Solution normalisée.** On isole VILLE, SURFACE $\to$ COEF dans une nouvelle relation :

:::: schema-relationnel
`APPART` ([NUM]{.pk}, TYPE, ADR, [*VILLE#*]{.fk}, [*SURFACE#*]{.fk}, LOYER, [*CODEPROP#*]{.fk})

`BAREME` ([VILLE]{.pk}, [SURFACE]{.pk}, COEF)
::::

- Le couple (VILLE, SURFACE) d'APPART est une clef étrangère qui fait référence à la clef
  primaire de BAREME.
- Les deux relations sont en 3NF, la décomposition est sans perte (l'attribut commun
  (VILLE, SURFACE) est la clef de BAREME) et préserve la DF VILLE, SURFACE $\to$ COEF.
- Les charges d'un appartement s'obtiennent par jointure : LOYER $\times$ COEF.
