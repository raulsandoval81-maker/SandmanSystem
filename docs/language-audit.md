# Sandman language audit at cc51354

[Hosting inventory](language-coverage.csv) includes all 1,787 HTML sources, even fragments, labs and 19 meta redirects. Paths are source paths. Presence does not establish production reachability. Counts come from HTML tags before scripts run. Script references and snippets are leads for manual review. No marker does not exclude a runtime import. Dynamic review flags inline DOM writes and dialogs only. Legal matches are a minimum review queue. No legal copy approved here.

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
|/management/hub/messages.html|Separate layout, no drawer or shared preference support|
|/communications/safety-review.html|Separate layout, no drawer or shared preference support|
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
|/intake-management/parent-link-tool.html|Separate layout, no drawer or shared preference support|
|/management/experience-validation/index.html|Redirects to XP Management|

The four non-shell files matched both live origins. The optional management/shared/management-engine-workspace.js returned HTTP 404 on both. Exclude it from release inventories. Review existing production preservation hunks in scripts/production/management_page_guides_release.py before changing page HTML. No blanket Hosting sync.
