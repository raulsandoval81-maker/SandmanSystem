# Youth V3 preview #1587 – protected staging qualification
This is a release-preparation PR, not an application change. Merged application:
913418a340ac9936ce0ca338d4bb38b69e2907f4. Exact approved scope is five existing
Hosting paths, three additions, and one new callable with 11 compiled JS files.
The package initializes Firebase Admin exactly once and exports only
readYouthCurriculumPreview. No application records, rules, scheduled jobs,
XP, rank, AUTO, or production assets are changed.

Run the PR's offline checks. Only after separately approved merge and inspection,
dispatch the **existing** Staging XP HTTP endpoint (isolated bootstrap) from main,
first attempt, with action youth-preview-1587-inspect, confirm_project
sandman-combat-staging, bootstrap_approval the merged application SHA above.
The staging reviewer gate applies. This action only packages and inspects: it
cannot upload a function, alter IAM, publish Hosting, or change Firestore.

The report records live rollback version, complete Hosting manifest/config hash,
Functions inventory hash, Rules pointer, exact candidate ZIP digest, and
compatibility of all five replaced paths and 15 shared dependencies. It refuses
to overwrite differing staging pages; the 3 new paths must be absent. Existing
protected synthetic F8 owner and unrelated F8 fixtures plus active Admin/Coach
staff records must pass. A blocked report identifies what is missing; do not
rerun blindly or modify fixtures. The preliminary report cannot prove deployed
callable behavior or authenticated browser parity.

The installer must be prepared from the verified live staging receipt: selective
Function creation in the staging project, exact 8-path Hosting overlay preserving
all remaining files/config, separate owner/reviewer approval and rollback
version. Use synthetic sign-ins only and compare exact allowed IDs/prerequisites,
deny locked direct requests, unrelated Athlete, wrong Coach location and
unassigned discipline. Admin must see all 121 per discipline; no family
ratification, assessment changes, or production release. If staging assets
differ, review a surgical overlay rather than copying a stale production file.

## Targeted staging recovery after inspection #97

The protected `youth-preview-1587-stage` action is separate from the unchanged
read-only inspection. It requires the owner, main, first dispatch attempt,
staging reviewer environment and approval token `STAGE_YOUTH_1587_97_TARGETED`.
No dispatch, environment/secret edits, or cloud writes are part of this draft.

* Pin the exact #97 Hosting release/version, 3,172-file inventory/config hash,
  rule pointer, 84-function inventory hash and isolated source archive hash.
* Package exactly the original eight preview assets plus the six named
  dependencies. Add eight paths, replace six, retain every other path and
  the original Hosting config; expected total 3,180. No rules changes.
* Before **any cloud resource write**, require the existing protected synthetic
  Youth owner/unrelated athlete records and Coach/Admin staff records, real
  staging-only sign-ins, and a Wrestling fixture with both visible and locked
  cards. If the existing manifest or fixture fails, stop; do not create,
  rewrite, or guess fixtures. #97 did not establish this prerequisite.
* Create only the absent `readYouthCurriculumPreview` callable; prove actual
  deployed archive parity and signed-in reads/denials before publishing the
  overlay. Only its dedicated Cloud Run transport may be configured. No
  global IAM, schedules, XP, promotion, AUTO or athlete records changed.
* Verify all published candidate and unchanged direct dependency bytes and
  authenticated callable results again. On Hosting acceptance failure, return
  to the pinned version. A newly created callable is retained and reported if
  failure occurs after creation; never silently delete or retry it.
* Browser UI acceptance remains a distinct follow-up; automated callable
  acceptance is not a claim that live phone and desktop behavior passed.

### Read-only diagnosis of #98

The existing protected inspection action now records a redacted diagnostic
receipt for the two independent baseline/fixture blockers. It retains the
original fail-closed inspection status; it never changes the targeted
installer, re-pins a baseline, writes records, or dispatches any other job.
The #97 receipt contains only an aggregate Functions digest, not per-function
digests. Consequently the diagnostic reports the current count, aggregate,
per-function digests and sanitized update metadata, recent update candidates,
and differences across two reads; it cannot assert a precise #97 per-function
delta without historical evidence. The synthetic manifest check reports only
role-shape categories, distinctness, password availability (boolean),
whether both athlete document IDs meet the explicit F8 contract, and a
fixed proof failure category. It emits no fixture IDs, credentials, tokens,
personal data, or raw function environment variables. A legacy P0 manifest
will not be silently accepted or used to create records.

### Focused recovery following diagnostic #99

The installation action's approval token is now
`STAGE_YOUTH_1587_99_TWO_FIXTURES`; the prior token is rejected.
The protected run still targets the exact 14 Hosting assets and isolated
callable from #1587, with the same Hosting and Rules pins. The only permitted
Functions inventory variants are the two complete observed #99 digests.
Every unrelated function's per-entry digest is pinned; the fluctuating
enrollment function may vary only when the whole 84-function digest equals
one of those two observations. No broad normalization or refresh is allowed.

