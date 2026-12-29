#!/usr/bin/env bash
set -euo pipefail
test "$GITHUB_REPOSITORY" = "raulsandoval81-maker/SandmanSystem"
root="$1"; mkdir -p "$root"
gh api "repos/$GITHUB_REPOSITORY/pulls/1495" | jq -e '.merged and .head.sha=="7501a28777880ab29a84ad93575fe9d575ba6371" and .merge_commit_sha=="52e6126a77614abc540fd6edf46e520498b09732"' >/dev/null
gh api "repos/$GITHUB_REPOSITORY/actions/runs/52414784182" | jq -e '.conclusion=="success" and .head_sha=="888bba1b27c15a79c48bd9512b3442e06d1bf067" and .head_branch=="main" and .event=="workflow_dispatch" and .run_attempt==1' >/dev/null
gh api "repos/$GITHUB_REPOSITORY/actions/jobs/162135652361" | jq -e '.conclusion=="success" and .run_id==52414784182 and .name=="audit"' >/dev/null
gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/18099542725/zip" > "$root/audit.zip"
echo "203d48e8425c0cdabcd6d0fdb11897e90416a932f8b1a32092b570d9fea6c429  $root/audit.zip" | sha256sum -c
bash scripts/releases/competition-flow-1495/download_acceptance_82.sh "$root/acceptance.zip"
