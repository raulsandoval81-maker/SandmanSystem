# Competition schedule reader staging recovery

This is an offline review of the reader recovery. The planner has no network or deployment entry point. The trusted release workflow and its protected staging environment are unchanged. The legacy resume now stops when the reader still needs a transport change.

## Evidence and scope

Run [#732](https://github.com/raulsandoval81-maker/SandmanSystem/actions/runs/50426852309) verified the run #730 archive, then failed before creating the publish callable. The staging audit log recorded Cloud Run code 6 for an update of only `invokerIamDisabled`, with no template in the request. The unchanged baseline had generation 1, an enabled Invoker IAM check, and ready revision `listmycompetitionevents-00001-yoj`. That failed request must stay closed.

The only recovery target here is `sandman-combat-staging/us-central1/listmycompetitionevents`. The application candidate is `2b2562cfcfce2d85ca972b8bef23b6376a446806`. This plan covers the existing reader. Save, Publish, Hosting, production, and schedule records are outside this recovery.

## Later, separately approved staging exercise

1. Use the protected staging identity. Re-read the Function, service, revision, and complete paginated revision inventory. Verify the active Gen 2 reader, run #730 ownership, candidate label, entry point, resolved source generation, and exact archive SHA-256 `0dc5f9ecd588306f081790423567ddf3365b45f0e770380c7dce521732a05613`. Use the existing generation-pinned verification and signed fallback if applicable. Collect the actual bytes from that verification for the offline planner and keep signed URLs and tokens out of receipts. Re-read the Function and service to rule out drift. Record the baseline revision, immutable image digest, service configuration, traffic, access setting, and ETag as rollback evidence.
2. Cloud Run can manage a function created through the Cloud Functions v2 API. The offline planner constructs the exact Cloud Run v2 PATCH body with a fresh revision name, the service ETag, and 100% traffic pinned to the original revision. Its update mask is limited to `template,traffic`, leaving Invoker IAM enabled. It explicitly replaces the saved template's image reference with the immutable staging digest from the verified running revision. It never resolves or assumes equivalence with a mutable tag. The planner compares the serialized proposed template with the running configuration and stops on drift or missing evidence. It excludes output-only build information, documented resource and client metadata, and only the two platform labels `goog-managed-by` and `goog-cloudfunctions-runtime` when they match the verified Functions ownership and runtime. Every other label, annotation, and runtime setting is compared. Errors report field names without values. The exact request stays in memory and must not be logged, since it may contain environment settings. Use only this exact request for a later approved exercise. First submit it with `validateOnly=true` and confirm the exact service and unchanged ETag before any approved private deployment. Cloud Run still needs to demonstrate that it accepts and reconciles the request. Afterward, require that the named revision is ready, uses the same digest and runtime configuration, has no traffic or tag, and has left the existing access setting and original traffic intact. Stop on any unexpected result.
3. Treat any later callable transport change as a separate approval. That access setting applies to the Cloud Run **service**, including the original traffic-bearing revision and any tagged endpoints. Before requesting approval, verify that every reachable revision uses the reviewed application authentication and record-level authorization, and that the original revision is recoverable. Cloud Run documents setting Invoker IAM at deployment time. If a new revision is required for a later approved transport change, use a second fresh revision name and the same digest. Retain the original traffic until the service-level access change and its reversal have been explicitly reviewed. Where a Cloud Run v2 request is prepared, use the documented `validateOnly=true` option first and verify the result and authorization under the protected identity. A validation response alone cannot prove that a real deployment will reconcile or that the callable is safe to expose.
4. Route traffic only after the protected staging checks approve it. Preserve the original revision. Rollback must restore both original routing and the enabled service-level Invoker IAM check. Rehearse the latter with a distinct private revision name if Cloud Run reconciliation requires one, and confirm that the original digest and runtime settings remain available. A traffic rollback alone leaves service access as configured. Confirm the resulting traffic, access and unauthorized behavior before declaring rollback complete.

A protected implementation and live validation of the above steps are future work. The existing resume action also pins the pre-recovery revision, so it requires a later reviewed change to consume a verified recovery receipt before it can resume Publish. Do not dispatch it against the recovery revision with the legacy inputs.

## Acceptance after separately approved callable transport

Use only synthetic staging fixtures and read-only calls at the actual staging callable endpoint. Check all response bodies for event data leakage, even on errors.

- A request with no Firebase credentials fails with `UNAUTHENTICATED`.
- A valid parent without authorization for the requested athlete or record fails with `PERMISSION_DENIED`. Check a linked parent requesting records for a different athlete as well.
- The authorized synthetic test parent can read the expected published events for the linked athlete. Check excluded and draft events are absent, expected events appear once, and the response contains only records the parent is authorized to read.

The offline mocks verify configuration comparison and response checks. The live evidence identifies the differing container field as the image reference. The tag does not establish digest equality. Recheck the running digest, the platform labels, and the exact request with fresh authenticated snapshots without exposing values. If the offline gate blocks, stop before requesting a deploy. Cloud Run revision reconciliation, private deploy, transport, rollback, and signed-in acceptance remain unverified.

## Google Cloud references

- [Manage Functions v2-created functions with Cloud Run](https://docs.cloud.google.com/run/docs/functions/comparison)
- [gcloud run deploy flags](https://docs.cloud.google.com/sdk/gcloud/reference/run/deploy)
- [Cloud Run traffic and rollback](https://docs.cloud.google.com/run/docs/rollouts-rollbacks-traffic-migration)
- [Invoker IAM settings](https://docs.cloud.google.com/run/docs/authenticating/public)
- [Cloud Run v2 update validation](https://docs.cloud.google.com/run/docs/reference/rest/v2/projects.locations.services/patch)
- [Cloud Run v2 revision metadata](https://docs.cloud.google.com/run/docs/reference/rest/v2/projects.locations.services.revisions)
- [Cloud Run v2 revision template](https://docs.cloud.google.com/run/docs/reference/rest/v2/projects.locations.services#RevisionTemplate)
- [Cloud Run v2 container fields](https://docs.cloud.google.com/run/docs/reference/rest/v2/Container)
- [Google Cloud platform log labels](https://docs.cloud.google.com/logging/docs/api/platform-logs)
