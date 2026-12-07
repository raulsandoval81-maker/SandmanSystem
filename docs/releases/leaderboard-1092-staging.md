# Athlete Leaderboard #1092: staging package and acceptance

**Status: offline package only.** Nothing here dispatches a job or deploys anything. The existing environment reviewer gate remains unchanged. The candidate is [PR #1092](https://github.com/raulsandoval81-maker/SandmanSystem/pull/1092), exact reviewed head `87e4d01b680881200dc096ad3cf9035ec58531da`. If the reviewed bytes change, stop and update the reviewed package instead of using a new ref silently.

## Package and verify

From an exact candidate checkout with lockfile-installed Functions dependencies, run this draft's script:

```sh
node scripts/staging/leaderboard-1092-package.mjs <candidate-checkout> sandman-combat-staging
```

The command checks every input against its pinned Git blob hash, compiles the callable in isolation, and reports a fresh temporary directory with a SHA-256 receipt. It includes only:

- Gen 2 Node 22 callable `getAthleteLeaderboard`, with its scoring module and locked dependencies. The entry exports only the one callable and refuses to load outside the staging project. Use the existing authorized staging runtime; the package does not assign identities or grant permissions.
- Hosting overlay: `/athletes/leaderboard/leaderboard.app.js`, `/athletes/leaderboard/teen/index.html`, and `/athletes/leaderboard/youth/index.html`. The overlay is not a complete Hosting site; never publish it as a site root.

No deploy manifest, Firestore rules, athlete records, or other public pages are included. The receipt is **not** a staging deployment or acceptance receipt.

## Read-only baseline (separate approval required to merge and dispatch)

Use the **Controlled exact-SHA staging release** workflow on `main` after the draft is separately approved and merged. Select release ID `leaderboard-1092`, action `athlete-os-compare-readonly`, and confirm project `sandman-combat-staging`. Enter the exact workflow merge SHA in the exact staging SHA field and leave deployment approval empty. The existing `staging` reviewer gate applies. The run log will emit one JSON staging baseline with the active Hosting release, the finalized version to retain for rollback, and whether the callable already exists. It will not write to Firebase, run the old deployer comparison, or test an athlete account. Do not treat this evidence as approval to deploy.

## Before a staging write

1. Verify the candidate and package hashes using trusted tooling. Using the existing controlled staging path with the `staging` environment reviewer gate, capture the current Hosting release, rollback version, file inventory and configuration; verify the staging project and Hosting site are both `sandman-combat-staging`. Stop on baseline drift, permissions failure, or an unexpected callable baseline.
2. Obtain separate approval for the new staging callable bootstrap if absent, the exact Hosting overlay, and the signed-in verification. A new callable is not a routine update. Preserve the existing identity and review protections. If the approved deployment path cannot create it or a needed permission is missing, stop; do not change IAM, weaken rules, or substitute another workflow identity.
3. Once separately authorized, publish only the one callable and three page files under the protected staging path, overlaying the current Hosting release without changing its config or other files. Verify all three served assets against the receipt and confirm the callable targets the approved staging project and runtime. Record the previous Hosting version and the callable's verified prior state before any writes. Do not perform a rollback without approval.

## Signed-in acceptance

Use only already approved staging accounts: at least one Youth and one Teen with a verified assigned group and known standings. Verify the staging identity and project before sign-in; never use production credentials or records. If suitable staging accounts, expected group data, or a verified legacy membership are missing, report the missing coverage. This draft does not authorize creating accounts or editing fixtures.

- On each age-specific route, verify the standings, own rank, and next target agree with expected data for that account; exercise tier/overall, discipline and score filters. Ensure another age group or location does not appear in returned standings. Check the narrow response schema: displayed ranking fields and own position/breakdown only, with no other athlete IDs, private names or roster documents. Check the browser no longer lists athlete documents to render the board.
- Confirm a signed-out browser does not receive standings. Use only authorized staging fixtures for ownership and group-boundary acceptance; report counts/pass/fail without saving any tokens, names, or athlete data in artifacts.
- Check the existing record shape for a legacy registration in staging: missing both location and academy must fail closed. Do not guess a cohort or change a record to make the check pass.
- Use the existing diagnostic runner only as a reference. If adapting workflow-controlled browser verification, add only the exact staging callable to its network allowlist, under separate review. Leave its other network restrictions intact.

Stop after the signed-in evidence. Production, the drawer contrast draft, XP writes, and all other callables are out of scope.
