# Sandman language and appearance coverage

## Current review checkpoint at 67236a5

The three drafts are based on GitHub main through #1503. The baseline comparison covered 40 selected Hosting paths on each production origin. The 26 release candidates comprise 13 assets per interface PR. Both origins matched main for every existing candidate baseline, and both returned 404 for the new standalone stylesheet. The CSV records each complete candidate commit, Git blob and SHA-256. The original platform inventory below is historical.

The nine Emergency, Daily and Practice presentation assets from #1490–1493 matched main on both origins. None is in the release diff. Three additional baseline differences are excluded from both UI releases:

| Path | Observed Git blob on both origins | Review decision |
|---|---|---|
| /coaches/roster/roster.js | 4b995fa473410001f8fe7d2ec9455be3f61fa635 | Preserve live roster safeguards. |
| /coaches/competition/index.html | 48cc0183a7b3c2540c049c6c3ee1cc1ce4140451 | Translate the reviewed six-step header through shared display code. The browser fixture used current main. |
| /connect/admissions-requests/admissions-requests.js | 899affa009a799080c0e9b99fa458a1592d10fec | Exclude this script. Its seasonal pricing and historical offer display differ from main. The delete confirmation remains English. |

**Focused browser checks passed.** Management display fixtures used 360 and 1366 CSS pixels for shared messages, Inbox, CC and standalone guides, with a separate operational status round-trip fixture. Role display fixtures passed at 375 and 1366 pixels on current main. These exercised the four Practice options and clinic link, Competition card, Command Center language switching and project input preservation, Parent recovery validation and Night refresh, three synthetic athlete profiles, public form validation and city finder, and selected contrast and print checks. All fixtures ran offline with synthetic data.

**Still partial.** Management has verified status examples across nine operational pages. Generated rows, confirmations, detail panels and errors have not been verified across all 27 areas. Athlete lesson and result content, Parent family switching and message detail, Coach tool internals, Admin authenticated staff reports and populated Command Center views, and Public location notices and form submissions remain partial or unverified. End-to-end authentication, complete screen-reader and print coverage, and all protected legal translations still require review.


[Hosting inventory](language-coverage.csv) includes all 1,787 HTML sources, even fragments, labs and 19 meta redirects. Paths are source paths. Presence does not establish production reachability. Counts come from HTML tags before scripts run. Script references and snippets are leads for manual review. No marker does not exclude a runtime import. Dynamic review flags inline DOM writes and dialogs only. Legal matches are a minimum review queue. No legal copy approved here.

## Baseline before the two UI drafts

|Experience|Existing evidence|Remaining review|
|---|---|---|
|Public|language.js toggles paired blocks, images and component events. 132 HTML sources have blocks across Hosting.|Check unpaired content, forms, image alternatives and legal pages.|
|Youth|athlete-nav.js translates drawer labels|Check shared hub, lesson and skill content separately from rank names.|
|Teen|Same drawer and device preference|Check Arsenal, dynamic progress and filters.|
|Adult|Same drawer and device preference|Check Quest, empty states and generated statuses.|
|Parent|parent-shell.js and parent-preferences.js use .en/.es and lang including sp alias.|Separate settings and messages initializers. Verify sign-in and intake continuity.|
|Coach|Command Center has its own theme. Card files dominate the HTML inventory.|Verify card templates, workflows and generated messages.|
|Management|26 direct shell references, 23 also have page guides. Three other guides use separate scripts in safety-review, hub/messages and parent-link-tool.|No common drawer settings at baseline. See the reviewed list below. Guide prose, validation, statuses and page-specific colors need review.|
|Administration|admin contains 18 HTML sources. Communications toolbar uses lang.|Check route-specific navigation, validation and dynamic tables.|

Storage is origin-specific. Public reads sandman-language then sandman-public-lang. Athlete reads sandman-athlete-language. Parent reads lang. Management engines use sandman-management-theme. Conflicting saved values have no timestamps. Sign-in, cross-origin transitions, authorization and rendered workflows remain unverified.

Read-only GETs on sandmancombat.com and sandman-main.web.app matched the base Git blobs for management/shared/management-shell-frame.js, management/hub/management.css, assets/js/language.js and assets/js/athlete-nav.js. No inference about other live paths. Retain pinned releases and compare fresh live bytes before any separately authorized overlay.


