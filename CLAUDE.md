# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Projet

Sources Markdown des sujets de TD des cours de bases de données de l'IUT d'Aix-Marseille :
- **R1.05** - Introduction aux bases de données et SQL (7 TD)
- **R2.06** - Exploitation d'une base de données (6 TD)

Les sujets sont compilés en PDF via Pandoc + LaTeX. Le but est de remplacer les sources Word par du Markdown versionné sous Git, avec CI pour la compilation PDF et la validation des corrections SQL.

## Commandes essentielles

### Compilation PDF
- `make all` : compile tous les TD en PDF (sortie dans `output/`)
- `make r105` : compile tous les TD de R1.05
- `make r206` : compile tous les TD de R2.06
- `make clean` : supprime les fichiers générés
- `make help` : liste des cibles disponibles

### Tests SQL
- `make test-sql-postgresql-local` : valide avec PostgreSQL local
- `make test-sql-postgresql-docker` : valide avec PostgreSQL via Docker
- `make test-sql-sqlite-local` : valide avec SQLite local (aucune dépendance hormis `sqlite3`)
- `make test-sql-sqlite-docker` : valide avec SQLite dans Docker (image `debian:trixie-slim`)
- `make test-sql-oracle-local` : valide avec Oracle local (`sqlplus` requis, ou `ORACLE_DOCKER_CONTAINER` défini)
- `make test-sql-oracle-docker` : valide avec Oracle Free via Docker (image `gvenzl/oracle-free`, ~1-2 min de démarrage)
- `make verify-oracle-parity-local` / `make verify-oracle-parity-docker` : compare les **valeurs** renvoyées par Oracle et par la version web (le moteur JavaScript des pages, appelé par `scripts/webtd-run.mjs` comme dans `generate-web-td.py`), variante par variante, via les empreintes de `canon.js`. Les `test-sql-*` ne comparent que le nombre de colonnes et de lignes. Divergences tolérées : `scripts/oracle-parity-known.json`. Bloquant en CI (job `test-oracle`)
- `make verify-oracle-scripts-local` / `make verify-oracle-scripts-docker` : exécute les scripts de données et les corrigés **entiers, tels quels**, sous SQL*Plus et échoue sur toute erreur ORA/SP2 non déclarée dans `scripts/oracle-scripts-expected.json`. Bloquant en CI (job `test-oracle`). Ne jamais écrire `WITH RECURSIVE` dans un corrigé (refusé par Oracle ; `test-sql.py` l'ajoute pour PostgreSQL) ; un script avec une ligne vide après un CTE commence par `SET SQLBLANKLINES ON;`
- `make verify-oracle-session-local` / `make verify-oracle-session-docker` : joue les corrigés et les sondes de `scripts/oracle-session-probes.json` dans la session simulée et sous Oracle, et compare après **chaque instruction** l'erreur ORA, le résultat, le contenu de chaque table et le dictionnaire `User_*`. Bloquant en CI (job `test-oracle`). Attention : vide le schéma Oracle utilisé
- `make verify-oracle-students-local` / `make verify-oracle-students-docker` (`TD=td4` pour un seul TD) : joue sous Oracle et dans la page un **corpus de réponses d'étudiants** (`scripts/oracle-students/r2.06-tdN.json` : pour chaque question, des réponses justes écrites autrement que le corrigé et des réponses fausses — erreurs courantes, syntaxe d'un autre SGBD), et exige le même comportement : même acceptation, même code ORA, même résultat ; pour une question de session, comparaison instruction par instruction comme `verify-oracle-session` (prérequis, réponse, sondes). Les écarts connus, classés par famille, sont dans `scripts/oracle-students-known.json` : un écart nouveau **et** un écart connu devenu conforme font échouer la vérification (retirer l'entrée ; `--update-known` réécrit la liste en gardant les familles). Une correction de la simulation ajoute ses cas au corpus. Bloquant en CI (job `test-oracle`). Attention : vide le schéma Oracle utilisé
- `make test-sql-local` : lance les 3 SGBD locaux (continue même en cas d'échec)
- `make test-sql-docker` : lance les 3 SGBD via Docker
- Variables optionnelles : `REPORT=file.csv` (rapport CSV), `TD=tdN` (filtre un TD)

### Figures
- Compiler une figure standalone : `cd docs/r2.06/td3/figures && TEXINPUTS="$(pwd)/../../../../templates:" pdflatex mcd.tex`
- Compiler toutes les figures du TD3 R2.06 : `make r206` (les compile automatiquement avec `TEXINPUTS` correct)

## Architecture

```
docs/r1.05/tdN/              → TD de R1.05 (sources Markdown, corrections algèbre/SQL)
docs/r2.06/tdN/              → TD de R2.06 (sources Markdown, corrections SQL, figures TikZ)
docs/shared/data/            → Bases de données partagées entre ressources
  gestion-pedagogique/       →   R2.06 TD3/TD5/TD6 (schema.sql, insert.sql, oracle.sql)
  voyages/                   →   R1.05 TD7, R2.06 TD1-TD2 (schema.sql, insert.sql, oracle.sql)
  questionnaire/             →   R2.06 TD4 (oracle.sql)
templates/template.tex       → Template LaTeX Pandoc (reproduit le style des anciens PDF Word)
templates/filters/           → Filtres Lua pour Pandoc (styles personnalisés)
templates/cc-by-nc-sa.svg    → Badge licence Creative Commons (vectoriel, source)
templates/tikz-er2.sty       → Package TikZ pour diagrammes ER (ellipses associations)
templates/pgf-umlcd.sty      → Package TikZ UML class diagrams
templates/mocodo-colors.json → Palette Mocodo (bleu/jaune, même style que tikz-er2)
templates/mocodo-shapes.json → Formes Mocodo (police Latin Modern Roman)
scripts/                     → Scripts utilitaires (test-sql.py, generate-sql-report.py)
.github/workflows/           → CI GitHub Actions (build PDF + test SQL)
output/                      → PDF générés (gitignored)
```

Chaque TD avec des corrections SQL possède un lien symbolique `data/` → `../../shared/data/<nom-bd>/` pour que `test-sql.py` trouve automatiquement le schéma et les données.

## Pipeline de compilation

Markdown → Pandoc (avec filtre Lua `custom-styles.lua`) → LaTeX (via `template.tex`) → PDF (pdflatex avec `--shell-escape`).

Le flag `--shell-escape` est requis pour que le package LaTeX `svg` puisse invoquer Inkscape afin de convertir le badge CC BY-NC-SA depuis le SVG.

Les figures sont des fichiers LaTeX `standalone` compilés séparément en PDF puis inclus dans le document principal. Elles utilisent les packages `forest` (arbres) et `tikz-er2` (diagrammes MCD).

Exception : les MCD des TD4 et TD5 R1.05 sont générés par **Mocodo** (sources `.mcd`) au lieu de TikZ, voir la section « Figures Mocodo ».

## Conventions Markdown des sujets

### Métadonnées YAML (en-tête de chaque TD)

```yaml
title: "TD3 : Interrogations en SQL"
course: "Exploitation d'une base de données"
authors:
  - "Rosine Cicchetti"
  - "Lotfi Lakhal"
  - "Mickaël Martin Nevot"
license: "CC BY-NC-SA"
license-holder: "Rosine Cicchetti"
website: "www.mickael-martin-nevot.com"
```

La version affichée dans le PDF est dérivée de git par le Makefile :
- Si le commit courant a un tag → le tag est utilisé (ex : `V2.0.5`)
- Sinon → le SHA1 court (ex : `93e26fc`)

### Styles personnalisés (spans Pandoc → LaTeX via filtre Lua)

- `[texte]{.expected}` → résultat attendu en bleu italique
- `[attr]{.pk}` → clef primaire (souligné)
- `[*attr#*]{.fk}` → clef étrangère (italique)
- `[*attr#*]{.pkfk}` → clef primaire + étrangère (souligné + italique)
- Clef primaire composée : écrire les attributs à la suite, séparés par `, ` (ex. `[*idV#*]{.pkfk}, [dateDep]{.pk}`) ; le filtre (et `generate-web-td-algebra.py` pour le HTML) les souligne d'un seul trait continu
- Clef étrangère : toujours suffixée par `#`

### Blocs personnalisés (divs Pandoc)

- `::: remarques ... :::` → bloc de remarques
- `:::: schema-relationnel ... ::::` → schéma relationnel

### Questions de TD

Utiliser des listes de définitions Pandoc :

```markdown
Q1
: Texte de la question. [2 attributs, 9 tuples]{.expected}
```

### Figures

Les figures flottent naturellement (comportement LaTeX par défaut). Ne pas forcer leur placement.

**Référencer une figure dans le texte** - utiliser du LaTeX brut inline avec la syntaxe `{=latex}` pour que `~` et `\ref` soient interprétés correctement :

```markdown
La figure est présentée en `figure~\ref{fig:mcd}`{=latex}.
```

**Figure standard** (portrait) :

```markdown
![Légende](figures/fichier.pdf){#fig:id width=90%}
```

**Figure large en paysage** - utiliser un bloc LaTeX brut directement dans le Markdown :

```markdown
\begin{sidewaysfigure}
\centering
\includegraphics[width=\textheight]{figures/mcd.pdf}
\caption{Légende}
\label{fig:mcd}
\end{sidewaysfigure}
```

## Conventions des corrections SQL

Les annotations de résultat attendu dans les fichiers de correction suivent le format :

```sql
-- Q1 - c:2, t:9
-- Description de la requête
PROMPT "Q1 - Version algébrique";
SELECT ...;
```

- `c:N` = nombre de colonnes attendues
- `t:N` = nombre de lignes attendues
- `PROMPT` = séparateur entre variantes (spécifique Oracle, ignoré en CI PostgreSQL)

## Dépendances système

Ubuntu/Debian :
```bash
sudo apt-get install build-essential pandoc texlive-latex-base texlive-latex-extra \
  texlive-latex-recommended texlive-fonts-recommended texlive-lang-french \
  texlive-pictures texlive-science texlive-plain-generic lmodern inkscape sqlite3
```

- `inkscape` : requis pour la compilation des SVG via le package LaTeX `svg` et la conversion SVG → PDF des figures Mocodo
- `sqlite3` : requis pour `make test-sql-sqlite-local` (tests SQL sans PostgreSQL ni Docker)
- `mocodo` : requis pour les figures MCD du TD4 R1.05 (`pipx install mocodo` ou `pip install -r requirements.txt`)

Pour les tests SQL : PostgreSQL, SQLite, ou Oracle selon disponibilité.

## Gestion multi-SGBD

Le projet utilise une stratégie multi-SGBD pour équilibrer les contraintes pédagogiques et techniques :

- **Cible pédagogique** : Oracle (syntaxe des corrections SQL, utilisé dans le cours)
- **Pages web des TD** : elles **simulent Oracle** avec SQLite (sql.js). Une syntaxe Oracle non comprise ou mal interprétée par SQLite (`dateDep + duree`, division entière, `NVL`, `MINUS`…) se **traduit** dans la couche de compatibilité `templates/web-td/js/oracle-compat.js`, appuyée sur `sql-quantifiers.js`. Elle n'existe qu'en JavaScript (`docs/adr/0001-simulation-oracle-en-javascript.md`) : le générateur et `verify-oracle-parity.py` l'exécutent par `scripts/webtd-run.mjs` (via `scripts/webtd_js.py`, un appel Node par TD : `engine.js`, `canon.js`, même sql.js que la page). On ne réécrit jamais un corrigé en SQLite. Traduits : `ALL/ANY/SOME` en logique à trois valeurs d'Oracle (`sql-quantifiers.js` : opérande gauche lu jusqu'à `WHERE`, `AND`, `NOT`, `(`… ; `x op ALL (S)` vrai sur un ensemble vide même pour `x` NULL, faux dès qu'une valeur le contredit, inconnu sinon s'il y a un NULL ; `= ALL`, `<> ANY` (`NOT = ALL`), n-uplets `(a, b) = ALL` par composante, listes `x op ALL (a, b)` → `(x op a AND x op b)`, imbrication ; `S` nommé par une CTE `q_(q_)`, son arité contrôlée ; opérande illisible : ancienne forme approchée ; test `node scripts/test-session-quantificateurs.mjs`, sonde « Comparaisons quantifiées ») ; sous-requêtes scalaires (comparaison, opérande, élément du `SELECT`, argument, `SET`, `VALUES`) enveloppées dans `(WITH [ora-01427 #N]([ora-01427]) AS (…) SELECT [ora-01427] FROM [ora-01427 #N] WHERE ORA_SINGLE((SELECT COUNT(*) FROM [ora-01427 #N])))`, qui lève `ORA-01427` au-delà d'une ligne en gardant l'affinité de la colonne (nom suffixé par `_` s'il figure déjà dans la requête, jamais montré à l'étudiant : `scalarMessage` rend le message de SQLite pour la requête écrite, avant toute explication, dans `runOracle` et `Session.explain` ; sauf une requête d'agrégat sans `GROUP BY`, une ligne par construction, et une sous-requête de plusieurs colonnes ou comparée à une liste `(a, b)`) ; **en-têtes de colonnes** : `oracleHeaders` (pages et session) les tire du texte de l'étudiant, comme Oracle (alias, colonne seule, `*` développé d'après le FROM — tables, vues en ligne, CTE ; sinon l'expression sans blancs en majuscules : `NVL(A,0)`, `A+1`, `LEVEL`), jamais du SQL traduit ; repli sur les noms de SQLite sans l'enveloppe (`scalarHeader`) si la requête n'est pas lue avec certitude ; vérifié sur les 360 variantes SELECT des corrigés contre Oracle 23ai (DBMS_SQL) ; opérateurs `+ - / ||` (dates, division décimale, concaténation ignorant NULL) ; fonctions `NVL`, `NVL2`, `DECODE`, `GREATEST`, `LEAST`, `MOD`, `LPAD`, `RPAD`, `INITCAP`, `UPPER` et `LOWER` (lettres accentuées comprises, `ORA_UPPER`/`ORA_LOWER` ; `upper` de SQLite ne change que l'ASCII ; un texte en forme de date n'est pas reformaté, donc `UPPER` d'un `DATE` reste en ISO), `SUBSTR`, `INSTR`, `REGEXP_LIKE`, `TO_NUMBER`, `TO_CHAR` (dates et formats numériques `9 0 , . G D $ B S MI PR FM EEEE`, validés sur 899 cas Oracle), `TO_DATE` (formats Oracle), `ADD_MONTHS`, `MONTHS_BETWEEN`, `LAST_DAY`, `TRUNC`, `ROUND` (décimal exact), `CAST` (`NUMBER(p,s)` arrondit), `EXTRACT`, `SYSDATE` ; requêtes hiérarchiques `START WITH` / `CONNECT BY` (`PRIOR`, `LEVEL`, `NOCYCLE`, `CONNECT_BY_ROOT`, `CONNECT_BY_ISLEAF`, `SYS_CONNECT_BY_PATH`, `ORDER SIBLINGS BY`, `GROUP BY`/`HAVING` avant ou après la hiérarchie, `ORDER BY`/`FETCH` après ; ordre refusé comme Oracle : `WHERE` après `START WITH`/`CONNECT BY` ou `START WITH`/`CONNECT BY` après `ORDER BY`/`FETCH` → `ORA-03048` (`hierarchyOrder`), `WHERE` entre `START WITH` et `CONNECT BY` → `ORA-01788` ; une table, ou des tables reliées par `JOIN` → `WITH RECURSIVE` sur leurs rowid, la requête finale retrouve les lignes par rowid et garde ainsi colonnes, alias et sous-requêtes corrélées de l'étudiant ; une vue (option `views` de `translateOracle` : noms des vues, `viewNames` d'`oracle-run.js`, page et `Session.translate`), une requête `WITH` ou une table dérivée est recopiée dans un `WITH` matérialisé `_sN_i` qui numérote ses lignes (`[ora-rid]`, à la place du rowid), sous son nom ou son alias ; `*` et `alias.*` y sont développés colonne par colonne avant (`expandJoinStars`), sinon « non simulé » ; vue créée sur une telle requête : colonnes nullables comme Oracle (sur des tables, `NOT NULL` gardé), `CONNECT_BY_ROOT c` du type de `c`, nullable ; parcours en profondeur ; boucle : `ORA-01436` sans `NOCYCLE`, parcours arrêté avec ; `ORDER BY` final d'une opération ensembliste laissé à l'ensemble ; `LEVEL`, `PRIOR`, `CONNECT_BY_…` ou `START WITH` dans un bloc sans `CONNECT BY` : `ORA-01788`, `PRIOR` dans `START WITH` : `ORA-00976`) ; **agrégats imbriqués** (`MAX(COUNT(*))`, `AVG(AVG(a) * 2 + AVG(b))`, dans la liste ou l'`ORDER BY`, avec `GROUP BY`) : le bloc devient `SELECT <liste> FROM (SELECT <agrégats intérieurs et colonnes lues> FROM … GROUP BY … HAVING …) _gN` (classe `Nested`), une ligne par groupe réduite à une seule, `COUNT(*)` compte les groupes, `ORDER BY` retiré ; contrôles d'Oracle : `ORA-00978` sans `GROUP BY`, `ORA-00937` pour une colonne nue (même groupée), `ORA-00979` pour une colonne non groupée lue par un agrégat, `ORA-00935` à trois niveaux ou dans `HAVING` (`nestedChecks`) ; `DATE '…'`, `'' = NULL`, `MINUS`, `DUAL`, `FETCH FIRST`/`OFFSET … ROWS`, **fonctions analytiques** (`templates/web-td/js/oracle-analytic.js`, appelé en tête de `translateOracle` : `FETCH … WITH TIES` devient `FETCH … (nombre de lignes de rang ≤ n) ROWS ONLY`, calculé par une copie classée de la requête, qui garde colonnes, `*` et en-têtes ; après une opération ensembliste, copie classée de l'ensemble (`WITH ora__u (ora__c1, …)`, clés par position ou colonne de la 1re branche) ; dans une sous-requête corrélée (pas de corrélation dans `LIMIT` sous SQLite), table dérivée classée par `RANK` (`ROW_NUMBER` pour `OFFSET`) filtrée sur le rang ; non simulé : `*` avec `ORDER BY n`, `ORDER SIBLINGS BY` ; `RATIO_TO_REPORT` ; `COUNT(DISTINCT …) OVER` par rangs denses, `MIN`/`MAX(DISTINCT …) OVER` ; `SUM`/`AVG(DISTINCT …) OVER` et `MEDIAN(…) OVER` sans `ORDER BY` par `json_group_array(…) OVER` et une fonction JS (`ORA_W_*`), avec `ORDER BY` `ORA-30487`, `MEDIAN(DISTINCT …) OVER` `ORA-30482`, `MEDIAN` d'un texte `ORA-30495` ; `MEDIAN` de dates rend une date (agrégat `median` de `registerOracleFunctions`, qui remplace celui de sql.js, et `ORA_W_MEDIAN`) ; `FETCH FIRST p PERCENT ROWS` (`percent`) devient `ORA_PERCENT(p, (SELECT COUNT(*) …))`, non simulé dans une sous-requête corrélée ; fonction analytique dans une autre : `ORA-30483` ; contrôles `checkWindows` : `ORA-30484` sans `OVER`, `ORA-30485` sans `ORDER BY` pour un classement, `LAG`, `LEAD` ou un cadre, `ORA-30487` ; fonction analytique hors du `SELECT`/`ORDER BY` : `ORA-00934` (agrégat) ou `ORA-30483`, expliqués par `error-explain.js` ; tests : `node scripts/test-oracle-analytic.mjs`, sonde « analytiques et WITH TIES »), **ordre des clauses** (`templates/web-td/js/oracle-clauses.js` : `HAVING` avant `GROUP BY`, qu'Oracle admet, remis après ; contrôles `checkClauses` : `GROUP BY` ou `HAVING` en double → `ORA-01787`, `ORDER BY`/`FETCH`/`OFFSET` avant `UNION`/`MINUS`… → `ORA-03048` (`ORA-00907` entre parenthèses), `ORDER BY` sans `FETCH`/`OFFSET` entre parenthèses hors table dérivée du FROM et `WITH` (IN, EXISTS, scalaire, branche, `CREATE … AS (…)`) → `ORA-00907` ; `LIMIT n` d'autres SGBD → `ORA-03049` (`ORA-03047` sur le nombre juste après une table, dont Oracle fait l'alias ; `ORA-00907` entre parenthèses), `SELECT TOP n` → `ORA-00923` ; tests : `node scripts/test-oracle-clauses.mjs`, sonde « ordre des clauses »), **WITH récursif** (`templates/web-td/js/oracle-recursive.js` : un élément du `WITH` qui cite son propre nom est récursif, même si une table porte ce nom ; `checkRecursive` refuse comme Oracle `WITH RECURSIVE` (`ORA-02000`), l'absence de liste de colonnes (`ORA-32039`), autre chose qu'un `UNION ALL` de deux branches (`ORA-32040`, `32041`), le nom cité dans une sous-requête ou dans les deux branches (`ORA-32042`, `32043`), une liste de colonnes de mauvaise longueur (`ORA-32038`, aussi sans récursion), le nom cité deux fois (`ORA-32490`), `DISTINCT`, `GROUP BY`, `HAVING` ou un agrégat dans l'étape récursive (`ORA-32486`) ; l'élément du côté complété de NULL d'une jointure externe de l'étape (`ORA-32487`) ; `rewriteRecursive` remet l'initialisation en tête quand l'étape récursive est écrite d'abord, puis `expandRecursive` fait de l'élément `P` un élément `ora__rN` qui porte le chemin de chaque ligne, son niveau, une clé de tri et une marque de cycle, lu par `P` : une ligne égale (toutes colonnes, NULL égal à NULL) à l'un de ses ancêtres lève `ORA-32044` (`ORA_RCYCLE`) au lieu de boucler (chemin des ancêtres tenu par SQLite, sans fonction JS par ligne, réduit à ses 4 000 derniers caractères, 400 quand l'étape ne lit que le WITH (compteur) : un cycle plus long est arrêté par les garde-fous) ; clauses `SEARCH DEPTH|BREADTH FIRST BY … SET o` (numéro par `ROW_NUMBER` sur la clé `ORA_SKEY`) et `CYCLE … SET c TO v DEFAULT v` (ligne marquée, plus développée : `ORA_RCYCLE`), contrôlées par `checkClauses` (`ORA-32489`, `32046`, `32485`, `32048`, `32482`, `32047`, `32481`, `00928`), ignorées sur un élément non récursif ; `ORDER BY` en fin de corps sans effet, `FETCH`/`OFFSET` → `ORA-32040` ; non réécrit : `*` dans l'étape, marques `TRUE`/`FALSE` ; fonction analytique dans l'étape récursive non simulée ; tests : `node scripts/test-oracle-recursive.mjs`, sondes « LIMIT, TOP et WITH récursif » et « WITH récursif : cycles, SEARCH, CYCLE »), **colonnes de jointure** (`templates/web-td/js/oracle-joins.js`, `checkJoins` : une colonne de `USING` ou commune d'un `NATURAL JOIN` qualifiée (`t.c`, `t.*`) → `ORA-25154` / `ORA-25155`, ou `ORA-00904 "T"."C"` quand `t` est dans la partie gauche d'une suite de jointures ; mêmes règles dans une jointure entre parenthèses, `a JOIN (b JOIN c USING (k)) ON …` (`groupItems`) ; colonne de `USING` absente d'un côté → `ORA-00904 "T2"."C"`, présente deux fois à gauche → `ORA-00918` ; **ordre de `*`** : `expandJoinStars` (`Headers.joinColumns`, avant `translateOracle`, dans `runOracle` et `Session.translate`) écrit `*` colonne par colonne comme Oracle : pour chaque jointure, les colonnes fusionnées (ordre de `USING`, ou de la gauche pour `NATURAL`), puis le reste de la gauche, puis de la droite ; `oracleHeaders` lit la même liste ; une table dérivée sans alias en reçoit un, interne (`ora_dN`) ; `*` laissé tel quel si une relation n'est pas lue avec certitude ; dans une vue, une colonne fusionnée a le type et le `NOT NULL` de la dernière table, de la gauche après `LEFT JOIN` (`joinStarColumns`, lu par `selectOrigins`) ; limite : `ORA-00918` à tort sur quelques jointures entre parenthèses de trois relations ou plus aux colonnes homonymes ; tests : `node scripts/test-join-star.mjs`, `node scripts/test-oracle-joins.mjs`, sondes « USING et NATURAL »), **types et jointures** (`templates/web-td/js/oracle-types.js`, `checkTypes` d'après les types déclarés (`schemaOf(db)[TYPES]` ; en session, les types d'Oracle de ses tables, option `types` de `runOracle`, SQLite déclarant `DATE` en `TEXT`) : `ORA-01790` entre branches d'une opération ensembliste de types différents (nombre, texte, date ; `''` est du texte ; `*` et `t.*` développés colonne par colonne ; `MIN`/`MAX` ont le type de leur colonne, `SUM`/`AVG` sont des nombres, une sous-requête scalaire d'une colonne a le type de cette colonne ; branche entre parenthèses `(SELECT …) UNION (SELECT …)` lue comme une branche, pas comme une sous-requête), `ORA-00932` nombre comparé à une date (comparaison, `IN`, `ANY`/`ALL`, sous-requête, colonne d'une table dérivée ou d'un `WITH`) ou `INTERVAL` comparé à un nombre (`date - date`), `ORA-30081` `INTERVAL` ajouté à un nombre (`intervalChecks`) ou branches d'un `CASE`, `ORA-01797` pour `= (liste)`, `ORA-02000` pour un `JOIN` sans `ON` ni `USING`, `ORA-00904` quand le `ON` d'une jointure après une virgule cite une table d'avant la virgule ; `rewriteCommaJoins` lit `a, b JOIN c ON …` comme `a, (b JOIN c ON …)`, comme Oracle ; `rewriteNestedJoins` lit `a JOIN b JOIN c ON x ON y` comme `a JOIN (b JOIN c ON x) ON y` (chaque condition ferme la jointure ouverte la plus récente), que SQLite refuse ; `rewriteTextLiterals`, appliquée par `runOracle` après la traduction, enveloppe un texte non numérique, ou une concaténation de textes constants (`'a' || 'b'`), comparé à une colonne numérique (comparaison, `IN`, `BETWEEN`) dans `ORA_NUM_TEXT`, qui lève `ORA-01722` à la lecture d'une ligne ; `rewriteBlankPadded`, appliquée ensuite, simule la comparaison complétée par des blancs d'Oracle (`'a ' = 'a'`) quand les deux opérandes sont des `CHAR`/`NCHAR` (option `chars` de `runOracle` : en session, `Session.charColumns` ; chaque colonne résolue par sa portée : qualificatif, FROM de sa requête puis des requêtes englobantes, cible d'un `UPDATE`/`DELETE` ; table dérivée, `WITH` ou nom ambigu : comparaison stricte), des littéraux texte, leur `UPPER`/`LOWER`/`INITCAP`/`MAX`/`MIN`, leur concaténation (`s || ''` reste `CHAR` : `''` opérande de `||` ou de `CONCAT`, traduit en `ORA_CONCAT` comme `||`, est gardé ; `s || NULL` rend la comparaison stricte, mesuré sous Oracle), ou l'un d'eux entre parenthèses : `COLLATE RTRIM` ajouté à la comparaison, à `IN` (liste ou sous-requête simple), aux n-uplets, `BETWEEN`, `CASE s WHEN` et `NULLIF` (pas à `DECODE`, strict sous Oracle) ; `IN (… UNION …)` (aussi `INTERSECT`, `MINUS`) complété si la colonne est `CHAR` dans toutes les branches (branches `CHAR` et `VARCHAR2` mêlées : strict, Oracle compare branche par branche) ; comparaisons quantifiées `ALL`/`ANY`/`SOME` d'une sous-requête complétées de même (bornes `MAX`/`MIN` de la CTE `q_` de `sql-quantifiers.js`, `quantifiedBound`) ; une colonne extérieure se résout aussi dans une sous-requête scalaire (enveloppe `WITH [ora-01427 #N]`, `ORA_AS_NUM((…))`, parenthèses en trop : `enclosingSub`) ; mesuré sous Oracle 23ai : dans `NULLIF` et dans un `CASE` d'**un seul** `WHEN`, une égalité entre valeurs dont aucune ne lit de colonne est stricte (`CASE WHEN 'a ' = 'a'`, `CASE 'a ' WHEN 'a'`, `IN ('a')`, `NULLIF('a ', 'a')`, `UPPER('x ')`), mais complétée avec deux `WHEN` ou plus, `<>`, `NOT IN`, `<`, `BETWEEN`, `IN` de plusieurs valeurs, `AND`/`OR`, comme `WHERE 'a ' = 'a'` (limite : `NOT ('a ' <> 'a')` dans un tel `WHEN`) ; un `VARCHAR2` (colonne, `TRIM`, `SUBSTR`) d'un côté garde la comparaison stricte, `LIKE` aussi ; la session passe aussi ses `CHECK`, vues et `CREATE TABLE … AS SELECT` par `Session.translate` ; limite : un caractère inférieur à l'espace en fin de valeur (tabulation) ne se classe pas comme sous Oracle ; test `node scripts/test-session-char.mjs`, sonde « CHAR : comparaison complétée… » ; tests : `node scripts/test-oracle-types.mjs`, sonde « Types comparés ou réunis »), **syntaxe et regroupement** (`templates/web-td/js/oracle-syntax.js`, `checkSyntax`, en tête des contrôles stricts : `;` suivi, sur la même ligne, de la suite de la requête → `ORA-03405` ; parenthèse non fermée → `ORA-00921` pour une sous-requête comparée, `ORA-00907` ailleurs, avant tout autre contrôle ; opérateur sans opérande droit → `ORA-00936` ; `SUM(*)`, `COUNT(DISTINCT *)` → `ORA-00936` ; `COUNT DISTINCT a` → `ORA-00923` ; `UNION`/`INTERSECT`/`MINUS` sans `SELECT` → `ORA-00928` ; `INNER`, `LEFT`… sans `JOIN` après un alias → `ORA-02000` (`NATURAL` : `ORA-00905`), sans alias le mot est l'alias et le suivant est refusé (`ORA-03049`) ; liste comparée à une sous-requête d'une autre largeur → `ORA-00947`/`00913`, `x op ALL (SELECT a, b …)` → `ORA-00913`, n-uplet comparé par `<`, `>`… à une sous-requête ou par `ALL`/`ANY` → `ORA-01796`, `IN ()` et `= ALL ()` → `ORA-00936`, sous-requête de plusieurs colonnes comparée à une liste (`(SELECT a, b …) = (x, y)`) → `ORA-00936` ; `SELECT DISTINCT`/`UNIQUE` dont l'`ORDER BY` lit une expression ou une colonne absente de la liste (ni élément, ni alias, ni numéro) → `ORA-01791` (`distinctOrder` d'`oracle-compat.js`). `checkBlock` : HAVING sans GROUP BY = un seul groupe (colonne du HAVING → `ORA-00979`, du SELECT → `ORA-00937` ; sans agrégat, lu comme un WHERE, `rewriteLoneHaving`), agrégat ou alias d'agrégat dans GROUP BY → `ORA-00934`, colonne inconnue → `ORA-00904` avant `00979`, `GROUP BY 1` regroupe par la constante (`rewriteGroupConstants` : `1+0`) et ses refus portent `ORA-03162` ; mot réservé comme table (`FROM Option`) → `ORA-00903` ; `START` et `CONNECT` comme alias de colonne ou de table → `ORA-00970` et `ORA-00924`, à la place d'une colonne → `ORA-00936` ou `ORA-03050` (`reservedNames`) ; sous-requête dans la liste à côté d'un agrégat sans `GROUP BY` → `ORA-00937`, sous-requête de la liste, de `HAVING` ou de l'`ORDER BY` qui lit une colonne non groupée de la requête englobante → `ORA-00979` (`groupedSubqueries`) ; `GROUP BY e.a + 1` couvre `a + 1`, et `a + 1 + COUNT(*)` (`groupedPart` : sous-expression selon la priorité des opérateurs ; `1 + a + 1` reste refusé) ; `WHERE` après `GROUP BY` → `ORA-03048` ; une colonne groupée vaut pour **sa relation** (`relationOf` ; inconnue : pas de refus) : `SELECT P.numPil … JOIN … GROUP BY V.numPil` → `ORA-00979`, sauf clé étrangère égalée à sa clé dans le `WHERE` d'une jointure par virgule sans autre colonne lue de la table parente (`parentKey`, clés lues par `schema[FOREIGN]`) ; `ORDER BY` (`sortKeys`), arguments et `OVER (…)` d'une fonction analytique d'une requête qui regroupe : mêmes règles, alias du `SELECT` admis dans le tri ; `GROUP BY (a, b)` lu `a, b` (`unwrapGroupBy`), `GROUP BY ()` : toute la table ; `IGNORE`/`RESPECT NULLS` et `FROM FIRST`/`LAST` des fonctions analytiques (`rewriteNullTreatment`, `ORA_W_NTH`) ; `notValid` : `ORA-03048` pour les seuls mots réservés d'Oracle (`RESERVED`), `ORA-03049` pour `LEFT`, `JOIN`… ; tests : `node scripts/test-oracle-syntax.mjs`, sonde « Syntaxe et regroupement »), **ROLLUP, CUBE et GROUPING SETS** (`templates/web-td/js/oracle-grouping.js` : `rewriteGrouping`, après `rewriteClauseOrder`, croise les lignes avec une table des ensembles de regroupement `[ora_gs]` et regroupe par ensemble ; une expression absente de l'ensemble vaut NULL, `GROUPING`/`GROUPING_ID` en lisent les bits ; produit de plusieurs éléments, `ROLLUP`/`CUBE` dans `GROUPING SETS` ; `flattenGrouping` présente aux contrôles stricts le `GROUP BY` réduit à ses expressions ; non simulé : `GROUPING SETS` imbriqués, avec `CONNECT BY` ; tests : `node scripts/test-oracle-grouping.mjs`, sonde « ROLLUP, CUBE et GROUPING SETS »), **noms de colonnes** (`templates/web-td/js/oracle-names.js`, `checkNames` : colonne en double d'une table dérivée ou d'un `WITH` citée → `ORA-00904` (venue de `*`) ou `ORA-00918` ; `ORDER BY` d'une opération ensembliste limité aux noms ou alias de la première requête et aux numéros → `ORA-00904`, `ORA-01785` ; `(a, b) = (sous-requête)` de plusieurs lignes → `ORA-01427` (classe `Scalar`) ; tests : `node scripts/test-oracle-names.mjs`, sonde « Noms de colonnes »), `LIKE` sensible à la casse, NULL en dernier (ASC) / premier (DESC). Non simulés, avec message explicite dans le navigateur : `ROWNUM` et `(+)` (hors programme : le cours utilise `FETCH FIRST` et `LEFT OUTER JOIN`), `CONNECT BY` sur une jointure par virgule ou une table d'un autre schéma, avec une sous-requête dans `CONNECT BY` ou `CONNECT_BY_ISCYCLE` (message décidé par `runOracle` d'après le SQL traduit : ailleurs, l'erreur d'une requête hiérarchique est expliquée comme les autres), vues du dictionnaire absentes de la base (une page de TD, `ALL_*`, `DBA_*`). **Dictionnaire** : en session, `User_*` et `TAB` sont des tables comme les autres pour les contrôles et les explications (`schemaOf` lit aussi `sqlite_temp_master`) : une colonne inconnue y reçoit `ORA-00904`, une colonne ambiguë `ORA-00918` ; `TAB` n'est qu'un synonyme : l'étudiant peut créer sa table ou sa vue `TAB`, qui le masque ; les noms en `sqlite_` et `ora__` (tables internes) sont refusés par `ORA-00942` (`internalTable` d'`oracle-run.js`), sauf un `WITH` de ce nom ; `SELECT UNIQUE` et `COUNT(UNIQUE …)` valent `DISTINCT` (`rewriteUnique` d'`oracle-clauses.js`) ; tests : `node scripts/test-oracle-dictionary.mjs`, sonde « Dictionnaire de données ». **Contrôles stricts** (`checkOracle`, avant exécution) : refusent comme Oracle une colonne hors `GROUP BY` ou un agrégat sans `GROUP BY` (`ORA-00979`/`00937`, y compris dans `HAVING`), l'alias de table avec `AS` (`ORA-03048`), un identifiant entre guillemets doubles mal casé (`ORA-00904`) ; `"X"` est traduit en `[X]` (identifiant, jamais une chaîne). Un alias, un nom de CTE ou une référence d'alias qui est un mot clé de SQLite mais pas d'Oracle (`ALIAS_WORDS` de `query-reading.js` : `MATCH`, `KEY`, `FILTER`, `RANGE`, `LIMIT`, `OFFSET`…) est écrit `[MOT]` par `quoteAliasWords`, en tête de `translateOracle` ; la Lecture d'une requête ne le prend pas pour une clause après `AS` ou devant `,` `)` `;`. Volontairement tolérants (aucun faux positif sur les 374 variantes des corrigés) ; un refus d'une requête acceptée par Oracle est une erreur bloquante du contrôle de parité. **Spécification exécutable** : `scripts/oracle-compat-probes.json` (requêtes Oracle dont le résultat attendu est celui d'Oracle lui-même) ; exceptions assumées dans `scripts/oracle-parity-known.json`. `node scripts/test-oracle-compat.mjs` compare traductions, fonctions et contrôles stricts à des valeurs attendues (`scripts/oracle-compat-expected.json`, réécrites par `--update` après une modification voulue), `test-sql-quantifiers.mjs` la réécriture `ALL/ANY`, `test-canon.mjs` le contrat des empreintes ; `make verify-oracle-parity-*` contrôle corrigés et sondes contre Oracle
- **Messages d'erreur** (`templates/web-td/js/error-explain.js`, seul endroit qui les rédige) : `explainError(sql, message, schema)` remplace un message SQLite par le code et le texte d'Oracle 23ai (relevés sous `gvenzl/oracle-free:23.26.4`, celui de Live SQL), suivis d'une explication en français tirée de la requête et du schéma (portée d'Oracle : une colonne citée dans une sous-requête se résout dans son bloc, puis dans les blocs qui l'englobent, jamais dans la table où `INSERT` insère ; d'où les tables du bloc qui ont la colonne ambiguë — « appears in X and Y » comme Oracle : les deux derniers éléments du `FROM` qui ont la colonne, le dernier d'abord, sans nom pour une jointure ANSI ou une vue en ligne —, la table qui a exactement la colonne inconnue, puis le nom le plus proche, et la colonne de la table visée par `INSERT`/`UPDATE`/`DELETE` ; table absente du `FROM`, alias masquant le nom de table, agrégat dans `WHERE`, arité d'une fonction, équivalents d'autres SGBD, virgule, ordre des clauses, apostrophes typographiques…) ; `explainStrict` fait passer une faute de frappe ou une chaîne non refermée avant un refus de `checkOracle`. Appelé par `oracle-run.js` (page et session) et par `Session.explain` (qui ajoute les explications des contraintes : `ORA-00001`, `01400`, `02290`, `02291`/`02292`, `00947`/`00913`, `01722`, `01438`, `01861`) ; les bacs à sable n'ajoutent rien. Sans code Oracle sûr (repli d'une erreur de syntaxe), le message commence par « Erreur de syntaxe ». Test : `node scripts/test-error-explain.mjs` (messages en clair dans `scripts/error-explain-expected.json`, `--update`)
- **Exécution comme Oracle** (`templates/web-td/js/oracle-run.js`, `runOracle(db, instruction, options)`) : seule suite d'étapes pour exécuter une instruction comme Oracle — `checkOracle` (refus expliqué par `explainStrict`), réécriture propre à l'appelant (`prepare`), `translateOracle`, `executeAll`, `oracleHeaders` sur le texte de l'étudiant, ou erreur expliquée (`explainError`, ou `explain` de l'appelant, qui reçoivent le message de SQLite sans le nom de l'enveloppe ORA-01427 : `scalarMessage`) ; rend `{ cols, rows, translated }` ou `{ error, interrupted? }`. Appelée par `engine.runQuery` (page TD ; `runQueryTranslated` rend aussi le SQL exécuté au générateur, `webtd-run.mjs`) et par `Session.query` / `dml` (options : `known` = noms créés entre guillemets, en-têtes d'après les noms d'Oracle du catalogue (`catalogColumns`), réécritures `DELETE FROM`/alias, explications du catalogue). La base est préparée par `setupOracle` (fonctions `ORA_*`, `DUAL`) **avant** d'y charger les données, qui appellent `ORA_TO_DATE`. Test : `node scripts/test-oracle-run.mjs` compare les **lignes** de requêtes traduites, par la page et par la session, à celles d'Oracle 23ai (`scripts/oracle-run-expected.json`, relevées une fois sous Oracle, jamais sous SQLite)
- **Dates et conversions implicites** (`oracle-types.js`, `rewriteDateOperands(sql, schema)`, appliquée par `runOracle` après `rewriteTextLiterals`, au texte d'une vue et à la requête d'un `CREATE TABLE … AS SELECT` de la session) : Oracle convertit une date en texte, ou un texte en date, avec le format par défaut `DD-MON-RR` ; SQLite range la date en texte ISO et ne convertit rien. Une expression est une date si c'est une colonne déclarée `DATE` **résolue par le FROM** (`resolver`, partagé avec `checkTypes` ; une colonne de table dérivée, de `WITH` ou de vue a le type de la colonne qu'elle projette, `*` compris ; `DUAL` ne masque pas une colonne corrélée ; `TIMESTAMP` n'est pas converti), `SYSDATE`, `TO_DATE`, `ADD_MONTHS`, `LAST_DAY`, `NEXT_DAY`, `CAST(… AS DATE)`, `DATE '…'` (traduit en `('…')` pour le distinguer d'un texte), `TRUNC`, `ROUND`, `MIN`, `MAX`, `NVL`, `COALESCE` d'une date, date ± nombre. Un texte constant comparé à une date (`=`, `<`, `BETWEEN`, `IN`, `DECODE`), argument date de `MONTHS_BETWEEN`, `ADD_MONTHS`, `LAST_DAY`, `NEXT_DAY`, ou affecté à une colonne `DATE` (`VALUES`, y compris à plusieurs lignes, `SET` : `ORA_TEXT_DATE_IN`, qui nomme la colonne) passe par `ORA_TEXT_DATE` (`'04-MAY-04'` lu, `'2004-05-04'` → `ORA-01861`, `'abc'` → `ORA-01858`) ; une colonne de texte comparée à une date de même, ligne par ligne. Une date lue comme un texte (`LIKE`, `||`, `CONCAT`, `SUBSTR`, `LENGTH`, `UPPER`, `INSTR`, `REPLACE`, `LPAD`…, `TO_DATE(date)`) ou affectée à une colonne de texte (`SET`) reçoit `TO_CHAR(date)` (l'heure est perdue, `TO_DATE(d, 'DD/MM/YYYY')` donne l'an 0024). `CASE date WHEN '…'` ne convertit pas : `ORA-00932` (`checkTypes`). Non convertis (résultat faux, ou refus de la colonne `DATE`) : alias d'une expression de date dans une table dérivée, texte non constant (`UPPER('…')`, colonne de texte dans `IN` ou `BETWEEN`, sous-requête), affectation d'un texte non constant (`CASE`, `NVL`, `INSERT ALL`, `INSERT … SELECT`) à une colonne `DATE` ou d'une date à une colonne de texte, contrainte `CHECK` ; une vue dont le texte compare une date à un texte illisible est refusée à la création (Oracle : à la lecture). Lecture de `TO_DATE` (`oraToDate`) : séparateur du format absent du texte toléré seulement si l'élément suivant se lit (sinon `ORA-01861`), `MM` accepte un nom de mois (lettres sans mois : `ORA-01858`), fin de texte → `ORA-01840`, `TO_DATE(10)` → `01840`. `TO_CHAR` d'une date : `YEAR`, `WW`, `IW`, `W`, suffixes `TH`, `SP`, `SPTH` (casse de l'élément), `|` omis, autre ponctuation ASCII recopiée. Troisième argument `'NLS_DATE_LANGUAGE = FRENCH'` (ou `AMERICAN`/`ENGLISH`) de `TO_CHAR`/`TO_DATE` simulé (`MON` sur 5 : `JANV.`, `MONTH` sur 9, `DAY` sur 8, `DY` : `LUN.`) ; une autre langue : « ne simule pas », une chaîne mal formée : `ORA-12702`. L'affichage d'une colonne `DATE` brute reste ISO (empreintes inchangées). Littéral `TIMESTAMP '…'` : texte ISO (minuit réduit à la date, fraction de seconde retirée : `FF` non simulé) ; `INTERVAL 'n' DAY|HOUR|MINUTE|SECOND` (et `DAY TO SECOND`…) : nombre de jours ; `INTERVAL 'n' YEAR|MONTH` (et `YEAR TO MONTH`) : `ORA_YM(mois)`, ajouté par `ORA_ADD`/`ORA_SUB` en gardant le jour (`ORA-01839` s'il n'existe pas, contrairement à `ADD_MONTHS`). Tests : `node scripts/test-oracle-dates.mjs` (122 cas, valeurs relevées sous Oracle 23ai), sondes « Dates : … » de `oracle-session-probes.json`, jouées sous Oracle au format par défaut (`"nls": "default"` : `DD-MON-RR` pour les instructions, ISO pour les relevés de tables et du dictionnaire ; dates des résultats ramenées à `AAAA-MM-JJ` des deux côtés par `default_dates` de `verify-oracle-parity.py`) ; le corpus d'étudiants (`verify-oracle-students.py`) est joué de même. Colonne calculée d'une vue qui rend une date (`MAX(d)`, `TRUNC(d)`, `d + 1`) : `DATE` (`dateItems`)
- **Session LDD/LMD** : `templates/web-td/js/oracle-session.js`, seule implémentation (tests sans Oracle : `node scripts/test-oracle-session.mjs`, une empreinte par étape dans `scripts/oracle-session-expected.json`, réécrites par `--update` après une modification voulue ; générateur et `verify-oracle-session.py` passent par `scripts/session-run.mjs`). Un catalogue Oracle (colonnes, types, contraintes nommées, vues) dont le SQLite est déduit : `ALTER` par recréation de table, types / `NOT NULL` / `CHECK` par déclencheurs, vues modifiables avec `WITH CHECK OPTION` (vue simple `SELECT colonnes | * | t.* FROM table [alias] WHERE …`, aussi `DISTINCT` si la liste garde la clé primaire, comme Oracle 23ai ; une colonne omise d'un `INSERT … VALUES` à travers la vue prend sa valeur par défaut, `viewDefaults`) ; une autre vue passe par `viewDml` et `readView`, qui la lit comme une jointure de **feuilles** : les tables que l'on atteint à travers ses vues, ses sous-requêtes et ses requêtes `WITH`, à tout niveau (`viewRelation`, `withQueries`), avec l'origine de chaque colonne. Une relation triée, agrégée, dédoublonnée, limitée, ensembliste, ou regroupée dans une jointure, est une feuille **opaque** : Oracle n'en modifie aucune colonne (`ORA-01733`, `DELETE` `ORA-01752`), mais une relation regroupée y garde ses colonnes de regroupement pour clé. Une feuille est préservée par la clé si l'on atteint d'elle toutes les autres par des égalités (`ON`, `WHERE`, `USING`) sur toute une clé primaire ou unique (`preservedBy`), hors côté complété de NULL. `joinMessage` rend le refus d'Oracle 23ai en lisant les colonnes visées dans l'ordre écrit : colonne calculée → `ORA-01733` ; autre table que la première → `ORA-01776` ; `INSERT` dans une feuille non préservée → `ORA-01779` ; côté complété de NULL → `ORA-01763` ; vue `READ ONLY` → `ORA-42399` ; vue de jointure `WITH CHECK OPTION` → `ORA-01733` (`INSERT`, colonne de jointure) ; `DELETE` sans table préservée → `ORA-01752`. Vue elle-même agrégée, à fenêtre, `FETCH`, ensembliste, `DISTINCT` sans la clé primaire → `ORA-01732` ; `OFFSET` seul → `ORA-01733`/`01752` ; `GROUP BY` → `INSERT` seul ; `ORDER BY` → modifiable, sauf par `INSERT … SELECT` (`ORA-01732`). Une colonne inconnue (`ORA-00904`) passe avant tout autre refus. Ce qu'Oracle accepte est réécrit sur la table visée (`INSERT` renommé ; `UPDATE`/`DELETE` par le rowid des lignes choisies, `ORA-30926` si une ligne l'est deux fois), puis les `WITH CHECK OPTION` de toutes les vues traversées sont vérifiées (`verifyChecks`, `ORA-01402`), dans l'ordre d'Oracle pour un `UPDATE` refusé pour un doublon (`checksInOrder`, relevé sous Oracle 23ai : ligne à ligne, une nouvelle clé déjà écrite par une ligne traitée → `ORA-00001` aussitôt, puis `NOT NULL`/`CHECK` ; en fin d'instruction la condition des vues `ORA-01402`, puis les autres doublons ; rejeu sur des copies sans unicité, `freeze`/`viewsReading` ; sonde « WITH CHECK OPTION et unicité… ») ; `INSERT ALL` dans une vue → `ORA-01702` ; la colonne commune de `USING`/`NATURAL` est celle de la dernière table, de gauche après `LEFT`. Une vue simple passe par ses déclencheurs, qui retrouvent la ligne par ses valeurs, sauf l'`UPDATE` d'une vue sans la clé primaire, qui prend ce chemin. `readView` donne aussi le type et le `NOT NULL` des colonnes d'une vue (`types`, `unionTypes` pour une opération ensembliste). Vue `DISTINCT` qui garde la clé primaire de sa table : `INSERT` admis ; `UPDATE`/`DELETE` seulement si leur `WHERE` nomme toute cette clé (`keysNamed` : nom sans préfixe hors sous-requête, ou préfixé par la vue ou son alias), sinon `ORA-01732` ; jamais quand le `DISTINCT` lit une vue nommée ou une jointure (relevé sous Oracle 23ai, sonde « UPDATE et DELETE à travers une vue DISTINCT… »). Colonnes calculées d'une vue : même type que dans un `CREATE TABLE … AS SELECT` (`columnType`). Sondes : « vues de jointure » et « LMD à travers une vue … » ; `DEFAULT` : admis dans `UPDATE … SET c = DEFAULT` et `INSERT ALL` (sauf colonne sans valeur par défaut suivie d'une autre valeur, qu'Oracle décale : « non simulé »), `ORA-32575` à travers une vue ; colonne affectée deux fois dans `SET` → `ORA-00957` ; clause après le `WHERE` d'un `UPDATE`/`DELETE` → `ORA-03048`/`03049` (`trailingClause`), sauf `ORDER BY` d'`UPDATE`, sans effet comme en 23ai ; point-virgule oublié avant l'instruction suivante dans un `CREATE VIEW` : `ORA-03048` ; dictionnaire `User_*` et `TAB`, validation implicite des LDD, blocs `BEGIN … END;` de LMD. Les `ALTER … CONSTRAINT` passent par le catalogue et la recréation de la table, pas par ceux de SQLite. **LMD** : la forme des `INSERT`/`UPDATE` est lue comme Oracle par `templates/web-td/js/oracle-dml.js` (`readDml`, sans base, appelé par `Session.dml`) : `INTO` (`ORA-00925`), `SET` (`ORA-00971`, aussi pour `UPDATE t AS a` ou une jointure), liste `SET` (`ORA-00921`, `03050`, `03083`), colonnes modifiées qualifiées par l'alias ou, sans alias, par la table (`SET R.col`, `INSERT INTO t R (R.col)`, retiré pour SQLite ; `ORA-00904 "X"."COL"` sinon), `DEFAULT` dans `VALUES` (colonne retirée, SQLite applique la valeur par défaut) ; `INSERT ALL`/`INSERT FIRST` (`WHEN … THEN`, `ELSE`) : plan rendu par `readDml`, exécuté par `Session.multiInsert` (source lue une fois dans une table temporaire, tout ou rien ; `ORA-00928`, `02000`). Hors programme, refusés par un « non simulé » explicite : `MERGE`, LMD sur une vue en ligne (`UPDATE (SELECT …) SET`, `DELETE FROM (SELECT …)`, `INSERT INTO (SELECT …)`). Contrôles stricts communs : colonne dans `VALUES` (`ORA-00984`, `valuesColumn`), `==` (`ORA-00936`) et `%` (`ORA-00911`, `foreignOperators`). `START fichier` : `SP2-0310`. **Noms qu'Oracle admet et que SQLite réserve** (colonne ou table `limit`, `using`, `case`…) : `templates/web-td/js/name-words.js` (`quoteNames`, appelé par `Session.execute`) écrit le mot entre guillemets là où il est employé comme nom, si la base a ce nom ou dans un LDD ; en-têtes, dictionnaire et messages rendent l'écriture de l'étudiant (`withoutQuotes`). Test : `node scripts/test-name-words.mjs` ; sonde « Colonnes et tables nommées par un mot réservé de SQLite ». Tests : `node scripts/test-oracle-dml.mjs` ; sonde « LMD : alias qualifiés, INSERT ALL et FIRST… ». `CREATE TABLE … AS SELECT` : types et `NOT NULL` déduits comme Oracle (colonnes, jointures externes, jointures `USING`/`NATURAL` par `joinStarColumns`, vues, `||`, `NVL`, `CAST`, littéraux en octets, `SUBSTR`/`RPAD`/`LPAD` (4 octets par caractère), `TRIM`, `INITCAP`, `REPLACE` à deux arguments, `CONCAT`, `DECODE`, `CASE` (`CHAR(n)` si tous ses résultats sont des `CHAR(n)`, littéraux compris), `TO_CHAR` d'un nombre, sous-requête scalaire, `MAX`/`MIN` d'un `NUMBER` ou d'un `FLOAT` (`NUMBER` sans précision), résultats numériques d'un `CASE`/`DECODE` (leur type s'il est commun, sinon préséance `BINARY_DOUBLE` > `BINARY_FLOAT` > `NUMBER`), tailles plafonnées à 4000, taille 0 : `ORA-01723` (CTAS seulement) ; sonde « Types des colonnes calculées… » ; test `node scripts/test-session-ctas-jointure.mjs`), « non simulé » quand ils ne le sont pas avec certitude. Refusés avec message explicite : renommages, séquences, `CREATE INDEX`, PL/SQL autre que LMD. **LDD saisi dans une page de requêtes** (terrain d'essai, question SQL) : un script dont une instruction commence par `CREATE`, `ALTER`, `DROP`, `TRUNCATE`, `RENAME` ou `COMMENT` (`hasDdl`) passe par une session neuve partie de `data/oracle.sql` (`runDdlScript`, appelé par `engine.runQueryTranslated` ; le générateur fait de même par `webtd-run.mjs`, qui reçoit `oracle.sql`) : arrêt à la première erreur, résultat de la dernière instruction, garde-fous d'`execute.js` comptés sur tout le script. Toute page SQL publie donc `oracleFile`. **Noms** : le catalogue range chaque objet, colonne et contrainte sous son nom d'Oracle (`name` : entre guillemets tel quel, sinon en majuscules ; `key` : en majuscules, identité interne) et son écriture dans le script (`spelling`), qui nomme les tables de SQLite, donc le panneau et la complétion des bacs à sable (`objects()`, `workspace.schema()`) et les explications d'erreurs. En-têtes, `DESCRIBE`, dictionnaire et messages d'Oracle montrent le nom d'Oracle (`"MiXeD"` reste `MiXeD`). Un nom désigné par l'étudiant se cherche par son nom d'Oracle exact (`named`) : `mixed` ou `"MIXED"` pour `"MiXeD"` donnent `ORA-00942`, `ORA-00904` ou `ORA-04043` comme sous Oracle, au LDD par la session, en requête et en LMD par `caseOnlyNames` de `checkOracle` (prudent : rien n'est refusé quand la requête définit ce nom, alias ou `WITH`, ou qu'une relation de l'instruction a une colonne de ce nom en majuscules). Non simulé (message explicite) : deux objets ou deux colonnes d'une table dont les noms ne diffèrent que par la casse (`"t3"` et `T3`), et deux colonnes de tables différentes dans ce cas (`"Nom"` et `NOM`) quand SQLite, qui ignore la casse, lirait un nom non qualifié dans une autre portée qu'Oracle ou ferait une jointure naturelle sur elles (`caseClash`, portée par requête SELECT : son FROM, puis pour une sous-requête ceux des requêtes englobantes). Sonde « Noms entre guillemets », test `node scripts/test-session-guillemets.mjs`. Limite de la session (donc aussi des pages pour un script avec LDD) : un nom entre guillemets avec point ou crochet (`"APP.T"`, `"T]X"`) est refusé par `ORA-00903` alors qu'Oracle l'accepte ; un alias entre guillemets en casse mixte dans un `CREATE TABLE … AS SELECT` n'est pas simulé. **Vues invalides** (comme Oracle, vérifié par la sonde « vues invalides (ORA-04063) ») : une vue que SQLite ne compile plus (table ou colonne disparue) passe `INVALID` dans `User_Objects` au LDD qui la casse ; toute instruction qui la lit est refusée par `ORA-04063`, avant toute autre erreur, et ses colonnes passent au type `UNDEFINED` dans `User_Tab_Columns` ; seule une lecture réussie la revalide (elle et les vues qu'elle lit), même après réparation, et un `ROLLBACK` ne l'annule pas. Une lecture est un `FROM`, un `JOIN`, `INTO`, `UPDATE` ou `DELETE` sans `FROM` (un CTE homonyme masque la vue) ; le panneau des bacs à sable (`objects()`) n'en est pas une et ne touche pas au dictionnaire ; dans la notation, une vue invalide a l'état canonique `\x00INVALID` (sonde « vues invalides : DELETE sans FROM, CTE homonyme, CREATE VIEW »). **Unicité en fin d'instruction**, comme Oracle : un `UPDATE` que SQLite refuse pour un doublon passager (`SET id = id + 1`, échange de deux clés) est rejoué ; pour une table, sur une copie temporaire sans contraintes qui la masque (`updateAtEnd`), pour une vue par la réécriture de `viewDml` ; puis `keysAtEnd` écrit les clés modifiées en deux temps dans une seule instruction (déclencheur temporaire) : valeur provisoire sans les contrôles des déclencheurs (`WHEN ORA__CONTROLES()`), puis nouvelle valeur contrôlée ; SQLite contrôle les clés étrangères à la fin (`ORA-02291`/`02292`, compteur des clés différées intact). Sondes « UPDATE d'une clé primaire ou UNIQUE … ». **Sous-requête qui relit la table d'un `UPDATE`** (`SET sal = (SELECT AVG(sal) FROM emp WHERE dept = e.dept)`, aussi à travers une vue qui la lit) : Oracle lui donne l'état d'avant l'instruction, SQLite les lignes déjà modifiées ; `frozenTable` le repère, `frozen` crée des copies figées (TEMP, mêmes noms) de la table et des vues qui la lisent, qui les masquent, et la cible de l'`UPDATE` devient `main.<cible>` (`retarget`, après la traduction : option `finish` de `runOracle`) ; `updateAtEnd` travaille sur une copie de nom distinct (`ora__work`). Sonde « UPDATE dont une sous-requête relit la table modifiée … ». **Nombre rangé dans une colonne de texte** (`VALUES`, `SET`, `INSERT … SELECT`) : écrit comme Oracle (`.5`, `-.5`, `100`, et non `0.5`, `100.0` de SQLite) par `ORA_NUM_IN`, posé par `rewriteDateOperands` sur toute valeur qui n'est ni un texte constant, ni `NULL`, ni un entier écrit tel quel (déjà au format d'Oracle, et que la fonction, qui le recevrait en flottant, tronquerait au-delà de 2^53) (sonde « Nombre rangé dans une colonne de texte » ; non convertis, donc au format de SQLite : `INSERT … SELECT` ensembliste (`UNION`, `MINUS`…, Oracle compare les nombres avant de les écrire), avec `WITH` ou `*`, et `INSERT ALL` ; non simulé : la précision décimale d'Oracle, où `1/3` s'écrit avec 40 chiffres et dépasse un `VARCHAR2(20)`, ORA-12899). **Notation** (`scripts/session-expect.mjs` pour les états attendus et les sondes, `templates/web-td/js/session-grade.js` pour les réponses) : une question dont le corrigé n'a aucune requête d'interrogation est notée sur l'**état** de la base (empreinte par table ou vue, sondes des contraintes `CHECK` ajoutées), jamais sur le texte ; point de départ = `data/oracle.sql` puis les réponses de l'étudiant aux questions de `-- @requires Q11, Q19` (bloquée tant qu'elles ne sont pas exactes). Tests : `node scripts/test-session-grading.mjs` (réponses d'étudiant) ; les états attendus et les sondes sont aussi comparés à Oracle par `make verify-oracle-session-*`. Trois modes : `state` (tout l'état : TD1 Q11-Q20), `views` (une question qui crée des vues : seules les vues sont jugées, rejouées sans les insertions de démonstration, avec des sondes `UPDATE` pour `WITH CHECK OPTION` : TD6 Q1-Q8), `result` (interrogation du dictionnaire : TD6 Q12-Q19). Une question annotée `c:` est en plus notée sur le résultat de sa dernière interrogation. Tests de notation : `test-session-grading.mjs` sur `output/web/r206-td1` et `r206-td6`
- **Exécution à part** (TD et bacs à sable) : les requêtes tournent dans un Web Worker (`worker.js`), arrêté au-delà de 6 s par `interruptible.js`, car SQLite ne rend pas la main pendant un `COUNT` ou un `ORDER BY` sur une récursion sans fin. Une seule boucle d'exécution, `execute.js` (`executeAll`, `collect`), pour `oracle-run.js` (requêtes et LMD de la page et de la session), `engine.js` (algèbre), `oracle-session.js` (LDD, dictionnaire) et `webtd-run.mjs` : au-delà de `MAX_ROWS` (100 000) lignes ou de `MAX_MS` (5 s), elle lève `Interrupted` (`e.interrupted`, que `remote.js` et la session lisent, jamais le texte) ; `interruptible.js` arrête l'exécutant un peu après `MAX_MS`. Le panneau des bacs à sable vient de `Session.objects(200)` : nombre exact de lignes d'une table (`count`) ; une vue n'est pas comptée (lecture de 201 lignes au plus, `count: null` au-delà, car `COUNT(*)` échapperait aux garde-fous), 200 premières lignes, vue invalide en `ORA-04063` (nommée si c'est la seule vue fautive de la requête). TD : `app.js` → `engine-client.js` → `serve-td.js` → `evaluator.js` → `engine.js` (les vérificateurs Node appellent `evaluator.js` et `engine.js` directement). Bacs : `sandbox.js` → `remote.js` → `serve.js` → `workspace.js`. Tests : `node scripts/test-engine-client.mjs`.
- **Nature d'une question** (`templates/web-td/js/nature.js`) : `natureOf(question)` → `cours`, `requête` ou `session`, seul endroit qui l'interprète à partir de `expectedCols` et `session`. Test : `node scripts/test-store.mjs output/web/<td>` (feuille complète enregistrée puis reprise, en CI pour chaque site).
- **Évaluateur** (`templates/web-td/js/evaluator.js`) : compile l'algèbre, exécute et note une réponse (SQL, algèbre, LDD/LMD) ; seule règle d'exactitude, appelée par la page (dans l'exécutant) et par `verify-web-td*.mjs`, `test-session-grading.mjs`, `test-sheet.mjs`. Le terrain d'essai passe aussi par lui (`tryRun` : exécute sans noter, sur une base neuve, l'algèbre compilée dans l'exécutant ; rend `{ result, sql }`, le SQL compilé étant montré avec `?sql`) ; son brouillon est gardé par `store.js` (`loadDraft`/`saveDraft`, clé `webtd:<tdId>:playground`, effacé par « Tout effacer », absent de la feuille enregistrée). Les vérificateurs notent le **texte Oracle d'origine** des variantes (`oracle` dans `output/web-verify/<td>/solutions.json`, jamais publié) et exigent un verdict exact sans tolérance : en SQL, c'est un test de fumée du site généré (les empreintes viennent du même code JavaScript, par `webtd-run.mjs`). En algèbre aussi, les empreintes attendues viennent de `webtd-run.mjs` (mode `algebra` : `algebra.js` puis `engine.js`, comme la page), qui fournit aussi le catalogue des relations publié dans `questions.json`. Tests : `node scripts/test-evaluator.mjs output/web/<td>` (td7, td1-algebre, r206-td1, r206-td6).
- **Feuille de réponses** (`templates/web-td/js/sheet.js`, sans DOM) : réponses, verdicts, prérequis et verrous, file d'exécution unique, réévaluation des questions dépendantes, progression. `app.js` lui fournit l'évaluateur (Worker + notation) et se contente de dessiner ce qu'elle publie (`subscribe`). Vocabulaire : `GLOSSARY.md`. Tests : `node scripts/test-sheet.mjs output/web/r206-td1`.
- **Retours** (`templates/web-td/js/feedback.js`) : ce que lit l'étudiant après une exécution notée. `queryFeedback` (requête), `sessionFeedback` (LDD/LMD) et `errorFeedback` rendent, sans DOM, `{ error, chips: [{ text, tone, strong }] }` (`tone` : `ok`, `ko`, `warn`) ; `renderFeedback` les met en page (classes `chip-*` de `style.css`). Un message se change là, avec son test : `node scripts/test-feedback.mjs` (dans `make test-unit`).
- **Émission d'un site de TD** (`scripts/webtd_site.py`, commun à `generate-web-td.py` et `generate-web-td-algebra.py`) : `emit_site(template_dir, site_dir, questions, data_files, secrets, pdf_src)` écrit le site **puis le contrôle aussitôt** (clés de `questions.json` en liste blanche `ALLOWED_*_KEYS`, aucun texte de corrigé de 12 caractères ou plus dans un fichier publié, espaces et casse ignorés, PDF du sujet excepté) ; en cas d'échec, le site est supprimé. `secrets` = `[(question, texte)]` fournis par chaque générateur (SQL : le SQL de toutes les questions du corrigé, notées ou non, puis variantes traduites, texte Oracle et script des questions de session ; algèbre : blocs de référence et variantes). `question_entry(num, statement, …)` construit l'entrée d'une question (notée, de cours ou LDD/LMD) dans l'ordre des clés publié, pour les deux générateurs. `write_solutions` écrit `output/web-verify/<td>/solutions.json`. Test : `python3 scripts/test-webtd-site.py`.
- **Éditeur** (`templates/web-td/js/editor.js`) : le seul éditeur des pages (réponse d'une question, terrain d'essai, bacs à sable). `createEditor({ mode, text, placeholder, rows, label, getSchema, onChange, onRun, runButton })` → `{ node, text(), selection(), setText, focus }` (la zone de saisie n'est pas exposée ; `selection()` = partie sélectionnée à exécuter seule, ou `null` : `selectionOf`, pur ; l'éditeur tient le libellé de `runButton`, « Exécuter » ou « Exécuter la sélection », `runLabel`) : coloration, numéros de ligne, Tab (4 espaces, annulable par Ctrl+Z ; Maj+Tab sort du champ), `setText` (ouverture d'un fichier dans un bac à sable, annulable par Ctrl+Z), Ctrl/Cmd + Entrée et complétion si `getSchema` est fourni. La complétion (`autocomplete.js`) n'écrit jamais dans la zone de saisie : elle calcule une modification `{ start, end, text }` (`acceptEdit`, pur, testé sous Node) que l'éditeur applique par son unique `insertText`, annulable par Ctrl+Z ; sa liste se ferme quand le curseur quitte le mot (clic, ←/→, Début/Fin, molette), et une liste périmée n'insère rien (`anchorStillValid`) ; l'effet de chaque touche sur la liste est décidé par `completionKey` (pur, testé sous Node) ; l'appelant garde l'enregistrement (`onChange`) et l'exécution. Test : `node scripts/test-editor.mjs` (touches, sélection, libellé ; aucun autre module ne crée de zone de saisie, n'y écrit ni ne la lit : ni `textarea.value =`, ni `execCommand`, ni `setRangeText`, ni `.textarea` hors de `editor.js`). Vérification manuelle dans Chrome (Ctrl+Z, curseur, liste à l'écran ; hors CI, Playwright requis) : `node scripts/check-editor-browser.mjs` après `make web-td7 web-td1-algebre bac-a-sable-r105`.
- **Charte** : pages des TD, des bacs à sable et pages « PDF seul » à la charte R5.10 (`IUTInfoAix-R510/charte`) : couleurs, barre du module (badge `R1.05`, nom, titre), boutons et tables dans `templates/web-td/css/style.css`, polices Space Grotesk et Figtree dans `templates/web-td/polices/` (licence OFL), recopiées pour ne dépendre d'aucun autre site. `ui.js` fournit `barTitle`, `zoomButtons` (A− / A+, tailles en rem) et `lineNumbers` (numéros de ligne des éditeurs, calque `.q-gutter`). `generate-web-td-landing.py` lie la même feuille (copie de `css/style.css`, règles sous `body.landing`, + `polices/`), sans aucun style à lui (`scripts/test-webtd-landing.py`) ; avec `--link`, il fait aussi la page d'accueil du TD2 (`make web-td2-accueil`, publiée à la racine du dépôt par `publish-web-td2-accueil` avec `KEEP="airbase immobilier"`, que `publish-web-td.sh` épargne).
- **Bacs à sable** (essais libres pour les cours, sans question ni note) : `templates/bac-a-sable/` + les modules de `templates/web-td/js/` qu'atteignent ses points d'entrée (`sandbox.js`, `worker.js`, `serve.js`) par leurs `import` statiques (lus par l'analyseur de V8, `scripts/module-imports.mjs`, sans exécuter les modules), réunis par `scripts/generate-bac-a-sable.py` (aucune liste à tenir ; un import dynamique n'est pas suivi : le module qu'il charge se déclare dans `ENTRIES`, comme `serve.js` ; test : `scripts/test-generate-bac-a-sable.py`). Catalogue `BACS` du Makefile, une ligne par bac à sable (cibles `bac-a-sable-`, `verify-`, `serve-`, `publish-bac-a-sable-<res>`, matrice de `web-td.yml` par `make -s list-bacs-json`, publication par `make -s list-bacs`) : R1.05 en algèbre sur `docs/shared/data/cm2-etudiants/`, R2.06 en SQL sur `docs/shared/data/cm5-conventions/` ; publiés dans le dépôt `BacASable` de chaque organisation. `workspace.js` garde une `Session` ouverte entre deux exécutions, jusqu'à « Réinitialiser » ou au rechargement. Après une interruption (voir ci-dessous), `remote.js` rejoue les exécutions qui avaient modifié la base. Mise en forme de la charte R5.10, commune avec les TD (voir « Charte » ci-dessous) ; `css/sandbox.css` ne garde que la mise en page. Tests : `make verify-bac-a-sable-r105` et `-r206`. Les bases suivent les supports de cours ; le comportement reste celui des TD et d'Oracle, même quand un support s'en écarte (ex. : `PROJECTION` élimine les doublons)
- **CI/Tests automatisés** : PostgreSQL (léger, disponible sur GitHub Actions)
- **Tests locaux** : SQLite ou PostgreSQL selon disponibilité
- **Adaptations nécessaires entre SGBD** :
  - `EXCEPT` (PostgreSQL/SQLite) vs `MINUS` (Oracle)
  - `PROMPT` (Oracle-only, ignoré dans les tests automatisés)
  - Division réelle : SQLite nécessite `* 1.0` pour forcer le résultat en virgule flottante

## CI/CD (GitHub Actions)

### Workflow build.yml
- Déclenché à chaque push/PR sur `docs/`, `templates/`, `Makefile`
- Compile tous les TD en PDF avec `make all`
- Publie les PDF comme artefacts (rétention : 30 jours)
- Déploie sur GitHub Pages (branche main uniquement, accessible sous `/pdfs`)
- **Attention CI** : Inkscape doit être installé dans l'environnement CI pour le badge SVG

### Workflow test-sql.yml
- Déclenché à chaque modification des fichiers de correction SQL ou données
- Teste sur 3 SGBD en parallèle : PostgreSQL 19 (via `services:`), SQLite, Oracle Free (Docker)
- Utilise les cibles Make : `make test-sql-*-local REPORT=results-*.csv`
- Génère un rapport HTML déployé sur GitHub Pages

## Problèmes résolus et solutions techniques

### Compilation Pandoc
- **Chemins relatifs des templates** : Le Makefile (`pandoc-pdf`) fait `cd docs/r2.06/td3` avant d'appeler Pandoc, donc les chemins doivent être relatifs à ce répertoire (`../../../templates/...`)
- **Filtre Lua et caractères spéciaux** :
  - Utiliser `pandoc.utils.stringify()` au lieu de `pandoc.write()` (compatibilité)
  - Échapper les caractères LaTeX spéciaux (`#`, `$`, `%`, `&`, `_`, etc.) avec la fonction `escape_latex()`
  - Critique pour les clés étrangères notées avec `#` (ex: `specProf#`)
- **Shell-escape** : `--pdf-engine-opt=-shell-escape` est passé à Pandoc pour que le package `svg` puisse invoquer Inkscape

### Versionnage dynamique (Makefile)
La version affichée dans les PDF est calculée automatiquement :
```makefile
GIT_VERSION := $(shell git describe --exact-match --tags HEAD 2>/dev/null || git rev-parse --short HEAD)
```
Passée à Pandoc via `--variable=version:$(GIT_VERSION)`, elle écrase la valeur YAML du fichier Markdown.

### Badge Creative Commons
- Fichier source vectoriel : `templates/cc-by-nc-sa.svg` (officiel CC BY-NC-SA depuis le kit presse CC)
- Inclus dans le template via `\includesvg[height=Xpt]{...}` (package `svg`)
- Inkscape est invoqué automatiquement lors de la compilation (nécessite `--shell-escape`)

### Mise en forme PDF
Le template LaTeX reproduit l'apparence d'un document professionnel :
- **Marges** : `body={160mm,250mm}, left=25mm, top=20mm`
- **Questions (listes de définitions)** : `style=sameline` pour que le numéro apparaisse sur la même ligne
- **Figures** : comportement flottant LaTeX naturel (`tbp`) - ne pas forcer avec `H` (crée des espaces blancs)
- **Figures larges** : `sidewaysfigure` (package `rotating`) pour les diagrammes en paysage (MCD, hiérarchie)
- **Espacements** : `\parskip=6pt`, `\parindent=0pt` (style sans indentation)
- **Tableaux** : police `\small`, `\arraystretch=1.3` pour meilleure lisibilité
- **Captions** : police small, label en gras, espacement réduit

### Figures TikZ et packages personnalisés
- `tikz-er2.sty` et `pgf-umlcd.sty` sont dans `templates/` - chargés via `TEXINPUTS`
- La règle Makefile pour les figures standalone définit `TEXINPUTS="$(CURDIR)/$(TEMPLATE_DIR):"` avant `pdflatex`
- Le MCD utilise `tikz-er2` avec associations en **ellipses** (défaut tikz-er2, convention préférée)

### MCD - conventions de nommage et placement des cardinalités
- **Attributs** : noms camelCase du schéma relationnel (`numEt`, `heureCMPrev`, `coefCC`…), pas les anciens noms `H_Cours_Prev`
- **Cardinalités** : placées via des **ancres de bord** des entités (ex: `mat.south`, `etud.north`, `mat.315`) plutôt que le centre, pour que `pos=0.1` tombe dans l'espace entre entité et association - les valeurs `pos` sont ajustées manuellement par lien

### Figures Mocodo (MCD des TD4 et TD5 R1.05)
- Sources `.mcd` dans `docs/r1.05/td4/figures/`, pipeline : `.mcd` → Mocodo → `.svg` → Inkscape → `.pdf`
- Style commun dans `templates/` : `mocodo-colors.json` (bleu/jaune comme tikz-er2) et `mocodo-shapes.json` (police Latin Modern Roman, la seule sans-empattement connue de Mocodo qui corresponde au corps du document ; les polices Liberation ne sont pas dans ses métriques et retomberaient sur Courier New)
- Cardinalités écrites en minuscules dans les `.mcd` (`0n`, `11`, `12`) + `--card_format "({min_card},{max_card})"` → rendu `(0,n)` identique aux figures TikZ
- **Disposition figée** : chaque figure a un `<figure>_geo.json` versionné, relu via `--reuse_geo`. Après modification d'un `.mcd` : relancer `mocodo` sans `--reuse_geo` pour recalculer la géométrie, l'ajuster à la main (cx/cy/width/height, `shift` pour glisser une cardinalité le long d'une patte), puis committer
- **Rôles de patte** (`[Est gagnant]`) : Mocodo ne les rend qu'en infobulle interactive ; `scripts/mocodo-static-notes.py` les réécrit en libellés statiques italiques et supprime script + calques d'infobulle (Inkscape ignore `visibility="hidden"`, sinon un bandeau sombre apparaît dans le PDF)
- Mocodo est épinglé dans `requirements.txt` (installé via pipx en CI)

### Makefile : catalogue des TD
- **Catalogue** (`CATALOGUE`, en tête du `Makefile`) : une entrée par page publiée,
  `page:sujet:organisation/dépôt:variable:nature:base` (ex.
  `r206-td3:r2.06/td3:IUTInfoAix-R206/TD3:WEB_R206_TD3_REPO:SQL:gestion-pedagogique`),
  dans l'ordre de publication.
- **Modèle `td-sql`** : pour chaque TD de nature SQL (R1.05 TD6–7, R2.06 TD1–6), il produit
  les figures (`figures/*.tex`), les trois `.gen.md`, les trois PDF (sujet, corrigé, enseignant)
  et les cibles `web-`, `verify-web-`, `serve-web-`, `publish-web-<page>`. Ajouter un TD SQL =
  une ligne au catalogue. Les TD1–5 de R1.05 (algèbre, accueil du TD2, pages « PDF seul »,
  figures Mocodo) gardent leurs règles écrites à la main mais figurent au catalogue.
- **Pandoc** : un seul appel, `$(call pandoc-pdf,<dossier sous docs/>,<source>,<ressources>,<options>)`,
  lancé depuis le dossier du document (chemins relatifs calculés par `pandoc-up`).
- **Aide** : les cibles produites par un modèle n'ont pas de `##` ; leur ligne d'aide est
  déclarée par `help-entry` et ajoutée par `make help`.
- **Workflows** : la matrice de `web-td.yml` vient de `make -s list-web-tds` (JSON) et la boucle
  de `publish-web-td.yml` de `make -s list-publish` (`<org> <dépôt> <cible> <variable> <libellé>`).
  Le job `catalogue` de `web-td.yml` vérifie que chaque page et chaque bac à sable (`BACS`,
  `make -s list-bacs`) a sa cible de publication.
- **Tests sans site** : `make test-unit` lance tous les `scripts/test-*.mjs` et `test-*.py`, sauf
  ceux qui prennent un site ou un SGBD (`TESTS_SITE`) ; la CI (`web-td.yml`) appelle la même
  cible. Un nouveau test y entre sans rien déclarer ; s'il demande un site, l'ajouter à
  `TESTS_SITE` et à la matrice.

## Règles de développement

- **Données** : les valeurs dans la base de données sont en MAJUSCULES sans diacritiques (convention du cours)
- **SQL** : les corrections suivent la syntaxe Oracle (le cours utilise Oracle)
- **Corrections SQL** : doivent inclure les annotations `-- QN - c:X, t:Y` pour les tests automatisés
- **Figures TikZ/Mocodo** : doivent rester en format texte pour être diffables et versionnables (sources `.tex` ou `.mcd` + `_geo.json`)
- **Placement des figures** : ne pas forcer avec `H` ; référencer les figures avec `` `figure~\ref{fig:X}`{=latex} `` dans le texte ; figures larges en `sidewaysfigure`
- **Output** : ne jamais modifier les fichiers dans `output/` (générés automatiquement par `make`)
- **Tests** : toute nouvelle requête SQL doit être validée avec `make test-sql-postgresql-local` (ou `make test-sql-sqlite-local`) avant commit
- **Template LaTeX** : éviter de redéfinir complètement les environnements standards (utiliser `\AtBeginEnvironment` de `etoolbox`)

## Jeux de données de test

### Gestion pédagogique (R2.06 TD3/TD5/TD6)
- **56 étudiants** (27 sans notes, 45 de 2e année, 11 de 1re année)
- **17 professeurs**, **31 modules**, **121 enseignements**, **79 notes**
- Fichiers : `docs/shared/data/gestion-pedagogique/{oracle.sql,schema.sql,insert.sql}`

### Voyages (R1.05 TD7, R2.06 TD1-TD2)
- Fichiers : `docs/shared/data/voyages/{oracle.sql,schema.sql,insert.sql}`

### Questionnaire (R2.06 TD4)
- Fichiers : `docs/shared/data/questionnaire/oracle.sql`
- Adaptations PostgreSQL/SQLite à créer

### Validation locale
La validation locale doit être faite avec oracle dans un conteneur docker car les sujets sont écrits pour lui en premier lieu.

### État de validation
Toutes les corrections du TD3 R2.06 (Q1-Q26) ont été validées avec les résultats attendus du sujet.

## État actuel du projet

### Sujets Markdown (conversion depuis Word/PDF)

| Ressource | TD1 | TD2 | TD3 | TD4 | TD5 | TD6 | TD7 |
|-----------|-----|-----|-----|-----|-----|-----|-----|
| R1.05     | ✅  | ✅  | ✅  | ✅  | ✅  | ✅  | ✅  |
| R2.06     | ✅  | ✅  | ✅  | ✅  | ✅  | ✅  | -   |

### Corrections

| Ressource | TD1 | TD2 | TD3 | TD4 | TD5 | TD6 | TD7 |
|-----------|-----|-----|-----|-----|-----|-----|-----|
| R1.05     | ✅ algèbre | ✅ algèbre | ✅ DF/normalisation | ✅ modèle E/A | ✅ modèle E/A | ✅ SQL (c:t complets) | ✅ SQL |
| R2.06     | ✅ SQL | ✅ SQL | ✅ SQL (validé Q1-Q26) | ✅ SQL | ✅ SQL | ✅ SQL | - |

Notes :
- R1.05 TD1-TD2 : corrections en algèbre relationnelle (fichiers Markdown, pas de SQL)
- R1.05 TD3-TD5 : pas de correction SQL (dépendances fonctionnelles, modèle E/A) ; TD3, TD4 et TD5 : corrigés Markdown `tdN-correction.md` (MCD des TD4 et TD5 en Mocodo, `figures/correction-*.mcd`)
- R1.05 TD6 : 28 questions SQL, toutes annotées c:t
- R2.06 TD1 : Q1-Q10 ont des annotations c:t ; Q11-Q20 sont des DDL/DML (ALTER, CREATE, INSERT, UPDATE, transactions) pour lesquels les annotations c:t ne sont pas pertinentes

### Infrastructure
- ✅ Structure multi-ressource (R1.05, R2.06) avec données partagées
- ✅ Compilation Markdown → PDF via Pandoc + LaTeX
- ✅ Makefile avec cibles par ressource (r105, r206, all, clean)
- ✅ Filtre Lua pour styles personnalisés (pk, fk, pkfk, expected)
- ✅ Figures TikZ (hiérarchie modules, MCD avec tikz-er2)
- ✅ Figures Mocodo (MCD du TD4 R1.05, sources `.mcd` + géométrie versionnée)
- ✅ Template LaTeX reproduisant le style professionnel
- ✅ Badge CC BY-NC-SA vectoriel (SVG via package `svg` + Inkscape)
- ✅ Versionnage dynamique depuis git (tag ou SHA1 court)
- ✅ Jeux de données complets (gestion-pedagogique, voyages, questionnaire)
- ✅ Script de test SQL multi-BD fonctionnel (test-sql.py)
- ✅ CI GitHub Actions (build PDF + test SQL PostgreSQL/SQLite/Oracle)

### À faire
- **Adaptations PostgreSQL/SQLite** : créer schema.sql + insert.sql pour les BD Questionnaire et Airbase
- **SAE** : intégrer S1.04 et S2.04 quand prêts
- **Linter SQL** : intégrer un linter SQL (ex : SQLFluff) pour garantir les bonnes pratiques dans les corrections SQL, avec vérification en CI
- **Tests CI** : valider les workflows GitHub Actions avec la structure complète
