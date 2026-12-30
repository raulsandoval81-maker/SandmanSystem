# Guardian recovery 1530 release

Release-only draft for the private Gen2 callable `recoverGuardianInvitation21` in `sandmandashboard` (889326401061), us-central1. Source commit `188410cda6f4d4e06ddd0ea71623d5b72abf81a9`. Node.js 22, one instance, concurrency one, 256 MiB, one CPU, 60 seconds. The build and runtime use the existing compute identity verified by the production witness. No application index, Firebase CLI deploy, invocation, Firestore document access, hosting release, rules deployment or IAM mutation in the protected job.

[Exact input and archive hashes](manifest.json). ZIP SHA-256 `1dafafdbb139a25c6f6ed583d2448d58ca1d37522cc82374aa0611c32055dc3a`. Nine files comprise the single-export index, six compiled modules, package.json and the pruned lock. Direct dependencies are firebase-admin 12.7.0 and firebase-functions 4.9.0. The receipt module is imported for verification helpers. No mail provider or Stripe SDK is included.

## Evidence and limits

Two local builds produced identical hashes. Node 22.22.0 and npm 10.9.4 passed 49 synthetic tests including the legacy absence, conflict and malformed denials, replay, transaction conflict and isolated Firestore emulator patch comparison. Two additional packaged export tests cover signed-out and staff/location rejection. Eight offline release tests cover guards, drift, route restrictions and mocked creation/readback. Staging here is a local demo project and emulator, without a cloud staging deployment. The live baseline and runtime IAM capabilities remain unverified until the approved baseline run. Historical inspection 52688570159 is neither a current inspection nor authority to repair.

## Separately approved release

1. After review and separate merge approval, record the full new main SHA as HEAD. Verify the production environment still requires getathleteready with self-review blocked. Confirm an existing authorized operator can use private Cloud Run transport and Firebase staff authentication. Stop if either access is unavailable. Do not change IAM or expose the endpoint.
2. Owner dispatches **Protected private guardian recovery 1530** from main. Set phase `baseline`, confirm_project `sandmandashboard`, confirm_head to HEAD and confirm `READ_ONLY_GUARDIAN21`. Leave baseline_run and baseline_digest empty. Independent reviewer approves the production job. It checks project, permissions, Gen1/Gen2 inventory, Cloud Run and function absence, Hosting and Firestore rules twice. Review the receipt and its digest against the expected production state. Stop for any drift, unexpected identity, missing authority or existing target.
3. Only after distinct release approval, owner dispatches the same workflow from unchanged main. Set phase `create`, same project and HEAD, confirm `CREATE_PRIVATE_GUARDIAN21`, baseline_run to the successful baseline run ID and baseline_digest to its 64-character receipt digest. Obtain independent production approval again. An expired receipt or changed head requires a new review. Neither phase accepts a different source or target.
4. Verify the successful create receipt, generation, operation, revision and unchanged baseline. The job checks source readback, runtime and private transport configuration. It leaves the Invoker IAM check enabled. No automatic retries, rollback or invocation. Preserve both receipts. No signed URLs, credentials, recipient addresses or intake tokens belong in Actions inputs or logs.

## After release

Only an already-authorized private invoker with a separate active Management/admin Firebase session may use the callable. Use the private service audience for the Google identity token in X-Serverless-Authorization and the Firebase ID token in Authorization. Never substitute the release identity for staff. Keep operator data in a secure client.

1. Inspect in a separate request with mode `inspect` and independently verified confirmedRecipient. Review all flags and the fresh revision privately. Stop on expiry, drift, conflicts or failed checks.
2. Only after explicit case approval, make a separate mode `repair` request with that confirmedRecipient and reviewedRevision. It rechecks the transaction and writes only the missing prefill email and guardianRecovery stamp. Inspect again separately. A successful repair is no longer eligible. Never renew, rotate or send as part of recovery.
3. Any later delivery requires its own authorization and the existing Management Review & Confirm workflow.

## Failure and retirement

The required prior state is absence. On failure or ambiguous completion stop, preserve run/operation IDs and reconcile the Cloud Functions operation, deployed generation, Run revision, source hashes and unrelated baseline read-only. Never retry blindly or delete a pre-existing resource. Suspend use on any discrepancy. After completion or abandonment request separate owner approval for retirement. Verify ownership, source label, generation, revision and digest against the receipt first. If they match, retire only this Gen2 function through Cloud Functions and verify both function and managed service absence, with the unrelated inventory unchanged. No deletion is included here. Retirement never reverses a record change. Escalate any data issue for separate audited review.
