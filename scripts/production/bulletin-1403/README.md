# Bulletin 1403 protected release kit

PR checks are offline. Only separately approved manual production transitions
can write release resources. Never dispatch on a PR branch.

## Coordinated candidate for owner review

Diagnostic [51905295767](https://github.com/raulsandoval81-maker/SandmanSystem/actions/runs/51905295767)
is the production reference. live.json pins its 3,212-file Hosting inventory
digest, four live-only scripts, 143-function inventory digest, both rollback
archives and the six unchanged Youth and XP revisions. Re-read serving traffic,
generation and archive bytes before relying on those pins. No data was exported.

The application merge 08e0bf02e4be3dc99672313f5f1e39ef064d1993 matches reviewed
head 5bef8f5f0efc813084f3c61c5fe7542a360c6d3b. inventory.json records all 35
merge paths and Git hashes. reader.json pins the only permitted source
overlay on that merge, bulletin.ts and bulletinAudience.ts. receipt.json
pins the resulting compiled modules and both normal and held archives. Apply only the 19 non-null public outputs (16 edits,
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
    python3 -B test_executor.py
    python3 -B test_diagnostic.py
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
Release rechecks the baseline before staging and leaves publishing held.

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
* Diagnostic 51976187623 reconciled the previous 22 matches into nine
  verified and thirteen denied. It also reported 24 reviewCurrent flags
  and 15 conflicts. These counters overlap. Repeat the protected diagnostic
  before any release decision. The old snapshot used the earlier reader.
  These are enrollment matches. One athlete may have multiple disciplines.
  Run the protected diagnostic again. On the new snapshot compare
  previous.unsafeMatch with previous.verified plus previous.denied (missing
  counters mean zero). Investigate any difference from 22 before sign-off.
  The old projection is comparison-only. A different snapshot cannot prove
  identity with the original population. Review denied.conflict,
  enrollment.reviewCurrent and enrollment.unsafeMatch before preflight.
  The gate stops on these counters, enrollment.conflictingAuthority
  and possible reader losses. A declined legacy match alone is informational.
* public/coaches/roster/roster.js writes current and archived to rosterStatus.
  Archived athletes and their guardians lose Bulletin access on the next
  request. Restore re-evaluates existing enrollment and live approvals.
  Profile progression text has no authority over current placement. Explicit
  denial, contradictory enrollment or an expired assignment still excludes
  delivery. A canonical marker alone proves neither current nor historical
  enrollment. Confirm individual placements privately in Management. Never
  use a selected discipline, attendance event or public URL as evidence.
* Enrollment scopes come from the same compiled reader for audit and delivery.
  Current roster, member or enrollment evidence must agree. In the absence
  of an explicit flag, approveAndActivate.ts writes canonical non-dev athletes
  with a listed, timestamped discipline placement. addDisciplineToAthlete.ts
  uses the same placement shape. Practice defaults omitted rosterStatus to
  current. A postal state is geographic. No bare selection, home city string,
  attendance event or unsourced discipline label proves active membership.
  Approved visitor assignments use classifyPracticeAthleteEligibility in
  schedules/crossTrainingPolicy.ts and require a matching enrolled discipline.
  Direct placement, visitor authorization and guardian validity are checked
  at read time. No change to attendance or assignment records.
* Review active coverage and valid guardian counts separately. Missing
  evidence cannot be repaired by releasing the package. Freeze roster and
  privileged writer changes during transition. Assignment, receipt and
  roster snapshot changes stop the phase.

## Follow-up to diagnostic 51980517045

Compare athletes.unplacedDenied and links.noEnrollment against the six
previous review flags. Counts can overlap and cannot establish identity.
An old current label with no site and no separate enrollment evidence
grants nothing, including to a guardian. Leave these records untouched.
The release still stops for enrollment.placementReview, malformed or
conflicting scope, excluded verified enrollment or unsafe delivery.

For an actual returning member, Management must confirm the existing UID,
verified discipline and training facility through Intake Management review.
Use Approve & Activate only for a valid submitted enrollment for that UID.
Never mint a replacement athlete. For another training site use the existing
upsertAthleteCrossTrainingAssignment operation with the enrolled discipline,
verified home and host, active status and authorized dates. A host assignment
cannot supply missing home enrollment. Recheck guardian authorization.

## Owner permission plan, no grants in this PR

The protected principal is github-action-1258739245@sandmandashboard.iam.gserviceaccount.com.
Have the project's IAM owner review two distinct, time-limited custom roles.
Use existing authorized access where already sufficient. This PR never edits
bindings, creates roles or substitutes credentials.

| Purpose | Minimum requested permission set | Limit |
| --- | --- | --- |
| Read current Rules release and source | firebaserules.releases.get, firebaserules.rulesets.get | Already verified in the diagnostic |
| Create reviewed ruleset and move existing release | firebaserules.rulesets.create, firebaserules.releases.update | Probe negative. Only for the separately approved change window in sandmandashboard |
| Facility audit queries and read transaction | datastore.entities.get, datastore.entities.list, datastore.databases.get | Probe negative despite successful aggregate read in 51909858672. Reconcile effective permissions independently. Restrict to (default) and a short audit window |

No Rules release creation or deletion, Firestore document mutations, index
management, impersonation changes or broad Admin/Editor roles. Rules permissions
are project-level. Enforce the exact cloud.firestore pointer and isolated
paraAnnouncements diff in reviewed tooling. Firestore IAM cannot restrict a
server reader to individual collections. The audit projects only approved
metadata on paraAnnouncements, athletes, parentAthleteLinks, staff,
athleteCrossTrainingAssignments and the
notices collection group. Log aggregate counts only. If database conditions
are used, project-level testIamPermissions can underreport conditional access.
The protected diagnostic separately checks the default database via the
read-only transaction, projected queries and a single rosterStatus get on
an already projected document. It requires the same update time. No names,
document paths or content are logged. Successful database reads do not
clear project permission failures. For each negative database probe require an explicit Google IAM Policy
Troubleshooter v3 CAN_ACCESS verdict for that permission, the existing
principal and //firestore.googleapis.com/projects/sandmandashboard/databases/(default).
The operation is read-only. No successful read can substitute for IAM.
A mismatched tuple, unknown decision, unavailable API or insufficient
policy visibility stops preflight. Do not broaden database access. If blocked,
have the IAM owner review that exact tuple and conditional binding.
All other permissions require affirmative project probes. For the approved
window only, the IAM owner can bind a temporary custom role containing
only the two Rules permissions listed above with a request.time expiry.
Keep all independent approvals. Verify removal after the window.
Read-only preflight currently checks all deployment permissions too. Keep
the deployment window closed until specifically approved. Expire any temporary
access and verify removal after the window.

## Coordinated sequence and rollback

Keep the same current main SHA, project, owner and independent reviewer
for every dispatch. Use a fresh first attempt. Leave window_confirmation empty
for diagnostic and preflight. Resolve permission and audit failures first.
Check isolated portal, cache, reader, receipt, negative access and hold results.
Confirm old callable cannot publish and freeze independent writers, Admin SDK
jobs and competing deployments. Stop if any writer cannot be excluded.
A typed acknowledgement alone cannot stop external writers.

For each transition enter the successful predecessor ID as preflight_run and
its printed digest as baseline_digest. Compare the predecessor logs with
the requested inputs before approving. Each phase checks current state again.

| Mode | approval | window_confirmation | Prior evidence |
| --- | --- | --- | --- |
| release | BULLETIN_1403_RELEASE | STAGED_TESTS_PASSED_WRITERS_FROZEN | preflight baseline |
| activate | BULLETIN_1403_ACTIVATE | HELD_VERIFIED_OPEN_SCOPED_POSTING | verified phase release |
| rollback | BULLETIN_1403_ROLLBACK | RESTORE_HELD_AND_PREVIOUS_HOSTING | verified phase release or verified phase activate matching current state |

Release stages inactive Hosting and Rules, switches only cloud.firestore to
the isolated candidate, waits for propagation, installs and drains held
Bulletin, updates getMyAthlete and promotes Hosting. Inspect both origins,
Rules, traffic, frozen publishing, audit and unchanged witnesses before
activation. Never create production test records. Only activate installs the
normal publisher. Verify again before ending maintenance.

Rollback retains restrictive Rules and scoped callables. It re-establishes
the hold when needed and restores the pinned prior Hosting version.
Do not restore broad Rules, old readers or data. On partial failure, drift,
unknown operation outcome or missing success seal keep external writers frozen,
reconcile live pointers, revisions, operation IDs and audit evidence with the
owner and stop for separate recovery review. Never blindly retry. A failed
normal patch may have opened posting. Verify hold independently.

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
