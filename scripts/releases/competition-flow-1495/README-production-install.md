# Competition #1495 exact protected production installer

Signed-in staging acceptance 52412344981 and protected production read-only
audit 52414784182 passed. SHA-256 pinned artifacts prove 35 direct-client
denials on the active production rules, the authorized crossover flow, the
persisted result, the synthetic cleanup, and exact candidate bytes.

This release-only workflow changes **four existing Function sources** and
**nine Coach Hosting assets**. It installs award safeguards before enabling
attendance writes, preserves both other audited Competition Functions, and
publishes Hosting only after all four Function revisions and their source
archives have been verified. It requires the current main commit, immutable
application and audit pins, the exact production project, a separate manual
workflow dispatch and the existing independent production reviewer gate.
PR and merge do not deploy.

Before the first write it rereads all six source archives, confirms revision
and runtime invariants, exact rules, Hosting configuration, file inventory,
both public origins, required existing permissions and rollback bytes. It
creates an inactive Hosting version with all 3,224 previous paths plus one
new file; only the nine reviewed paths may differ. The write allowlist binds
each signed upload to its precise archive and Function target. No rules, IAM,
scheduler, enrollment, records, or XP are written by the installer.

Every target mutation is journaled; no blind retry. A verified failure before
publishing restores known applied Function sources in reverse order. If an
operation outcome is uncertain, stop for operator reconciliation. If a
post-publish check fails, restore the exact reviewed Hosting version where
safe, but retain the new award safeguards pending operator reconciliation,
since a Coach may have begun using the new workflow. No historical records
are altered. Production signed-in acceptance should be real Coach inspection
and normal authorized use, not a synthetic award.

Offline verification: exact artifact, six safety tests, both prior XP-engine
retry regressions and signed-in staging proof. This PR contains installer and
tests only, no broad source or frontend replacement.
