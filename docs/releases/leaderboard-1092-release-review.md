# Leaderboard #1092: staging-only release review

**Not dispatchable.** This draft locks the release scope and verifies the package offline. It does not add a workflow, grant permissions, merge the app PR, or deploy. The source is the reviewed #1092 head. [Read-only run #612](https://github.com/raulsandoval81-maker/SandmanSystem/actions/runs/47898437541/job/146907220440) verified staging Hosting release `1796572823556000`, finalized rollback version `7de3363500c5c56c`, and an absent `getAthleteLeaderboard` in us-central1. It did not prove deployer, build, runtime, or browser transport readiness.

Build with the existing [package runbook](leaderboard-1092-staging.md), then run:

```sh
node scripts/staging/leaderboard-1092-release-review.mjs <package-directory> <approved-baseline-receipt.json>
```

The check pins all eight package files including the three Hosting files, rejects extra files or mismatched bytes, and checks the receipt's target and rollback baseline. Run logs are the evidence source; a locally supplied receipt is not proof of current remote state or authorization to deploy.

## Execution order, only after separate approvals

1. Verify the intended existing deployer, build and runtime identities and authorized staging browser transport. Confirm the runtime can perform its exact authorized reads only in staging. #612 authenticated a metadata reader; do not assume it can create a callable. The prior Sprint 1 bootstrap handled browser transport separately. If the proposed route requires an IAM grant or a change to the app's access controls, stop and request a separate decision. Confirm existing authorized staging Youth and Teen test accounts with verified groups; never create accounts under this approval.
2. After approval of the reviewed app source and the staging reviewer gate, re-read the staging live release, current config, complete file inventory and callable metadata. Capture config and inventory digests, require the pinned Hosting release and rollback version, and require the function still absent. Stop on drift.
3. With separately authorized execution, use an **atomic create-only** operation for the single Node 22 callable in the pinned project and region using only the isolated source package. Never update another or existing service. Record the operation immediately. Verify the exact new function, runtime and approved app-auth transport. Use a signed-out test to verify the callable itself rejects unauthenticated requests before Hosting is changed. If create or transport fails or is uncertain, stop before Hosting; inspect without retrying or changing permissions.
4. Overlay just the three pinned files on the current staging Hosting version. Do not deploy a directory containing only the overlay as the website root. Recheck drift immediately before publishing, retain the prior finalized version, and verify every unrelated file and the config remained unchanged. If the callable was created but Hosting or acceptance failed, report the partial result rather than deleting or rolling back without approval.
5. Use the linked runbook's signed-in Youth and Teen checks: correct roster grouping and rankings, filters and own position, no full roster data or private fields from other records, and signed-out rejection. Report unavailable legacy coverage explicitly. Keep the drawer, XP, Firestore rules, production and other callables untouched.
