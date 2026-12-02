---
title: "TD4 : Modèle Entité/Association et traduction relationnelle -- Corrigé"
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

**Lecture des cardinalités.** Le couple (min, max) porté par la patte qui relie un type entité
(TE) E à un type association (TA) A indique que chaque occurrence de E participe **au moins**
min fois et **au plus** max fois à A. Un minimum à 0 rend la participation facultative, un
maximum à 1 la rend unique.

**Règle d'identification des TA.** Une occurrence de TA est identifiée par les occurrences des TE
qu'elle relie : deux occurrences distinctes d'un même TA ne relient jamais exactement les mêmes
occurrences d'entités. Les attributs d'un TA sont mono-valués et dépendent de **toute** cette
identification.

**Des dépendances fonctionnelles au schéma E/A.**

- Un ensemble d'attributs X qui détermine d'autres attributs propres devient l'identifiant d'un
  TE, et ces attributs ses propriétés.
- Une DF entre identifiants de TE, X $\to$ Y, devient un TA binaire de cardinalité (1,1) (ou
  (0,1)) du côté de X.
- Un attribut qui dépend de plusieurs identifiants à la fois devient la propriété d'un TA
  n-aire reliant les TE correspondants.

**Traduction relationnelle.**

1. Chaque TE devient une relation ; son identifiant devient la clef primaire.
2. Un TA binaire de cardinalité maximale 1 d'un côté (ici (1,1) ou (0,1)) disparaît : l'identifiant
   du TE de l'autre côté devient une clef étrangère dans la relation issue du TE côté « 1 »
   (pouvant être nulle si la cardinalité est (0,1)). Les attributs du TA suivent.
3. Tout autre TA (cardinalités maximales n de tous les côtés) devient une relation dont la clef
   primaire est formée des identifiants des TE reliés, chacun étant aussi clef étrangère ; elle
   porte les attributs du TA.

Les cardinalités minimales non nulles des pattes de maximum n (par exemple (1,n) ou (2,n)),
ainsi que les maximums finis autres que 1 (par exemple (1,2)), ne se traduisent pas par des
clefs étrangères : elles demandent des contraintes supplémentaires.

Dans les schémas relationnels, les clefs primaires sont soulignées et les clefs étrangères sont
en italique, suffixées par #. Les attributs notés N°… dans les sujets (N°Client, N°Joueur…)
y sont notés Num… (NumClient, NumJoueur…) : le caractère ° n'est pas admis dans un nom
d'attribut, ni en algèbre ni en SQL.

# Exercice n° 1 : automobiles

> r(Num\_immat, Puissance, Marque, Pays, Agence, Chiffre\_Aff)

Q1
: Quelles DF pouvez-vous déduire de ces hypothèses ?

| DF | Hypothèse |
|:-----------------------------------------|:-------------------------------------------------|
| f1 : Num\_immat $\to$ Puissance | un véhicule a une seule puissance |
| f2 : Num\_immat $\to$ Marque | un véhicule a une seule marque |
| f3 : Marque $\to$ Pays | une marque est spécifique d'un pays |
| f4 : Agence, Marque $\to$ Chiffre\_Aff | le chiffre d'affaires est relatif à une agence pour une marque |

Ne sont **pas** des DF :

- Agence $\not\to$ Marque : une agence peut représenter plusieurs marques ;
- Marque $\not\to$ Agence : une agence n'a jamais l'exclusivité d'une marque, une marque est donc
  représentée par plusieurs agences ;
- Agence $\not\to$ Chiffre\_Aff et Marque $\not\to$ Chiffre\_Aff : le chiffre d'affaires dépend
  des deux à la fois (f4 est élémentaire).

On en déduit par transitivité Num\_immat $\to$ Pays (f2, f3).

Q2
: Proposez le schéma conceptuel correspondant.

