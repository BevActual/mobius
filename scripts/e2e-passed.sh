#!/usr/bin/env bash
# Whether every app test has passed on a commit: prints yes or no. A merge counts when it left the files exactly as one of
# the commits it joins, and that one passed.
#   bash scripts/e2e-passed.sh <commit>      in a clone with its history; needs gh and GITHUB_REPOSITORY
set -euo pipefail
commit=$1
tree=$(git rev-parse "$commit^{tree}")
for one in "$commit" $(git rev-parse "$commit^@"); do
  [ "$(git rev-parse "$one^{tree}")" = "$tree" ] || continue
  passed=$(gh api "repos/$GITHUB_REPOSITORY/commits/$one/check-runs?check_name=every%20app%20test&filter=all" --jq '[.check_runs[] | select(.conclusion == "success" and .app.slug == "github-actions")] | length')
  if [ "$passed" -gt 0 ]; then echo yes; exit 0; fi
done
echo no
