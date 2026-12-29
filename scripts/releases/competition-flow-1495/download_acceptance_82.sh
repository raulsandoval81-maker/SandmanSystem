#!/usr/bin/env bash
set -euo pipefail
test "$GITHUB_REPOSITORY" = "raulsandoval81-maker/SandmanSystem"
gh api "repos/$GITHUB_REPOSITORY/actions/runs/52412344981" | jq -e '.conclusion=="success" and .head_sha=="72fe9447fc976b7ee80af2b1ff1894d7206f7465" and .head_branch=="main" and .event=="workflow_dispatch" and .run_attempt==1' >/dev/null
gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/18098458971/zip" > "$1"
echo "215429d710b193210ffe5b8cb3df75a2b488688f10b6643f1aba414853fd598d  $1" | sha256sum -c
