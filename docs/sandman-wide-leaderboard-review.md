# Sandman-wide Leaderboard draft review

- In-house is unchanged and the default on every page load. Athlete sessions must be signed in and opted into the selected sport to view the wider board. Sandman-wide is for Rank XP; Lifetime, Strength and Honor remain In-house. Tier/Overall retain the current meaning within the sport and journey.
- Sandman-wide is 14+ in the older athlete track only. The server verifies age from an approved, minted intake or an existing server-managed verified-adult sign-in; a missing, malformed, or conflicting approved DOB leaves the athlete In-house. No birthdays are returned. A legacy athlete lacking verified age is not silently enrolled or backfilled. The youth page has no Sandman-wide switch.
- An athlete requests a per-sport entry, and an actively linked guardian approves in Parent → My Athlete. A self-approval requires the server-managed `sandmanVerifiedAdult` account claim; nothing in this draft grants that claim. Unknown age, a legacy parent field or an inactive/revoked link never substitutes for verified consent. The athlete or an active linked guardian can withdraw. No email, text, reminder, or other notification is sent. A parent only sees one actionable in-app approval after the athlete opts in for a sport.
- Participants get a generated display alias. Private identities, location, athlete IDs and profiles are not returned by the wide callable. Approved participation is revalidated against the active guardian link or verified-adult account on each read. Existing ranking math is used without changing any XP records.
- The new consent collection is server-only under the existing Firestore catch-all deny. The production-default environment is disabled. Enabling `SANDMAN_WIDE_LEADERBOARD_ENABLED=true`, provisioning any adult claims, creating any consent record in a live environment and deploying require separate review. No change to Firebase rules is part of this draft.
- The draft deliberately fails closed if more than 200 active entries are found for one sport rather than claiming a truncated ranking is accurate. Review load and add a scalable ranking projection before increasing the cap.

## Checks
Run from repository root, after installing Functions dependencies:
```sh
node --test tests/functions/sandman-wide-leaderboard.test.cjs
```
Before production: verify direct browser rules still deny the consent collection, run synthetic emulator tests through the real Guardian links and callable auth, test both Athlete layouts and Parent My Athlete on phone and desktop, and review any production setup separately. Use no real athlete data in the pre-release test.
