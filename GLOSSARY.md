# Glossaire

Vocabulaire des pages web des TD (`templates/web-td/`), tel que l'emploient le code et les
sujets. Utiliser ces mots dans le code, les commentaires et les PR.

## Feuille de réponses

**Feuille** : l'ensemble des réponses d'un étudiant à un TD, avec leurs verdicts. Elle vit
dans son navigateur (`localStorage`), s'enregistre dans un fichier `.sql` (« Enregistrer ma
feuille ») et se reprend depuis ce fichier. Module : `js/sheet.js` ; enregistrement :
`js/store.js`.
_À éviter_ : copie, formulaire.

**Réponse** : le texte saisi pour une question (requête SQL, script LDD/LMD ou expression
algébrique). Modifier une réponse ne change pas son verdict : il faut l'exécuter.

**Verdict** : ce que la page conclut de la dernière exécution d'une réponse. Six états :
- *vide* : pas de verdict (réponse vide, jamais exécutée, ou modifiée pendant son exécution) ;
- *exacte* : comptée dans la progression (« Exactes : n/N ») et affichée « ✓ » ;
- *inexacte* : la réponse tourne mais son résultat ou l'état de la base diffère du corrigé ;
- *erreur* : refusée (erreur ORA, compilation de l'algèbre, erreur interne) ;
- *interrompue* : arrêtée au bout de 6 s ; elle n'est relancée au chargement que si un
  prérequis a changé ;
- *verrouillée* : un prérequis n'est pas exact, la question ne s'exécute pas.

**Prérequis** : question dont une question de session part (`-- @requires Q11, Q19` dans le
corrigé). Ses réponses sont rejouées, dans l'ordre, avant celle de l'étudiant. Quand un
verdict change, les questions qui en partent sont réévaluées de proche en proche.

**Nature d'une question** : ce que la page fait d'une question, déduit de `questions.json`
par `natureOf` (`js/nature.js`) et nulle part ailleurs. Trois natures :
- **question de cours** (`"cours"`) : ni éditeur ni note, hors de la feuille ; l'export la
  marque « question de cours ». Le générateur y range aussi les en-têtes sans SQL, les
  questions LDD/LMD sans script Oracle des données et les requêtes Oracle non simulées ;
- **question de requête** (`"requête"`) : la réponse s'exécute sur une base neuve et est
  notée sur son résultat (SQL ou algèbre) ;
- **question de session** (`"session"`) : la réponse s'exécute dans une session Oracle
  simulée, après les réponses à ses prérequis (LDD/LMD, vues, dictionnaire `User_*`), et
  est notée sur l'état de la base, sur son résultat ou sur les deux.
_À éviter_ : tester `expectedCols === null` pour reconnaître une question de cours : une
question de session peut aussi n'avoir aucun résultat attendu.

**Évaluateur** : ce qui exécute et note une réponse ; c'est la seule règle d'exactitude.
Module : `js/evaluator.js`. Dans la page, il tourne dans l'exécutant (`serve-td.js`, sous la
limite de 6 s) et la feuille le reçoit par `engine-client.js` ; les vérificateurs et les tests
Node l'appellent directement. Le verdict dit quelle **tolérance** il a appliquée (en algèbre,
attributs dans un autre ordre) : le corrigé doit être exact sans tolérance.

