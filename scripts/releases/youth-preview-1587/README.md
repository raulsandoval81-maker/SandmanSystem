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
