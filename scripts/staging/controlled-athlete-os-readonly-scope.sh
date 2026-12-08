set -euo pipefail
test "$GITHUB_WORKFLOW_REF" = "$GITHUB_REPOSITORY/.github/workflows/staging-exact-sha-release.yml@refs/heads/main"
test "$CONFIRM_PROJECT" = sandman-combat-staging
test "$ATHLETE_OS_SOURCE" = "$GITHUB_SHA"
if [ "$ATHLETE_OS_ACTION" = athlete-os-cleanup-readonly ]; then
  python3 scripts/releases/athlete-os-cleanup-staging/preflight.py verify
fi
bash scripts/staging/athlete-os-readonly-tests.sh
