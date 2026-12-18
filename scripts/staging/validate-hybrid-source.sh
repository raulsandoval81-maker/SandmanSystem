set -euo pipefail
npm ci --prefix application-source/functions
npm --prefix application-source/functions run build
node --test application-source/tests/functions/hybrid-session-planning-policy.test.mjs
# Fail with actionable checkout evidence rather than Node's ambiguous
# "Could not find" message. Do not skip any required regression test.
echo "Pinned application revision: $(git -C application-source rev-parse HEAD)"
git -C application-source ls-files --error-unmatch tests/functions/practice-group-policy.test.mjs
# Restore this test only from the same approved immutable commit if
# the runner worktree lost it; never fetch unreviewed code or skip it.
if ! test -f application-source/tests/functions/practice-group-policy.test.mjs; then
  git -C application-source restore --source=HEAD --worktree -- tests/functions/practice-group-policy.test.mjs
fi
test -f application-source/tests/functions/practice-group-policy.test.mjs || {
  echo "::error::Required practice-group-policy test is absent from immutable source checkout."
  git -C application-source ls-tree -r --name-only HEAD tests/functions | grep -E 'group|practice' || true
  exit 1
}
node --test application-source/tests/functions/practice-group-policy.test.mjs
if test "${RELEASE_ID}" = "hybrid-stage4-pr120-8a122108" || test "${RELEASE_ID}" = "hybrid-stage4-fixed-pr122-7c625858" || test "${RELEASE_ID}" = "combat-setup-pr125-8a5ae0f2" || test "${RELEASE_ID}" = "combat-setup-fixed-pr127-fcd6f016" || test "${RELEASE_ID}" = "combat-setup-regexfix-pr129-b7545f30" || test "${RELEASE_ID}" = "combat-setup-final-pr131-ea296f66" || test "${RELEASE_ID}" = "hybrid-handoff-pr133-8af57906" || test "${RELEASE_ID}" = "combat-setup-pr138-ca4e23be"; then
  node --test application-source/tests/functions/checkin-hybrid-clipboard-route.test.mjs
  node --test application-source/tests/functions/post-attendance-hybrid-placement.test.mjs
  node --check application-source/public/coaches/attendance/hybrid-group-planning.js
fi
if test "${RELEASE_ID}" = "hybrid-handoff-pr117-4a8402b9"; then
  node --test application-source/tests/functions/checkin-hybrid-clipboard-route.test.mjs
fi
if test "${RELEASE_ID}" = "r2c-wrestling-waves-pr115-18d46b08" || test "${RELEASE_ID}" = "hybrid-handoff-pr117-4a8402b9" || test "${RELEASE_ID}" = "hybrid-stage4-pr120-8a122108" || test "${RELEASE_ID}" = "hybrid-stage4-fixed-pr122-7c625858" || test "${RELEASE_ID}" = "combat-setup-pr138-ca4e23be"; then
  node application-source/scripts/generate-youth-wrestling-browser-manifest.mjs
  git -C application-source diff --exit-code -- \
    public/assets/data/youth-wrestling-placement-manifest.json \
    public/assets/js/hybrid/youth/road2champion-wrestling-tier-wave-crosswalk.js
  node --test application-source/tests/functions/road2champion-wrestling-tier-waves.test.mjs
  node --test application-source/tests/functions/practice-closeout-phase4.test.mjs
  node --check application-source/public/assets/js/hybrid/youth/road2champion-wrestling-tier-wave-crosswalk.js
  node --check application-source/public/assets/js/hybrid/youth/road2champion-wrestling-tier-wave-policy.js
  node --check application-source/public/coaches/execution/session-builder/hybrid-planning-policy.js
