# Sandman Athlete OS → Commercial Roadmap

**Status:** Product direction and review backlog, not implementation authorization.  
**Updated:** 2026-11-28  
**Principle:** Audit existing Academy code/rules, reuse canonical systems, and protect production before any implementation.

## Product architecture

- Three Athlete OS pillars remain **Combat, Strength, Honor**. Spartan Training is an athlete-facing Strength experience using existing F4/F8 Conditioning sources and historical IDs, **not** a new engine or pillar.
- The Academy is the real-world validation environment. Commercial should package proven workflows for multiple organizations without embedding Academy-only operational assumptions into platform-wide rules.
- Preserve youth rank XP doctrine and teen/adult separation of training tracks from Combat XP. Do not silently change current XP caps, receipts, or rank protections.

## Active completion gate — Sprint 4 (not yet finished)

1. Close verified field-integrity defect in PR #894: use `affectedKeys()` to cover Coach-owned assignment additions/deletions. Keep it isolated and verify CI and emulator; no unapproved merge/deploy.
2. Reconcile PR #890 approved F8 Level 3 timers separately.
3. Implement trusted training submission, Coach/system review status, progression, and exactly-once Strength XP within existing authorization, Vault, F4/F8, and authoritative XP services.
4. Run real Coach/Athlete/browser acceptance, emulator security tests, and idempotency verification.
5. **Do not build speculative AI, yoga content, or new workout engines as part of this gate.**

## Near-term design review — Daily Strength + Honor

**Candidate product rule (needs implementation audit and final policy approval):** offer one eligible timed Strength session and one eligible Honor session on the same day; hard cap **one creditable session per lane per local calendar day**, independent of the number of interface visits. Both may earn 5 XP (potential 10 combined) only when evidence and verification rules allow. No repeat-to-farm XP; preserve historical submissions, daily locks, age limits, the currently approved 45-minute F4 10-XP exception pending explicit reconciliation, and existing youth F8 limits.

Before coding:
- Inventory all existing scheduled release windows, daily locks, source IDs, completion guards, and Coach review/XP protections.
- Reconcile current alternating-day releases with the proposed same-day dual-lane model; check the effect on Road2Champion and Path2Legend pace before changing earning schedules.
- Define local-day boundaries and missed-day behavior; no unlimited catch-up or automatic progression from timer activity alone.
- Preserve appropriate recovery windows and age-specific workload guidance. The daily availability is an **opportunity**, never an expectation to train hard each day.

## Review deadlines and system continuity

**Desired behavior, not confirmed existing implementation:** Sandman issues approved workouts on a schedule and does not indefinitely block the next eligible session when a Coach is busy. Define a Coach review/contest window (midnight local time of completion day was discussed but not approved as final), an automated deadline resolution policy, and trustworthy evidence requirements **before** allowing automatic XP credit. A timed session alone must not establish that the exercise was completed or technically correct.

Later Coach corrections must reference the original submission and XP receipt, be reasoned and auditable, not allow arbitrary negative XP, and respect already earned rank protections. Never let a Coach or AI unilaterally rewrite immutable history.

## Later Strength programming refinement — Spartan Training

After Sprint 4: assess existing approved F4/F8 Vault sessions for movement-focus tags and workload before producing new content.

Possible athlete preference:
- **Rotating**: appropriate three- or four-session sequence distributing lower body, upper body, anterior/posterior or combined movement emphases.
- **Full-body**: variable full-body sessions with suitable intensity and recovery.

The preference should change sequencing, **not XP advantage**. Sandman manages the eligible next session; Level 1 begins the sequence and Levels 1–3 are the only currently approved Spartan curriculum. Levels 4–6 stay unavailable pending curriculum approval. Youth, teen, adult programming and recovery requirements differ. Do not treat muscle-group rotation alone as proof that daily strenuous training is safe.

## Later Strength expansion — Mobility & Recovery / Yoga for Combat

Create a future category within Strength for:
- Combat mobility: controlled hips, ankles, shoulders, balance and movement quality.
- Recovery: gentle mobility, restorative work, breathing, appropriate rest.
- Yoga for Combat: age-appropriate balance, movement transitions and body awareness.

Recovery is part of training judgment, **not punishment, XP farming, or a new top-level pillar**. Respect the one-creditable-Strength-session rule unless a future owner-approved policy expressly changes it. This content is not part of Sprint 4 and must be reviewed for age appropriateness and safety.

## Later AI architecture — Permission-scoped assistance

One shared underlying AI architecture with distinct authorized experiences:
- **Athlete AI:** explain approved sessions and feedback, support understanding and self-reflection.
- **Coach AI:** summarize progress, delayed reviews, evidence concerns, curriculum support; recommend, not automatically certify proficiency.
- **Parent AI:** age-appropriate authorized progress explanations and schedules; never expose private Coach notes/other athletes.
- **System AI:** monitor review delays, progression integrity, anomalous evidence and workflow health.

Build on trustworthy server records, role/relationship permission checks, audit trails and human override processes; do not deploy AI as a substitute for access control, an authoritative XP engine, safety judgment, or technical skill verification.

## Commercial readiness / tier hypotheses

**Core candidate:** proven Academy workflows — identity and authorization, enrollment/operations, Coach roster, assignments, scheduled release, progress, verified XP, reports, fair review deadlines.

**Plus candidate:** richer personal development summaries and authorized AI guidance.

**Pro candidate:** advanced coaching intelligence, analytics and additional automation.

These are unapproved packaging ideas, **not** current prices, contracts, paid entitlements, or a prerequisite to basic fair progression. Core should never require a paid AI tier for an athlete to avoid indefinite review delay.

## Milestones and release discipline

- **Sprint 4:** finish and verify security + existing Spartan workflow + authoritative XP, keeping separate PRs and STOP_NO_RETRY.
- **Sprint 5:** daily Home Base/WOD and habits, after verification.
- **Sprint 6:** challenges, achievements and games.
- **Sprint 7:** FuelAI/TrainingWise/MealWise/WeightWise integration, privacy first.
- **Sprint 8:** OS cohesion, English/Spanish, accessibility, comprehensive acceptance and launch hardening.
- **Future roadmap:** approved training rotation/full-body preferences; mobility/recovery and Yoga for Combat; adaptive recovery; role-scoped AI; Commercial multi-tenant validation and packaging.

**Commercial release gate:** demonstrate one real end-to-end Academy workflow for Athlete, Coach, Parent, and Management; confirm security, stability, supportability, and tenant isolation before selling access. Future ideas do not have to be built before Commercial V1.
