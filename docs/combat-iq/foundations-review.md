# Foundations content review gate

This is a review package, not a publication approval. None of these drafts changes the live catalog.

| Beginner pool | New draft cards | Current playable Beginner floor | Before release |
| --- | ---: | ---: | --- |
| USA Wrestling Kids Folkstyle, under 14 | 21 | 5 | Approve an age-valid set of 25 distinct concepts; certify the scoring baseline against the current event's modifications. |
| IFMA Youth Muay Thai | 20 | 5 | Approve 25 youth-appropriate cards for every supported age; keep contact formats and event-specific assumptions out of the shared pool. |
| USA Boxing Teen/Adult | 20 | 5 | Approve 25 division-neutral cards for each supported age; reject redundant coverage of stop/time commands and any local-event assumptions. |
| California High School Folkstyle, 14+ | 26 (25 scored candidates + 1 orientation) | 0 | Review against the current NFHS rules, CIF state rules and Central Section bulletins; replace any overlapping or unconfirmed item. |

## Review and publication

1. Reconcile each draft with the listed primary source and the 2026–27 edition or published event rules. Verify the exact division and age scope, including the age-14 transition. Keep California orientation out of scoring.
2. Retain different rule concepts, not cosmetic variants. Check for overlap with previously published Beginner questions, especially the referee's time command in Boxing and near-fall scoring/recovery in Folkstyle. Fill any shortfall before staging.
3. Record the approved IDs and associated reviewer. Convert only approved items into production-bank schema. The editor should verify one correct option, binary 5/0 scoring for qualifying questions, and independently balanced distractors. Never publish from this review list automatically.
4. Run `node scripts/content/check-combat-iq-foundations-readiness.mjs --require-ready`. Run full signed-in testing before any production switch. Keep the existing release intact until every required pack passes.
5. Style Switch and Ref's Call must not look playable until their mode content and rank access are verified. The existing road map labels are not evidence of implemented gameplay.
