# Athlete Daily Habits Core

The Athlete drawer opens a private Today and Last 7 days view for Youth, Teen, and Adult athlete accounts. Entries are saved throughout the day. Food is manual, water is a logged quantity, training is a personal record, and sleep is hours slept last night. Users can remove individual entries. The training and sleep rows show whether an entry was logged, not adherence or attendance. Dates use Pacific time.

## Data and privacy

- No photo capture, coach/parent visibility, payment or plan entitlement changes, goals, macros, weigh-ins, XP, or attendance writes.
- Entries are under **athleteDailyHabits/{authUid}/profiles/{verifiedAthleteId}/entries/{entryId}**. Both identifiers are checked in Rules. An athlete profile transfer does not let the new login read the old log. No third-party record readers are granted.
- Stored fields are kind, Pacific day, server creation time, and the minimum fields for that kind. The sleep duration is stored in minutes. No local browser habit data is used in production. Training entered here does not duplicate or import official practice records.
- Access Rules are additive and should receive review and synthetic signed-in staging before release. Do not publish athlete navigation pointing to this route ahead of its Firestore Rules.
- Youth Core, teen Plus eligibility, photo permissions, and future Coach Tools sharing are product decisions beyond this build; manual Core behaves the same across age groups for now.

## Checks

The PR workflow runs date and input unit tests, privacy and shape checks in the Firestore emulator, and the actual web route in mobile and desktop browser fixtures. No deployed databases, accounts, or apps are used by the tests. Signed-in staging and any release require separate approval.
