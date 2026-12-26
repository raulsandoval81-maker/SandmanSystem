# Bulletin 1403 protected release kit

Review only. No production writer is enabled. The protected release gate stops before
any mutation. There is no credential, IAM, owner-shell or manual override path.

## Inputs and evidence

## Coordinated candidate for owner review

Diagnostic [51905295767](https://github.com/raulsandoval81-maker/SandmanSystem/actions/runs/51905295767)
is the production reference. live.json pins its 3,212-file Hosting inventory
digest, four live-only scripts, 143-function inventory digest, both rollback
archives and the six unchanged Youth and XP revisions. Re-read serving traffic,
generation and archive bytes before relying on those pins. No data was exported.

The application merge 08e0bf02e4be3dc99672313f5f1e39ef064d1993 matches reviewed
head 5bef8f5f0efc813084f3c61c5fe7542a360c6d3b. inventory.json records all 35
merge paths and Git hashes. Apply only the 19 non-null public outputs (16 edits,
3 additions). Defer the Git deletion. Keep /athletes/bulletin/archive.js at
d18f56484e94b68cfce7e8acb3b1360463a3ad7022fba003db014411aa1f7091.
The old HTML imports it. No cache expiry or dynamic caller evidence authorizes
removal. Preserve all live-only entries and both earlier dependency pins, the
Hosting configuration, Ceremonies and the absent planner. A new path or digest
requires fresh review. Both domains must pass 74 comparisons each.

The only callable targets are existing us-central1 Gen 2 bulletin and getMyAthlete.
receipt.json fixes both Node 22 archives and the temporary held Bulletin variant. The kit uses the #1394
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
For the coordinated rehearsal, start Firestore emulator 1.19.8 on loopback port
8187 in an isolated environment. From this directory run

    FIRESTORE_EMULATOR_HOST=127.0.0.1:8187 python3 -B rehearse.py /tmp/bulletin-review-kit

Only synthetic demo projects are used. The positive control loads the old
Rules separately. The second project loads the actual isolated Rules candidate.
The rehearsal imports both single-export packages, the held variant and the
cached archive module against historical and candidate public imports.
Sign-in, DOM, callable transport and Hosting views are simulated locally.
Package membership and hashes are checked before extraction. Neither callable
contains Youth gate, admission or XP service modules. The only changed member
of held-bulletin.zip is bulletinPublisher.js, replaced by held-publisher.cjs.
Its only permitted action is the authenticated facility lookup. All other
actions fail unavailable. No environment flag or request can enable posting.
Announcement reads and receipt paths use the same reviewed scoped reader.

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
  Require exact live.json equality for revision, generation, entire archive
  and 20 inspected module hashes. The #1340 comparison stays visible in
  diagnostic mode as a separate policy discrepancy. It is not authority to
  replace these older functions. Any production drift blocks the candidate.
  Recheck these witnesses after each phase. No Youth or XP action is authorized.
* The facility audit failed to return evidence in 51905295767. Treat coverage
  and visibility as unknown. A successful audit is required before cutover,
  again after the hold is established and before lifting it. Use the same
  aggregate-only read transaction. Reconcile any post or receipt digest change.
  Facility ordinals are snapshot-local. Possible reader loss is a conservative
  screening signal, not proof of equivalence. Require independent review of
  targeted, archived, ambiguous and unsupported identities. Preserve all legacy
  data. An active unscoped notice stops release. Never infer facility or journey.
## Owner permission plan, no grants in this PR

The protected principal is github-action-1258739245@sandmandashboard.iam.gserviceaccount.com.
Have the project's IAM owner review two distinct, time-limited custom roles.
Use existing authorized access where already sufficient. This PR never edits
bindings, creates roles or substitutes credentials.

| Purpose | Minimum requested permission set | Limit |
| --- | --- | --- |
| Read current Rules release and source | firebaserules.releases.get, firebaserules.rulesets.get | Already verified in the diagnostic |
| Create reviewed ruleset and move existing release | firebaserules.rulesets.create, firebaserules.releases.update | Missing. Only for the separately approved change window in sandmandashboard |
| Facility audit queries and read transaction | datastore.entities.get, datastore.entities.list, datastore.databases.get | First two missing. Verify transaction access independently. Restrict to (default) and a short audit window |

No Rules release creation or deletion, Firestore document mutations, index
management, impersonation changes or broad Admin/Editor roles. Rules permissions
are project-level. Enforce the exact cloud.firestore pointer and isolated
paraAnnouncements diff in reviewed tooling. Firestore IAM cannot restrict a
server reader to individual collections. The audit projects only approved
metadata on paraAnnouncements, athletes, parentAthleteLinks, staff and the
notices collection group. Log aggregate counts only. If database conditions
are used, project-level testIamPermissions can underreport conditional access.
Stop for review in that case. Do not expand access to satisfy the probe.
Read-only preflight currently checks all deployment permissions too. Keep
the deployment window closed until specifically approved. Expire any temporary
access and verify removal after the window.

## Coordinated sequence and rollback

The dry-run phase interpreter cannot write to Google. No production executor
is enabled. The following is the required contract for a later approved
operator. Verify immutable artifacts, project, current main, independent
review, receipt and notice evidence, exact predecessor and unrelated resources
at each transition. Halt on uncertainty and reconcile operation IDs before retry.

1. Before changes, prove the old revision cannot publish through Admin SDK,
   inventory other privileged writers and verify facility audit clearance.
   A failure to establish exclusivity blocks the window. Never rely on UI hiding.
2. Install only the reconciled Rules block. Wait for enforcement including
   existing sessions. Prove old direct create, edit and delete are denied
   while active Admin reads remain. Never reinstate broad Coach permissions.
3. Stage only held-bulletin.zip for bulletin. Confirm 100% traffic, no tagged
   or in-flight older reader/writer, unchanged runtime/IAM, and re-audit.
   No posting hold may be claimed before both enforcement paths are verified.
4. Stage getMyAthlete.zip. Verify linked-family boundaries and scoped reads,
   then overlay the 19 Hosting files. Verify both origins, full inventory,
   client compatibility, five roles, pings, archive, messages, schedule and
   resources on isolated accounts. No synthetic production posts or receipts.
5. After independent clearance of all evidence, switch bulletin to the exact
   normal archive to lift the hold. Reverify scoped access, unrelated function
   identities, notices and receipts. No Youth or XP revision may change.
6. For recovery keep restrictive Rules, return to held-bulletin.zip and drain
   publishing traffic. Check notice integrity. Restore the prior Hosting version
   only after proving old client compatibility under that scoped reader.
   Otherwise leave the held reader and serving UI in place for forward repair.
   Do not automatically restore either old callable or replay database records.
   Old generation pins are recovery evidence only.

The packaged hold does not exclude independently privileged Admin SDK callers
or prove live propagation. Those checks and the missing audit remain blockers.
No production release can be inferred from passing emulator tests.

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
cached clients or indirect calls. Unreadable responses are unknown. Only the four exact reviewed byte pins can clear the extra-path check. Read aggregate facility counts only. Account identifiers,
source bodies and raw exceptions stay out of diagnostic logs. Live hold enforcement and old revision drain remain unverified. Keep both blockers until separately reviewed technical evidence exists.

Offline tests also include python3 -B test_diagnostic.py in this directory.