fi
if test "${RELEASE_ID}" = "combat-setup-pr125-8a5ae0f2" || test "${RELEASE_ID}" = "combat-setup-fixed-pr127-fcd6f016" || test "${RELEASE_ID}" = "combat-setup-regexfix-pr129-b7545f30" || test "${RELEASE_ID}" = "combat-setup-final-pr131-ea296f66" || test "${RELEASE_ID}" = "hybrid-handoff-pr133-8af57906" || test "${RELEASE_ID}" = "combat-setup-pr138-ca4e23be"; then
  node --test application-source/tests/functions/combined-practice-setup.test.mjs
  node --test application-source/tests/functions/verified-coach-training-environments.test.mjs
  node --check application-source/public/coaches/execution/session-builder/session-entry-policy.js
fi
if test "${RELEASE_ID}" = "hybrid-handoff-pr133-8af57906" || test "${RELEASE_ID}" = "combat-setup-pr138-ca4e23be"; then
  node --test application-source/tests/functions/hybrid-clipboard-handoff-recovery.test.mjs
fi
if test "${RELEASE_ID}" = "combat-setup-pr138-ca4e23be"; then
  node --test application-source/tests/functions/attendance-submitted-resume.test.mjs
fi
if test "${RELEASE_ID}" = "tier-aware-groups-pr150-36374e8d"; then
  node --test application-source/tests/functions/checkin-hybrid-clipboard-route.test.mjs
  node --test application-source/tests/functions/post-attendance-hybrid-placement.test.mjs
  node --test application-source/tests/functions/hybrid-clipboard-handoff-recovery.test.mjs
  node --test application-source/tests/functions/attendance-submitted-resume.test.mjs
fi
if test "${RELEASE_ID}" = "unified-hybrid-pr152-0c2dc9d8" || test "${RELEASE_ID}" = "unified-hybrid-pr155-34fa3550" || test "${RELEASE_ID}" = "unified-hybrid-pr158-93379221" || test "${RELEASE_ID}" = "hybrid-four-groups-pr161-0e25eb7e" || test "${RELEASE_ID}" = "hybrid-four-groups-pr163-9dbc15b0" || test "${RELEASE_ID}" = "attendance-step2-pr167-5682e26d" || test "${RELEASE_ID}" = "hybrid-ack-pr169-4942bbdf" || test "${RELEASE_ID}" = "groups-hybrid-pr171-e3316876" || test "${RELEASE_ID}" = "clipboard-handoff-pr175-3ac894ff" || test "${RELEASE_ID}" = "attendance-rims-pr177-29511f23" || test "${RELEASE_ID}" = "clipboard-groups-pr179-56428746" || test "${RELEASE_ID}" = "clipboard-hybrid-pr181-afe54629" || test "${RELEASE_ID}" = "clipboard-hybrid-fix-pr183-dd89f6d3" || test "${RELEASE_ID}" = "clipboard-hybrid-pr185-1848238c" || test "${RELEASE_ID}" = "clipboard-hybrid-pr187-f4ff13f7" || test "${RELEASE_ID}" = "clipboard-cleanup-pr189-9484b8ab" || test "${RELEASE_ID}" = "clipboard-redirect-pr191-55e27c81" || test "${RELEASE_ID}" = "clipboard-waves-pr193-c750a4cb" || test "${RELEASE_ID}" = "big-clock-pr197-cb623cc" || test "${RELEASE_ID}" = "big-clock-recovery-pr199-027719c" || test "${RELEASE_ID}" = "post-practice-pr201-cd38b37" || test "${RELEASE_ID}" = "post-practice-pr203-ce05fc7" || test "${RELEASE_ID}" = "post-practice-pr205-1512a78" || test "${RELEASE_ID}" = "post-practice-testfix-1ad804f" || test "${RELEASE_ID}" = "post-practice-save-pr209-33b5fa8" || test "${RELEASE_ID}" = "post-practice-savefix-cb26a6c" || test "${RELEASE_ID}" = "coach-xp-integration-pr213-3f7812b" || test "${RELEASE_ID}" = "attendance-bottom-pr215-5a08344" || test "${RELEASE_ID}" = "single-roster-pr217-7beb0a6" || test "${RELEASE_ID}" = "clipboard-shared-pr220-8c9822f" || test "${RELEASE_ID}" = "xp-approval-pr222-8417ae6" || test "${RELEASE_ID}" = "one-click-xp-pr224-47f6dbd" || test "${RELEASE_ID}" = "bulk-xp-z2h-pr227-f160377" || test "${RELEASE_ID}" = "bulk-xp-fixed-pr229-3fbb3e0" || test "${RELEASE_ID}" = "xp-http-headers-pr231-fe378b4"; then
  node --test \
    application-source/tests/functions/attendance-step3-status.test.mjs \
    application-source/tests/functions/attendance-submitted-resume.test.mjs \
    application-source/tests/functions/checkin-hybrid-clipboard-route.test.mjs \
    application-source/tests/functions/combined-practice-setup.test.mjs \
    application-source/tests/functions/hybrid-clipboard-handoff-recovery.test.mjs \
    application-source/tests/functions/hybrid-review-presentation.test.mjs \
    application-source/tests/functions/post-attendance-hybrid-placement.test.mjs \
    application-source/tests/functions/practice-closeout-phase4.test.mjs \
    application-source/tests/functions/road2champion-wrestling-tier-waves.test.mjs \
    application-source/tests/functions/session-builder-big-clock-drill-run.test.mjs \
    application-source/tests/functions/session-builder-entry-policy.test.mjs \
    application-source/tests/functions/session-builder-session-memory.test.mjs \
    application-source/tests/functions/verified-coach-training-environments.test.mjs
  node --check application-source/public/coaches/attendance/hybrid-group-planning.js
  node --check application-source/public/coaches/execution/clipboard-2.0/clipboard-2.0.js
  node --check application-source/public/coaches/execution/big-clock-2.0/big-clock-2.0.js
  node --check application-source/public/coaches/execution/session-builder/hybrid-planning-policy.js
  node --check application-source/public/coaches/execution/session-builder/session-entry-policy.js
