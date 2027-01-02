#!/usr/bin/env bash
# Push the commit a scheduled workflow just made. main moves while the job runs, so a
# rejected push is rebased onto it and tried again; a conflict still fails the job.
#   bash scripts/ci-push.sh [branch]      (default: $GITHUB_REF_NAME)
set -uo pipefail
ref="${1:-${GITHUB_REF_NAME:?no branch given}}"
for attempt in 1 2 3 4; do
  git push origin "HEAD:$ref" && exit 0
  [ "$attempt" = 4 ] && break
  echo "push attempt $attempt failed; rebasing onto origin/$ref"
  git pull --rebase --autostash origin "$ref" || git rebase --abort
  sleep $((attempt * ${CI_PUSH_WAIT:-5}))
done
echo "::error::could not push to $ref"
exit 1
