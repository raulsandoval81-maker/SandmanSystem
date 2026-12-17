# Honor coach review #1221: narrow release preflight

This tooling performs **read-only cloud calls and local file creation**. It does not deploy, write Firestore or Auth records, change IAM, alter Cloud Scheduler, or run the separate #1208 cleanup. Only the exact #1221 reviewed app bytes are eligible. An installed baseline that differs from the expected pre-fix handler or page must be reconciled before any release; do not substitute a current main Functions build.

## Operator preflight, after separate approval

Use the reviewed tooling checkout with both application commits from `candidate.json` available locally, Node 22 and the checked-in dependency lock. From the repository root:

```bash
npm ci --prefix functions --ignore-scripts --no-audit --no-fund
npm --prefix functions run build
node --test functions/tests/honorReviewReconciliationPolicy.test.cjs
python3 -m unittest discover -s scripts/releases/honor-review-1221 -p 'test_*.py'
```

Run the staged and live baselines separately under the existing project-authorized identity. Example for staging only:

```bash
root="$(mktemp -d /tmp/honor-review-preflight.XXXXXX)"
python3 scripts/releases/honor-review-1221/preflight.py staging sandman-combat-staging "$root/output"
```

Production baseline capture is a separate read-only operation using `production sandmandashboard` and a fresh private output directory. The tool records the generation-pinned active `xpHttp` source, saves that original ZIP, and checks the function did not change during capture. It verifies the active finalized Hosting rollback version and inventories every file; it checks the two existing CDN byte sequences against the pre-fix blobs. It then produces a local package containing the single-export `xpHttp` ZIP and only the two Coach Honor Hosting files. Within the ZIP only the handler, reconciliation policy, and (if absent) its pinned pure Honor identity helper can change. It retains the live award engine and all unrelated archive members. Do not share the raw archives in chat or commit them.

The production review JavaScript has a different live baseline from staging. Fetch the exact historical commit with `git fetch --depth 1 origin f0443bfa8a585b3ca8e1389f61501ea7902c1c06` if it is not already present, in addition to the base and candidate commits required above. Production preflight checks that historical blob and its SHA-256 before requiring an exact match on the CDN. It derives the production JavaScript from the reviewed #1221 asset by removing only the auto-awarded card and the special case that shows automatically closed reviews. It pins the resulting bytes and retains the signed-in coach fix, existing-XP closure, and the transaction guard against editing an already-closed record. No scheduler, pilot, award engine or staging package change is included.

A passing receipt verifies visible rollback inputs, not rollback permissions or a completed rollback. No command here publishes the artifacts or mutates staging or production. Check the baseline again immediately before any separately approved publication, and stop on drift.

## Synthetic staging acceptance to run separately, once the scoped staging candidate is approved and installed

Use a dedicated fictional staging athlete and an authorized Coach. Do not use a real member, the two interrupted #1208 fixtures, or the staging pilot. Keep Scheduler paused. The eventual release must publish the server first, verify the new close-only action, and only then publish the two page assets. On rollback, restore Hosting first, then restore the original `xpHttp` archive, verifying both against the preflight receipt.

With synthetic records established via a separately approved fixture procedure, collect before/after review status, XP receipt identity/amount, archive digest and athlete XP balance for these cases:

1. Pending Honor review with matching existing +5 receipt and closed archive: press **Close with existing XP**. Verify the signed-in coach is saved, status closes, and the existing receipt, archive, XP balance, ledger count and scheduler are unchanged.
2. Repeat the same close-only request: no second update or award. A changed submission, revision hold, mismatch or missing receipt must fail without edits. An unauthorized or out-of-scope Coach must be rejected before writes.
3. Verify ordinary signed-in review still records the authenticated coach and an eligible fictional award still behaves as before. Never reuse any award from production for this check.

When all checks pass and fixtures are accounted for, bring the staging evidence and captured rollback versions to Coach before requesting a production release. This is separate from any #1208 automatic XP enablement.

## Exact staging installer (separate authorization required)

This installer is pinned to the successful staging receipt `staging-baseline.json`. A different successful preflight is not interchangeable. Before execution, verify the checkout is reviewed clean current main, there is no other staging release or acceptance running, keep the private preflight output, use the existing staging owner login, and separately authorize **one** install and synthetic acceptance. Use Node 22 with pinned dependencies installed. Do not grant IAM or create credentials. The scheduler must already be paused and the award pilot absent.

The operator runs this from repo root with the actual reviewed tooling merge SHA, existing private package directory under `/tmp`, and a new journal path under `/tmp`:

```bash
python3 scripts/releases/honor-review-1221/stage-install.py \
  sandman-combat-staging HONOR_1221_STAGE_ONLY_INSTALL_AND_TEST \
  REVIEWED_TOOLING_MERGE_SHA /tmp/CONFIRMED_PREFLIGHT/output /tmp/NEW_DIRECTORY/honor-install.jsonl
```

The script checks original package and rollback hashes and staging backend and Hosting baselines. It updates only `xpHttp`, verifies the source archive on the active revision, then seeds one uniquely named fictional coach and one fictional athlete with a matching already-recorded +5 receipt and archived review. It tests the signed-in close-only request, replay, and lack of change to XP balance, receipt, archive and XP ledgers. The script verifies its own fixture cleanup before creating and publishing the two-file Hosting overlay. This API acceptance does not replace an interactive Coach page check.

A pass requires `PASS_HONOR_1221_STAGING_ONLY` in the install journal and `PASS_EXISTING_FIVE_XP_NO_NEW_AWARD_AND_CLEAN` in its private acceptance receipt. Any other result is **stop and reconcile**. No automatic retry or blind rollback occurs. If the backend changed but the test did not pass, the Hosting step did not run; reconcile the active source and the acceptance receipt before authorizing a rollback. If Hosting was published, restore the pinned prior Hosting version before restoring the pinned backend archive, under a separately authorized guarded rollback. Do not use these scripts on production. No auto-XP scheduler run, resume, or cleanup of prior attempts is part of this installer.

