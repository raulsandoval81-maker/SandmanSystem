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

## Recovery after production #5 (53194929177)

The original production create operation succeeded and the exact deployed package was checked;
Cloud Run rejected the subsequent transport configuration because the deployment identity lacks
`run.services.setIamPolicy`. No Hosting version was prepared or published. Do **not** repeat
`release`, recreate/delete the callable, grant project-wide IAM, or modify athlete data.

1. Merge this tooling only after review; dispatch on main with mode `recover-inspect`, project
   `sandmandashboard`, application `913418a340ac9936ce0ca338d4bb38b69e2907f4`, current exact main
   SHA, approval `INSPECT_YOUTH_1587_EXISTING_CALLABLE`, blank preflight_run/reviewed. Require
   independent production reviewer. The protected check pins the original #4 and #5 artifacts,
   original successful create operation, all unrelated Functions/Rules, existing Hosting baseline,
   staged source archive members and live target revision. It does not grant any permission,
   upload source or publish anything. Review recovery.json and its digest.
2. If `invokerIamDisabled` is false, the authorized project owner must separately approve and
   perform the **one-service** Cloud Run transport change on the verified existing service.
   This permits browsers to reach the callable's own Firebase authentication/role checks; it
   does not grant a project-wide IAM role. Do not run if inspection did not pass, if source or
   revision differs, or if the owner has not authorized it. In the signed-in owner Cloud Shell,
   after confirming the project and exact service:
   ```sh
   gcloud run services update readyouthcurriculumpreview --project=sandmandashboard --region=us-central1 --no-invoker-iam-check --quiet
   ```
   This is an owner action only; no GitHub workflow invokes it. If it fails, stop and inspect.
   Do not loosen Firebase rules or change the callable to bypass access control.
3. After owner approval and confirmation, dispatch `recover-publish` with the same project,
   application and current main SHA, approval `APPROVE_YOUTH_1587_RECOVER_HOSTING`, the successful
   recovery inspection run ID and its reviewedDigest. Independent production review is required.
   This path re-verifies the original operation/source and exact reviewed service configuration,
   requires invoker transport configured and checks actual signed-out Firebase denial and CORS
   from both production origins before preparing any Hosting version. It publishes exactly eight
   pinned assets, preserving rollback and the prior function/rules inventory. It cannot create,
   delete or modify any Function or set IAM. It stops on unexpected source, revision, baseline
   or permission drift. No actual placement migration, XP, testing, or promotion writes.
