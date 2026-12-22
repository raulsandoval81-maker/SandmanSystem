# Youth age-lane release candidate

- Ages 7–8: coach-led Acts, independent Strength at Prospect Stripe 1, Honor at Prospect Stripe 2.
- Ages 9–13: independent Strength at Shadow Stripe 1, Honor at Shadow Stripe 2. Historical Acts remain viewable but no default Acts cards.
- Unknown or invalid age: no new remote gate; existing explicit previously earned remote unlocks at Prospect or later stay active. Stale Shadow flags cannot bypass progression.
- Combat: direct, verified no-merit Shadow Trainer practice from entry (presentation #1316). Proposed remote merit eligibility is the applicable rank's Stripe 3, 30 min, 5 XP, max two separate training days per week; this candidate calculates eligibility but deliberately **does not award XP** for practice. The existing timer has no trusted completion/coach-review receipt. A staged, server-owned session lifecycle, idempotency and weekly cap must exist before granting merit; no direct client XP writes or retroactive claims.
- Existing Coach-approved conditioning assignments remain separate from independent Spartan and Honor sessions. The legacy combined lane retains both gates.
- No change to Youth single rank bar, earned XP, existing session receipts, ranks, or Teen/Adult access.
- Before production: fresh Functions build, regression fixture checks, staging function deployment, signed-in synthetic age 7/8/9/13 plus missing-age checks through actual Spartan/Honor routes and coach review; verify no early/duplicate XP and grandfathered flags. Review exact Hosting/Function rollback and publish backend gates before UI, never ship a client-only permission expansion.
