#!/usr/bin/env bash
set -euo pipefail
unset GOOGLE_APPLICATION_CREDENTIALS FIREBASE_CONFIG FIREBASE_TOKEN
export GCLOUD_PROJECT=demo-sandman-communications FIRESTORE_EMULATOR_HOST=127.0.0.1:8187
jar=${1:-/tmp/fire.jar}
echo "9d43599ed6151199e8d604dc87fac51218e49e5f3a48519b1ae560bbe5e3382d  $jar" | sha256sum -c -
java -jar "$jar" --host 127.0.0.1 --port 8187 --project_id "$GCLOUD_PROJECT" --rules firestore.rules >/tmp/quick-emulator.log 2>&1 &
pid=$!
trap 'kill "$pid" || true' EXIT
for i in {1..30}; do
  kill -0 "$pid" || { cat /tmp/quick-emulator.log; exit 1; }
  if curl -fsS "http://$FIRESTORE_EMULATOR_HOST/" >/dev/null 2>&1; then break; fi
  sleep 1
done
npm --prefix functions run build
node --test functions/tests/quickMessages.cjs
node --test functions/tests/safetyReports.cjs
node --test tests/firestore/communications-authorization.rules.test.mjs
node --test tests/parent/member-attention.test.mjs tests/parent/next-training-day.test.mjs tests/public/contact-newsletter-routing.test.mjs

# Test the pinned #1374 reconciliation plus the reviewed Bulletin restriction.
# Only executes against the loopback demo project; the production release is not authorized by this check.
if [[ "${COMMUNICATIONS_OVERLAY_RUN:-0}" == "0" ]]; then
  kill "$pid" || true
  wait "$pid" || true
  trap - EXIT
  candidate=scripts/production/communications-1374/candidate.firestore.rules
  echo 'a0beded2afaab1fe63a9c5d601b58eecb948820e73df24b00179eb4dde59173c  scripts/production/communications-1374/candidate.firestore.rules' | sha256sum -c -
  backup=$(mktemp)
  cp firestore.rules "$backup"
  trap 'cp "$backup" firestore.rules; rm -f "$backup"' EXIT
  # Never modify the historical release. Replace only the announcement block
  # in the disposable second-pass ruleset, then verify the complete result.
  python3 - "$candidate" "$backup" <<'PYTHON'
from pathlib import Path
import sys

def announcement_block(text):
    marker = "    match /paraAnnouncements/{id} {"
    if text.count(marker) != 1:
        raise SystemExit("Expected one announcement rule")
    start = text.index(marker)
    end = text.index("\n    }", start) + len("\n    }")
    return text[start:end]

candidate, reviewed = (Path(name).read_text() for name in sys.argv[1:])
overlay = candidate.replace(announcement_block(candidate), announcement_block(reviewed))
Path("firestore.rules").write_text(overlay)
PYTHON
  echo '5222070f1f33e7578a29dd9941d25a286de025a23ed33db1960929d525ec1b20  firestore.rules' | sha256sum -c -
  COMMUNICATIONS_OVERLAY_RUN=1 bash scripts/quick-messages-ci.sh "$jar"
fi
