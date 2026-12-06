# Athlete OS cleanup production release

**Scope:** the 19 reviewed Hosting assets and a source-only update of the existing `challengeBlockCall` Gen 2 callable. Not a full Hosting or Firebase deploy. No rules, IAM, other Functions, real member records, XP rules, eligibility, or training release timing changes.

## Before release

1. Require passing CI on the reviewed release commit; a named production reviewer must approve the live job separately.
2. Apply no new IAM through the workflow. The existing one-object Storage grant expires at 18:47:17 UTC on December 6, 2026. If access expired, ask separately before requesting another temporary grant.
3. Restore evidence is production preflight #3 (run 47681319352), with the 19-file candidate from staging acceptance #592. The release rebuilds the function ZIP from the staged source and rejects even a one-byte change from the staged ZIP.
4. If production has drifted, stop and capture a fresh, reviewed baseline. Do not widen permissions, substitute an account, use staging credentials, or rerun the same workflow attempt.

## Execution and verification

The protected job first revalidates the prior production Hosting inventory and reads/hashes the exact old callable archive generation. It checks the current function's runtime and build accounts, write permissions, and act-as authorization without changing IAM. It prepares and verifies an inactive Hosting version, then patches only the callable source. It verifies the canonical deployed ZIP hash and the preserved runtime before publishing Hosting. After publishing, the job verifies the active release and all 19 public responses against the exact candidate bytes. It does not create production test athletes or perform authenticated member acceptance.

## If it stops

Do not click Re-run. Read the job journal and compare current Hosting release and callable revision with the receipt. Before any rollback, an eligible production operator must verify the recorded old immutable ZIP generation and the old finalized Hosting version against the preflight receipt, verify current live state, and approve the exact rollback scope. Roll back only resources this release changed. If the callable succeeded but the Hosting activation did not, leave the original Hosting release in place and escalate the partial result; do not automatically roll back or publish. Never replace a newer unrelated release as part of rollback.
