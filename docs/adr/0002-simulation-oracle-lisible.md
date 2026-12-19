# ADR 0002 - Une simulation d'Oracle qui se lit

Date : 2026-12-19. Statut : accepté.

## Contexte

La simulation d'Oracle est juste (parité vérifiée en CI), mais difficile à lire. Quatre causes,
mesurées sur `main` (8c086d6) :

1. **Rien ne lit une expression.** La Lecture d'une requête (`query-reading.js`) s'arrête aux clauses et
   aux éléments du SELECT. En dessous, chaque module redécoupe `NVL(a, b) + 1` en comptant les
   parenthèses : 95 boucles à compteur `depth`. D'où les fonctions géantes (`columnType` : 356 lignes,
   315 branches) et des refus à tort : `CREATE TABLE … AS SELECT CASE WHEN n + 1 > 2 THEN 1 ELSE 0 END …`,
   valide sous Oracle, est « non simulé », car le `+` de la condition est pris pour celui de l'expression.
2. **Les jetons se lisent par position.** `this.t[m][1].toUpperCase()` : 947 accès `[0]` à `[3]` dont il
   faut connaître le sens (nature, texte, début, fin).
3. **L'ordre des étapes est enfoui.** `translateOracle` imbrique 18 réécritures à lire de l'intérieur
   vers l'extérieur ; `runChecks` mêle la liste des contrôles à leur code. Cet ordre est pourtant une
   connaissance précieuse : c'est celui dans lequel Oracle refuse.
4. **Deux fichiers tiennent tout.** `oracle-compat.js` (4 674 lignes) va du calendrier à la traduction ;
   la classe `Session` (plus de 4 100 lignes) va des transactions au dictionnaire.

## Décision

### Une Lecture d'une expression

`expression-reading.js` complète la Lecture d'une requête : `readExpression(texte, début, fin)` rend un
arbre (`call`, `case`, `arithmetic`, `concat`, `cast`, `name`, `string`…). Comme elle, il ne refuse rien :
une forme inconnue est `unknown`. C'est le seul endroit qui compte des parenthèses dans une expression.

Les règles d'Oracle s'écrivent alors sur des nœuds, en table :

```js
...rules(["NVL2"], [3], ([, ...values]) => firstFamily(values)),
...rules(["LPAD", "RPAD"], [2, 3], folded(padded)),
```

Prototype : `columnType` réécrit ainsi donne le même résultat que l'ancien sur les 2 389 calculs des tests
de session. La plus longue règle fait 14 lignes, et les deux `CASE` refusés à tort sont typés comme sous Oracle.

### Des jetons nommés

Un jeton est `{ kind, text, start, end }`, et non plus un tableau. `word(m)` rend le mot en majuscules.

### Des étapes en liste

La traduction et les contrôles deviennent deux listes ordonnées, une ligne par étape, avec la raison de
sa place quand elle compte (« avant les quantificateurs : … »). Les lire, c'est lire ce que fait la page.

### Un module par sujet

| Module | Sujet | Vient de |
|---|---|---|
| `sql-tokens.js` | jetons et parcours d'un texte SQL | `Rewriter` (outils) |
| `expression-reading.js` | arbre d'une expression | nouveau |
| `oracle-values.js` | nombres, conversions, NULL | fonctions `ora…` |
| `oracle-calendar.js` | dates, intervalles, calculs de dates | idem |
| `oracle-formats.js` | `TO_CHAR`, `TO_DATE`, conversions implicites | idem |
| `oracle-text.js` | fonctions de texte, `REGEXP_LIKE` | idem |
| `oracle-install.js` | fonctions `ORA_…` et `DUAL` posées sur une base | idem |
| `oracle-checks.js` | liste des contrôles stricts | `Checker` |
| `oracle-hierarchy.js`, `oracle-nested.js`, `oracle-members.js`, `oracle-scalar.js`, `oracle-headers.js` | `CONNECT BY`, agrégats imbriqués, requêtes entre parenthèses, sous-requêtes scalaires, en-têtes | sections du même nom |
| `oracle-translate.js` | liste des étapes de traduction | reste d'`oracle-compat.js`, qui disparaît |
| `result-types.js` | type d'une expression selon Oracle | `columnType` |
| `session-*.js` (à plat, comme les autres modules) | catalogue, transactions, LMD, LDD, vues, dictionnaire | `Session` |

Les dépendances vont dans un seul sens : jetons → lectures → règles → étapes → session. Les modules de
valeurs (nombres, calendrier, formats, texte) ne connaissent ni jeton ni requête.

`Session` garde son interface (`run`, `execute`, `state`, `canonicalState`, `probe`). À l'intérieur, ses
parties sont des objets qui reçoivent le catalogue et l'accès à SQLite, au lieu d'une classe unique dont
toute méthode peut toucher tout l'état. Un test garde le sens des dépendances.

## Mise en œuvre

Une PR par étape, chacune fusionnable seule :

1. **Valeurs** : nombres, calendrier, formats, texte, installation. Déplacement pur.
2. **Jetons nommés** et `sql-tokens.js`. Réécriture mécanique.
3. **Lecture d'une expression** et `result-types.js` (remplace `columnType`).
4. **Étapes en liste** : traduction et contrôles, avec leurs modules.
5. **Typage** : `checkTypes` et `operandTypes` lisent l'arbre au lieu de redécouper.
6. **Session** : catalogue et accès SQLite, puis vues, LDD, LMD, dictionnaire (deux ou trois PR).

Règles communes :
- une PR déplace **ou** réécrit, jamais les deux ; un déplacement est vérifié ligne à ligne par un script ;
- une réécriture tourne d'abord à côté de l'ancien code sur tous les cas connus, et les résultats sont comparés ;
- aucun changement de comportement, sauf un refus levé à tort : il est annoncé, mesuré sous Oracle et testé ;
- vérifications habituelles : tests unitaires, sites identiques à `main`, parité, session et réponses d'étudiants sous Oracle.

## Écarté

- **Seulement découper les fichiers** : `columnType` aurait le même aspect dans un fichier plus court.
- **Un analyseur SQL complet** (écrit ou importé) : la page doit accepter un texte faux ou incomplet pour
  l'expliquer comme Oracle, et tout serait à réécrire d'un coup. L'arbre est limité aux expressions.
- **Traduire par l'arbre** : la traduction garde le texte de l'étudiant entre les jetons (blancs,
  commentaires), ce que les messages d'erreur citent. Elle reste sur les jetons.
