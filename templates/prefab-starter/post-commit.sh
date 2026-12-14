#!/usr/bin/env bash
set -euo pipefail

changed=$(git diff-tree --root --diff-merges=first-parent --no-renames -r --name-only --no-commit-id HEAD -- \
    '*.ts' '*.tsx' '*.mts' '*.css' '*.mjs' 'tsconfig*.json' package.json pnpm-lock.yaml pnpm-workspace.yaml prefab-metadata.json)
[[ -n "$changed" ]] || exit 0

snapshot=$(mktemp -d)
trap 'rm -rf "$snapshot"' EXIT
git archive HEAD | tar -xf - -C "$snapshot"
ln -s "$PWD/node_modules" "$snapshot/node_modules"
(cd "$snapshot" && node --run build)
unset PREFAB_BASE_URL
node "$snapshot/deploy.mjs"
