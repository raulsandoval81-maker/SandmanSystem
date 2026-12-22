# Recover the existing #1208 staging timer

The staging workflow accepts only merged PR #1208 at `02ec78bf697f58269cbb9b6e7de78b477313de70`. It still builds the exact tested PR head `5b7dee5b97ef7b6893bc631938bcec95a83dfa37`, never the merge commit or a floating branch.

Keep the run #64 journal as historical evidence. Run #64 is source evidence only. The recovery uses the already deployed revision and generation and never creates or deletes a function.

1. After this PR is reviewed and merged, dispatch `session-xp-1208-recover` on main with project `sandman-combat-staging` and confirmation `SESSION_XP_1208_STAGE_INSTALL`. Approve preparation only.
2. When the final job is waiting, use the authenticated staging-owner Cloud Shell and the fresh run's trusted main checkout.

   ```sh
   python3 scripts/releases/honor-1129/session-xp-1208-admin-timer.py recover sandman-combat-staging RUN_ID /tmp/new-recovery-journal.jsonl
   ```

   If resuming the paused job left by run `49898049047`, **do not use `recover`**. Use the reviewed and merged staging recovery script with the interrupted run's original journal and a new journal path. `RUN_ID` must have fresh protected preparation and a waiting final job. Use the original run only if it still meets both conditions.

   ```sh
   python3 scripts/releases/honor-1129/session-xp-1208-admin-timer.py resume-existing sandman-combat-staging RUN_ID ORIGINAL_JOURNAL NEW_JOURNAL
   ```

   Resumption requires the exact one-entry interrupted journal, the expected timer and rollback evidence, and the exact paused job with no existing invoker binding. Scheduler may serialize the same target with one trailing slash; the OIDC audience must still match the function URI exactly. Resumption does not create, pause, resume, patch, or delete a Scheduler job. It records a new journal and adds only the previously approved staging invoker.

   For a new recovery with no job, use a new journal path. The command checks the run #64 package, the resolved source generation, both rollback archives, the Hosting rollback version, Rules, and idle settings. It creates the four-hour UTC job, verifies it is paused, adds the existing scheduler invoker, and verifies both again.
3. Only after the command reports `PRIVATE_TIMER_VERIFIED_PAUSED`, approve the final staging job with the exact comment `PRIVATE_TIMER_VERIFIED_PAUSED`. The job checks the approval history and repeats its live checks before publishing.
4. For a completed recovery only, use `rollback sandman-combat-staging - /tmp/new-recovery-journal.jsonl` with the same script. It removes only the recorded invoker and job after live checks. Preserve both journals. If any write is uncertain, stop and reconcile before retrying or rolling back.

## Staging-owner synthetic acceptance (not an install)

Use this path only after separate approval to run the live staging test. Do not rerun the previous GitHub job. It uses a different account. The owner tool requires the existing, verified staging-owner `gcloud` session and an existing GitHub sign-in for read-only install evidence; do not create a key, change IAM, or export credentials. The GitHub Actions installer and acceptance gates are unchanged.

1. Start in a fresh, clean HTTPS checkout of the reviewed main commit in Cloud Shell. Verify its full SHA against the reviewed merge before installing dependencies. Use Node 22 and the checked-in lockfile; use `/tmp` if the home filesystem is near quota.
2. From the repo root run dependency installation with lifecycle scripts disabled, then the offline tests:

   ```sh
   npm ci --prefix functions --ignore-scripts --no-audit --no-fund
   node --test functions/tests/session-xp-1208-live-acceptance.test.mjs
   ```

3. After separate go-ahead and with no competing staging acceptance underway, replace `REVIEWED_MERGE_SHA` with the full reviewed merge SHA. Keep the receipt in a private new directory and run once:

   ```sh
   work="$(mktemp -d /tmp/xp1208-owner.XXXXXX)"
   printf 'Hold on to the acceptance receipt: %s/receipt.json\n' "$work"
   TEST_PROJECT=sandman-combat-staging \
     TEST_CONFIRMATION=SESSION_XP_1208_OWNER_SYNTHETIC_ONLY \
     XP1208_OWNER_REVIEWED_SHA=REVIEWED_MERGE_SHA \
     XP1208_ACCEPTANCE_RECEIPT="$work/receipt.json" \
     node functions/scripts/session-xp-1208-live-acceptance.mjs --staging-owner
   ```

The script rechecks the clean, current `main` checkout, verifies the exact protected install receipt and its hash, verifies the live staging-only boundary, checks existing permissions, and requires the exact timer source and paused scheduler with no active pilot. It creates only temporary test records. Manual dispatch does not resume the schedule. The same award and cleanup checks apply as in CI. No deploy, IAM change, or production access is part of this procedure.

