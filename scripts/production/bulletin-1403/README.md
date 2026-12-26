# Bulletin 1403 protected release kit

Review only. No production writer is enabled. The protected release gate stops before
any mutation. There is no credential, IAM, owner-shell or manual override path.

## Inputs and evidence

The only application is merge 08e0bf02e4be3dc99672313f5f1e39ef064d1993, whose
tree equals reviewed head 5bef8f5f0efc813084f3c61c5fe7542a360c6d3b. inventory.json
records all 35 merge paths as [previous SHA-256, reviewed SHA-256], with null for
absence. Only the 19 non-null public outputs go in the Hosting kit. The only
removal is /athletes/bulletin/archive.js. Its single tracked caller changes to
the shared athlete entry point. Never remove it separately or while cached
clients or live-only callers may depend on it. Preserve the complete verified
Hosting inventory and config, including Ceremonies and its absent planner.

The only callable targets are existing us-central1 Gen 2 bulletin and getMyAthlete.
receipt.json fixes both Node 22 archives and every entry. The kit uses the #1394
single-export builder. No bulk Functions deployment. Never package docs, tests,
generated app-wide lib, release tools, indexes or settings. The Firestore file in
the kit is the hash-pinned #1374 candidate with only the paraAnnouncements block
replaced. Require the actual live source to match before using it. Repository-wide
firestore.rules is not the release baseline.

For offline review run npm ci --ignore-scripts at root and under functions,
npm --prefix functions run build, then from this directory run the following
with Node 22 and Python 3.12. Use a new output directory outside the checkout.

    python3 -B kit.py /tmp/bulletin-review-kit
    python3 -B test_release.py
    node --test test_audit.cjs

The PR job also runs both Quick Messages passes and the family emulator suite.
For browser acceptance run tests/browser/bulletin-preview.cjs immediately after
functions/tests/bulletinFamily.cjs on the same clean loopback Firestore at
127.0.0.1:8187. Provide FIRESTORE_EMULATOR_HOST, CHROMIUM_PATH, NODE_PATH for
playwright-core and BULLETIN_PROOF_DIR. This uses synthetic identities and callable
transport. No production smoke posts or receipt writes.

## Protected gates

Only after a separate merge decision and approval for a protected run, the owner
raulsandoval81-maker selects main, current full confirm_head, confirm_project
sandmandashboard, mode preflight, approval BULLETIN_1403_PREFLIGHT, and blank
preflight_run and baseline_digest. The production environment must be approved
by getathleteready. First attempt only. Prior Hosting evidence is run 51873980272,
sites/sandman-main/versions/5d38e0450a8c83fd, release 1798246813490000.
The separate release gate requires the same pinned main, a successful preflight_run,
its baseline_digest and BULLETIN_1403_RELEASE with independent production review.
This gate rechecks the baseline and **stops**. It cannot publish.

## Preserved public dependencies and activation requirements

* Both public origins had 20/20 matching previous path states. Of 50 transitive
  script and stylesheet dependencies, two differed on both hosts. The live
  /assets/css/athlete-ui.css SHA-256 was
  72a0fcb7247c2a51c72c5c7b8f8238572c6a1f4d6efa6360fa2a8a84f06ef432 and
  /assets/js/f8-strength-honor-access.js was
  38f7dd1f0ca11eebeab7bcb95f5146c47426448d866d86c3f9ff20d1ca5b455c.
  Both hashes are mandatory on both origins before and after any release.
  Keep the Git manifest unchanged. Neither file may enter the overlay. Compare
  the compressed Hosting inventory hashes before and after overlay separately.
  The CSS matches the historical #1325 production pin. Its original source
  commit is unknown. OS reduced motion works, but the app-only setting leaves
  a 220 ms drawer transition. The JS matches b6e16309. Its Youth gates differ
  from #1340. Both are pre-existing differences. Bulletin refresh precedes
  Arsenal checks. Handle any policy or accessibility fixes separately.
* Require read-only server evidence for spartanSessionCall, incrementXp, xpHttp,
  createManagementXpAdjustment, resolveManagementInactivityState and
  finalizeExperienceValidation. These six functions are never release targets.
  Check the serving revision and generation-bound source archive, compiled
  export binding, handler, authoritative XP and #1340 policy bytes. Also check
  both admission services for spartanSessionCall. The hashes are from the
  pinned #1403 Node 22 build. Unknown packaging or even unrelated changes to
  these modules require separate review. Never execute production archives.
  Include revisions, generations and archive digests in the preflight baseline
  and recheck at the protected release gate. This static check cannot prove
  historical awards or runtime behavior. No policy or XP mutations are allowed.
  Never substitute a staging result. The static import scan cannot prove
  absence of dynamic or cached callers.
