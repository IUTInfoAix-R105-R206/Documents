# R1.05 - TD5 : Conception avec le modèle Entité/Association

TD5 de la ressource R1.05 (Introduction aux bases de données et SQL).

## Contenu

- `td5.md` : source Markdown du sujet
- `td5-correction.md` : corrigé (démarche, puis objectifs, dictionnaire, schéma E/A, schéma
  relationnel et requêtes de vérification pour chaque exercice, Q1 à Q22)
- `figures/correction-*.mcd` : sources Mocodo des dix MCD du corrigé, avec leur géométrie
  figée `*_geo.json` (même chaîne et même style que les figures du TD4)

Le corrigé reprend et complète le corrigé officiel (PDF de R. Cicchetti et L. Lakhal) ; ses
requêtes d'algèbre ont été exécutées avec `algebra.js` et ses requêtes SQL sous PostgreSQL.

## Compilation (depuis la racine du dépôt)

```bash
make output/r1.05/td5/td5.pdf
make output/r1.05/td5/td5-correction.pdf
```

## Version web

```bash
make web-td5    # page minimale avec lien vers le PDF du sujet
```