## Management review set

Source is tests/public/management-page-guide-polish.test.mjs. The isolated frame test loaded repository markup without app scripts and injected the candidate frame twice at 390 and 1366 pixels. It checked duplicate controls, placement, translated sign-out, stored Night and Español and select background. It did not exercise sign-in or authenticated data. The three extra shell references outside this set are proposal activity, pipeline activity and intake review.

|Reviewed path|Settings coverage|
|---|---|
|/management/hub/index.html|Shared shell tested|
|/management/inbox/index.html|Shared shell tested|
|/connect/leads/index.html|Shared shell tested|
|/connect/appointments/index.html|Shared shell tested|
|/connect/admissions/index.html|Shared shell tested|
|/connect/proposals/index.html|Shared shell tested|
|/connect/admissions/calculator/index.html|Shared shell tested|
|/intake-management/index.html|Shared shell tested|
|/management/enrollment-flow/index.html|Shared shell tested|
|/management/members/index.html|Shared shell tested|
|/management/pipeline-history/index.html|Shared shell tested|
|/connect/admissions-requests/index.html|Shared shell tested|
|/management/hub/messages.html|Standalone settings and guide tested without a drawer|
|/communications/safety-review.html|Standalone settings and guide tested without a drawer|
|/management/billing/index.html|Shared shell tested|
|/management/schedule/index.html|Shared shell tested|
|/management/competition/index.html|Shared shell tested|
|/management/attendance/index.html|Shared shell tested|
|/management/logistics/index.html|Shared shell tested|
|/management/inventory/index.html|Shared shell tested|
|/management/reports/index.html|Shared shell tested|
|/management/xp-adjustments/index.html|Shared shell tested|
|/management/pricing/index.html|Shared shell tested|
|/management/membership-tools/index.html|Shared shell tested|
|/management/manual-edge-case-proposal/index.html|Shared shell tested|
|/intake-management/parent-link-tool.html|Standalone settings and guide tested without a drawer|
|/management/experience-validation/index.html|Redirects to XP Management|

The four non-shell HTML files matched both origins in the earlier inventory. The candidate changes do not include these HTML files. The optional management/shared/management-engine-workspace.js returned HTTP 404 on both. Exclude it from release inventories. Review existing production preservation hunks in scripts/production/management_page_guides_release.py before changing page HTML. No blanket Hosting sync.

## Follow-up review of #1473 and #1474

[Exact asset inventory](language-release-assets.csv) lists 10 Hosting paths in #1473 and nine in #1474. #1472 is documentation only. Both UI diffs applied without overlap to a separate local checkout of 3463f56. Each candidate blob matches the tested checkout. All 18 existing files matched GitHub on both production origins at the last comparison. The new standalone stylesheet returned 404 on both. No production edits or release authorization. Recheck all hashes before considering a release. Keep all non-listed paths unchanged, including live-only competition login recovery, proposals, promotions, intake, Mini Arsenal, Honor and Coach tool overlays.

The table distinguishes observations in local Chromium fixtures from outstanding work. No row certifies an entire role. Shell coverage cannot establish behavior in course content, authenticated handlers or server-generated errors.

|Experience|Checked in these drafts|Remaining coverage|
|---|---|---|
|Public|Paired language blocks, translated theme action, synthetic city lookup, switching language with results visible, input and link preservation, Night after reload|Location-specific notices, media alternatives, expansion and newsletter response translation after a locale change|
|Youth|Synthetic age 10, mini home and drawer labels, Day/Night, unchanged Home destination and no direct message link in fixture|Progress, lessons, ranks in context, age-gated Arsenal and shared Coach views|
|Teen|Synthetic age 15, full hub, translated navigation, message link retained and reversible appearance|Actual profile resolution, guardian messaging, training and testing results|
|Adult|Synthetic age 30, full hub, translated navigation, message link retained and reversible appearance|Adult-specific Quest, profile and journey-generated instructions|
|Parent|Legacy sp value, Settings dropdown, transition to athlete and back, refresh, translated save feedback in source|Family switching, messages, independent legacy scripts, account recovery and sign-in|
|Coach|Settings, Spanish drawer and Daily Operations, dynamically inserted empty list, Night persistence, sampled contrast|Practice tools, card content, live counts, competition and backend errors|
|Management|26 direct frame templates plus three standalone guides, all 78 guide sections, Inbox gutters, status and search, CC empty and populated lists, appearance, print hiding|Authenticated workflows, generated detail panels, all per-page forms and statuses, confirmation dialogs with data, live-only pages|
|Admin|Dashboard drawer, Reception options and synthetic validation, preserved filter values and input, Day/Night, print hiding|Command Center internals, staff lookup, XP pages, dynamic reports, authenticated access checks|

