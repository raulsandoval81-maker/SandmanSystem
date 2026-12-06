# Athlete OS release timing: review only

This proposal is not connected to any application, server, deployment, or workflow. It can be parked alongside Athlete OS cleanup and Shadow Trainer without changing either.

| Cohort | Spartan (Strength) | Honor |
| --- | --- | --- |
| Youth | Mon, Thu | Tue, Fri |
| Older | Mon, Wed, Fri | Tue, Thu, Sat |

Keep the existing 8 a.m. Pacific drop time. A drop makes the athlete's next sequential session available; it is not a due date. A missed drop never docks XP or skips a session. Older athletes can complete one already-open Spartan and one already-open Honor on the same day. No duplicate XP for repeats; the existing award path, eligibility, rank and approvals stay authoritative. Pacing target: up to 30 minutes for a regular session, not a new timer limit or XP rule.

Iron Work remains optional and out of the cadence change. Early Bird remains tied to Coach's Challenge XP, not Strength or Honor; leave that mapping, Sunday Challenges, and window times untouched in this pass.

## Before staging

- Honor's existing 8 a.m. scheduler is used by the lane and dashboard. Assigned Spartan instead loads the authoritative next session and explicit coach assignment from `spartanSessionCall`; a client-only change would not govern the real workflow. Integrate the same cohort-aware rule where each lane's real release is decided and display the resulting status on Home and the lane page. Use the verified cohort; preserve existing athlete identity, coach assignment, youth eligibility, repeat receipts, and XP routing.
- The review model keeps first-session behavior and active/in-progress work as-is; the next scheduled drop is after the previous verified completion. Even when a new policy is enabled later, don't relock already-open work. Verify the actual persisted evidence needed to recognize that work and effective-date the cutover before wiring it in.
- Use each lane's authoritative session count and numbering, not a blanket 40-session assumption for the separate assigned Spartan curriculum.
- Staging verification order: (1) Athlete OS cleanup, (2) Shadow Trainer assigned sport/tier, (3) release timing. For timing, cover youth/older boundaries, catch-up, prior-open/pending work, coach assignment and youth eligibility, consistent lane/Home display, and unchanged XP and Challenge behavior.

Offline review: `node --test drafts/athlete-os-release-timing/cadence.test.mjs`.