A pass requires `PASS_STAGING_SYNTHETIC_XP_ACCEPTANCE_PILOT_OFF` in the receipt. On any failure, interruption, or ambiguous result, preserve the receipt, stop, and reconcile the single attempt before another run. Do not recreate the timer, resume scheduling, or delete uncertain records.

## Reconcile the two interrupted Cloud Shell attempts (do not rerun)

The only allowed runs are `1797460592512366048` and `1797460688747195126`. Preserve both original receipts. Operational approval for a preview is separate from approval to delete. Do not run these commands at the same time as another staging acceptance or timer operation.

Use the Cloud Shell prerequisites above, with a new clean HTTPS checkout matching the exact reviewed current main SHA, Node 22, and the existing owner sign-in. Run both offline Node test files. From the repo root, prepare the **read-only preview** (replace `REVIEWED_MERGE_SHA` with the full reviewed merge SHA):

```bash
out="$(mktemp -d /tmp/xp1208-cleanup.XXXXXX)"
env -u GCE_METADATA_HOST TEST_PROJECT=sandman-combat-staging \
  TEST_CONFIRMATION=SESSION_XP_1208_OWNER_SYNTHETIC_ONLY \
  XP1208_OWNER_REVIEWED_SHA=REVIEWED_MERGE_SHA \
  XP1208_ACCEPTANCE_RECEIPT="$out/preview.json" \
  XP1208_CLEANUP_CONFIRMATION=PREVIEW_XP1208_TWO_STAGING_RUNS \
  node functions/scripts/session-xp-1208-live-acceptance.mjs --staging-owner-cleanup-preview
```

Review the complete preview receipt before any writes. It lists exact known staging fixtures and related records found under the two synthetic namespaces. The digest binds the reviewed checkout, document versions, and synthetic Auth account creation timestamps. Unknown child collections, conflicting ownership, any active pilot, or a changed scheduler/timer stop the operation.

Only after separate explicit approval for the exact preview, use a **new receipt path** with `--staging-owner-cleanup-apply`, `XP1208_CLEANUP_CONFIRMATION=DELETE_XP1208_TWO_STAGING_RUNS`, and `XP1208_CLEANUP_APPROVED_SHA256` set to the approved preview digest. Apply is locked until 23:50 UTC on December 16, 2026, to let any outstanding scheduler request expire. Apply rechecks the inventory and uses Firestore update-time preconditions on the exact deletes. Firebase Auth and Firestore cannot commit together; preserve the apply receipt and stop if the process is interrupted or does not report `PASS_STAGING_CLEANUP_VERIFIED`. Do not rerun the acceptance test or use any wildcard deletion.

## Owner-only scheduler acceptance window

The December 16 audit logs showed `RunJob` rejected with code 9 because the private job was paused. Those requests never dispatched the timer. The two old synthetic runs were cleaned up and read back empty. The old CI and owner live acceptance paths are blocked before staging work; cleanup preview/apply are unchanged.

A separately approved owner test must use `--staging-owner-scheduler-window` and `XP1208_SCHEDULER_WINDOW_CONFIRMATION=SESSION_XP_1208_ONE_STAGING_SCHEDULER_TEST` with the existing owner settings, a fresh private receipt, and the exact cleanup receipt at `/tmp/xp1208-refresh.js6bjo/apply.json`. The existing IAM permissions must include `cloudscheduler.jobs.enable` and `cloudscheduler.jobs.pause` before any fixture is created. No permissions are granted by the tool.

The test uses only the pinned staging job and newly created fictional athletes. For the initial race and replay it opens two short, separate enabled windows away from the four-hour UTC boundaries. Before dispatching it verifies the actual next normal execution is the distant pinned UTC boundary, with no retry attempts configured. Each window sends exactly one manual request and re-pauses in its failure/success path. Application-level verification, paused readback, pilot removal, and fixture readback are required for a passing receipt. No schedule or IAM configuration changes are made, and production is not reachable.

If the shell is killed or a network failure prevents confirmed pause, treat the newest receipt as uncertain. Do not retry or assume local cleanup ran: first reconcile the exact staging job state and the run's own pilot and fixture records. A lost process cannot guarantee a remote pause.

The first enabled-window dispatch returned HTTP 200 and the job was re-paused, but the test stopped before its initial award checks passed. The diagnostic receipt now saves all synthetic cases at each checkpoint before cleanup: lane, case, receipt count, allowed and observed award modes and amounts, and whether the Honor text was preserved. It does not save record identifiers, raw errors, transcript text, credentials, or the underlying receipts. Do not overwrite a prior receipt or start a fresh live run without separate authorization.