* The #1374 publisher recorded missing firebaserules.rulesets.create and
  firebaserules.releases.update and lacked data-reader access. No current grants
  are assumed. If any required permission, account, metadata, IAM read, archive,
  source generation, rules pointer or rollback inventory is unavailable, stop.
  Never grant roles, change invokers, or use another account as fallback.
* No production audit has run. The read-only transaction projects metadata and
  compares aggregate receipt/post update versions without logging document paths.
  Facility ordinals are snapshot-local. Possible reader loss is a conservative
  screening signal, not proof of equivalence. Require independent review of
  targeted, archived, ambiguous and unsupported identities. Preserve all legacy
  data. An active unscoped notice stops release. Never infer facility or journey.
* The merged Admin SDK publisher has no enforceable posting hold. Rules cannot
  freeze it. Older callable versions ignore the new action field and do not
  enforce the new journey constraint. A new client must never use that backend.
  Old clients may lose direct posting and selected-athlete views may be incomplete.
  Require a verified posting hold, caller inventory, cache drain, staged identity
  tests and a reviewed activation implementation before any production write.

## Cutover and rollback contract for later review

Rehearse with the pinned kit on isolated fixtures. In a separately authorized
window verify a fresh unchanged head, Hosting version, two immutable source
generations, rollback archives, IAM/config and rules source before each step.
Under a proven hold install restrictive rules first, confirm Coach collection
reads and writes fail and active Admin oversight survives. Update only existing
getMyAthlete then bulletin via source-only patches. Drain old revisions and
verify 100% traffic, unchanged IAM/config and all other exports. Verify old/new
clients, then promote only the 19 writes plus one retirement together. Compare
both origins against the candidate hashes and all untouched inventory. Check
Parent, Youth, Teen, Adult and Coach drawers, badge counts, archive, Quick
Messages, Schedule, Family Resources and read notifications on staging. Recheck
aggregate receipt and notice version digests before lifting the hold. Production
verification must not mark a notice read or send a test post.

On an uncertain response stop, inspect operation and pointers, never retry blind.
The prior finalized Hosting version and config, exact original ruleset and
generation-verified callable archives are recovery evidence. They are not blanket
rollback authorization. Keep restrictive rules. Do not restore the old reader
or broad Coach access against scoped data. Revert Hosting only if old-client
compatibility and all dependencies are proven under hold. Otherwise keep posting
closed, preserve data and require a separately reviewed forward correction.

## One protected diagnostic

After independent merge approval, use GitHub Actions → Bulletin 1403 protected
release preparation → Run workflow. The dispatch account is raulsandoval81-maker.
Choose main and enter the following inputs.

| Input | Value |
| --- | --- |
| mode | diagnostic |
| confirm_project | sandmandashboard |
| confirm_head | Full 40-character current main SHA containing this diagnostic |
| approval | BULLETIN_1403_DIAGNOSTIC |
| preflight_run | Leave empty |
| baseline_digest | Leave empty |

Use a fresh dispatch, attempt 1. The production reviewer getathleteready must
approve independently. Never approve an older waiting run for this purpose.
Owner, checkout, reviewed kit, authentication and project identity are required
before collecting private evidence. Preflight and release still require public
hash verification before authentication. Diagnostic checks those same public
paths during collection so a failed public request cannot hide independent checks.

Read the protected job's final step. JSON lines report PASS, BLOCK, UNKNOWN
or OBSERVED. The last activation BLOCK and nonzero exit are intentional.
A missing final activation line means collection was incomplete. A diagnostic
can never qualify as a preflight or authorize activation. No diagnostic data
is uploaded. A read failure means evidence is unavailable, never an empty result.

Review every extra public script or markup path. Literal matching covers the
20 Hosting targets including archive.js, resolving relative strings against
the caller path on both origins. No literal found cannot exclude dynamic URLs,
cached clients or indirect calls. Unreadable responses are unknown. Neither
case clears a caller. Read aggregate facility counts only. Account identifiers,
source bodies and raw exceptions stay out of diagnostic logs. Posting remains
uncontrolled by the pinned Admin SDK publisher and cached-client drain remains
unverified. Keep both blockers until separately reviewed technical evidence exists.

Offline tests also include python3 -B test_diagnostic.py in this directory.
