# Safety reports and the access review

**Draft only. No live route or account ownership has been verified.** Keep the internal route disabled until a safeguarding owner has reviewed the actual identities, permissions and escalation arrangements. App roles alone cannot establish independence.

## Reporting paths

Anyone can use the static [external options](../../public/communications/safety.html) without signing in. For immediate danger in the US, call 911. The internal route is for a signed-in person reporting a single identified staff member. It does not require a linked athlete, coach assignment, guardian consent, an open thread or a remaining routine request.

| Report concerns | Recipient |
| --- | --- |
| Coach | The location’s designated active Management account |
| Management, including a coach who also holds Management authority | The separately designated active Admin account |
| Reporter flags a Management conflict or the designated manager is the reporter | The separately designated active Admin account |
| Admin involvement, an unknown person, multiple people, unavailable staff or unresolved conflict | Use external reporting options |

The reporter sees the proposed recipient before entering details. A changed review, person or role invalidates that selection. If a reviewer’s name or account may be unsafe, use the external option. The server evaluates the selected person and the declared conflict. It cannot infer an unselected person from free text.

## What access depends on

- The server reads the existing staff record for each account. Each reviewed account must have a stable, non-recycled `personId`. Primary roles use existing Sandman role normalization. Secondary roles and linked accounts participate in conflict checks, including inactive accounts.
- The server-only `safeguardingRoutes/{locationId}` record contains `enabled`, `academyId`, an opaque `reviewId`, an expiring Firestore timestamp `reviewedUntil`, and the designated `managerUid` and `adminUid`. Its `people` list contains distinct `personId`, public `label` and complete `accountUids` entries. IDs exposed to the selector must be opaque and distinct from account UIDs. Any signed-in member can see these approved public names and selection IDs for a location. Do not include private contact information.
- Management requires explicit location and academy scope. The designated Admin needs the same academy and either the location or unrestricted Admin location scope. A Management identity cannot serve as the separate escalation Admin. Missing, ambiguous, expired or inconsistent assignments deny access.
- Only the exact nominated account can open an assigned report. The server checks the original recipient, excluded accounts, current person mapping, role, location, academy and active assignment on each list and open. A reviewer change does not transfer old cases. A failed check can leave a case inaccessible. A safeguarding owner needs a documented continuity process for those cases.
- `safetyReports` stores the reporter UID, subject and reviewer identifiers, excluded account IDs, scope, review reference, conflict selection, text and time. The reviewer interface omits the reporter UID. A report is not anonymous. Reviewers can see identifying details provided in the text. There is no email, CC, chat history, guardian notification or message badge. Reviewers must check **Assigned safety reports** in Management or Admin. No automatic delivery or emergency response is provided.
- The app has no client grant or case-editing endpoint. Firestore rules deny direct access to both collections, including for app Admins. Privileged cloud identities and database operators can bypass Firestore client rules.

## Before considering activation

1. Review the roster with someone outside the reporting chain. Check alternate accounts, shared sign-ins, manager and Admin conflicts, recovery addresses, impersonation rights and delegated access. Verify control of both designated accounts and the entire list of roles per person.
2. Review cloud IAM, Admin SDK credentials, deployment access, exports, backups, logs and who can change the trusted roster or staff bindings. If an implicated person could obtain the data, keep the route disabled. Use the external options.
3. Record the access review, its expiry, monitoring coverage, escalation contacts, retention decisions and safe handling of revoked assignments outside the public repository. Renew the review reference when assignments change.
4. Rehearse role and alias conflicts with synthetic identities in an isolated environment. Confirm a reported person cannot list or open a case, even with the document ID, another account or a changed role. Do not create test reports in production.

## Evidence in this draft

The [emulator tests](../../functions/tests/safetyReports.cjs) exercise submission after actual routine quota exhaustion, conflicting accounts and roles, recipient substitution, stale assignments and revocation. The [rules tests](../../tests/firestore/communications-authorization.rules.test.mjs) check direct access denial. These tests verify application behavior using synthetic records only.
