# #1208 protected staging installation

The candidate stays pinned at `5b7dee5b97ef7b6893bc631938bcec95a83dfa37` and unmerged. The private job checks at four-hour UTC intervals. Complete submissions become eligible at 20 hours. The original protected baseline still pins the rollback resources and is revalidated against live staging. The installer uses the existing protected staging workflow, the existing staging deployer and publisher, and an existing signed-in staging owner session for the private timer.

1. Dispatch `session-xp-1208-install` for `sandman-combat-staging` with `SESSION_XP_1208_STAGE_INSTALL` on main. Approve the staging preparation job. It verifies the protected baseline, downloads both generation-pinned rollback archives, verifies the candidate deltas and Hosting rollback version, and writes only GitHub evidence.
2. Wait for preparation to succeed and the final staging job to wait for approval. From a trusted main checkout at that run's head SHA with existing GitHub CLI and staging-owner gcloud sessions, run:

   ```sh
   python3 scripts/releases/honor-1129/session-xp-1208-admin-timer.py install sandman-combat-staging RUN_ID /path/to/new-timer-journal.jsonl
   ```

   The admin command verifies the protected artifact and live staging before its first staging write. It installs only the candidate's private timer and its OIDC job, pauses the job, and adds the existing staging scheduler service account as the only service-local invoker. Keep the journal. The shared delivery policy and the award pilot must stay off. If any operation has an uncertain outcome, reconcile the recorded resources before continuing.
3. Approve the final staging job only after the admin command reports `PRIVATE_TIMER_VERIFIED_PAUSED`. The second job re-verifies both rollback archives, the live baseline, and the private timer before publishing the two scoped HTTP updates and eight Hosting assets. The protected preparation expires after one hour. The private job stays paused and the pilot stays disabled until a separately authorized synthetic acceptance.
4. To roll back a verified private timer using the same existing owner session, use the original timer journal:

   ```sh
   python3 scripts/releases/honor-1129/session-xp-1208-admin-timer.py rollback sandman-combat-staging - /path/to/timer-journal.jsonl
   ```

   The rollback compares the recorded timer and paused job with live staging before deleting either. Any uncertain prior write requires reconciliation.