fi
if test "${RELEASE_ID}" = "bulk-xp-z2h-pr227-f160377" || test "${RELEASE_ID}" = "bulk-xp-fixed-pr229-3fbb3e0" || test "${RELEASE_ID}" = "xp-http-headers-pr231-fe378b4"; then
  node --test application-source/tests/functions/attendance-bulk-xp-only.test.mjs
  node --test application-source/tests/functions/attendance-z2h-display-only.test.mjs
  if test "${RELEASE_ID}" = "xp-http-headers-pr231-fe378b4"; then
    node --test application-source/tests/functions/staging-xp-route-contract.test.mjs
    ! grep -q 'href="/coaches/practice/"' application-source/public/coaches/attendance/index.html
    ! grep -q 'href="/coaches/roster/"' application-source/public/coaches/attendance/index.html
  fi
  node --test application-source/tests/functions/attendance-session-xp-approval-ui.test.mjs
fi
if test "${RELEASE_ID}" = "clipboard-shared-pr220-8c9822f"; then
  node --test application-source/tests/functions/clipboard-wave-block-alignment.test.mjs
  node --test application-source/tests/functions/clipboard-shared-wave-editor.test.mjs
  node --check application-source/public/coaches/execution/clipboard-2.0/clipboard-2.0.js
fi
if test "${RELEASE_ID}" = "xp-approval-pr222-8417ae6" || test "${RELEASE_ID}" = "one-click-xp-pr224-47f6dbd" || test "${RELEASE_ID}" = "bulk-xp-z2h-pr227-f160377" || test "${RELEASE_ID}" = "bulk-xp-fixed-pr229-3fbb3e0" || test "${RELEASE_ID}" = "xp-http-headers-pr231-fe378b4"; then
  node --test application-source/tests/functions/attendance-session-xp-approval-ui.test.mjs
  node --test application-source/tests/functions/attendance-xp-integration.test.mjs
  node --check application-source/public/coaches/attendance/attendance.js
