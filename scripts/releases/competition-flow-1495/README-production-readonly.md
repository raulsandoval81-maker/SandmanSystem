# Competition #1495 protected production preparation

Staging acceptance run 52412344981, artifact 18098458971, SHA-256
215429d710b193210ffe5b8cb3df75a2b488688f10b6643f1aba414853fd598d,
verified the signed-in six-step browser flow, crossover roster, denied access,
results persistence, and exact cleanup with zero XP requests and no production
writes. Only four existing Function archives and nine Hosting assets are
proposed. Member schedule and publication Functions are read but not modified.

The production-only candidate normalizes the canonical event identifier after
verified participation so a legacy request without an explicit eventId can
reenter a retried transaction. It does not alter eligibility, amounts, caps,
award keys or existing manual event behavior. Exact prior candidate hashes
must match; only the four identical policy copies change a single line
relative to #1495. This matches the normalization already tested in staging.
Local tests against both previously reconstructed production engines proved the
same request object survives a second transaction, mismatched IDs are rejected,
and two simultaneous legacy awards credit exactly 15 XP total. No production
records were used.

The protected read-only workflow compares all six current Function archives,
their serving revisions and hashes, live Hosting rollback pointer/inventory
and both origins, then emits the exact 21-file local candidate payload and
rules bytes. It verifies active rules with seven synthetic identities in a
localhost-only Firestore emulator (35 direct access denials). The result is
evidence only: no deployment, staff or athlete records, rules, IAM, scheduler,
or Hosting writes. A mismatch stops the audit. A separately reviewed release
installer and separate production approval are required before any write.
