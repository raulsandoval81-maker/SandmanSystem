# Santa Ynez scheduler: staging callable bootstrap

This workflow option creates only the two absent Gen 2 competition callables, in
sandman-combat-staging / us-central1. It never updates the existing Save
function, schedules, rules, role bindings, or Hosting. Production is excluded.

- Trusted workflow: .github/workflows/staging-exact-sha-release.yml on main.
- Release ID: competition-schedule-2b2562cf.
- Action: competition-schedule-stage-create.
- Project confirmation: sandman-combat-staging.
- Candidate SHA: 2b2562cfcfce2d85ca972b8bef23b6376a446806.
- Staging create approval: APPROVE_COMPETITION_SCHEDULE_CREATE_TWO_STAGING_ONLY.
- Staging transport approval: APPROVE_EXISTING_COMPETITION_CALLABLE_TRANSPORT_STAGING_ONLY.
- Dispatch only from main, first attempt, through the existing staging reviewer gate.

The job builds before authenticating and packages one callable per archive.
The generator uses create-only Cloud Functions requests and finds conflicts in
both Function generations across regions and in Cloud Run in us-central1.
Staging create, rollback, transport, and existing service account permissions
are checked before any uploads or creates. An explicit, verifiable staging build
and runtime account on the current Save function is required; no default-account
guess, no role grant, and no use of a production identity.

Order: create the family reader, verify its revision and signed-in synthetic
parent read, then create the publish callable and verify its auth gates using
requests that cannot change any event. Only each newly created backing service
can receive the explicitly approved transport change; the Cloud Run patch
uses the service etag and changes only invokerIamDisabled. This allows Firebase
client requests to reach the application; the application's Firebase sign-in,
guardian relationship, and staff authorization checks remain in force. Requests
without Firebase sign-in must still be rejected.

The run receipt records target, upload source, operation, revision and phase.
A file labelled STOP_NO_RETRY is partial evidence only. After a failure,
reconcile the recorded operation without redispatching. No automatic deletes:
review and separately authorize rollback, match the exact staging function,
candidate, run ownership label, and recorded revision, delete only a function
created by that run, then verify both Function and backing service absence. If
ownership or revision is ambiguous, do not delete. No restore of Save or Hosting
is necessary for this phase because they are not changed.

A pass does not deploy the year/Save/Hosting repair or publish the 27 events.
The next staging phase must require both new callables to exist with verified
ownership and test signed-in Management save/publish with synthetic 2027 and
untouched 2028 events. Do not rerun the earlier absence-only preflight after
creating the publish function.
