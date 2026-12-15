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

**Prérequis** : question dont une question LDD/LMD part (`-- @requires Q11, Q19` dans le
corrigé). Ses réponses sont rejouées, dans l'ordre, avant celle de l'étudiant. Quand un
verdict change, les questions qui en partent sont réévaluées de proche en proche.

**Question de cours** : question sans résultat attendu ni notation sur l'état de la base
(`expectedCols: null` sans `session`). Elle n'est ni notée, ni dans la feuille ; l'export
la marque « question de cours ».
_À distinguer_ d'une **question LDD/LMD** (`session`), qui a aussi `expectedCols: null` mais
est notée sur l'état de la base.

**Évaluateur** : ce qui exécute et note une réponse ; c'est la seule règle d'exactitude.
Module : `js/evaluator.js`. Dans la page, il tourne dans l'exécutant (`serve-td.js`, sous la
limite de 6 s) et la feuille le reçoit par `engine-client.js` ; les vérificateurs et les tests
Node l'appellent directement. Le verdict dit quelle **tolérance** il a appliquée (en algèbre,
attributs dans un autre ordre) : le corrigé doit être exact sans tolérance.