fi
if test "${RELEASE_ID}" = "xp-client-auth-pr240-ee96af6a"; then
  (
    cd application-source
    node --test \
      tests/functions/active-xp-client-contract.test.mjs \
      tests/functions/daily-grind-coach-auth.test.mjs \
      tests/functions/attendance-session-xp-approval-ui.test.mjs \
      tests/functions/attendance-xp-integration.test.mjs \
      tests/functions/authoritative-xp-idempotency.test.mjs \
      tests/functions/authoritative-xp-service.test.mjs \
      tests/functions/coach-verified-practice-xp.test.mjs \
      tests/functions/experience-authority.test.mjs \
      tests/functions/practice-attendance-lanes.test.mjs \
      tests/functions/progression-cycle-promotion.test.mjs \
      tests/functions/staging-xp-route-contract.test.mjs
    node --check public/assets/js/authoritative-xp-client.js
    node --check public/assets/js/xp-api.js
    node --check public/coaches/attendance/attendance.js
    node --check public/coaches/daily-xp/daily-grind.js
  )
fi
if test "${RELEASE_ID}" = "cross-academy-pr253-e9980457"; then
  (
    cd application-source
    node --test \
      tests/functions/cross-training-policy.test.mjs \
      tests/functions/practice-attendance-lanes.test.mjs \
      tests/functions/authoritative-xp-idempotency.test.mjs \
      tests/functions/practice-closeout-phase4.test.mjs
    node --check public/coaches/attendance/session.js
  )
fi
if test "${RELEASE_ID}" = "attendance-admin-init-pr308-0b06a778"; then
  (
    cd application-source
    node --test tests/functions/staging-practice-admin-initialization.test.mjs
  )
  (
    cd trusted-tooling
    node --test tests/functions/staging-exact-sha-release.test.mjs
  )
fi
if test "${RELEASE_ID}" = "guest-self-checkin-pr280-ef643228"; then
  (
    cd application-source
    node --test \
      tests/functions/practice-attendance-lanes.test.mjs \
      ../trusted-tooling/tests/functions/guest-self-checkin-release.test.mjs
    node --check public/coaches/attendance/session.js
  )
fi
if test "${RELEASE_ID}" = "coach-companion-remote-pr305-11539235"; then
  (
    cd application-source
    node --test \
      tests/functions/coach-companion-remote-control.test.mjs \
      tests/functions/coach-companion-actuals-cp7.test.mjs \
      tests/functions/big-clock-inner-drill-execution.test.mjs
    node --check public/coaches/execution/big-clock-2.0/big-clock-2.0.js
    node --check public/coaches/execution/coach-companion/coach-companion.js
    node --check public/coaches/execution/engine/practice-remote-control.mjs
  )
fi
if test "${RELEASE_ID}" = "pricing-entry-pr415-a4e01f3"; then
  node --test application-source/tests/functions/management-pricing-enrollment-entry.test.mjs
  node --test trusted-tooling/tests/functions/pr415-staging-pricing-hosting-release.test.mjs
fi
if test "${RELEASE_ID}" = "billing-pr410-functions-96a1452d" || test "${RELEASE_ID}" = "billing-pr410-deploy-96a1452d"; then
  (
    cd application-source
    node --test tests/functions/billing-public-origin.test.mjs
    node --test tests/functions/historical-cash-*.test.mjs
  )
  node -e 'const r=require("./trusted-tooling/scripts/staging/approved-exact-sha-releases.json")[process.env.RELEASE_ID];if(r.validationOnly!==(process.env.RELEASE_ID==="billing-pr410-functions-96a1452d")||r.hosting!==false||JSON.stringify(r.functions)!==JSON.stringify(["issueProposalClientReview","createProposalCheckout"]))process.exit(64)'
fi
if test "${RELEASE_ID}" = "billing-pr394-7befb7f2" || test "${RELEASE_ID}" = "billing-pr394-deploy-7befb7f2"; then
  (
    cd application-source
    node --test \
      tests/functions/historical-cash-stripe-execution.test.mjs \
      tests/functions/historical-cash-client-review.test.mjs \
      tests/functions/historical-cash-disposition.test.mjs \
      tests/functions/historical-cash-payment-plan.test.mjs \
      tests/functions/historical-cash-reconciliation.test.mjs \
      tests/functions/proposal-prior-payment-ui.test.mjs \
      tests/functions/prepaid-membership-contract.test.mjs
    node --check public/connect/proposals/review/review.js
    node --check public/management/billing/billing.js
  )
