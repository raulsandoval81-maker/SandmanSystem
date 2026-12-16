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

A passing receipt verifies visible rollback inputs, not rollback permissions or a completed rollback. No command here publishes the artifacts or mutates staging or production. Check the baseline again immediately before any separately approved publication, and stop on drift.

## Synthetic staging acceptance to run separately, once the scoped staging candidate is approved and installed

Use a dedicated fictional staging athlete and an authorized Coach. Do not use a real member, the two interrupted #1208 fixtures, or the staging pilot. Keep Scheduler paused. The eventual release must publish the server first, verify the new close-only action, and only then publish the two page assets. On rollback, restore Hosting first, then restore the original `xpHttp` archive, verifying both against the preflight receipt.

With synthetic records established via a separately approved fixture procedure, collect before/after review status, XP receipt identity/amount, archive digest and athlete XP balance for these cases:

1. Pending Honor review with matching existing +5 receipt and closed archive: press **Close with existing XP**. Verify the signed-in coach is saved, status closes, and the existing receipt, archive, XP balance, ledger count and scheduler are unchanged.
2. Repeat the same close-only request: no second update or award. A changed submission, revision hold, mismatch or missing receipt must fail without edits. An unauthorized or out-of-scope Coach must be rejected before writes.
3. Verify ordinary signed-in review still records the authenticated coach and an eligible fictional award still behaves as before. Never reuse any award from production for this check.

When all checks pass and fixtures are accounted for, bring the staging evidence and captured rollback versions to Coach before requesting a production release. This is separate from any #1208 automatic XP enablement.