### Preference behavior

The adapters share sandman-language and sandman-theme in same-origin browser storage. Existing aliases remain in use. Shared values have priority when present. This is device-local, not account or cross-domain synchronization. Legacy writers that only update their own keys can still disagree. Missing catalog entries retain English. Management matches exact source text for guides so a changed English paragraph requires a new review.

### Legal review

Filter the inventory evidence column by “legal review” for 27 candidate HTML sources. This is a conservative keyword queue, not a legal determination. In particular, route all three waiver pages, enrollment and proposal agreements, Parent handouts and Coach policy copies to the authorized reviewer before publishing translated terms. No waiver, agreement, policy, rate, price, rank or XP rule was edited. Guide descriptions of existing procedures still need bilingual subject-matter review.

### Reproduction and limitations

Run from the repository root with both reviewed UI diffs on the baseline above. The Python fixtures use Playwright and local Chromium with intercepted requests. They omit or stub backend, profile and authorization dependencies. Tests use local HTML and generated records. A simulated age is not an authorization test.

|Check|Result|
|---|---|
|python tests/public/language_bridge.py|Passed preference migration and Parent round trip|
|python tests/public/portal_display.py|Passed at 375 and 1366 CSS pixels|
|python tests/public/management_preferences.py|Passed all 26 templates at 390 and 1366 CSS pixels|
|python tests/public/management_display.py|Passed Inbox, CC and standalone checks at 360 and 1366 CSS pixels|
|Node regression selection|180 passed and six failed on both clean 3463f56 and the combined candidate|

The Node command was `node --test tests/public/*.test.mjs tests/parent/*.test.mjs tests/browser/management-inbox-state.test.mjs tests/browser/management-pass-inbox-wiring.test.mjs` with TypeScript 5.9.3 available to the wiring test. The same six assertions failed on both runs. They concern Parent Home destinations, Parent Method images and hotspots, Management Reports, Member Access, Pipeline History and Attendance. No baseline assertions were removed.

Contrast assertions cover selected solid backgrounds on Coach and Admin controls, Inbox search and active tab, CC headings, select and history metadata. They do not measure all surfaces, gradients, hover states or disabled controls. Print checks verify hidden controls, not full document pagination. Screen reader behavior, long translated workflows, real sign-in and production data were not tested.

### Focused messaging checkpoint

The subsequent #1474 update extends shared message labels, history, composer hints and screen colors to Parent, Athlete and Coach. Rechecked only conversations.js and quick.css against both origins. The extended management_display.py passed at 360 and 1366 pixels with synthetic list results. It verifies that names and subjects survive Spanish rendering, text drafts survive a simulated preference change, and sampled history metadata meets 4.5:1 contrast. The other browser and Node results above belong to the previous checkpoint. No send, consent, real authentication or account changes were exercised. Guardian permission prompts, message detail history, server errors and other role workflows still require review.

Management operations checkpoint d65d961 covers Member Access, Inventory, Schedule, Attendance and Reports. Five offline status round trips passed, including English restoration and inventory note preservation. Generated rows, count-dependent messages and authenticated submissions remain outstanding.

### Operational feedback and public forms

The focused Management fixture passed the bilingual status round trips for Member Access, Inventory, Schedule, Attendance and Reports. The display fixture also passed shared messages, Inbox, CC and standalone guides at 360 and 1366 pixels. Schedule edit prompts, confirmations and generated row actions received an additional presentation-only change. Authenticated scheduling, generated records in other Management areas and server-originated errors remain unverified.

The role display fixture passed at 375 and 1366 pixels, including switching a visible newsletter validation error and preserving the city finder value. Expansion feedback now follows the active language, but the fixture excludes expansion submissions. Earlier per-role limitations above still apply. Both production origins matched main for the four edited Hosting assets. The other inventory rows retain their previous production observations.
