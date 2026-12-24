#!/usr/bin/env bash
# Used by the workflows. Runs a command that changes the directory on the newest main, commits and pushes it.
# Somebody else can push in between: then the command runs again on what they left.
# Needs REPO_URL (with the token of the job), BRANCH and MESSAGE (a file that the command writes).
set -euo pipefail
export GIT_TERMINAL_PROMPT=0

# a function, so that bash has read all of it before git replaces this file
main() {
  for _ in 1 2 3; do
    git fetch -q --depth=1 "$REPO_URL" "$BRANCH"
    git reset -q --hard FETCH_HEAD
    env -u REPO_URL "$@"
    git add -A -- providers site/directory site/directory.html
    if git diff --cached --quiet; then echo "nothing to publish"; exit 0; fi
    git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" commit -q -F "$MESSAGE"
    if git push -q "$REPO_URL" "HEAD:$BRANCH"; then echo "published"; exit 0; fi
  done
  echo "could not push after three attempts" >&2
  exit 1
}
main "$@"
