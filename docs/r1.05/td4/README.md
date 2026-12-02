# R1.05 - TD4 : Modèle Entité/Association et traduction relationnelle

TD4 de la ressource R1.05 (Introduction aux bases de données et SQL).

## Contenu

- `td4.md` : source Markdown du sujet
- `td4-correction.md` : corrigé (rappels, puis réponses justifiées Q1 à Q17)
- `figures/*.mcd` : sources Mocodo des MCD du sujet (gestion artistique 1 et 2, gestion sportive 1 et 2)
  et du corrigé (`correction-*.mcd` : automobiles, livraisons, botanique, botanique avec types de sol)
- `figures/*_geo.json` : géométrie figée de chaque figure, versionnée et relue via `--reuse_geo`

Le corrigé reprend et complète le corrigé officiel (PDF de R. Cicchetti et L. Lakhal) en
rectifiant ses erreurs : DF du camion (Q4) et MCD des livraisons (Q5, Q6), cardinalités
minimales de Q7 et Q10, requête des joueurs battus (Q12).

## Figures Mocodo

Pipeline : `.mcd` -> Mocodo -> `.svg` -> Inkscape -> `.pdf`, orchestré par `make`.
Le style commun (palette bleu/jaune, police Latin Modern Roman) est défini dans
`templates/mocodo-colors.json` et `templates/mocodo-shapes.json`.

Après modification d'un `.mcd` : relancer `mocodo` sans `--reuse_geo` pour recalculer
la géométrie, l'ajuster à la main si besoin, puis committer le `_geo.json`.
Détails dans le `CLAUDE.md` du dépôt (section « Figures Mocodo »).

## Compilation (depuis la racine du dépôt)

```bash
make output/r1.05/td4/td4.pdf
make output/r1.05/td4/td4-correction.pdf
```

## Version web

```bash
make web-td4    # page minimale avec lien vers le PDF du sujet
```
