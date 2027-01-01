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
