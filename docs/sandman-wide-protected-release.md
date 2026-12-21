# Protected Sandman-wide dark install

The workflow accepts only the merged release source
`ed832f70b69cbc9698d5651955487ac75cef0f27` (#1261 and #1262).
The PR check is offline. Both manual operations use the existing protected
`production` environment, on the reviewed `main` commit, first attempt only.

1. Run **preflight** with the project, exact workflow main SHA and exact reviewed
   source SHA. Do not fill the release approval or reviewed-receipt fields.
   It reads the deployed XP function, its versioned backup source, and the
   current Hosting inventory and exact five served page files. It checks the
   new function and its transport are absent. It creates no cloud resources.
2. Review the receipt and its SHA-256, the rollback function source,
   the current Hosting rollback version, and the scope. Run **release** only
   with a separate production approval, the same reviewed commit, the receipt
   digest, and `APPROVE_SANDMAN_WIDE_DARK_INSTALL`. Fresh checks must reproduce
   that receipt before any write. Check for no other Hosting release or Leaderboard
   deploy in progress; this run must be the only operator publishing the site.
3. The release prepares an inactive Hosting version, creates only
   `manageSandmanWideConsent` and updates only the source of
   `getAthleteLeaderboard`, verifies both callables deny signed-out Firebase
   requests, then publishes the five-file Hosting overlay. Its only possible
   Cloud Run configuration write is setting callable transport on the new
   consent service; it must not change service-account bindings or IAM policies.
4. **This is not activation.** It never sets the feature flag to true.
   The consent workflow remains off and the current In-house experience is
   retained. Verify signed-in In-house in production before requesting a
   separate activation plan. There is no activation command in this workflow.

The three Athlete files require the live picker to match #1260. The two Parent
files apply only the reviewed consent changes to live bytes. If any Parent anchor
is missing, repeated, or already changed, stop and review rather than replacing
the live page. Hosting config and other file hashes are preserved.

On a stopped or partially completed release, **do not rerun**. Use the
journal to determine whether Hosting was published or either function operation
was submitted. Its evidence records the original Hosting version, existing
function source generation and rollback ZIP. Keep those backups and obtain
separate authorization for any rollback or resume. Do not change live athlete
records, existing access, Firestore rules, or XP as part of this release.
