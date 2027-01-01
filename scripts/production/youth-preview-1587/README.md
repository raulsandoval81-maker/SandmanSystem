# Youth Road to Champion V3 — protected production preview #1587

## Scope

Application is pinned to merge `913418a340ac9936ce0ca338d4bb38b69e2907f4`.
Staging #104 succeeded (artifact 18422315719, exact ZIP SHA-256 pinned).
Both production origins were read on Jan 1, 2027: all five baseline
files and fifteen protected dependencies matched their pins, and all
three new preview assets returned 404. Therefore production requires
exactly **eight** Hosting paths (five replacements, three additions)
and the single new authenticated read-only `readYouthCurriculumPreview`
callable with the exact staged compiled archive. No migration,
default placement changes, XP, real or synthetic production records,
promotions, billing, Rules, or unrelated Functions/IAM changes.

The new function uses the previously verified production
Leaderboard runtime/build account (the existing project compute account).
Preflight must verify effective create/source/read/transport/Hosting
permissions, exact project/site, absent callable, both Functions inventories,
Rules and immutable Hosting rollback before any writes. No permission grants,
fallback credentials or broad Firebase deploy. Every reviewed configuration
value is preserved; use #1594's conservative order normalization.

## Steps after draft approval

1. Merge only after credential-free CI passes.
2. Run dedicated `Youth 1587 protected production preview` workflow on main:
   - mode: `preflight`
   - confirm_project: `sandmandashboard`
   - confirm_application: `913418a340ac9936ce0ca338d4bb38b69e2907f4`
   - confirm_head: exact latest main SHA
   - approval: `INSPECT_YOUTH_1587_PRODUCTION_ONLY`
   - preflight_run/reviewed: blank
   The protected **staging** lane pins the #104 Hosting installation receipt, checks current
   staging runtime and exact live public asset bytes, signs into the existing synthetic Admin, Coach and Athlete
   roles on the staged preview pages, compares every visible card and
   prerequisite to the exact compiled policy, tests both screen sizes,
   inaccessible cards/other athlete/anonymous and unassigned program.
   No staging deployment token is requested: run #2 demonstrated that the
   narrowly scoped existing workload identity rejects this separate workflow.
   The receipt labels the #104 version as a reference, not a fresh Hosting API
   version lookup; approved live bytes and browser behavior are verified.
   Its network guard permits only staging reads and authentication; no data
   mutation. It must succeed before the independent production read-only
   inspection. The production reviewer must be `getathleteready`; existing
   environment settings remain untouched.
3. Review `youth-1587-production-preflight` evidence and digest. Only after
   separate Coach approval choose mode `release` with the same application
   and main SHA, approval `APPROVE_YOUTH_1587_PRODUCTION_PREVIEW`, successful
   preflight run ID and exact reviewed digest. Separate independent
   production reviewer approval is again required. No retry attempts and
   no main drift. This installer rechecks all evidence and permissions before
   writing, creates exactly the absent callable, verifies its source archive
   and expected single transport, verifies signed-out denial and browser
   CORS, prepares the exact eight-path overlay with unchanged Hosting config,
   publishes, and verifies both origins and unrelated Functions/Rules.
   On an installation error after Hosting becomes live, restore the immutable
   prior version only if our candidate is the current release. A new callable
   created before a failure is deliberately retained for separate review;
   never delete or blindly retry. No unrelated resources can be written.
4. Once published, run **read-only** signed-in production role acceptance
   with authorized existing accounts. No fake fixture creation in production.
   The production reader is only an opt-in preview. Final curriculum
   activation, 55 pending Wrestling family decisions, native parity,
   and any assessment/promotion migrations are separate work.

CI verifies tooling, exact previous package/artifact and boundaries.
Live stage-browser acceptance and production read-only receipt remain
pending until the protected workflow is run after merge.
