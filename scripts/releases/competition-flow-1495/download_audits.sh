#!/usr/bin/env bash
set -euo pipefail
test "$GITHUB_REPOSITORY" = "raulsandoval81-maker/SandmanSystem"
root="$1"; mkdir -p "$root"
gh api "repos/$GITHUB_REPOSITORY/actions/runs/52402256901" | jq -e '.conclusion=="success" and .head_sha=="357f3e6f22e47ee8846c27aa1cad681c086ee423" and .head_branch=="main" and .event=="workflow_dispatch" and .run_attempt==1' >/dev/null
gh api "repos/$GITHUB_REPOSITORY/actions/runs/52392990488" | jq -e '.conclusion=="success" and .head_sha=="c7dac271d86e19384ba69c2936b9a711b00fe00a" and .head_branch=="main" and .event=="workflow_dispatch" and .run_attempt==1' >/dev/null
gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/18094762544/zip" > "$root/stage.zip"
gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/18090533913/zip" > "$root/competition.zip"
echo "bc06f416d0cf7df61737b55ba78310f087846a7f7c6b7402e1225d5f879d0c87  $root/stage.zip" | sha256sum -c
echo "615ba91ccbac387c3486d3a8167a8c6663cc90e5cfb96d5adf48d3cc569a4cd9  $root/competition.zip" | sha256sum -c
