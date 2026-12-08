#!/usr/bin/env bash
set -euo pipefail

case "${ATHLETE_OS_RELEASE_ID:-}:${ATHLETE_OS_ACTION:-}" in
  spartan-clock-1122:athlete-os-compare-readonly)
    exec python3 - <<'PY'
import os
from pathlib import Path
import runpy

m = runpy.run_path("scripts/staging/athlete_1116_hosting.py")
env = dict(os.environ, CONFIRM_HEAD=os.environ["ATHLETE_OS_SOURCE"],
           STAGING_OPERATION="preflight", STAGING_APPROVAL="", BASELINE_SHA256="")
m["guard"]("preflight", env)
assets = m["package"](Path.cwd())
expected = "/athletes/lanes/f4-conditioning/f4-conditioning.js"
m["require"](set(assets) == {expected}, "Unexpected Spartan Hosting scope")
target, blobs = m["overlay"]({"/unrelated": "unchanged", expected: "prior"}, assets)
m["require"](target["/unrelated"] == "unchanged" and len(blobs) == 1,
             "Spartan overlay modified unrelated assets")
try:
    m["guard"]("publish", env)
except RuntimeError:
    pass
else:
    raise RuntimeError("Spartan read-only inputs unexpectedly allowed publish")
print("PASS: Spartan exact one-file read-only scope (offline)")
PY
    ;;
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
