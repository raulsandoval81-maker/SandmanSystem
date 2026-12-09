# Automatic Spartan delivery — review draft

Coach decision: the schedule delivers eligible Spartan work; the coach reviews the submitted results and decides XP. “Preview Session 1” must not be the only path for an eligible athlete after a drop. This draft models that behavior only. It does not change application code, deploy, create assignments, or award XP.

## Athlete and coach flow

- Resolve the signed-in athlete and cohort server-side. Keep the actual Strength unlock for their enrolled discipline (including the older legacy rule), the Youth Prospect Stripe 1 gate, and Youth coach supervision. A scheduled release for Youth is not approval for unsupervised training and does not use the remote allowance.
- Use the Strength calendar at 8 a.m. Pacific, from a confirmed rollout baseline for Session 1 and the prior session's first accepted submission thereafter. Keep missed work available; never skip or auto-advance on elapsed time alone. A coach may select the next permitted session early, but selection does not move its scheduled opening earlier. If the drop arrives while the current workout is unfinished, keep the current workout open. After the athlete submits it, use the next eligible drop for the selected workout. Pending XP approval does not block that drop. Do not ship tentative Youth calendar days from the timing proposal without confirming which calendar is effective. Do not change prescribed work/rest or rounds.
- Before the drop, show when Strength opens. After the drop, Arsenal opens the real workout directly (with the existing Start and opt-in voice controls). A preview, if retained, cannot submit. After the existing 4 × 6 workout, show 24 editable entries grouped by round and flag the best set per movement. Missing reps must not become zero automatically.
- Submit to Coach Review without awarding XP. A pending review or revision remains visible and actionable even after the next workout opens. Existing coach assignments, submitted results, and awards stay intact.

## Implementation and protected release

1. Split the current single `nextSessionN` into separate delivery and review cursors, derived compatibly from existing records. The current XP transaction advances `nextSessionN` only on approval; changing the Arsenal label alone does not remove the bottleneck.
2. Add a signed-in, athlete-only open action. Persist at most one record per athlete + session using the existing record identity and a Firestore transaction. Keep existing load calls read-only for parents, coaches and staging probes. Reloads and concurrent opens must preserve the existing record. Validate the current cohort, enrollment, suspension, requested session and date on the server. Never accept eligibility or a release timestamp from the client.
3. Resolve Coach Review to a specific in-scope submitted session and revision, not the delivery cursor. Reuse the canonical receipt, approved thresholds, caps, youth/older XP routing and staff authorization. Never infer an award from a scheduled drop. Do not touch Honor, Challenge Block, or Iron Work behavior; test the existing Challenge requirement with a scheduled Spartan and a pending review before release.
4. Verify in protected staging using designated test identities: eligible first drop; next drop with prior review still pending; existing assignment and revision intact; under-threshold, suspended, and wrong-track athletes blocked; simultaneous opens yield one record; summary reaches the correct Coach Review; XP remains unchanged until a coach verifies; duplicate award rejected. Test Youth and older pace separately, including DST. Keep production approval separate.

Local model test: `node --test drafts/spartan-scheduled-delivery/delivery.test.mjs`.