fi
if test "${RELEASE_ID}" = "billing-pr354-014198ea" || test "${RELEASE_ID}" = "billing-pr376-dff3e6d3"; then
  (
    cd application-source
    node --test \
      functions/tests/priorPaymentAllocation.test.cjs \
      functions/tests/prepaidMembershipPolicy.test.cjs \
      tests/functions/proposal-prior-payment-ui.test.mjs \
      tests/functions/prepaid-membership-contract.test.mjs \
      tests/functions/proposal-monthly-sponsor.test.mjs \
      tests/functions/proposal-subscription-recovery.test.mjs
    node --check public/management/billing/billing.js
    node --check public/management/billing/paid-in-full-state.js
  )
fi
node --check application-source/public/coaches/attendance/practice-group-policy.js
node --check application-source/public/coaches/attendance/session.js
node --check application-source/public/coaches/execution/session-builder/session-builder.js
validation_release_id="${RELEASE_ID}"
if test "${RELEASE_ID}" = "guest-self-checkin-pr280-ef643228"; then RELEASE_ID="cross-academy-pr253-e9980457"; fi
# New Clipboard-first releases intentionally bypass the retired HYBRID
# planning detour; retain legacy source checks for historical IDs.
if test "${RELEASE_ID}" = "clipboard-hybrid-pr181-afe54629" || test "${RELEASE_ID}" = "clipboard-hybrid-fix-pr183-dd89f6d3" || test "${RELEASE_ID}" = "clipboard-hybrid-pr185-1848238c" || test "${RELEASE_ID}" = "clipboard-hybrid-pr187-f4ff13f7" || test "${RELEASE_ID}" = "clipboard-cleanup-pr189-9484b8ab" || test "${RELEASE_ID}" = "clipboard-redirect-pr191-55e27c81" || test "${RELEASE_ID}" = "clipboard-waves-pr193-c750a4cb" || test "${RELEASE_ID}" = "big-clock-pr197-cb623cc" || test "${RELEASE_ID}" = "big-clock-recovery-pr199-027719c" || test "${RELEASE_ID}" = "post-practice-pr201-cd38b37" || test "${RELEASE_ID}" = "post-practice-pr203-ce05fc7" || test "${RELEASE_ID}" = "post-practice-pr205-1512a78" || test "${RELEASE_ID}" = "post-practice-testfix-1ad804f" || test "${RELEASE_ID}" = "post-practice-save-pr209-33b5fa8" || test "${RELEASE_ID}" = "post-practice-savefix-cb26a6c" || test "${RELEASE_ID}" = "coach-xp-integration-pr213-3f7812b" || test "${RELEASE_ID}" = "attendance-bottom-pr215-5a08344" || test "${RELEASE_ID}" = "single-roster-pr217-7beb0a6" || test "${RELEASE_ID}" = "clipboard-shared-pr220-8c9822f" || test "${RELEASE_ID}" = "xp-approval-pr222-8417ae6" || test "${RELEASE_ID}" = "one-click-xp-pr224-47f6dbd" || test "${RELEASE_ID}" = "bulk-xp-z2h-pr227-f160377" || test "${RELEASE_ID}" = "bulk-xp-fixed-pr229-3fbb3e0" || test "${RELEASE_ID}" = "xp-http-headers-pr231-fe378b4" || test "${RELEASE_ID}" = "xp-client-auth-pr240-ee96af6a" || test "${RELEASE_ID}" = "cross-academy-pr253-e9980457" || test "${RELEASE_ID}" = "coach-companion-remote-pr305-11539235" || test "${RELEASE_ID}" = "coach-companion-final-pr305-5ec93994" || test "${RELEASE_ID}" = "attendance-admin-init-pr308-0b06a778" || test "${RELEASE_ID}" = "promotions-winter-pr317-8e2b9c6b" || test "${RELEASE_ID}" = "promotions-contrast-pr322-b48c9c0" || test "${RELEASE_ID}" = "promotions-final-pr325-c4df1254" || test "${RELEASE_ID}" = "coach-companion-auth-pr338-b02a3d6" || test "${RELEASE_ID}" = "coach-companion-controls-pr343-9dac6d4" || test "${RELEASE_ID}" = "clipboard-controls-pr346-cba1dbd" || test "${RELEASE_ID}" = "clipboard-layout-pr348-f9e53ad" || test "${RELEASE_ID}" = "during-practice-pr351-352-a44b602" || test "${RELEASE_ID}" = "billing-pr354-014198ea" || test "${RELEASE_ID}" = "billing-pr376-dff3e6d3" || test "${RELEASE_ID}" = "billing-pr394-7befb7f2" || test "${RELEASE_ID}" = "billing-pr394-deploy-7befb7f2" || test "${RELEASE_ID}" = "clipboard-notes-pr372-e445688c" || test "${RELEASE_ID}" = "billing-pr394-hosting-7befb7f2" || test "${RELEASE_ID}" = "billing-pr410-deploy-96a1452d" || test "${RELEASE_ID}" = "pricing-entry-pr415-a4e01f3" || test "${RELEASE_ID}" = "billing-pr410-functions-96a1452d"; then
  grep -Fq '/coaches/execution/clipboard-2.0/?session=' application-source/public/coaches/attendance/session.js
  ! grep -Fq 'planning=1' application-source/public/coaches/attendance/session.js
