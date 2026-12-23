# Stage 1 prerequisite — restore competition scheduling on the test site

**Review only. No deployment entry point.** This is separate from PR #1351.
The approved Stage 1 policy passed its 30 tests and full Node 22 build, but the
authorized read-only staging inventory shows the test website is behind the live
competition scheduler. The production website is not affected.

## What is missing

- Staging `setCompetitionPublication` is absent (404). Its source being present
  inside another Function's archive is not proof that it is deployed.
- Staging staff scheduler JS is older. Its two HTML pages, CSS, and scope helper
  need parity with the already deployed production scheduler. The five isolated
  assets here are existing production-served bytes, not new Stage 1 UI changes.
- The deployed staging list, save, and member-reader entry module hashes match the
  retained archived copies exactly. The existing member reader is **not** a
  prerequisite update. Its actual Stage 1 metadata integration remains in #1351.

## Isolated candidate

Reuse reviewed academy-scoped save, list and publication code from #1242.
Adapt only the scope handshake and stage-specific safety gates for the existing
scheduler. The backend requires the staging project, a verified synthetic
account, an active authorized staff role and an assigned academy. No caller
may choose another academy or operate across all academies. Draft save remains
separate from publish. Existing non-synthetic events are not edited; a bulk
publication scope containing any non-synthetic event stops before its first
write. New disposable fixtures are marked synthetic. No credentials, real
athlete/event IDs, production runtime changes, IAM changes or scheduler writes.
These variants are **never** for production and are not claimed to match the live
production backend byte for byte. They will not be imported by application code.

## Verification

Full Node 22 Functions build passed in an isolated checkout with the proposed
sources overlaid. Ten offline synthetic callable tests passed using the rebuilt
competition policy and again using the byte-identical archived staging policy.
The existing #1348 Coach and Management UI harness passed with the five parity
assets. These are offline checks, not a signed-in staging acceptance receipt.

To repeat, copy the four proposed TS files into `functions/src/competitions/`
of an isolated checkout, install the pinned dependencies and run its build.
Run `STAGE1351_COMPILED=/absolute/isolated/functions/lib node --test
scripts/staging/competition-stage1-prerequisites/test-prerequisites.mjs` with
Node 22. Never copy the sources into the deployable main application.

## Future gated release — not implemented/authorized here

1. Recheck exact stage Hosting release, all current revisions, source generations,
   archive SHA and IAM/config digests listed in the review manifest. Confirm
   the publication callable still does not exist and its intended service name
   is unoccupied. Check the existing protected staging identity can create the
   missing callable and preserve existing invocation transport; stop if not.
   No IAM changes or public invocation grants are part of this proposal.
2. Separately review a protected staging-only release tool. Package only the
   three staff callables and necessary helper using the actual verified archive
   dependencies. Preserve source rollback evidence and existing configuration.
   Create the missing callable first; verify callable authentication, then update
   the two existing callables; the member reader remains unchanged.
3. Overlay only the five pinned prerequisite Hosting assets, with unchanged
   live configuration and all other manifest entries. Verify all paths before
   activating. No deploy from this draft. Never run the older two-missing-callable
   create workflow, because the staff reader now exists.
4. Signed-in controlled synthetic Coach/Management save-publish and member
   visibility checks, denied viewers, unrelated locations/years/styles and
   unauthorized/real records must pass before #1351's narrow eligibility changes
   are reconciled and staged. Real events remain untouched. Any synthetic fixture
   creation or cleanup requires a separate approved run.
5. Production source parity and record metadata application remain separately
   gated. Do not reuse this staging-only candidate in production.
