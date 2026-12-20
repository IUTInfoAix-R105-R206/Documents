#!/usr/bin/env bash
# deploy-pages.sh - dépose un dossier sur la branche gh-pages (GitHub Pages de ce dépôt).
#   scripts/deploy-pages.sh <dossier> [<sous-dossier de destination>]
#
# Les fichiers déposés remplacent ceux du même nom, les autres restent. « Build PDFs » et « Test SQL
# Corrections » déposent sur la même branche, parfois en même temps : Git refuse alors le second envoi.
# Le dépôt est rejoué sur la nouvelle version de la branche, jusqu'à dix fois.
# À lancer à la racine du dépôt ; n'en change ni les fichiers ni l'index.
set -euo pipefail

SITE=$(cd "${1:?dossier à déposer}" && pwd)
DEST=${2:-}
TRIES=10
export GIT_AUTHOR_NAME="github-actions[bot]" GIT_AUTHOR_EMAIL="41898282+github-actions[bot]@users.noreply.github.com"
export GIT_COMMITTER_NAME=$GIT_AUTHOR_NAME GIT_COMMITTER_EMAIL=$GIT_AUTHOR_EMAIL

GIT_DIR=$(git rev-parse --absolute-git-dir)
source=$(git rev-parse HEAD)
index=$(mktemp -d)
trap 'rm -rf "$index"' EXIT

# Fichiers déposés, dans un arbre Git à part (-f : .gitignore exclut les PDF).
GIT_INDEX_FILE="$index/site" git --git-dir="$GIT_DIR" --work-tree="$SITE" -C "$SITE" add -f -A .
tree=$(GIT_INDEX_FILE="$index/site" git write-tree)

# Dépose l'arbre sur la version actuelle de gh-pages ; échoue si Git refuse la lecture ou l'envoi.
deposit() {
  local parent new commit
  git fetch -q --depth=1 origin gh-pages || return 1
  parent=$(git rev-parse FETCH_HEAD) || return 1
  rm -f "$index/pages"
  GIT_INDEX_FILE="$index/pages" git read-tree "$parent" || return 1
  # Chaque fichier déposé prend sa place dans l'arbre de la branche.
  git ls-tree -r -z "$tree" | while IFS=$'\t' read -r -d '' meta path; do
    printf '%s\t%s\0' "$meta" "${DEST:+$DEST/}$path"
  done | GIT_INDEX_FILE="$index/pages" git update-index -z --index-info || return 1
  new=$(GIT_INDEX_FILE="$index/pages" git write-tree) || return 1
  if [ "$new" = "$(git rev-parse "$parent^{tree}")" ]; then
    echo "gh-pages est déjà à jour."
    return 0
  fi
  commit=$(git commit-tree "$new" -p "$parent" -m "deploy: $source") || return 1
  git push -q origin "$commit:refs/heads/gh-pages" || return 1
  echo "Déposé sur gh-pages : $commit"
}

for ((try = 1; try <= TRIES; try++)); do
  if deposit; then exit 0; fi
  if ((try < TRIES)); then
    echo "Dépôt refusé (voir l'erreur de Git ci-dessus) : nouvel essai ($((try + 1))/$TRIES)."
    sleep "${DEPLOY_WAIT:-$((RANDOM % 5 + try))}"
  fi
done
echo "::error::Dépôt sur gh-pages en échec après $TRIES essais."
exit 1
