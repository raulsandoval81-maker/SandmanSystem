#!/usr/bin/env bash
set -euo pipefail
test "$GITHUB_REPOSITORY" = "raulsandoval81-maker/SandmanSystem"
gh api "repos/$GITHUB_REPOSITORY/actions/runs/52404822281" | jq -e '.conclusion=="success" and .head_sha=="e5d1ec04c67a46114a45f6eaa3a61223b9fd318d" and .head_branch=="main" and .event=="workflow_dispatch" and .run_attempt==1' >/dev/null
gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/18097250364/zip" > "$1"
echo "81d8b8c99a64925b7ecdad800bc09a61300c355161f09e1838efbe0c665fdc4a  $1" | sha256sum -c