**Simulation d'Oracle** : ce qui fait se comporter SQLite comme Oracle dans la page :
contrôles stricts (refus de ce qu'Oracle refuse), traduction de la syntaxe Oracle
(`js/oracle-translate.js`, `js/sql-quantifiers.js`), fonctions SQL `ORA_…` que celle-ci appelle
(**modules de valeurs** : `js/oracle-values.js`, `oracle-calendar.js`, `oracle-formats.js`,
`oracle-text.js`, posés sur une base par `oracle-install.js`), session LDD/LMD (`js/oracle-session.js` et ses modules `js/session-*.js`) et
empreintes (`js/canon.js`). La simulation n'existe qu'en JavaScript : le générateur l'exécute par
`scripts/webtd-run.mjs` et Oracle la juge (`make verify-oracle-parity-*`,
`verify-oracle-session-*`). Voir `docs/adr/0001-simulation-oracle-en-javascript.md`.
Une instruction s'exécute comme Oracle par une seule suite d'étapes, `runOracle`
(`js/oracle-run.js`), pour la page, la session et le générateur.
_À éviter_ : « jumeau Python », « parité Python/JS ».

**Lecture d'une expression** : l'arbre d'une expression (appel, `CASE`, calcul, concaténation, nom…),
lu sur les jetons par `readExpression` (`js/expression-reading.js`). Elle complète la Lecture d'une
requête, qui s'arrête aux éléments du SELECT ; comme elle, elle ne refuse rien : une forme inconnue
est `unknown`.

**Lecture d'une requête** : ce que la page sait de la structure d'un texte SQL, lu une seule
fois sur les jetons communs (`js/sql-tokens.js`, classe `SqlTokens` ; `js/query-reading.js`,
`readQuery` et classe `SqlReader`) : instructions, blocs SELECT et
leurs parents (requête, WITH, table dérivée, branche, sous-requête), clause de chaque jeton
(liste FROM, condition de jointure, arguments d'une fonction), sous-requêtes du WITH, et pour
chaque requête SELECT ses clauses, les éléments de son SELECT et leurs alias, les relations de
son FROM et les conditions ON ; les relations nommées dans tout le texte, pour les explications
d'erreurs. Les contrôles stricts, les explications d'erreurs, la session, les en-têtes et les
réécritures (hiérarchie, sous-requêtes scalaires, quantificateurs) l'interrogent au lieu de
chercher chacun la fin d'un SELECT et ses clauses.
Elle ne refuse rien et tolère un texte incomplet. Tests : `scripts/test-query-reading.mjs`.
_À éviter_ : « parseur », « AST » (ce n'est pas un analyseur syntaxique complet).

**Catalogue des fonctions Oracle** : la liste blanche des fonctions qu'une page accepte
(`js/oracle-functions.js`). Pour chaque fonction : nombre d'arguments, forme d'appel,
exemple avec sa valeur sous Oracle, et si la page la simule. Elle est lue par les contrôles
stricts, la traduction, les messages d'erreur, l'autocomplétion et la coloration. Une
fonction absente (`IFNULL`, `GROUP_CONCAT`…) est refusée comme Oracle (ORA-00904, avec
l'équivalent Oracle). Une fonction Oracle non simulée (`LISTAGG`, `STDDEV`…) est refusée
avec un message qui le dit. Le même module tient les **mots réservés** d'Oracle 23ai
(`RESERVED`, 109 mots de `V$RESERVED_WORDS`, réservés ou semi-réservés) : refusés comme nom de
table ou de colonne (session), comme alias ou nom de CTE (contrôles stricts) ; la liste est
vérifiée mot par mot sous Oracle par `verify-oracle-parity`. Tests : `scripts/test-oracle-functions.mjs`.
_À éviter_ : « catalogue » seul, qui désigne le **Catalogue des TD**.

## Publication

**Catalogue des TD** : la liste des pages publiées dans les dépôts étudiants, en tête du
`Makefile` (`CATALOGUE`). Chaque entrée donne la page (nom des cibles), le sujet
(`docs/<ressource>/tdN`), le dépôt (`organisation/dépôt`), la variable qui reçoit le chemin
du clone, la nature de la page et la base. Les workflows lisent leurs listes dans le
catalogue : vérification (`make -s list-web-tds`) et publication (`make -s list-publish`).
_À éviter_ : recopier la liste des TD dans un workflow ou un script.

**Nature d'une page** : *SQL* (appli SQL, cibles produites par le modèle `td-sql`),
*algèbre* (appli d'algèbre), *accueil* (page d'accueil du TD2, avec une carte par exercice),
*PDF* (page « PDF seul » des TD3 à TD5 de R1.05). À ne pas confondre avec la nature d'une
question.
