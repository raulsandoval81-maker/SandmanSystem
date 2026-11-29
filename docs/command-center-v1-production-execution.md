# Command Center V1 production execution

## Scope and authority

Application commit: `23b910d9c1a2d7ddf6c829be505725a4d16862b6`. Use the original GitHub artifact ZIP for package `15327576547` and baseline `15317773462`. Re-zipping extracted files changes the verified digest. The operator is the existing production Owner, `raulsandoval81@gmail.com`, using an authenticated Google Cloud CLI and GitHub CLI that can read this repository. Keep operator credentials in that session.

The runner requires project `sandmandashboard`, site `sandman-main`, and the recorded runtime and build identity `889326401061-compute@developer.gserviceaccount.com`. It checks live access before writes and checks the actual Cloud Build identity and runtime configuration after creation. Treat any inability to confirm access as a stop condition.

## Execute once

1. Check out the reviewed, merged execution commit on a clean checkout with the pinned application commit available. Download the two original artifact ZIPs with authenticated GitHub access.
2. Run the operator check without `--deploy`. Preserve the JSON Lines receipt.

   ```bash
   python3 scripts/production/execute-command-center-v1-production.py \
     --baseline baseline-15317773462.zip --package operator-15327576547.zip \
     --evidence command-center-operator-preflight.jsonl
   ```

3. After the operator check passes, dispatch **Command Center V1 production execution approval** from `main` with `APPROVE_COMMAND_CENTER_V1_PRODUCTION_PACKAGE_15327576547`. The existing GitHub `production` reviewer must approve. The job records approval for the exact checkout and performs no cloud mutations.
4. In the same operator session and checkout, invoke the runner with the successful protected run ID and a fresh receipt path.

   ```bash
   python3 scripts/production/execute-command-center-v1-production.py \
     --baseline baseline-15317773462.zip --package operator-15327576547.zip \
     --evidence command-center-production-release.jsonl --deploy PROTECTED_RUN_ID
   ```

## Failure and rollback

Preserve the receipt and stop at the first failure. Do not rerun, automatically roll back, or redeploy existing Functions. Check the last recorded stage and use read-only resource inspection to establish which operations landed. In particular, an API failure after submission can leave a pending or completed mutation.

The rollback anchors are the pinned preflight Firestore ruleset and Hosting version, which the runner revalidates before publication. A rollback requires separate approval. Verify that each live Rules or Hosting pointer still equals this release's recorded target before restoring the pinned prior pointer. If any pointer differs, stop. If Function removal is explicitly authorized, verify resource name, labels, original absence, and recorded creation operation for each Command Center target before deleting only that target. Never alter Founder authorization, existing production records, or any of the original 129 Functions as part of rollback.

## Live acceptance before closing V1

Preserve the successful deployment receipt with the approval run, creation operations, build IDs, Rules and Hosting release IDs, and 132-Function inventory. Sign in with the existing Founder account through normal Admin OS sign-in. Verify Command Center navigation, nine-module loading, read-only project persistence across reloads, and evidence-required behavior using an already authorized acceptance record or a separately approved test record. Verify signed-out denial for the three callables and signed-in non-Founder denial with an existing authorized test identity. Check the five existing operating system entry points and authorized navigation without changing athlete, enrollment, or billing records. Record PASS, FAIL or NOT RUN for each check. Close V1 only after every required acceptance check passes.
