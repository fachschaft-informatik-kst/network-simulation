#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
upstream=https://gitea.mdg-hamburg.de/julian.kiedaisch/mdg-filius.git
revision=07e59479d85e82650ec3866dd709f4507745e8c4
[[ -z "$(git status --porcelain)" ]] || { echo "Working tree must be clean"; exit 1; }
git fetch "$upstream" refs/heads/master
git cat-file -e "$revision^{commit}"
if git merge-base --is-ancestor "$revision" HEAD; then
  echo "Upstream already imported"
  exit 0
fi
# Keep the KST requirements separate from the original README.
if [[ -f README.md && ! -f KST-PROJECT.md ]]; then
  git mv README.md KST-PROJECT.md
  git commit -m "Preserve KST project requirements separately"
fi
git merge --allow-unrelated-histories --no-edit "$revision"
echo "Imported upstream. Review LICENSE, NOTICE and KST-PROJECT.md before deployment."