## Resume from the verified staging backend, without reinstalling

The one supported resume is the prior staging install at `/tmp/honor1221-install.qP47Xw/honor-install.jsonl`. Its server revision `xphttp-00006-luv` was verified before a journal-order error stopped the test before it created a receipt or records. Preserve that journal. Do not rerun the original install.

After the resume tooling is reviewed, merged, **and separately authorized for one attempt**, provide the exact passed preflight directory and the reviewed tooling merge SHA in the same owner's staging Cloud Shell:

```bash
python3 scripts/releases/honor-review-1221/stage-install.py \
  sandman-combat-staging HONOR_1221_STAGE_ONLY_RESUME_TEST \
  REVIEWED_TOOLING_MERGE_SHA /tmp/CONFIRMED_PREFLIGHT/output \
  /tmp/honor1221-install.qP47Xw/honor-resume.jsonl \
  /tmp/honor1221-install.qP47Xw/honor-install.jsonl
```

It verifies the exact previous journal, missing previous test receipt, present deployed source bytes, original rollback ZIP, unchanged Hosting, and paused scheduler. It cannot upload or patch the function on this path. It writes a new journal, runs only the isolated signed-in test, and publishes the two page files only after the test and fixture cleanup succeed. Run `node --test functions/tests/honor-1221-staging-journal.test.mjs` in addition to the Python tests. Any stop or drift requires reconciliation; do not replace or delete existing journals.

## Production Honor install and rollback, each separately authorized

Production preflight passed for `sandmandashboard`, prior `xphttp-00156-can`, and Hosting version `ecc817a809d69347`. Preserve the original private package at `/tmp/honor1221-prod.xVrroG/output` and the Cloud Shell session. The exact pins are in `production-baseline.json`. A different receipt or a changed live baseline requires review, not repinning or bypassing the guard. These scripts do not create test athletes or edit live reviews.

Use the existing production-authorized owner Cloud Shell with `gh`, `gcloud`, and Python 3 with `requests`. Use a clean checkout of the exact separately reviewed and merged tooling commit, which must still be current `main`. After separate authorization for one install, run from that checkout:

```bash
python3 -B scripts/releases/honor-review-1221/production-install.py sandmandashboard \
  HONOR_1221_PRODUCTION_INSTALL_ONLY REVIEWED_TOOLING_MERGE /tmp/honor1221-prod.xVrroG/output
```

The installer checks the local package, permissions, active revision, prior source bytes, Hosting inventory and CDN on both domains. It stages an inactive Hosting version, replaces only the source of the existing `xpHttp` function, verifies its serving bytes and settings, and verifies signed-out denial before publishing exactly the two Honor files. It verifies both CDN readbacks and reports `PASS_HONOR_1221_PRODUCTION_RELEASE_ONLY`. This is not a signed-in production acceptance test; that is separate. No scheduler, IAM, Firebase Rules, Auth, Firestore, XP engine, athlete record, or other function write is in scope.

On a stop, preserve the install journal next to `output` and reconcile current state read-only. **Do not rerun and do not automatically roll back.** The separate rollback command (same arguments except `HONOR_1221_PRODUCTION_ROLLBACK_ONLY`) is for the exact verified installer-created revision and, if published, that exact Hosting release. It refuses unknown or newer live state and an uncertain Hosting switch. It restores the pinned prior Hosting version first if needed, then restores the pinned source using a new Functions revision. Both are verified; uncertain outcomes require read-only reconciliation.

### One exact pre-update resume

The interrupted production attempt recorded only the install start and creation/verification of inactive Hosting version `75ac48e1e9bdb5dc`. The operator stopped it; the active function and Hosting versions matched the original preflight. Preserve that original journal. After the recovery tooling is reviewed, merged, and separately authorized for one attempt, use the existing Cloud Shell checkout updated to the reviewed merge and the **same** preflight output. Do not rerun the original install mode.

```bash
python3 -B scripts/releases/honor-review-1221/production-install.py sandmandashboard \
  HONOR_1221_PRODUCTION_RESUME_ONLY REVIEWED_RECOVERY_MERGE /tmp/honor1221-prod.xVrroG/output
```

The resume checks the exact prior journal and refuses another running installer. It reuses the inactive version only if its config and complete inventory match the overlay calculated from the currently active, pinned rollback version and the two reviewed files. Read-only checkpoints have named start/pass lines and elapsed deadlines; the candidate inventory has a 120-second deadline. Neither live write starts until the preceding checks pass. The new journal is `honor-production-resume.jsonl`; keep both journals. Any unexpected result means stop, do not retry. A rollback remains a separate authorization and reads the resume journal if one exists.

### Read-only Hosting connection probe

The first resume stopped at the active Hosting inventory with a connection error, before any write or resume journal. Use the original output and exact reviewed checkout. To verify both Hosting versions using the same read-only HTTP transport that passed preflight:

```bash
python3 -B scripts/releases/honor-review-1221/production-install.py sandmandashboard \
  HONOR_1221_PRODUCTION_HOSTING_READ_ONLY REVIEWED_TOOLING_MERGE /tmp/honor1221-prod.xVrroG/output
```

Look for `PASS_HONOR_PRODUCTION_HOSTING_READ_ONLY`. The probe checks the active pointer twice, the complete rollback inventory, and the complete expected candidate inventory, and names each page before requesting it. It cannot initialize a release writer or open a journal. A connection failure or mismatch is a stop, not a reason to deploy or loosen checks. A passed read-only probe is not permission to resume.