else
  grep -q 'executionMode === "hybrid"' application-source/public/coaches/attendance/session.js
  grep -q 'planning=1' application-source/public/coaches/attendance/session.js
fi
if test "${RELEASE_ID}" = "tier-aware-groups-pr150-36374e8d" || test "${RELEASE_ID}" = "unified-hybrid-pr152-0c2dc9d8" || test "${RELEASE_ID}" = "unified-hybrid-pr155-34fa3550" || test "${RELEASE_ID}" = "unified-hybrid-pr158-93379221" || test "${RELEASE_ID}" = "hybrid-four-groups-pr161-0e25eb7e" || test "${RELEASE_ID}" = "hybrid-four-groups-pr163-9dbc15b0" || test "${RELEASE_ID}" = "attendance-step2-pr167-5682e26d" || test "${RELEASE_ID}" = "hybrid-ack-pr169-4942bbdf" || test "${RELEASE_ID}" = "groups-hybrid-pr171-e3316876" || test "${RELEASE_ID}" = "clipboard-handoff-pr175-3ac894ff" || test "${RELEASE_ID}" = "attendance-rims-pr177-29511f23" || test "${RELEASE_ID}" = "clipboard-groups-pr179-56428746" || test "${RELEASE_ID}" = "clipboard-hybrid-pr181-afe54629" || test "${RELEASE_ID}" = "clipboard-hybrid-fix-pr183-dd89f6d3" || test "${RELEASE_ID}" = "clipboard-hybrid-pr185-1848238c" || test "${RELEASE_ID}" = "clipboard-hybrid-pr187-f4ff13f7" || test "${RELEASE_ID}" = "clipboard-cleanup-pr189-9484b8ab" || test "${RELEASE_ID}" = "clipboard-redirect-pr191-55e27c81" || test "${RELEASE_ID}" = "clipboard-waves-pr193-c750a4cb" || test "${RELEASE_ID}" = "big-clock-pr197-cb623cc" || test "${RELEASE_ID}" = "big-clock-recovery-pr199-027719c" || test "${RELEASE_ID}" = "post-practice-pr201-cd38b37" || test "${RELEASE_ID}" = "post-practice-pr203-ce05fc7" || test "${RELEASE_ID}" = "post-practice-pr205-1512a78" || test "${RELEASE_ID}" = "post-practice-testfix-1ad804f" || test "${RELEASE_ID}" = "post-practice-save-pr209-33b5fa8" || test "${RELEASE_ID}" = "post-practice-savefix-cb26a6c" || test "${RELEASE_ID}" = "coach-xp-integration-pr213-3f7812b" || test "${RELEASE_ID}" = "attendance-bottom-pr215-5a08344" || test "${RELEASE_ID}" = "single-roster-pr217-7beb0a6" || test "${RELEASE_ID}" = "clipboard-shared-pr220-8c9822f" || test "${RELEASE_ID}" = "xp-approval-pr222-8417ae6" || test "${RELEASE_ID}" = "one-click-xp-pr224-47f6dbd" || test "${RELEASE_ID}" = "bulk-xp-z2h-pr227-f160377" || test "${RELEASE_ID}" = "bulk-xp-fixed-pr229-3fbb3e0" || test "${RELEASE_ID}" = "xp-http-headers-pr231-fe378b4" || test "${RELEASE_ID}" = "xp-client-auth-pr240-ee96af6a" || test "${RELEASE_ID}" = "cross-academy-pr253-e9980457" || test "${RELEASE_ID}" = "coach-companion-remote-pr305-11539235" || test "${RELEASE_ID}" = "coach-companion-final-pr305-5ec93994" || test "${RELEASE_ID}" = "attendance-admin-init-pr308-0b06a778" || test "${RELEASE_ID}" = "promotions-winter-pr317-8e2b9c6b" || test "${RELEASE_ID}" = "promotions-contrast-pr322-b48c9c0" || test "${RELEASE_ID}" = "promotions-final-pr325-c4df1254" || test "${RELEASE_ID}" = "coach-companion-auth-pr338-b02a3d6" || test "${RELEASE_ID}" = "coach-companion-controls-pr343-9dac6d4" || test "${RELEASE_ID}" = "clipboard-controls-pr346-cba1dbd" || test "${RELEASE_ID}" = "clipboard-layout-pr348-f9e53ad" || test "${RELEASE_ID}" = "during-practice-pr351-352-a44b602" || test "${RELEASE_ID}" = "billing-pr354-014198ea" || test "${RELEASE_ID}" = "billing-pr376-dff3e6d3" || test "${RELEASE_ID}" = "billing-pr394-7befb7f2" || test "${RELEASE_ID}" = "billing-pr394-deploy-7befb7f2" || test "${RELEASE_ID}" = "clipboard-notes-pr372-e445688c" || test "${RELEASE_ID}" = "billing-pr394-hosting-7befb7f2" || test "${RELEASE_ID}" = "billing-pr410-deploy-96a1452d" || test "${RELEASE_ID}" = "pricing-entry-pr415-a4e01f3" || test "${RELEASE_ID}" = "billing-pr410-functions-96a1452d"; then
  grep -q 'NORMAL_TRAINING_GROUP_CAPACITY = 3' application-source/public/coaches/attendance/practice-group-policy.js
  grep -q 'MAX_TRAINING_GROUPS = 4' application-source/public/coaches/attendance/practice-group-policy.js
  grep -q 'fourGroupAcknowledgement' application-source/public/coaches/attendance/session.html
  grep -q 'trainingGroups: groups' application-source/public/coaches/execution/session-builder/session-builder.js
  ! grep -q 'trainingGroups.slice(0, 3)' application-source/public/coaches/execution/session-builder/session-builder.js
else
  grep -q 'trainingGroups.slice(0, 3)' application-source/public/coaches/execution/session-builder/session-builder.js
fi
grep -q 'autoBlocked = selectedMode === "auto"' application-source/public/coaches/execution/session-builder/session-builder.js
RELEASE_ID="${validation_release_id}"
if test "${RELEASE_ID}" = "promotions-winter-pr317-8e2b9c6b" || test "${RELEASE_ID}" = "promotions-contrast-pr322-b48c9c0" || test "${RELEASE_ID}" = "promotions-final-pr325-c4df1254"; then
  node --test application-source/tests/functions/promotions-routing-contract.test.mjs
  node --check application-source/public/connect/try-a-class/try-a-class.js
  node --check application-source/public/promotions/winter-wrestling/winter-wrestling.js
  node --check application-source/public/connect/admissions-requests/admissions-requests.js
fi
