---
title: "TD5 : Conception avec le modèle Entité/Association -- Corrigé"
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

# Démarche

Chaque exercice suit la même démarche de conception :

1. **Objectifs** : ce que l'application doit permettre (informations à conserver, traitements,
   éditions). Ils guident tous les choix suivants : une donnée n'est stockée que si un objectif
   l'exige.
2. **Dictionnaire de données** : pour chaque attribut, sa signification, son domaine (nommé
   `D_XXX`, avec un type Oracle) et ses contraintes. Les données **calculables** (montants,
   totaux, durées) sont signalées mais ne sont pas stockées.
3. **Dépendances fonctionnelles et schéma E/A** : les DF entre attributs du dictionnaire
   déterminent les types entités (TE), leurs identifiants et les types associations (TA). Les
   cardinalités traduisent les règles de gestion.
4. **Traduction relationnelle** (règles du TD4) : un TE donne une relation ; un TA de cardinalité
   maximale 1 d'un côté donne une clef étrangère ; tout autre TA donne une relation dont la clef
   réunit les identifiants des TE reliés. Un TE réduit à son identifiant, sans autre rôle que
   d'identifier une date ou une année, ne donne pas de relation.
5. **Vérification** : on écrit les requêtes qui répondent à chaque objectif. Une requête
   impossible révèle une donnée manquante.

Les requêtes sont écrites en algèbre relationnelle (notation des TD1 et TD2) ; les calculs et les
agrégats (sommes, dénombrements), hors de l'algèbre, sont donnés en SQL (TD6). Dans les schémas
relationnels, les clefs primaires sont soulignées et les clefs étrangères sont en italique,
suffixées par #.

# Exercice n° 1 : vente par correspondance

Q1
: Définissez précisément les objectifs de l'application.

- Gérer le **catalogue** : produits avec leur référence, désignation, prix, catégorie et,
  éventuellement, couleur et taille.
- Gérer les **clients**, conservés indéfiniment, y compris sans commande récente.
- Enregistrer les **commandes** : client, date, produits et quantités commandés.
- Aider le **manutentionnaire** : lister les commandes non traitées avec leur contenu et
  l'adresse de livraison, puis noter qu'une commande est traitée.
- **Purger** chaque année les anciennes commandes traitées, sans perdre les clients.

Q2
: Établissez le dictionnaire de données.

| Attribut | Signification | Domaine | Contraintes |
|:------------------|:-----------------------------------|:-----------------------------|:------------------------|
| Reference | Référence d'un produit | D\_REF : NUMBER(8) | identifiant |
| Designation | Désignation d'un produit | D\_LIBELLE : VARCHAR2(50) | obligatoire |
| Prix | Prix unitaire d'un produit (€) | D\_PRIX : NUMBER(8,2) | > 0 |
| Categorie | Catégorie d'un produit | D\_CATEGORIE : VARCHAR2(20) | TEXTILE, AMEUBLEMENT, ELECTROMENAGER… |
| Couleur | Couleur d'un produit | D\_COULEUR : VARCHAR2(20) | facultatif |
| Taille | Taille d'un produit (S, M, 42…) | D\_TAILLE : VARCHAR2(10) | facultatif |
| NumCl | Numéro d'un client | D\_NUMCL : NUMBER(8) | identifiant |
| Nom | Nom d'un client | D\_NOM : VARCHAR2(30) | obligatoire |
| Prenom | Prénom d'un client | D\_NOM : VARCHAR2(30) | |
| Adresse | Numéro et rue d'un client | D\_ADRESSE : VARCHAR2(60) | obligatoire |
| Ville | Ville d'un client | D\_VILLE : VARCHAR2(30) | obligatoire |
| CP | Code postal d'un client | D\_CP : CHAR(5) | 5 chiffres |
| NumCde | Numéro d'une commande | D\_NUMCDE : NUMBER(10) | identifiant |
| DateCde | Date d'une commande | D\_DATE : DATE | obligatoire |
| Traitee | La commande a-t-elle été traitée ? | D\_BOOLEEN : CHAR(1) | 'O' ou 'N' |
| Quantite | Nombre d'unités d'un produit dans une commande | D\_QUANTITE : NUMBER(4) | > 0 |

Taille est une chaîne : une taille peut être symbolique (M, XL) ou numérique (42). Le montant
d'une commande (somme des Quantite $\times$ Prix) se calcule : il n'est pas stocké. Traitee est
imposé par deux objectifs : préparer les commandes non traitées, purger les commandes traitées.

Q3
: Proposez le schéma conceptuel de l'application.

