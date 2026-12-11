# Combat_IQ Match Decisions — coach review

Start with [the review sheet](./match-decisions-coach-review.csv) (download and open in Sheets or Excel to filter). It is frozen to the [card draft at 780bc0e](https://github.com/raulsandoval81-maker/SandmanSystem/blob/780bc0ef82314621a1e6822a9107ef931d84e4f4/docs/combat-iq/match-decisions-review-drafts.json), not an approval record or the hosted catalog.

## Review order

1. Start with one ruleset and Beginner. Filter to **Safety**, **Rule or division**, or **Compare similar card** first. These tags are suggestions, not rulings. Then review the remaining cards.
2. At Intermediate and Advanced, decide whether the 3-point choice is genuinely reasonable but misses a fact, has a narrower scope, or relies on weaker reasoning. If it's equally defensible or is plain wrong, mark **Revise**. The answer text should not announce why it is only partial credit.
3. If one card could give away another in the same difficulty, mark **Practice only** or **Revise**, and put the other card's ID in the notes. Simple text similarity tags miss conceptual overlaps; compare decisions, not just wording.
4. For rule-sensitive items, verify the reference and the age or event in the stem. The app's eligibility is a product gate, not a claim that an athlete qualifies for an event. Record the exact ruling or needed clarification in notes.
5. Enter **Keep**, **Revise**, or **Practice only** per card. Keep means the prompt gives the athlete adequate facts, the rubric is fair, the explanation is useful, and the decision is distinct at that difficulty. Leave unread cards blank.

| Ruleset | Beginner | Intermediate | Advanced |
| --- | ---: | ---: | ---: |
| USA Wrestling Kids Folkstyle | 25 | 25 | 25 |
| California High School Folkstyle | 25 | 25 | 25 |
| USA Wrestling Freestyle | 25 | 25 | 25 |
| USA Wrestling Greco-Roman | 25 | 25 | 25 |
| USA Boxing | 25 | 25 | 25 |
| IFMA Youth Muay Thai | 25 | 25 | 25 |

The sheet lists **450 assessment candidates**, with **161 practice variants** kept out of it. Any practice variant used later must also pass content review before going live. A label or passing draw check is not coach sign-off. Review notes must be applied to the exact revision and rechecked; keep 25 independent eligible decisions per bank before staging. Separately, expanded Foundations needs approval of the source-checked Freestyle and Greco-Roman rules banks. The qualifier stays 20 questions, with 85/100 to pass; the five Classic decisions are reserved separately.


## Foundations review

Review [the Freestyle and Greco-Roman Foundations sheet](./alternate-style-foundations-coach-review.csv) separately. It contains 28 candidates per style, linked to the original rule and its section. It is pinned to the [Foundations draft at ad48824](https://github.com/raulsandoval81-maker/SandmanSystem/blob/ad48824cf7a53ff3340e142c35141b26b7ade12d/docs/combat-iq/alternate-style-foundations-review-drafts.json). At least 25 independent, approved Beginner cards per displayed style and every eligible age must remain after corrections. The sheet does not change the age policy (Freestyle 7+, Greco-Roman 14+, subject to existing profile eligibility).

## Production steps after the review

1. **Record exact content approval.** Identify revision and card IDs kept, revised, held, or moved to practice. If the reviewed file changes, recheck the affected cards. Approving this release to proceed is not equivalent to approving unread answers. Do not include unreviewed practice variants. Keep the current hosted banks available until their replacements pass.
2. **Assemble and pin the release candidate.** Export approved cards only. Make sure the actual hosted assets and exact candidate commit match what was signed off. Run the authored-bank readiness checks and repeat round tests against the candidate's served data; preserve legacy access on any missing or unready bank. Check that no draft source, coach answer-key export, or test fixtures are included in the publish manifest. Verify eligible age coverage and mode gating against the pinned package before staging.
3. **Run signed-in staging using synthetic athletes.** Test a wrestler under 14 (Kids Folkstyle default, eligible Freestyle, no Greco), a 14+ wrestler (California Folkstyle default, eligible Freestyle and Greco), and a multi-sport athlete who changes active discipline in their profile. Verify USA Boxing and Youth Muay Thai open only their own approved banks. Confirm rank zero cannot access Match Decisions and a rank-one athlete can, without allowing a qualifier to change rank, stripes, or XP.
4. **Check a full round, not just page load.** Replay Classic and confirm five different decisions. On the same mode/ruleset/difficulty verify a 20-question qualifier uses no Classic decision family, no repeated family, and no practice-only cards. Confirm no live grading hints mid-qualifier; explanations appear after submission. Confirm 84 stops and 85 passes, an unready next difficulty stays locked, and passes do not carry over to another athlete, ruleset, or mode. Welcome copy and the coach quote stay unchanged, with the threshold shown when qualifying starts.
5. **Use the protected release path.** Only request an eligible reviewer after the signed-in staging run passes on the exact artifact set. Keep rollback in place. Verify the served files and athlete experience after production. If staging fails, leave production unchanged and identify the failing check before retrying.

Out of scope: Coach Tools preview, per-athlete analytics, Shadow Trainer cadence, Combat XP, and IQ 2–4.