![Schéma conceptuel « automobiles »](figures/correction-automobiles.pdf){#fig:autos width=100%}

Justification, à partir des DF de Q1 :

- f1 et f2 ont pour source Num\_immat : TE **VEHICULE**, d'identifiant Num\_immat, de propriété
  Puissance.
- Marque a sa propre propriété Pays (f3) : ce n'est pas un simple attribut de VEHICULE mais un TE
  **MARQUE**, d'identifiant Marque. La DF f2 entre deux identifiants devient le TA
  **Est de marque**, de cardinalité (1,1) côté VEHICULE (une et une seule marque par véhicule)
  et (0,n) côté MARQUE (une marque peut n'avoir aucun véhicule enregistré).
- Chiffre\_Aff dépend d'une agence **et** d'une marque (f4) : c'est la propriété d'un TA
  **Distribue** entre MARQUE et un TE **AGENCE** (identifiant Agence).
- Cardinalités de Distribue : (1,n) côté AGENCE (une agence représente au moins une marque,
  éventuellement plusieurs) ; (2,n) côté MARQUE, car une agence n'a jamais l'exclusivité d'une
  marque : toute marque distribuée l'est par au moins deux agences.

::: remarques
Si l'on admet qu'une marque peut figurer dans la base sans être distribuée (par exemple pour un
véhicule importé), la cardinalité côté MARQUE devient (0,n) ; l'absence d'exclusivité reste
alors une contrainte à vérifier : une marque distribuée l'est par au moins deux agences.
:::

Q3
: Traduisez le schéma conceptuel en schéma relationnel.

:::: schema-relationnel
`VEHICULE` ([Num\_immat]{.pk}, Puissance, [*Marque#*]{.fk})

`MARQUE` ([Marque]{.pk}, Pays)

`AGENCE` ([Agence]{.pk})

`DISTRIBUE` ([*Marque#*]{.pkfk}, [*Agence#*]{.pkfk}, Chiffre\_Aff)
::::

- Les TE deviennent VEHICULE, MARQUE et AGENCE (règle 1).
- Est de marque, de cardinalité (1,1) côté VEHICULE, disparaît : Marque devient clef étrangère
  de VEHICULE, non nulle (règle 2).
- Distribue devient la relation DISTRIBUE, de clef (Marque, Agence), qui porte Chiffre\_Aff
  (règle 3).
- Chaque relation est en 3NF et les DF f1 à f4 sont préservées (f1, f2 dans VEHICULE, f3 dans
  MARQUE, f4 dans DISTRIBUE).

::: remarques
- AGENCE n'a qu'un attribut. On la conserve pour que DISTRIBUE.Agence fasse référence à une
  agence connue, et pour pouvoir ajouter plus tard des propriétés aux agences.
- Les cardinalités minimales (2,n) et (1,n) de Distribue ne sont pas garanties par les clefs
  étrangères : une marque ou une agence peut exister sans tuple dans DISTRIBUE.
:::

# Exercice n° 2 : transport de marchandises

Q4
: Quelles DF pouvez-vous déduire de ces hypothèses ?

| DF | Hypothèse |
|:----------------------------------------------------------|:------------------------------------|
| f1 : Date, NumClient, NumProduit $\to$ Quantite | au plus une quantité d'un produit par client et par jour |
| f2 : Date, NumClient $\to$ NumCamion | un même camion livre tous les produits d'un client un jour donné |
| f3 : NumProduit $\to$ Poids\_Unit | un produit a toujours le même poids |
| f4 : NumProduit $\to$ Volume\_Unit | un produit a toujours le même volume |
| f5 : NumClient $\to$ Ville\_Client | un client n'a qu'une ville de livraison |
| f6 : NumProduit $\to$ Depot | pas de choix du dépôt pour un produit donné |
| f7 : Ville\_Client $\to$ Departement | pas deux villes de même nom dans des départements différents |

Le camion ne dépend **pas** du produit : la DF Date, NumClient, NumProduit $\to$ NumCamion est
valide (augmentation de f2 par NumProduit), mais elle n'est pas élémentaire. C'est f2 qu'il faut
retenir pour la modélisation.

Ne sont pas des DF : Date $\to$ NumCamion et NumClient $\to$ NumCamion (le camion change selon le
client et selon le jour), Date, NumClient $\to$ Quantite (plusieurs produits le même jour),
Departement $\to$ Ville\_Client (plusieurs villes par département).

Q5
: Proposez le schéma conceptuel correspondant.

![Schéma conceptuel « transport de marchandises »](figures/correction-livraisons.pdf){#fig:livraisons width=75%}

Justification :

- f3, f4 et f6 : TE **PRODUIT**, d'identifiant NumProduit, de propriétés Poids\_Unit, Volume\_Unit et
  Depot (aucune autre information n'est connue sur les dépôts, qui restent un attribut).
- NumClient n'a pas d'autre propriété que sa ville ; f5 relie deux identifiants : TE **CLIENT**
  relié par **Se situe** au TE **VILLE** (identifiant Ville\_Client, propriété Departement, f7),
  de cardinalité (1,1) côté CLIENT et (1,n) côté VILLE.
- La date participe à l'identification de deux TA : elle devient un TE **DATE**, réduit à son
  identifiant.
- f1 : Quantite dépend du triplet (Date, NumClient, NumProduit) : propriété du TA ternaire
  **Est livré** entre DATE, CLIENT et PRODUIT.
- f2 : NumCamion dépend du couple (Date, NumClient) seulement : propriété d'un TA binaire
  **Est desservi** entre DATE et CLIENT.
- Les cardinalités (0,n) côté PRODUIT et CLIENT indiquent qu'un produit ou un client peut ne
  jamais avoir été livré ; (1,n) côté DATE, car une date n'est enregistrée que si une livraison
  a eu lieu ce jour-là.

::: remarques
Placer NumCamion sur le TA Est livré serait une erreur : un attribut de TA doit dépendre de
**toute** l'identification du TA (Date, NumClient, NumProduit), or NumCamion ne dépend que de
(Date, NumClient). Le numéro de camion serait répété pour chaque produit livré au même client le
même jour, et la relation EST\_LIVRE obtenue ne serait pas en 2NF. Si l'on disposait
d'informations sur les camions (capacité, chauffeur…), on créerait un TE CAMION, relié à Est
desservi.
:::

Q6
: Traduisez le schéma conceptuel pour obtenir le schéma relationnel.

:::: schema-relationnel
`VILLE` ([Ville\_Client]{.pk}, Departement)

`CLIENT` ([NumClient]{.pk}, [*Ville\_Client#*]{.fk})

`PRODUIT` ([NumProduit]{.pk}, Poids\_Unit, Volume\_Unit, Depot)

`DESSERTE` ([Date]{.pk}, [*NumClient#*]{.pkfk}, NumCamion)

`EST_LIVRE` ([*Date#*]{.pkfk}, [*NumClient#*]{.pkfk}, [*NumProduit#*]{.pkfk}, Quantite)
::::

- Se situe (cardinalité (1,1) côté CLIENT) disparaît : Ville\_Client devient clef étrangère,
  non nulle, de CLIENT.
- Est desservi devient DESSERTE, de clef (Date, NumClient) ; Est livré devient EST\_LIVRE, de clef
  (Date, NumClient, NumProduit).
- Clefs étrangères : CLIENT.Ville\_Client fait référence à VILLE ; DESSERTE.NumClient à CLIENT ;
  dans EST\_LIVRE, le couple (Date, NumClient) fait référence à DESSERTE et NumProduit à PRODUIT.
- Le TE DATE, réduit à son identifiant, ne donne pas de relation : elle ne contiendrait que les
  dates déjà présentes dans DESSERTE.
- Toutes les relations sont en 3NF et les DF f1 à f7 sont préservées.

::: remarques
La clef étrangère (Date, NumClient) de EST\_LIVRE vers DESSERTE garantit que tout produit livré
l'est lors d'une desserte, donc par un camion connu. Le schéma E/A ne montre pas cette
contrainte d'inclusion entre Est livré et Est desservi : elle s'ajoute à la traduction.

Les cardinalités (1,n) côté VILLE (toute ville a au moins un client) et côté DATE dans
Est livré (toute date de DESSERTE figure dans EST\_LIVRE) ne sont pas garanties par les clefs
étrangères : elles demandent des contraintes supplémentaires.
:::

# Exercice n° 3 : gestion artistique

![GESTION ARTISTIQUE 1 (rappel du sujet)](figures/gestion-artistique-1.pdf){#fig:ga1 width=80%}

Q7
: En vous appuyant sur le schéma « GESTION ARTISTIQUE 1 », répondez aux questions suivantes en
justifiant vos réponses.

Combien de marques a un morceau de disque ?

:   **Une et une seule** (au plus une si sa valeur peut être inconnue) : Marque est un attribut,
    donc mono-valué, du TE MORCEAU DE DISQUE.

Combien d'auteurs a un morceau de disque au plus et au moins ?

:   **Exactement un.** Un morceau est tiré d'une et une seule œuvre (cardinalité (1,1) côté
    MORCEAU DE DISQUE dans Donne lieu/Est tiré de), et une œuvre a un seul auteur (Auteur est un
    attribut mono-valué de ŒUVRE, qui fait partie de son identifiant (Titre, Auteur)).

À combien de morceaux de disque une œuvre donne-t-elle lieu au plus et au moins ?

:   **De zéro à plusieurs** : cardinalité (0,n) côté ŒUVRE dans Donne lieu/Est tiré de.

Un orchestre est-il nécessairement enregistré ?

:   **Non** : cardinalité minimale 0 côté ORCHESTRE dans Est enregistré par/Enregistre.

Combien de rôles une personne peut-elle tenir au plus et au moins ?

:   **De zéro à plusieurs** : cardinalité (0,n) côté PERSONNE dans Est interprété/Interprète.
    Chaque occurrence de ce TA porte un rôle ; une personne tient donc autant de rôles que de
    morceaux qu'elle interprète (éventuellement le même rôle plusieurs fois).

Combien de rôles une personne peut-elle tenir au plus et au moins dans le même morceau ?

:   **Zéro ou un.** D'après la règle d'identification, le couple (morceau, personne) identifie au
    plus une occurrence de Est interprété/Interprète, et le rôle y est mono-valué. Zéro si la
    personne n'interprète pas ce morceau.

Combien de rôles une personne peut-elle tenir dans une œuvre donnée ?

:   **De zéro à plusieurs, au plus un par morceau** tiré de cette œuvre (réponse précédente) :
    une personne peut tenir des rôles différents dans des morceaux différents tirés de la même
    œuvre.

Une personne peut-elle avoir des rôles différents avec le même orchestre ?

:   **Oui**, dans des morceaux différents enregistrés par cet orchestre (un morceau est enregistré
    par un seul orchestre, (1,1)), mais un seul rôle par morceau.

Q8
: Effectuez la traduction de ce schéma en schéma relationnel.

:::: schema-relationnel
`OEUVRE` ([Titre]{.pk}, [Auteur]{.pk})

`ORCHESTRE` ([NomO]{.pk}, Type, Pays)

`MORCEAU` ([Identification]{.pk}, Marque, Date, NumArrangement, [*Titre#*]{.fk}, [*Auteur#*]{.fk}, [*NomO#*]{.fk})

`PERSONNE` ([NumPersonne]{.pk}, Nom, Type\_Voix, Instrument\_Princ)

`INTERPRETE` ([*Identification#*]{.pkfk}, [*NumPersonne#*]{.pkfk}, Role)
::::

- Donne lieu/Est tiré de et Est enregistré par/Enregistre ont une cardinalité (1,1) côté
  MORCEAU DE DISQUE : ils disparaissent, et MORCEAU reçoit les clefs étrangères non nulles
  (Titre, Auteur), qui fait référence à OEUVRE (clef étrangère **composée**, puisque l'identifiant
  d'ŒUVRE l'est), et NomO, qui fait référence à ORCHESTRE.
- Est interprété/Interprète est un TA n-m : relation INTERPRETE, de clef (Identification,
  NumPersonne), qui porte Role ; Identification fait référence à MORCEAU, NumPersonne à PERSONNE.

::: remarques
La cardinalité (1,n) côté MORCEAU DE DISQUE (tout morceau a au moins un interprète) n'est pas
garantie par les clefs étrangères.
:::

![GESTION ARTISTIQUE 2 (rappel du sujet)](figures/gestion-artistique-2.pdf){#fig:ga2 width=80%}

Q9
: Faites la traduction relationnelle du schéma « GESTION ARTISTIQUE 2 ».

:::: schema-relationnel
`MORCEAU` ([Identification]{.pk}, Date\_Publication, NumArrangement)

`PERSONNE` ([NumPersonne]{.pk}, Nom, Type\_Voix, Instrument\_Princ)

`ENREGISTREMENT` ([NumEnregistrement]{.pk})

`INTERPRETE` ([*Identification#*]{.pkfk}, [*NumPersonne#*]{.pkfk}, [*NumEnregistrement#*]{.pkfk}, Role)
::::

Le TA ternaire Est interprété/Interprète devient la relation INTERPRETE : sa clef est formée des
trois identifiants, chacun clef étrangère vers la relation du TE correspondant, et elle porte
Role.

Q10
: En vous appuyant sur le schéma « GESTION ARTISTIQUE 2 », répondez aux questions suivantes en
justifiant vos réponses.

Combien y a-t-il d'interprétations (au plus et au moins) pour un N° d'enregistrement donné ?

:   **Au moins une, au plus plusieurs** : cardinalité (1,n) côté ENREGISTREMENT.

Combien y a-t-il de rôles (au plus et au moins) pour un N° d'enregistrement donné ?

:   **Au moins un, au plus autant que d'interprétations** : chaque interprétation porte un rôle
    (mono-valué), et il y en a au moins une par enregistrement. Deux interprétations peuvent
    porter le même rôle.

Qu'est-ce qui correspond à un enregistrement donné par le TA interprétation ?

:   L'ensemble des occurrences du TA qui le contiennent, c'est-à-dire l'ensemble (non vide) des
    triplets (morceau, personne, rôle) : qui interprète quel morceau, et dans quel rôle, dans cet
    enregistrement.

Combien y a-t-il d'interprétations (au plus et au moins) pour un enregistrement donné et un morceau de musique donné ?

:   **De zéro à plusieurs, une par personne au plus** : rien n'impose qu'un morceau figure dans un
    enregistrement donné ; s'il y figure, chaque interprète donne une occurrence distincte (règle
    d'identification).

Combien y a-t-il d'interprétations (au plus et au moins) pour un enregistrement donné, une personne donnée et un morceau de musique donné ?

:   **Zéro ou une** : le triplet identifie au plus une occurrence du TA (règle d'identification).
    Zéro si cette personne n'interprète pas ce morceau dans cet enregistrement.

Combien y a-t-il d'enregistrements (au plus et au moins) pour une interprétation donnée ?

:   **Exactement un** : une occurrence du TA relie une et une seule occurrence de chacun des trois
    TE, donc un seul enregistrement.

# Exercice n° 4 : gestion sportive

![GESTION SPORTIVE 1 (rappel du sujet)](figures/gestion-sportive-1.pdf){#fig:gs1 width=75%}

![GESTION SPORTIVE 2 (rappel du sujet)](figures/gestion-sportive-2.pdf){#fig:gs2 width=75%}

Q11
: Interprétez-les tous les deux puis mettez en évidence leurs différences.

**GESTION SPORTIVE 1.** MATCH est un TE, doté de son propre identifiant N° match.

- Un match appartient à un et un seul tournoi ((1,1) dans dans) ; un tournoi, identifié par
  (Lieu, An\_Tournoi), comporte au moins un match ((1,n)).
- Un ou deux joueurs sont inscrits à un match ((1,2) dans inscription), avec la date
  d'inscription ; un joueur peut être inscrit à un nombre quelconque de matchs ((0,n)).
- Un match a au plus un gagnant ((0,1) dans gagnant) : aucun tant qu'il n'est pas joué ; un
  joueur peut gagner un nombre quelconque de matchs.
- Rien, dans le schéma, n'impose que le gagnant soit l'un des joueurs inscrits : c'est une
  contrainte d'intégrité à ajouter.

**GESTION SPORTIVE 2.** MATCH est un TA ternaire entre JOUEUR (deux fois, avec les rôles
*Est gagnant* et *Est battu*) et TOURNOI.

- Un match est identifié par (gagnant, battu, tournoi) : dans un même tournoi, il y a au plus un
  match où un joueur A bat un joueur B. A et B peuvent toutefois se rencontrer deux fois si
  chacun gagne une fois.
- Un match n'existe qu'une fois joué, avec exactement deux joueurs et un vainqueur : on ne peut
  pas enregistrer un match prévu, ni un match nul.
- Un tournoi comporte au moins un match ((1,n)) ; un joueur peut gagner ou perdre un nombre
  quelconque de matchs ((0,n)).
- Rien n'empêche qu'un joueur soit à la fois gagnant et battu du même match : contrainte à
  ajouter.

**Différences.**

| | GESTION SPORTIVE 1 | GESTION SPORTIVE 2 |
|:--------------------|:------------------------------|:------------------------------|
| MATCH | TE avec identifiant propre | TA identifié par (gagnant, battu, tournoi) |
| Matchs à venir | représentables (inscriptions, pas de gagnant) | impossibles (vainqueur obligatoire) |
| Nombre de joueurs | 1 ou 2 inscrits | exactement 2 |
| Date d'inscription | conservée | absente |
| Joueur battu | déduit : inscrit non gagnant | explicite (rôle *Est battu*) |
| Rencontres répétées | sans limite | au plus une par sens et par tournoi |

Q12
: Effectuez leur traduction en relationnel. Sur chaque schéma, donnez la requête
permettant de retrouver les joueurs battus des différents matchs.

**GESTION SPORTIVE 1.**

:::: schema-relationnel
`JOUEUR` ([NumJoueur]{.pk}, Nom, An\_Naiss, Pays, Classement)

`TOURNOI` ([Lieu]{.pk}, [An\_Tournoi]{.pk}, Mois\_Deb, Jour\_Deb)

`MATCH` ([NumMatch]{.pk}, Nom\_Arbitre, NumJour, Heure\_Deb, NumCourt, Score, [*NumGagnant#*]{.fk}, [*Lieu#*]{.fk}, [*An\_Tournoi#*]{.fk})

`INSCRIPTION` ([*NumMatch#*]{.pkfk}, [*NumJoueur#*]{.pkfk}, Date)
::::

- dans ((1,1) côté MATCH) donne la clef étrangère (Lieu, An\_Tournoi), non nulle, vers TOURNOI.
- gagnant ((0,1) côté MATCH) donne la clef étrangère NumGagnant, qui fait référence à
  JOUEUR.NumJoueur et reste **nulle** tant que le match n'a pas de gagnant. Elle est renommée,
  NumJoueur ne disant pas quel rôle joue le joueur.
- inscription ((1,2) côté MATCH : maximum supérieur à 1) devient la relation INSCRIPTION.
- Les clefs étrangères ne garantissent ni le (1,2) d'inscription (tout match a un ou deux
  inscrits, pas plus), ni le (1,n) côté TOURNOI de dans (tout tournoi a au moins un match) :
  ce sont des contraintes supplémentaires.

Les joueurs battus de chaque match sont les inscrits qui ne sont pas le gagnant :

```
R1 := JOINTURE_NATURELLE (INSCRIPTION, MATCH)
R2 := SELECTION (R1 / NumJoueur <> NumGagnant)
R3 := PROJECTION (R2 / NumMatch, NumJoueur)
```

R1 associe à chaque inscription son match (seul attribut commun : NumMatch). Un match sans
gagnant (NumGagnant nul) n'a pas de battu : la comparaison avec une valeur nulle n'étant jamais
vraie, ses inscrits sont écartés par R2.

::: remarques
La différence PROJECTION (INSCRIPTION / NumJoueur) $-$ PROJECTION (MATCH / NumGagnant) ne répond
pas à la question : elle donne les joueurs qui n'ont **jamais** gagné. Un joueur battu dans un
match et vainqueur dans un autre en serait exclu. Il faut raisonner match par match, donc garder
NumMatch dans le résultat.
:::

**GESTION SPORTIVE 2.**

:::: schema-relationnel
`JOUEUR` ([NumJoueur]{.pk}, Nom, An\_Naiss, Pays, Classement)

`TOURNOI` ([Lieu]{.pk}, [An\_Tournoi]{.pk}, Mois\_Deb, Jour\_Deb)

`MATCH` ([*NumGagnant#*]{.pkfk}, [*NumBattu#*]{.pkfk}, [*Lieu#*]{.pkfk}, [*An\_Tournoi#*]{.pkfk},\
\hspace*{2em}Nom\_Arbitre, NumJour, Heure\_Deb, NumCourt, Score)
::::

MATCH, TA ternaire, devient une relation dont la clef réunit les identifiants des TE reliés.
JOUEUR y apparaît deux fois : les deux clefs étrangères, renommées NumGagnant et NumBattu,
font référence à JOUEUR.NumJoueur ; (Lieu, An\_Tournoi) fait référence à TOURNOI. Le (1,n)
côté TOURNOI (tout tournoi a au moins un match) n'est pas garanti par les clefs étrangères :
c'est une contrainte supplémentaire.

Le joueur battu est explicite. Un match étant identifié par sa clef, les joueurs battus des
différents matchs s'obtiennent par :

```
R1 := PROJECTION (MATCH / Lieu, An_Tournoi, NumGagnant, NumBattu)
```

et la liste des joueurs ayant perdu au moins un match par PROJECTION (MATCH / NumBattu).

# Exercice n° 5 : botanique

:::: schema-relationnel
`Plante` ([IdP]{.pk}, NomCommun, NomScient, [*IdFamille#*]{.fk}, Hauteur)

`Famille` ([IdF]{.pk}, NomCommun, NomScient)

`TypeMultip` ([IdM]{.pk}, NomM)

`SeMultiplie` ([*IdP#*]{.pkfk}, [*IdM#*]{.pkfk}, Remarque)
::::

Q13
: Est-il possible que, pour une plante, on n'ait pas de méthode de multiplication ?

**Oui.** La contrainte de référence va de SeMultiplie vers Plante : toute valeur de
SeMultiplie.IdP doit exister dans Plante, mais rien n'oblige une plante à figurer dans
SeMultiplie.

Q14
: Peut-on avoir, pour une plante, plusieurs méthodes de multiplication ?

**Oui.** La clef primaire de SeMultiplie est le couple (IdP, IdM) : une même valeur de IdP peut
figurer dans plusieurs tuples, avec des valeurs de IdM différentes. Seul un même couple (plante,
méthode) ne peut pas figurer deux fois.

Q15
: A quelle étape de normalisation correspond la création de la relation SE\_MULTIPLIE ?

À la **mise en première forme normale**. Une plante pouvant se multiplier de plusieurs façons,
placer IdM (et la remarque associée) dans Plante en ferait un attribut multivalué, ce qui viole
la 1NF. On isole donc ces valeurs dans une relation à part, dont la clef (IdP, IdM) associe une
plante à chacune de ses méthodes. Remarque dépend de ce couple, et non de la plante seule.

Q16
: Construisez le schéma Entité/Association correspondant au schéma relationnel.

![Schéma conceptuel « botanique »](figures/correction-botanique.pdf){#fig:botanique width=80%}

Démarche inverse de la traduction :

- Plante, Famille et TypeMultip ont une clef qui ne contient aucune clef étrangère : ce sont des
  TE (**PLANTE**, **FAMILLE**, **TYPE\_MULTIP**).
- La clef étrangère IdFamille de Plante disparaît du TE PLANTE et devient le TA
  **Appartient** : (1,1) côté PLANTE si IdFamille est obligatoire (une plante appartient alors
  à une et une seule famille ; c'est le choix de la figure), (0,1) sinon ; (0,n) côté FAMILLE
  (rien n'impose qu'une famille ait des plantes).
- SeMultiplie a pour clef deux clefs étrangères : elle devient le TA n-m **Se multiplie**, qui
  porte Remarque, de cardinalités (0,n) des deux côtés (Q13 ; rien n'impose qu'une méthode soit
  utilisée).

Q17
: On souhaite intégrer dans la base des informations concernant les types de sol dont les
valeurs peuvent être : \{Léger, Bien drainé, Argileux, Calcaire, Acide...\}. D'autre part, on
souhaite associer à chacune des plantes les différents types de sol qu'elle apprécie.
Comment faire pour intégrer dans la base ces nouvelles informations ?

Les types de sol sont décrits pour eux-mêmes : on crée un TE **TYPE\_SOL**, sur le modèle de
TYPE\_MULTIP. Une plante apprécie plusieurs types de sol et un type de sol convient à plusieurs
plantes : le lien est un TA n-m **Apprécie**. Ajouter un attribut « sol » à Plante le rendrait
multivalué (violation de la 1NF, comme en Q15).

![Schéma conceptuel « botanique » avec les types de sol](figures/correction-botanique-sol.pdf){#fig:botanique-sol width=100%}

Le schéma relationnel devient :

:::: schema-relationnel
`Plante` ([IdP]{.pk}, NomCommun, NomScient, [*IdFamille#*]{.fk}, Hauteur)

`Famille` ([IdF]{.pk}, NomCommun, NomScient)

`TypeMultip` ([IdM]{.pk}, NomM)

`SeMultiplie` ([*IdP#*]{.pkfk}, [*IdM#*]{.pkfk}, Remarque)

`TypeSol` ([IdSol]{.pk}, NomSol)

`Apprecie` ([*IdP#*]{.pkfk}, [*IdSol#*]{.pkfk})
::::

Apprecie.IdP fait référence à Plante, Apprecie.IdSol à TypeSol. Apprecie est une relation
« toute clef » : le TA n'a pas d'attribut propre.

::: remarques
On peut aussi identifier un type de sol par son nom : TypeSol aurait pour clef NomSol, et
Apprecie la clef (IdP, NomSol). Un identifiant numérique, comme IdM pour les méthodes
de multiplication, permet de corriger un libellé sans modifier les références.
:::