![Schéma conceptuel «\ vente par correspondance\ »](figures/correction-vpc.pdf){#fig:vpc width=100%}

Dépendances fonctionnelles et règles de gestion :

- Reference $\to$ Designation, Prix, Categorie, Couleur, Taille : TE **PRODUIT**. Catégorie,
  couleur et taille n'ont pas de propriété propre : ce sont des attributs.
- NumCl $\to$ Nom, Prenom, Adresse, Ville, CP : TE **CLIENT**.
- NumCde $\to$ DateCde, Traitee, NumCl : TE **COMMANDE** ; la DF NumCde $\to$ NumCl relie deux
  identifiants et devient le TA **Passe**, de cardinalité (1,1) côté COMMANDE (une commande est
  passée par un seul client) et (0,n) côté CLIENT (un client peut n'avoir aucune commande en
  cours : les clients sont conservés après la purge).
- NumCde, Reference $\to$ Quantite : TA **Comporte** entre COMMANDE et PRODUIT. Cardinalités :
  (1,n) côté COMMANDE (une commande contient au moins un produit), (0,n) côté PRODUIT (un produit
  peut n'avoir jamais été commandé).

Q4
: Traduisez le schéma Entité/association en schéma relationnel.

:::: schema-relationnel
`CLIENT` ([NumCl]{.pk}, Nom, Prenom, Adresse, Ville, CP)

`PRODUIT` ([Reference]{.pk}, Designation, Prix, Categorie, Couleur, Taille)

`COMMANDE` ([NumCde]{.pk}, DateCde, Traitee, [*NumCl#*]{.fk})

`COMPORTE` ([*NumCde#*]{.pkfk}, [*Reference#*]{.pkfk}, Quantite)
::::

- Passe ((1,1) côté COMMANDE) donne la clef étrangère NumCl de COMMANDE, non nulle, vers CLIENT.
- Comporte (n-m) donne la relation COMPORTE ; NumCde fait référence à COMMANDE, Reference à
  PRODUIT.
- La cardinalité (1,n) côté COMMANDE (au moins un produit par commande) n'est pas garantie par
  les clefs étrangères.

Q5
: Vérifiez, qu'avec votre schéma relationnel, les objectifs de l'application peuvent être atteints.
En d'autres termes, pouvez-vous écrire les requêtes permettant de retrouver tout ce qui est
nécessaire au fonctionnement de l'application ?

**Préparation des commandes** : contenu des commandes non traitées (bon de préparation), puis
adresse de livraison.

```
R5.1 := SELECTION (COMMANDE / Traitee = 'N')
R5.2 := PROJECTION (R5.1 / NumCde)
R5.3 := JOINTURE_NATURELLE (R5.2, COMPORTE)
R5.4 := PROJECTION (PRODUIT / Reference, Designation, Couleur, Taille)
R5.5 := JOINTURE_NATURELLE (R5.3, R5.4)
```

Adresse de livraison (suite : R5.1 est défini ci-dessus) :

```
R5.6 := JOINTURE_NATURELLE (R5.1, CLIENT)
R5.7 := PROJECTION (R5.6 / NumCde, Nom, Prenom, Adresse, CP, Ville)
```

Une commande préparée est marquée traitée par une mise à jour de Traitee.

**Purge annuelle** : commandes traitées antérieures au 1^er^ janvier de l'année en cours.

```
R5.8 := SELECTION (COMMANDE / Traitee = 'O' ET DateCde < '2026-01-01')
```

On supprime les tuples de COMPORTE de ces commandes, puis les commandes elles-mêmes. La clef
étrangère va de COMMANDE vers CLIENT : supprimer des commandes ne supprime aucun client.

**Montant d'une commande** : il demande un calcul et une somme, hors de l'algèbre ; en SQL :

```sql
SELECT c.NumCde, SUM(c.Quantite * p.Prix) AS Montant
FROM Comporte c
JOIN Produit p ON p.Reference = c.Reference
GROUP BY c.NumCde;
```

Tous les objectifs sont atteints.

::: remarques
Le montant est calculé avec le prix **actuel** du produit. Pour conserver le prix payé quand le
catalogue change, on ajoute un attribut PrixVente au TA Comporte (il dépend de la commande et du
produit).
:::

Q6
: Afin de cibler les clients susceptibles d'être intéressés par des campagnes promotionnelles, on
souhaite, avant d'éliminer les anciennes commandes, calculer le montant des achats de chaque client
pour chaque catégorie de produit. Ces différents montants devront être stockés afin de conserver un
profil historique des clients. Ainsi, on pourra adresser un mailing publicitaire aux clients qui ont,
par le passé, acheté de l'électro-ménager ou faire une campagne ciblée sur les acheteurs réguliers
(par exemple une année sur deux) de textile lors des soldes d'été ou d'hiver.

    Modifiez le schéma conceptuel pour tenir compte de ce nouvel objectif. Répercutez ces modifications
sur le schéma relationnel. Vérifiez que l'objectif est atteint.

**Nouvelle donnée.** Montant : montant des achats d'un client dans une catégorie pour une année
(D\_MONTANT : NUMBER(10,2)). L'année est nécessaire pour repérer les acheteurs *réguliers*.
D'où la DF NumCl, Categorie, Annee $\to$ Montant.

![Schéma conceptuel «\ vente par correspondance\ » avec historique](figures/correction-vpc-historique.pdf){#fig:vpc-historique width=100%}

- Montant dépend de trois identifiants : propriété d'un TA ternaire **Historique** entre CLIENT,
  CATEGORIE et ANNEE.
- Une catégorie participe désormais à un TA : elle devient un TE **CATEGORIE** (un attribut ne
  peut pas participer à une association), relié à PRODUIT par **Appartient** ((1,1) côté
  PRODUIT). Côté CATEGORIE, la cardinalité est (0,n) : une catégorie de l'historique doit être
  conservée même si le catalogue n'en contient plus aucun produit.
- ANNEE est un TE réduit à son identifiant ; il n'est pas traduit en relation.

:::: schema-relationnel
`CLIENT` ([NumCl]{.pk}, Nom, Prenom, Adresse, Ville, CP)

`CATEGORIE` ([Categorie]{.pk})

`PRODUIT` ([Reference]{.pk}, Designation, Prix, Couleur, Taille, [*Categorie#*]{.fk})

`COMMANDE` ([NumCde]{.pk}, DateCde, Traitee, [*NumCl#*]{.fk})

`COMPORTE` ([*NumCde#*]{.pkfk}, [*Reference#*]{.pkfk}, Quantite)

`HISTORIQUE` ([*NumCl#*]{.pkfk}, [*Categorie#*]{.pkfk}, [Annee]{.pk}, Montant)
::::

**Vérification.** Avant la purge, on calcule les montants des commandes purgées par client,
catégorie et année (en SQL). Une commande d'une année déjà historisée peut n'être purgée que
plus tard (passée fin décembre, traitée après la purge de janvier) : le tuple (client,
catégorie, année) existe alors déjà dans HISTORIQUE, et un simple INSERT violerait sa clef
primaire. MERGE ajoute le montant au tuple existant, ou crée le tuple :

```sql
MERGE INTO Historique h
USING (SELECT co.NumCl, p.Categorie,
              EXTRACT(YEAR FROM co.DateCde) AS Annee,
              SUM(c.Quantite * p.Prix) AS Montant
       FROM Commande co
       JOIN Comporte c ON c.NumCde = co.NumCde
       JOIN Produit p ON p.Reference = c.Reference
       WHERE co.Traitee = 'O' AND co.DateCde < DATE '2026-01-01'
       GROUP BY co.NumCl, p.Categorie,
                EXTRACT(YEAR FROM co.DateCde)) s
ON (h.NumCl = s.NumCl AND h.Categorie = s.Categorie
    AND h.Annee = s.Annee)
WHEN MATCHED THEN
  UPDATE SET Montant = h.Montant + s.Montant
WHEN NOT MATCHED THEN
  INSERT (NumCl, Categorie, Annee, Montant)
  VALUES (s.NumCl, s.Categorie, s.Annee, s.Montant);
```

Clients ayant déjà acheté de l'électroménager (algèbre) :

```
R6.1 := SELECTION (HISTORIQUE / Categorie = 'ELECTROMENAGER')
R6.2 := JOINTURE_NATURELLE (R6.1, CLIENT)
R6.3 := PROJECTION (R6.2 / NumCl, Nom, Prenom, Adresse, CP, Ville)
```

Acheteurs réguliers de textile, par exemple au moins trois années sur les six dernières : il faut
dénombrer les années (SQL) :

```sql
SELECT h.NumCl
FROM Historique h
WHERE h.Categorie = 'TEXTILE' AND h.Annee >= 2020
GROUP BY h.NumCl
HAVING COUNT(*) >= 3;
```

L'objectif est atteint : l'historique survit à la purge des commandes.

# Exercice n° 2 : agence immobilière

Q7
: Définissez précisément les objectifs de l'application.

- Gérer les **personnes** (propriétaires et locataires, une même personne pouvant être les deux)
  et les **logements** confiés à l'agence.
- **Proposer** à un client les logements **vacants** répondant à ses critères (catégorie, type,
  ville, surface, loyer).
- Calculer les **charges** d'un logement (Loyer $\times$ COEF, COEF dépendant de la ville et de la
  surface).
- À chaque **échéance**, éditer une demande de règlement pour chaque logement loué, adressée à
  son ou ses locataires.
- **Encaisser** les loyers (enregistrer les règlements) et **relancer** les locataires des
  logements dont l'échéance n'est pas réglée.

Q8
: Établissez le dictionnaire de données.

| Attribut | Signification | Domaine | Contraintes |
|:------------------|:-----------------------------------|:-----------------------------|:------------------------|
| IdP | Identifiant d'une personne | D\_IDP : NUMBER(8) | identifiant |
| Nom | Nom d'une personne | D\_NOM : VARCHAR2(30) | obligatoire |
| Prenom | Prénom d'une personne | D\_NOM : VARCHAR2(30) | |
| Tel | Téléphone d'une personne | D\_TEL : VARCHAR2(15) | |
| NumL | Numéro d'un logement | D\_NUML : NUMBER(6) | identifiant |
| Categorie | Catégorie d'un logement | D\_CATLOG : VARCHAR2(20) | APPARTEMENT, MAISON DE VILLE, VILLA… |
| Type | Type d'un logement | D\_TYPE : VARCHAR2(10) | STUDIO, F2, F3… |
| Adresse | Adresse d'un logement | D\_ADRESSE : VARCHAR2(60) | obligatoire |
| Ville | Ville d'un logement | D\_VILLE : VARCHAR2(30) | obligatoire |
| Surface | Surface d'un logement (m²) | D\_SURFACE : NUMBER(6,2) | > 0 |
| Loyer | Loyer mensuel d'un logement (€) | D\_MONTANT : NUMBER(8,2) | > 0 |
| Coef | Coefficient de charges d'une ville et d'une surface | D\_COEF : NUMBER(4,3) | > 0 |
| DateEch | Date d'une échéance de loyer | D\_DATE : DATE | |
| DateReglement | Date du règlement d'une échéance | D\_DATE : DATE | facultatif (nulle tant que l'échéance n'est pas réglée) |
| Montant | Montant réglé pour une échéance (€) | D\_MONTANT : NUMBER(8,2) | facultatif (nul tant que l'échéance n'est pas réglée), > 0 |

Les charges (Loyer $\times$ Coef) se calculent : elles ne sont pas stockées. La vacance d'un
logement se déduit de l'absence de locataire : elle n'est pas stockée non plus.

Q9
: Proposez le schéma conceptuel correspondant.

![Schéma conceptuel «\ agence immobilière\ »](figures/correction-immobilier.pdf){#fig:immobilier width=100%}

- IdP $\to$ Nom, Prenom, Tel : TE **PERSONNE**, unique pour les propriétaires et les locataires
  (une personne peut être les deux, avec un seul identifiant).
- NumL $\to$ Categorie, Type, Adresse, Loyer, Ville, Surface : TE **LOGEMENT**.
- NumL $\to$ IdP du propriétaire : TA **Possède**, (1,1) côté LOGEMENT, (0,n) côté PERSONNE.
- La location relie un logement à ses locataires : TA **Loue**, (0,n) des deux côtés. Un
  logement sans locataire est vacant ; une colocation reste possible, comme dans le schéma
  LOCATION (CODELOC, NUM) des TD2 et TD3.
- Ville, Surface $\to$ Coef (énoncé) : TE **BAREME**, d'identifiant composé (Ville, Surface), de
  propriété Coef. Un logement relève d'un et un seul barème ((1,1)) ; la DF NumL $\to$ Ville,
  Surface passe par ce TA **Relève de**. Côté BAREME, (0,n) : un barème peut être défini avant
  qu'un logement l'utilise.
- NumL, DateEch $\to$ DateReglement, Montant : TA **Est réglé** entre LOGEMENT et un TE
  **ECHEANCE** réduit à sa date. Une occurrence est créée pour chaque logement loué à
  l'édition de la demande de règlement, DateReglement et Montant restant nuls jusqu'à
  l'encaissement. Cardinalités : (0,n) côté LOGEMENT (un logement vacant n'a pas
  d'échéance), (1,n) côté ECHEANCE (comme pour les autres TE réduits à leur identifiant, une
  échéance n'existe que si au moins un logement la concerne).

::: remarques
On peut aussi représenter la DF Ville, Surface $\to$ Coef par un TA *Calcul charge* entre deux TE
VILLE et SURFACE, le logement étant relié à chacun d'eux. Les deux schémas donnent la même
relation BAREME (Ville, Surface, Coef). Un barème par surface exacte est peu réaliste : en
pratique on raisonne par tranches de surface, ce qui ne change pas le schéma.
:::

Q10
: Dérivez du schéma conceptuel le schéma relationnel.

:::: schema-relationnel
`PERSONNE` ([IdP]{.pk}, Nom, Prenom, Tel)

`BAREME` ([Ville]{.pk}, [Surface]{.pk}, Coef)

`LOGEMENT` ([NumL]{.pk}, Categorie, Type, Adresse, Loyer, [*Ville#*]{.fk}, [*Surface#*]{.fk}, [*IdProprio#*]{.fk})

`LOCATION` ([*IdLocataire#*]{.pkfk}, [*NumL#*]{.pkfk})

`REGLEMENT` ([*NumL#*]{.pkfk}, [DateEch]{.pk}, DateReglement, Montant)
::::

- (Ville, Surface) de LOGEMENT fait référence à BAREME ; IdProprio à PERSONNE.IdP (clef
  étrangère renommée pour dire le rôle de la personne).
- LOCATION.IdLocataire fait référence à PERSONNE.IdP, LOCATION.NumL à LOGEMENT ;
  REGLEMENT.NumL à LOGEMENT.
- Le TE ECHEANCE, réduit à sa date, ne donne pas de relation.

Q11
: Vérifiez, qu'avec votre schéma, les objectifs de l'application peuvent être atteints.

**Logements vacants répondant aux critères** d'un client (par exemple un F2 à Aix, loyer d'au
plus 800 €) :

```
R11.1 := PROJECTION (LOGEMENT / NumL)
R11.2 := PROJECTION (LOCATION / NumL)
R11.3 := DIFFERENCE (R11.1, R11.2)
R11.4 := JOINTURE_NATURELLE (R11.3, LOGEMENT)
R11.5 := SELECTION (R11.4 / Type = 'F2' ET Ville = 'AIX' ET Loyer <= 800)
```

**Charges** : JOINTURE\_NATURELLE (LOGEMENT, BAREME) associe à chaque logement son coefficient
(attributs communs Ville et Surface) ; les charges valent Loyer $\times$ Coef (calcul SQL).

**Demandes de règlement** : locataires de chaque logement loué, avec le loyer.

```
R11.6 := RENOMMAGE (PERSONNE / IdP -> IdLocataire)
R11.7 := JOINTURE_NATURELLE (LOCATION, R11.6)
R11.8 := JOINTURE_NATURELLE (R11.7, LOGEMENT)
R11.9 := PROJECTION (R11.8 / NumL, IdLocataire, Nom, Adresse, Ville, Loyer)
```

**Demandes et encaissement** : à chaque échéance, un tuple est ajouté à REGLEMENT pour chaque
logement loué, avec DateReglement et Montant nuls ; l'encaissement les renseigne.

**Relances** pour l'échéance du 1^er^ décembre 2026 : logements loués sans règlement pour cette
échéance, avec leurs locataires (suite : R11.2 et R11.9 sont définies ci-dessus). Une
comparaison avec une valeur nulle n'étant jamais vraie, R11.10 ne garde que les échéances
réglées (Montant renseigné) :

```
R11.10 := SELECTION (REGLEMENT / DateEch = '2026-12-01' ET Montant > 0)
R11.11 := PROJECTION (R11.10 / NumL)
R11.12 := DIFFERENCE (R11.2, R11.11)
R11.13 := JOINTURE_NATURELLE (R11.12, R11.9)
```

Tous les objectifs sont atteints.

# Exercice n° 3 : association sportive de course de fond

Q12
: Définissez précisément les objectifs de l'application.

- Conserver les **adhérents** (fiche complète), y compris ceux qui ne renouvellent plus leur
  adhésion (appel aux bénévoles).
- Conserver l'**historique des inscriptions** : date et montant acquitté de chaque adhésion ou
  renouvellement ; le tarif dépend de la catégorie de l'adhérent.
- **Renouvellements** : écrire aux adhérents de l'année précédente, puis relancer les
  retardataires (inscrits l'année précédente, pas encore cette année).
- Conserver les **courses** (distance, départ, arrivée) et leurs **éditions** annuelles avec le
  nombre total d'inscrits.
- Enregistrer les **participations** des adhérents (temps et classement) et éditer les
  **palmarès** de l'association et individuels, historiques ou annuels.

Q13
: Établissez le dictionnaire de données.

| Attribut | Signification | Domaine | Contraintes |
|:------------------|:-----------------------------------|:-----------------------------|:------------------------|
| NumA | Numéro d'un adhérent | D\_NUMA : NUMBER(6) | identifiant |
| NomA | Nom d'un adhérent | D\_NOM : VARCHAR2(30) | obligatoire |
| PrenomA | Prénom d'un adhérent | D\_NOM : VARCHAR2(30) | obligatoire |
| DateNaiss | Date de naissance d'un adhérent | D\_DATE : DATE | |
| Batiment | Bâtiment de l'adresse d'un adhérent | D\_ADRESSE : VARCHAR2(60) | facultatif |
| Rue | Numéro et rue d'un adhérent | D\_ADRESSE : VARCHAR2(60) | |
| Ville | Ville d'un adhérent | D\_VILLE : VARCHAR2(30) | |
| CP | Code postal d'un adhérent | D\_CP : CHAR(5) | 5 chiffres |
| Telephone | Téléphone d'un adhérent | D\_TEL : VARCHAR2(15) | |
| Categorie | Catégorie d'un adhérent | D\_CATEGORIE : VARCHAR2(15) | CADET, JUNIOR, SENIOR… |
| Tarif | Tarif de cotisation d'une catégorie (€) | D\_MONTANT : NUMBER(6,2) | > 0 |
| Annee | Année d'une adhésion ou d'une édition | D\_ANNEE : NUMBER(4) | AAAA |
| DateInsc | Date d'adhésion ou de renouvellement | D\_DATE : DATE | |
| Montant | Cotisation acquittée pour une année (€) | D\_MONTANT : NUMBER(6,2) | $\geq$ 0 |
| NomC | Nom d'une course | D\_NOMC : VARCHAR2(40) | identifiant |
| Distance | Distance d'une course (km) | D\_DISTANCE : NUMBER(5,1) | > 0 |
| Depart | Lieu de départ d'une course | D\_LIEU : VARCHAR2(40) | |
| Arrivee | Lieu d'arrivée d'une course | D\_LIEU : VARCHAR2(40) | |
| NbInscrits | Nombre total d'inscrits à une édition | D\_NOMBRE : NUMBER(6) | facultatif (connu après communication des organisateurs), > 0 |
| Temps | Temps d'un adhérent à une édition | D\_TEMPS : INTERVAL DAY TO SECOND | obligatoire, > 0 |
| Classement | Place d'un adhérent à une édition | D\_NOMBRE : NUMBER(6) | obligatoire, $\leq$ NbInscrits |

Le montant acquitté est conservé à côté du tarif : le tarif peut changer d'une année à l'autre,
et l'historique doit garder ce qui a été payé. Les palmarès se calculent (meilleur adhérent de
chaque édition) : ils ne sont pas stockés. Temps et Classement sont obligatoires : une
participation n'est saisie qu'avec son résultat (sans classement, elle ne serait battue par
aucune autre et sortirait première du palmarès de Q16).

Q14
: Proposez le schéma conceptuel de l'application.

![Schéma conceptuel «\ course de fond\ »](figures/correction-course.pdf){#fig:course width=100%}

- NumA $\to$ NomA, PrenomA, DateNaiss, Batiment, Rue, Ville, CP, Telephone, Categorie : TE
  **ADHERENT**.
- Categorie $\to$ Tarif : la catégorie a une propriété propre, c'est un TE **CATEGORIE** ;
  **Appartient** est (1,1) côté ADHERENT, (0,n) côté CATEGORIE.
- NumA, Annee $\to$ DateInsc, Montant : une fiche porte **plusieurs** renouvellements, un par
  année. C'est le TA **Adhère** entre ADHERENT et un TE **ANNEE**, (1,n) côté ADHERENT (au moins
  la première adhésion), (0,n) côté ANNEE.
- NomC $\to$ Distance, Depart, Arrivee : TE **COURSE**.
- NomC, Annee $\to$ NbInscrits : une **édition** est un couple (course, année) : TA
  **Se déroule** entre COURSE et ANNEE. Côté COURSE, (1,n) : une course de la liste a au moins
  une édition.
- NumA, NomC, Annee $\to$ Temps, Classement : TA ternaire **Participe** entre ADHERENT, COURSE et
  ANNEE, (0,n) de chaque côté.

::: remarques
La catégorie dépend souvent de l'âge et change donc au fil des années. Pour la conserver dans
l'historique, on la place sur le TA Adhère (catégorie de l'adhérent pour une année) au lieu du
TA Appartient.
:::

Q15
: Traduisez le schéma Entité/association en schéma relationnel.

:::: schema-relationnel
`CATEGORIE` ([Categorie]{.pk}, Tarif)

`ADHERENT` ([NumA]{.pk}, NomA, PrenomA, DateNaiss, Batiment, Rue, Ville, CP, Telephone, [*Categorie#*]{.fk})

`INSCRIPTION` ([*NumA#*]{.pkfk}, [Annee]{.pk}, DateInsc, Montant)

`COURSE` ([NomC]{.pk}, Distance, Depart, Arrivee)

`EDITION` ([*NomC#*]{.pkfk}, [Annee]{.pk}, NbInscrits)

`PARTICIPATION` ([*NumA#*]{.pkfk}, [*NomC#*]{.pkfk}, [*Annee#*]{.pkfk}, Temps, Classement)
::::

- Appartient ((1,1)) donne la clef étrangère Categorie d'ADHERENT, non nulle.
- Adhère, Se déroule et Participe donnent INSCRIPTION, EDITION et PARTICIPATION.
- Dans PARTICIPATION, NumA fait référence à ADHERENT, et le couple (NomC, Annee) à EDITION : on
  ne peut participer qu'à une édition connue. Cette contrainte d'inclusion entre Participe et
  Se déroule s'ajoute à la traduction (comme au TD4, Q6).
- ANNEE, réduit à son identifiant, ne donne pas de relation.

Q16
: Vérifiez, qu'avec votre schéma relationnel, les objectifs de l'application peuvent être atteints.
En d'autres termes, pouvez-vous écrire les requêtes permettant de retrouver tout ce qui est
nécessaire au fonctionnement de l'application ?

**Courrier de renouvellement** (année 2027) : adhérents inscrits en 2026.

```
R16.1 := SELECTION (INSCRIPTION / Annee = 2026)
R16.2 := JOINTURE_NATURELLE (R16.1, ADHERENT)
R16.3 := PROJECTION (R16.2 / NumA, NomA, PrenomA, Batiment, Rue, CP, Ville)
```

**Retardataires** : inscrits en 2026, pas encore en 2027 (suite : R16.1 et R16.3 sont définies
ci-dessus).

```
R16.4 := PROJECTION (R16.1 / NumA)
R16.5 := SELECTION (INSCRIPTION / Annee = 2027)
R16.6 := PROJECTION (R16.5 / NumA)
R16.7 := DIFFERENCE (R16.4, R16.6)
R16.8 := JOINTURE_NATURELLE (R16.7, R16.3)
```

**Palmarès individuel** de Pierre Dumont (historique) :

```
R16.9 := SELECTION (ADHERENT / NomA = 'DUMONT' ET PrenomA = 'PIERRE')
R16.10 := JOINTURE_NATURELLE (R16.9, PARTICIPATION)
R16.11 := PROJECTION (R16.10 / NomC, Annee, Temps, Classement)
```

**Palmarès de l'association** : pour chaque édition, l'adhérent le mieux classé. On retire de
PARTICIPATION les participations battues par un autre adhérent de la même édition (R16.15 :
un classement de la même édition, Meilleur, est inférieur) :

```
R16.12 := PROJECTION (PARTICIPATION / NomC, Annee, Classement)
R16.13 := RENOMMAGE (R16.12 / Classement -> Meilleur)
R16.14 := JOINTURE_NATURELLE (PARTICIPATION, R16.13)
R16.15 := SELECTION (R16.14 / Meilleur < Classement)
R16.16 := PROJECTION (R16.15 / NumA, NomC, Annee, Temps, Classement)
R16.17 := DIFFERENCE (PARTICIPATION, R16.16)
R16.18 := PROJECTION (ADHERENT / NumA, NomA)
R16.19 := JOINTURE_NATURELLE (R16.17, R16.18)
R16.20 := JOINTURE_NATURELLE (R16.19, EDITION)
```

R16.20 contient les colonnes du palmarès de l'énoncé (Nom Premier = NomA, Place = Classement,
NbCoureurs = NbInscrits), plus le numéro de l'adhérent. Les palmarès **annuels** s'obtiennent en ajoutant une sélection sur Annee.

Tous les objectifs sont atteints.

# Exercice n° 4 : palais des congrès

Q17
: Définissez précisément les objectifs de l'application.

- Gérer les **clients**, les **salles** (capacité et taux t1, t2, t3) et les **manifestations**
  (demandes de location).
- **Attribuer une salle** à une demande : salle libre sur le créneau demandé, heure de remise en
  ordre comprise, et de capacité adaptée (N < capacité $\leq$ 1,5 N, N étant le nombre de
  participants attendus).
- Calculer le **montant estimé** d'une location et les **arrhes** (20 % de ce montant).
- Suivre l'**état** des réservations : provisoire tant que les arrhes ne sont pas versées,
  définitive ensuite ; repérer les réservations provisoires dont le délai de huit jours est
  dépassé, pour réattribuer la salle si elle est réclamée.
- **Facturer** après la manifestation, sur le nombre de participants effectifs.
- Renseigner à tout moment les clients et organismes (disponibilités, propositions de location).

Q18
: Établissez le dictionnaire de données.

| Attribut | Signification | Domaine | Contraintes |
|:------------------|:-----------------------------------|:-----------------------------|:------------------------|
| CodeC | Code d'un client | D\_CODEC : NUMBER(6) | identifiant |
| NomC | Nom d'un client | D\_NOM : VARCHAR2(40) | obligatoire |
| Adresse | Adresse d'un client | D\_ADRESSE : VARCHAR2(80) | |
| Tel | Téléphone d'un client | D\_TEL : VARCHAR2(15) | |
| IdM | Identifiant d'une manifestation (fiche de demande) | D\_IDM : NUMBER(8) | identifiant |
| NomM | Nom d'une manifestation | D\_LIBELLE : VARCHAR2(60) | obligatoire |
| DateDemande | Date de la demande de location | D\_DATE : DATE | obligatoire |
| DateM | Date de la manifestation | D\_DATE : DATE | $\geq$ DateDemande |
| HeureDeb | Heure de début (heure ronde) | D\_HEURE : NUMBER(2) | de 9 à 22 |
| HeureFin | Heure de fin | D\_HEURE : NUMBER(2) | de 11 à 24 ; durée de 2 à 15 h |
| NbPartPrevus | Nombre de participants attendus | D\_NOMBRE : NUMBER(5) | > 0 |
| NbPartEffectifs | Nombre de participants effectifs | D\_NOMBRE : NUMBER(5) | connu après la manifestation |
| DateArrhes | Date de versement des arrhes | D\_DATE : DATE | nulle si provisoire |
| MontantArrhes | Montant des arrhes versées (€) | D\_MONTANT : NUMBER(8,2) | 20 % du montant estimé |
| NomS | Nom d'une salle | D\_NOMS : VARCHAR2(30) | identifiant |
| Capacite | Nombre de places d'une salle | D\_NOMBRE : NUMBER(5) | > 0 |
| TauxLocation | Taux horaire de location d'une salle (t1) | D\_TAUX : NUMBER(7,2) | > 0 |
| TauxVAS | Taux vestiaire-accueil-sécurité (t2) | D\_TAUX : NUMBER(7,2) | > 0 |
| TauxNettoyage | Taux de nettoyage par participant (t3) | D\_TAUX : NUMBER(7,2) | > 0 |

**Données calculées, non stockées** : montant estimé et montant facturé (formule de l'énoncé,
avec NbPartPrevus ou NbPartEffectifs), arrhes demandées (20 % du montant estimé), état de la
réservation (définitive si DateArrhes est renseignée), date limite de versement (DateDemande + 8
jours), capacité totale du palais et nombre de salles (somme et dénombrement sur SALLE).

Les participants attendus et effectifs sont **deux** attributs distincts : le premier sert à
l'attribution de la salle et au devis, le second à la facture.

Q19
: Proposez le schéma conceptuel correspondant.

![Schéma conceptuel «\ palais des congrès\ »](figures/correction-congres.pdf){#fig:congres width=100%}

- CodeC $\to$ NomC, Adresse, Tel : TE **CLIENT**.
- NomS $\to$ Capacite, TauxLocation, TauxVAS, TauxNettoyage : TE **SALLE** (les taux sont propres
  à chaque salle).
- IdM $\to$ NomM, DateDemande, DateM, HeureDeb, HeureFin, NbPartPrevus, NbPartEffectifs,
  DateArrhes, MontantArrhes, CodeC, NomS : TE **MANIFESTATION** (une fiche de demande), relié à
  CLIENT par **Demande** et à SALLE par **Occupe**, tous deux (1,1) côté MANIFESTATION.

Contraintes de gestion que le schéma n'exprime pas, à vérifier par l'application :

- HeureDeb est une heure ronde ; la location dure de 2 à 15 heures, entre 9 h et minuit ;
- deux manifestations d'une même salle et d'un même jour sont séparées d'au moins une heure
  (remise en ordre) ;
- la remise en ordre (1 h) a lieu entre 8 h et 20 h : une manifestation finissant après 19 h
  rend la salle indisponible jusqu'au lendemain ;
- la capacité de la salle attribuée vérifie N < Capacite $\leq$ 1,5 N (N = NbPartPrevus) ;
- une réservation sans arrhes après DateDemande + 8 jours peut être réattribuée.

Q20
: Dérivez du schéma conceptuel le schéma relationnel.

:::: schema-relationnel
`CLIENT` ([CodeC]{.pk}, NomC, Adresse, Tel)

`SALLE` ([NomS]{.pk}, Capacite, TauxLocation, TauxVAS, TauxNettoyage)

`MANIFESTATION` ([IdM]{.pk}, NomM, DateDemande, DateM, HeureDeb, HeureFin,\
\hspace*{2em}NbPartPrevus, NbPartEffectifs, DateArrhes, MontantArrhes, [*CodeC#*]{.fk}, [*NomS#*]{.fk})
::::

CodeC fait référence à CLIENT, NomS à SALLE. Le montant d'une location (exemple de l'énoncé : de
13 h à minuit, 6 heures avant 19 h et 5 heures après, 400 participants) se calcule à partir de
MANIFESTATION et SALLE :
TauxLocation $\times$ (6 + 1,5 $\times$ 5) + TauxVAS $\times$ Capacite +
TauxNettoyage $\times$ 400.

Q21
: Modifiez le schéma conceptuel en tenant compte des hypothèses suivantes :

    - Une manifestation peut se dérouler sur plusieurs jours et dans plusieurs salles, mais toujours au
      même horaire (quels que soient le jour et la salle).
    - Une manifestation peut se dérouler sur plusieurs jours et dans plusieurs salles, avec un horaire
      variable selon les jours (quelle que soit la salle).
    - Une manifestation peut se dérouler sur plusieurs jours et dans plusieurs salles, avec un horaire
      variable selon les jours et selon les salles.
    - Une manifestation peut se dérouler sur plusieurs jours et dans plusieurs salles, avec un horaire
      variable selon les jours et selon les salles. De plus, on peut louer plusieurs fois la même salle dans
      la même journée pour différents créneaux horaires.

Dans les quatre cas, CLIENT, SALLE et le TA Demande sont inchangés. Seuls changent le placement
des dates et des horaires, selon les identifiants dont ils dépendent.

**a) Même horaire quels que soient le jour et la salle.** IdM $\to$ HeureDeb, HeureFin : l'horaire
reste une propriété de MANIFESTATION. Les jours forment une période (DateDebut, DateFin), et la
manifestation occupe **plusieurs** salles : Occupe devient (1,n) côté MANIFESTATION.

![Hypothèse a](figures/correction-congres-a.pdf){#fig:congres-a width=100%}

:::: schema-relationnel
`MANIFESTATION` ([IdM]{.pk}, NomM, DateDemande, DateDebut, DateFin, HeureDeb, HeureFin,\
\hspace*{2em}NbPartPrevus, NbPartEffectifs, DateArrhes, MontantArrhes, [*CodeC#*]{.fk})

`OCCUPE` ([*IdM#*]{.pkfk}, [*NomS#*]{.pkfk})
::::

On suppose que les jours sont consécutifs et que chaque salle est occupée tous les jours ;
sinon, on est ramené au cas c (sans horaire variable).

**b) Horaire variable selon les jours.** IdM, DateM $\to$ HeureDeb, HeureFin : l'horaire est une
propriété du TA **Se déroule** entre MANIFESTATION et un TE **JOUR**. Les salles restent reliées
par Occupe.

![Hypothèse b](figures/correction-congres-b.pdf){#fig:congres-b width=100%}

:::: schema-relationnel
`MANIFESTATION` ([IdM]{.pk}, NomM, DateDemande, NbPartPrevus, NbPartEffectifs,\
\hspace*{2em}DateArrhes, MontantArrhes, [*CodeC#*]{.fk})

`OCCUPE` ([*IdM#*]{.pkfk}, [*NomS#*]{.pkfk})

`DEROULEMENT` ([*IdM#*]{.pkfk}, [DateM]{.pk}, HeureDeb, HeureFin)
::::

On suppose que chaque salle est occupée tous les jours de la manifestation ; sinon, on est
ramené au cas c.

**c) Horaire variable selon les jours et les salles.** IdM, NomS, DateM $\to$ HeureDeb, HeureFin :
l'horaire est une propriété du TA ternaire **Occupe** entre MANIFESTATION, SALLE et JOUR.

![Hypothèse c](figures/correction-congres-c.pdf){#fig:congres-c width=100%}

:::: schema-relationnel
`MANIFESTATION` ([IdM]{.pk}, NomM, DateDemande, NbPartPrevus, NbPartEffectifs,\
\hspace*{2em}DateArrhes, MontantArrhes, [*CodeC#*]{.fk})

`OCCUPE` ([*IdM#*]{.pkfk}, [*NomS#*]{.pkfk}, [DateM]{.pk}, HeureDeb, HeureFin)
::::

**d) Plusieurs créneaux pour une même salle le même jour.** Le triplet (manifestation, salle,
jour) n'identifie plus une occupation : l'heure de début entre dans l'identification. Le TE JOUR
devient un TE **CRENEAU** d'identifiant (DateM, HeureDeb), et HeureFin reste la propriété du TA
Occupe.

![Hypothèse d](figures/correction-congres-d.pdf){#fig:congres-d width=100%}

:::: schema-relationnel
`MANIFESTATION` ([IdM]{.pk}, NomM, DateDemande, NbPartPrevus, NbPartEffectifs,\
\hspace*{2em}DateArrhes, MontantArrhes, [*CodeC#*]{.fk})

`OCCUPE` ([*IdM#*]{.pkfk}, [*NomS#*]{.pkfk}, [DateM]{.pk}, [HeureDeb]{.pk}, HeureFin)
::::

::: remarques
- Le nombre de jours d'une manifestation se calcule (DateFin $-$ DateDebut + 1 en a, nombre de
  tuples de DEROULEMENT ou de dates distinctes d'OCCUPE ensuite) : il ne doit pas être
  stocké.
- Avec plusieurs salles, la règle d'attribution N < capacité $\leq$ 1,5 N s'applique salle par
  salle : il faudrait alors répartir les participants attendus, en plaçant un nombre de
  participants sur le TA Occupe.
:::

# Exercice n° 5 : location d'outils

Q22
: Établir le schéma entité association de cette application.

![Schéma conceptuel «\ location d'outils\ »](figures/correction-outils.pdf){#fig:outils width=100%}

- NumCl $\to$ Nom, Adresse, Tel : TE **CLIENT**, conservé le plus longtemps possible : (0,n)
  dans **Effectue**.
- NumEmp $\to$ DateEmprunt, DateRetour, NumCl : TE **EMPRUNT** (la fiche d'emprunt), relié à son
  client par Effectue ((1,1) côté EMPRUNT).
- La liste des outils d'une fiche : TA **Concerne**, (1,n) côté EMPRUNT (au moins un outil par
  emprunt), (0,n) côté OUTIL (un outil neuf n'a encore jamais été emprunté).
- NumOutil $\to$ DateAchat, DureeService : TE **OUTIL**. La durée de service maximale varie
  «\ selon les outils\ » : c'est une propriété de l'outil.
- Pour évaluer la qualité des marques, chaque outil est relié à sa **MARQUE** par **De marque**
  ((1,1) côté OUTIL).
- Les entretiens possibles sont connus et ont des libellés tous différents : TE **ENTRETIEN**,
  identifié par son libellé.
- Les entretiens prévus pour chaque outil : TA binaire **Doit subir**, (0,n) côté OUTIL,
  (1,n) côté ENTRETIEN : un entretien n'est défini que si un outil doit le subir.
- Un entretien subi par un outil a une date et une durée ; le même entretien se répète sur le
  même outil à des dates différentes : TA ternaire **Subit** entre OUTIL, ENTRETIEN et DATE
  (date de début), de propriété Duree. Côté ENTRETIEN, (0,n) : un entretien prévu peut n'avoir
  encore jamais été effectué.

Les **intervalles** entre deux entretiens identiques d'un même outil se calculent à partir des
dates successives de Subit pour un même couple (outil, entretien) : ils ne sont pas stockés.

**Archivage.** Un outil retiré est déplacé vers des relations d'archive de même schéma, avec
ses tuples de CONCERNE et de SUBIT ; un emprunt n'est archivé que lorsque tous ses outils le
sont. La cardinalité (1,n) côté EMPRUNT dans Concerne reste donc vérifiée dans la base
courante.

Contraintes que le schéma n'exprime pas : un outil ne peut pas figurer dans deux emprunts dont
les périodes se chevauchent ; DateRetour $\geq$ DateEmprunt ; un outil n'est pas emprunté pendant
un entretien ; un outil ne subit que des entretiens qu'il doit subir (inclusion de Subit dans
Doit subir).

Traduction relationnelle :

:::: schema-relationnel
`CLIENT` ([NumCl]{.pk}, Nom, Adresse, Tel)

`EMPRUNT` ([NumEmp]{.pk}, DateEmprunt, DateRetour, [*NumCl#*]{.fk})

`MARQUE` ([NomMarque]{.pk})

`OUTIL` ([NumOutil]{.pk}, DateAchat, DureeService, [*NomMarque#*]{.fk})

`CONCERNE` ([*NumEmp#*]{.pkfk}, [*NumOutil#*]{.pkfk})

`ENTRETIEN` ([Libelle]{.pk})

`DOIT_SUBIR` ([*NumOutil#*]{.pkfk}, [*Libelle#*]{.pkfk})

`SUBIT` ([*NumOutil#*]{.pkfk}, [*Libelle#*]{.pkfk}, [DateDebut]{.pk}, Duree)
::::

Doit subir (n-m) donne la relation DOIT\_SUBIR. Dans SUBIT, le couple (NumOutil, Libelle) peut
faire référence à DOIT\_SUBIR plutôt qu'à OUTIL et à ENTRETIEN séparément : l'inclusion de
Subit dans Doit subir est alors garantie (comme au TD4, Q6).

::: remarques
Si la durée de service dépend du modèle d'outil plutôt que de chaque outil, on introduit un TE
MODELE (désignation, durée de service), relié à MARQUE et à OUTIL.
:::
