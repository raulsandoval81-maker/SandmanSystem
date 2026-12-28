# Competition #1495 signed-in staging acceptance
Install run 52404822281 passed, receipt artifact 18097250364, SHA-256 81d8b8c99a64925b7ecdad800bc09a61300c355161f09e1838efbe0c665fdc4a. Four staged Function revisions and exact Hosting pointer must match that receipt; active staging rules hash must remain unchanged. No production writes or real athlete access.

One unique run-tagged synthetic event, six temporary athletes (local, approved visitor, unattended, checked in but did not compete, denied visitor, archived visitor), two synthetic crossover assignments, and one derived attendance/result document. The test is allowed to create these nine exact seed documents and the one linked record only. It signs into the existing synthetic Coach, verifies real Schedule/Attendance, first saves planned participants then actual attendance, verifies the real Clipboard roster, logs results, reloads them, sees the verified Arena XP buttons only for participating athletes, and follows the existing local Athlete Tracking link. It blocks **every XP submission** and every browser mutation except the three exact fixture attendance/result calls. Positive XP and duplicate prevention were tested against actual local Firestore emulator transactions in #1497, not repeated against staging. Also verifies unrelated Coach/athlete denied and private client reads denied. Browser mobile sizing sampled. No practice plans or other records created. Finally verifies all original fixture fields remain intact, deletes exact synthetic records with update-time preconditions including derived evidence, and checks absent readback. Never deletes unexpected or preexisting documents.

Eight offline safeguard/fixture/route-policy tests passed. Actual signed-in staging test requires protected reviewer approval and successful cleanup receipt before any production release review.

### Narrow recovery of failed run 52406962809

The Firestore emulator reproduces the original failure: the intentionally empty
event `teamIds` array is read back as `{"arrayValue":{}}`, rather than
`{"arrayValue":{"values":[]}}`. Only this equivalent representation is
normalized. Every other field, value and type must still match exactly. The
fresh protected staging acceptance first verifies the pinned failed run's nine
exact synthetic paths (Pacific date 2026-12-28), refuses any unexpected private
attendance document, and removes only matching records using current update-time
preconditions in one commit. The absent-path readback must pass before new
fixtures are created. The signed-in browser allowlist and production/XP blocks
remain unchanged. No application files, cloud permissions or release gates
are modified.

### Exact authenticated access rejection (run 81 follow-up)

Run 81 verified both exact cleanups and the authorized roster, but stopped on
the generic unauthorized HTTP-status assertion. The installed staging callable
already rejects a Coach with missing, unsupported, or multiple academy
assignments using FAILED_PRECONDITION (HTTP 400), before reading an event.
Before testing that fixture, read only the known synthetic active outsider
Coach's assigned locations and verify the host is absent. Derive the exact
expected error from the existing academy precondition; the athlete must still
receive 403 PERMISSION_DENIED. Require both HTTP and callable error code,
reject any success or unrelated error, and log only sanitized status codes.
Do not modify staff, app code, access rules, browser policy, or deployment.
