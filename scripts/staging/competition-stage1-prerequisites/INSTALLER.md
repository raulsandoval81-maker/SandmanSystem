# Protected installer: first checkpoint only

The Coach authorized preparing a staging-only installer and the browser transport
setting for the **new missing** `setCompetitionPublication` callable only. This is
a reviewable draft, not approval to merge or run it.

The existing staging workflow now has a dedicated create-only action with exact
candidate and merged-tooling revision checks, a protected staging reviewer, the
same trusted staging identity, a single-service transport approval, and no
production path. Its old create action remains semantically unchanged; its steps
are extracted into a composite only to keep the workflow under GitHub's limit.

The action checks all approved staging Hosting and three callable baselines,
generation-pinned source archives, configured runtime/build identities, IAM
digests, permissions and verified synthetic accounts. It overlays only the two
compiled publication/helper modules onto the exact verified archived save source,
preserves existing dependencies, and exports only the new publication callable.
It creates only the confirmed-absent target. No existing callable, Hosting release,
database record or IAM policy is changed. The newly created labelled staging
service alone may receive the explicit browser transport change; its IAM policy
digest must remain identical. Firebase authentication, synthetic claim, role and
academy checks remain mandatory. Verify unsigned and guardian denial, and a
signed-in manager's invalid-input rejection, without submitting an event.

If any step fails or is ambiguous, stop and inspect the recorded receipt; do not
rerun or automatically delete anything. A later rollback needs exact new
resource/revision ownership evidence and separate authorization.

After that first checkpoint, separately prepare and approve the remaining
existing list/save source updates and exact five-file Hosting overlay. Then
signed-in synthetic acceptance can exercise the full test-site flow. PR #1351
and real event metadata stay untouched. The staging-only guard makes the
candidate unsuitable for production. Do not run the obsolete two-missing-
callable installer or merge/deploy this draft casually.
