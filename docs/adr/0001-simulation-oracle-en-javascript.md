# ADR 0001 - La simulation d'Oracle n'existe qu'en JavaScript

Date : 2026-12-15. Statut : accepté.

## Contexte

Les pages web des TD simulent Oracle sur SQLite (sql.js) : contrôles stricts, traduction de
la syntaxe Oracle, fonctions `ORA_*`, session LDD/LMD, empreintes des résultats. Jusqu'ici,
cette simulation existait deux fois : en JavaScript pour la page (`templates/web-td/js/`) et
en Python pour le générateur et les contrôles Oracle (`oracle_compat.py`,
`sql_quantifiers.py`, `webtd_canon.py`, `oracle_session.py`, `session_questions.py`, environ
3 600 lignes). Les tests de parité exigeaient que les deux jumeaux restent identiques.

Conséquences observées :
- presque chaque correction s'écrivait deux fois (7 commits sur 8 touchant la simulation
  entre le 1er novembre et le 15 décembre 2026 modifiaient les deux langages) ;
- les contrôles Oracle (`verify-oracle-parity`, `verify-oracle-session`) jugeaient le
  **Python**, pas le JavaScript que les étudiants exécutent ; une modification du seul JS ne
  relançait même pas ces contrôles ;
- le générateur calculait les empreintes avec le SQLite de Python (3.46.1), la page avec
  celui de sql.js (3.54.1).

## Décision

La simulation d'Oracle n'existe qu'en JavaScript, dans les fichiers livrés aux étudiants.
Python garde ce qui n'est pas de la simulation : lecture des corrigés (`td_correction.py`),
filtrage des données (`sqlite_compat.py`), contrôles `c:`/`t:`, écriture des sites, appels à
Oracle. Pour exécuter une requête comme la page, les scripts Python appellent Node une fois
par TD : `scripts/webtd-run.mjs` (via `scripts/webtd_js.py`) passe par `engine.js` et
`canon.js`. L'algèbre suit le même chemin (mode `algebra` : `algebra.js` compile, `engine.js`
exécute) ; son ancien exécuteur à part, `algebra-run.mjs`, a été supprimé.

Le juge de la simulation est Oracle lui-même : `make verify-oracle-parity-*` et
`make verify-oracle-session-*` comparent à Oracle le code JavaScript livré, bloquants en CI
et relancés quand ce code change. Les tests JS (`test-oracle-compat.mjs`,
`test-sql-quantifiers.mjs`, `test-canon.mjs`…) comparent à des valeurs attendues relevées
une fois avec l'ancien Python, pour tester sans Oracle.

## Ce à quoi on renonce

Le recoupement par deux implémentations indépendantes : une erreur de traduction présente
dans un seul jumeau était repérée sans Oracle, par `verify-web-*` (empreinte Python ≠
empreinte JS). Ce recoupement disait qu'il y avait un écart, jamais lequel des deux avait
raison : c'est Oracle qui tranche, et il juge maintenant le code exécuté par les étudiants.
`verify-web-*` devient un test de fumée du site généré (chaque corrigé y est noté exact).

## À ne pas faire

Réintroduire un jumeau Python d'un module de `templates/web-td/js/` « pour recouper » :
ajouter plutôt une sonde Oracle (`oracle-compat-probes.json`, `oracle-session-probes.json`)
ou un cas aux tests JS.

## Mise en œuvre

En deux étapes : d'abord les requêtes (générateur, `verify-oracle-parity`, tests de la couche
de compatibilité, des quantificateurs et des empreintes : `webtd-run.mjs`), puis la session
LDD/LMD (`session-run.mjs`, `session-expect.mjs`, `verify-oracle-session`), avec la
suppression des cinq modules Python. À chaque étape, les 11 sites générés sont restés
identiques octet pour octet et les contrôles Oracle ont donné les mêmes verdicts.