The diagnostic established the legacy P0 athlete identifiers are incompatible
with the Youth callable's F8 contract. Before any cloud resource write,
verify the existing synthetic owner, parent, Coach, and Admin accounts and
their staging-only token claims, legacy synthetic records, Coach location,
all original release/permission checks, and both new IDs absent. Use the
parent account as the independent synthetic owner of the second test record;
it is not granted a new guardian relationship. The two exact paths
`athletes/F8_STAGING_YOUTH1587_OWNER` and
`athletes/F8_STAGING_YOUTH1587_UNRELATED` are atomically created with
exists:false preconditions. Both have artificial T0 Wrestling fixture
fields and no XP, billing, attendance, or promotion history. Existing
accounts and documents are not modified. Read-back must match exactly.

Only after that proof may the old installer create the absent callable
and publish the same overlay. Test both independent signed-in owners and
denial for the unrelated record and locked card. Keep the two synthetic
fixtures for later browser verification, even if a subsequent step stops;
receipt states whether their create was confirmed, unverified, or absent.
No automatic retry, global IAM or Rules changes, production access, or
real athlete changes. No staging run or fixture creation authorized by
merging this tooling; separately approved dispatch and reviewer gate required.

### Stable Function baseline following #101

Run #101 established that enumerating whole raw inventory hashes is not
reliable. The new baseline still requires all 84 expected Function names
and the exact #99 per-Function hashes for the 83 unaffected entries.
The one fluctuating enrollment Function must retain its known #99 ACTIVE
Gen2 revision, runtime and deployment update time. Instead of accepting
arbitrary different raw list hashes or ignoring that Function, independently
read its exact Function and Cloud Run service plus both resource-level IAM
policies; require the pinned revision on the live service and the same
immutable staging source object generation in list and direct reads.
Compare full direct Function configuration, stable Cloud Run configuration
and resource IAM digests before any write and at each existing release
checkpoint. Only normalize specifically keyed unordered secret configuration
collections and IAM member/binding ordering; exclude Cloud Run health
messages from the configuration fingerprint while requiring its healthy,
non-reconciling pinned revision. No change to source, configuration, IAM,
other Function fingerprints or name inventory is accepted. Missing read
permissions fail closed. No raw credentials/configuration are emitted.

This changes only how the unrelated Function baseline is verified.
The same two-fixture create-only guard, application/Hosting ZIP, Rules pin,
reviewer gate, and release/rollback steps remain unchanged.

### Full-inventory baseline correction following #102

Run #102 stopped before any writes when another unrelated Function's raw
hash differed: `recordEnrollmentIntakeSubmitted`. Do not keep adding
exceptions or accepting new raw hashes. All 84 historic per-Function hashes
are now cryptographically pinned to the original #99 manifest. Two fresh
lists must have identical canonical configuration across every Function.
Canonicalization only sorts the explicitly keyed secret-environment and
secret-volume/version collections, the existing state-message list and
complete, uniquely keyed Gen 2 Eventarc filters (including operators).
It preserves all values and any unknown/ordered collection. To prove a
nonmatching raw hash against the historic receipt, reconstruct only those
allowed permutations, with a bounded search per Function. A matching
historic SHA-256 proves it was only ordering; unproven or unstable
configurations are reported together and **block** installation. No
historical pins are refreshed automatically. The independent existing
Enrollment Invite source, revision, Cloud Run and resource IAM readbacks
are preserved.

Before another installer attempt, dispatch only the protected
`youth-preview-1587-stage` action on main, with project
`sandman-combat-staging`, approval `INSPECT_YOUTH_1587_FULL_BASELINE`.
Leave unrelated inputs at their defaults. The same pre-write checks
run, including the exact package, Hosting and Rules baseline, absent
callable, verified synthetic accounts/absent fixture IDs, and permission
tests. This branch returns *before* either fixture creation or any other
mutation; no install or rollback action can execute. Receipt contains
redacted per-Function canonical digests, ordering proof status, any
unverified Functions, and (only if every pre-write check succeeds)
`PASS_REVIEWABLE_BASELINE_ONLY` with `reviewedDigest`.

Review that receipt before separately approving the protected
`youth-preview-1587-stage` action with a new approval token
`STAGE_YOUTH_1587_REVIEWED_BASELINE:<reviewedDigest>` in bootstrap_approval,
using the exact 64 lowercase hex digits from the successful inspection.
The old token is rejected. Installer repeats the pre-write checks and
requires the digest to match before the first write. The digest binds the
approved immutable application, all 84 normalized configurations, the
independent Enrollment source/IAM proof, Hosting/Rules, packaged source,
overlay and artificial fixture payload. Each checkpoint thereafter must
match the same canonical baseline. Only the previously approved two
create-only fixture records, one absent callable and 14-path overlay
remain possible; production, unrelated Functions, Rules and real athlete
data remain out of scope. If any historical equivalence is unproven,
stop, inspect the evidence and obtain explicit review of the actual drift
rather than retrying the installer.
