#!/usr/bin/env bash
set -euo pipefail

case "${ATHLETE_OS_RELEASE_ID:-}:${ATHLETE_OS_ACTION:-}" in
  athlete-lessons-1116:athlete-os-compare-readonly)
    exec python3 tests/staging/test_athlete_1116_readonly.py
    ;;
  leaderboard-1092:athlete-os-compare-readonly)
    exec node --test tests/staging/leaderboard-1092-baseline.test.mjs
    ;;
  leaderboard-ready:athlete-os-compare-readonly)
    exec node --test tests/staging/leaderboard-1092-readiness.test.mjs
    ;;
  athlete-os-cleanup-1039:athlete-os-cleanup-readonly|athlete-os-cleanup-1039:athlete-os-compare-readonly)
    exec python3 -m unittest discover -s scripts/releases/athlete-os-cleanup-staging -p 'test_*.py'
    ;;
  *)
    echo "STOP: unrecognized read-only staging test scope" >&2
    exit 1
    ;;
esac
