#!/usr/bin/env bash
# Launch one Codex lot of the Flame Core v2 refonte in its own git worktree.
# Usage: scripts/refonte/codex-lot.sh C1 [base-branch]
# The brief is docs/refonte/CODEX_BRIEFS.md (common rules + the lot section).
set -euo pipefail

lot="${1:?Lot attendu (C1…C8)}"
base="${2:-refonte/flame-core-v2}"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
worktrees="${repo}-worktrees"
dir="${worktrees}/${lot}"
branch="refonte/${lot}"
logs="${repo}/artifacts/refonte/codex"
mkdir -p "$worktrees" "$logs"

brief="$(python3 - "$repo/docs/refonte/CODEX_BRIEFS.md" "$lot" <<'PY'
import re, sys
text = open(sys.argv[1], encoding='utf-8').read()
lot = sys.argv[2]
common = text[text.index('## Règles communes'):text.index('\n---\n')]
match = re.search(rf'^## Lot {re.escape(lot)} .*?(?=^## |^---$)', text, re.S | re.M)
if not match:
    sys.exit(f'Lot introuvable : {lot}')
print(f"Tu es Codex, exécutant du lot {lot} de la refonte Flame Core v2 (dépôt Flame Lab).\n"
      f"Brief complet : docs/refonte/CODEX_BRIEFS.md. Travaille uniquement dans ce worktree.\n\n"
      f"{common.strip()}\n\n{match.group(0).strip()}\n")
PY
)"

if [ ! -d "$dir" ]; then
  git -C "$repo" worktree add -b "$branch" "$dir" "$base"
  # Share installed dependencies instead of reinstalling per worktree.
  ln -s "$repo/node_modules" "$dir/node_modules"
  # docs:check reads ignored artifacts; share them (excluded via info/exclude).
  ln -s "$repo/artifacts" "$dir/artifacts"
  ln -s "$repo/output" "$dir/output"
fi

echo "Lot ${lot} → ${dir} (branche ${branch})"
codex exec -C "$dir" -o "$logs/${lot}-rapport.md" "$brief" < /dev/null > "$logs/${lot}.log" 2>&1
echo "Lot ${lot} terminé. Rapport : $logs/${lot}-rapport.md"
