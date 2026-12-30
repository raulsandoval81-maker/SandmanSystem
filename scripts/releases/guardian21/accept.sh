#!/usr/bin/env bash
set -euo pipefail
out="$1"
jar="$2"
echo "9d43599ed6151199e8d604dc87fac51218e49e5f3a48519b1ae560bbe5e3382d  $jar" | sha256sum -c
java -jar "$jar" --host 127.0.0.1 --port 18130 --project_id demo-recovery21 >"$out/emulator.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in {1..40}; do
  kill -0 "$pid"
  if grep -q 'Dev App Server is now running' "$out/emulator.log"; then break; fi
  sleep 1
done
kill -0 "$pid"
grep -q 'Dev App Server is now running' "$out/emulator.log"
cp "$(dirname "$0")/entry.cjs" "$out/candidate/entry.cjs"
cd "$out/candidate"
FIRESTORE_EMULATOR_HOST=127.0.0.1:18130 TEST_RECOVERY21_EMULATOR=1 node tests/recoverGuardianInvitation21.test.cjs
FIRESTORE_EMULATOR_HOST=127.0.0.1:18130 GCLOUD_PROJECT=demo-recovery21 node entry.cjs
