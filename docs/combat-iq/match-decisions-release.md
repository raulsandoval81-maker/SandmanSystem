# Combat_IQ: expanded Foundations and IQ 1 Match Decisions

Status: implementation draft; not ready to merge or deploy. The production
baseline is release run #50. Keep current athlete access intact until the full
replacement is playable and verified. No Head-to-Head, Survival, Ranked,
leaderboard, athlete XP, rank, or account/session changes in this release.

| Layer | Scope |
| --- | --- |
| IQ 0 Foundations | Rules education, Classic and qualifying within the selected reviewed ruleset. Default wrestling to USA Wrestling Kids Folkstyle under 14 and California High School Folkstyle at 14+. Within wrestling, offer age-eligible Freestyle and offer Greco-Roman only at 14+ once their Foundations banks are ready. Keep other active sport and division eligibility. |
| IQ 1 Match Decisions | First rank promotion opens access within the active discipline; same difficulty progression for every supported eligible ruleset. Replace the IQ 1 entry only once the corresponding real Match Decisions pool is available. |
| IQ 2 / 3 / 4 | Head-to-Head / Survival / Ranked remain outside the release. |

## Content and scoring

- 25 distinct coach-reviewed, published, age-eligible decision families per difficulty and
  ruleset. Do not count test fixtures, drafts, duplicate concepts with cosmetic
  changes, or one scenario from another eligible age or sport pack.
- Classic draws five; replay swaps all five. The qualifier draws twenty with no
  overlap by decision family with the most recent Classic in the same mode,
  ruleset and difficulty. Practice variants never enter a qualifier. Each card
  needs a reviewed decision family and round use; retellings share one family.
  Classic explains answers immediately; qualifying explains them after scoring.
  Preserve Foundations' current rules grading. Match Decisions Beginner has two
  choices (0 and 5). Intermediate and Advanced have three (0, 3 and 5).
- 85 of 100 base points passes. No streak points. Honor the next difficulty only
  when it is ready. This neither changes athlete rank/XP nor gates another mode.
- Separate local progress by athlete, ruleset and mode. Preserve Foundations,
  old play results and review history; never grant a Match Decisions pass from
  a Foundations pass. Preserve the current athlete profile as discipline owner.
- Each scenario states information the athlete actually has. No assumed
  judges' score; no division-specific procedure without a current reviewed rule
  source. Intermediate partial credit is defensible but incomplete. Advanced
  uses explicit reasoning or changed situation; not hidden clues or word games.

## Release gate

1. Source-check every new Foundations bank, coach-review decisions, and verify
   age, division and 25 distinct eligible cards per presented difficulty.
2. Wire signed-in UI, round summaries and saved difficulty passes. Verify
   returning to the mode, 13/14 transition, no youth Greco, and no discipline
   switching in the quiz. Verify rank-zero cannot open IQ 1.
3. Check 84/85 partial-credit boundary, replays, nonoverlap, missing bank,
   preservation of existing athlete experience, and cross-mode isolation.
4. Test exact candidate signed in on staging, with temporary test accounts
   cleaned up. Scope protected production to reviewed Hosting files only, keep
   reviewer and rollback protections, and verify deployed bytes/readback.


## Owner-directed production candidate

The project owner authorized releasing the exact prepared cards before his personal content review. His personal lesson review follows publication. This is not a declaration that he reviewed the cards. The prepared bank files use explicit owner-release authorization for newly included cards, separate from coach-verified or source-verified labels. Existing verified source cards keep that status only where their question, explanation and options did not change. Only the graded Match Decisions cards are included; the separate practice-only variants are not in this candidate.

The previously protected Foundations workflow and its exact candidate pins are not evidence for this revision. Require new exact-build signed-in staging and an eligible protected production reviewer. Do not bypass an environment approval or substitute the old staging logs. The post-launch Coach Tools preview is not in this shipment.
