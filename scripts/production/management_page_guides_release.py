"""Protected Hosting-only overlay of the 29 approved Management Page Guides presentation assets."""
import gzip, hashlib, json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, build_opener
import leaderboard_1092_readiness as read
import leaderboard_1092_publish as host

PROJECT = "sandmandashboard"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = ".github/workflows/management-page-guides-production.yml"
APPROVAL = "APPROVE_MANAGEMENT_PAGE_GUIDES_29_FILES"
TARGET = "11691734cf62764583c45dce65142dde759d01c3"
PRIOR_VERSION = "sites/sandman-main/versions/482d8210b216d6a4"
CONFIG = "917ec17d9aff8b8792e963d2665720cc489770e0d505c55896ab0d2817faa41a"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
PATHS = {'/management/hub/index.html': ['0ae7af07bd37baede1a6dae1f5313c99aa5619d4', '260e6f6c6ab640319f9ed635d1cc051ecd45f2ed'], '/management/inbox/index.html': ['3cc047a31b480d52d02f6fd63c1fc035dbe4e0ce', 'c6f5c9e426ca4e54f40bab1a786f2446955a0ddf'], '/connect/leads/index.html': ['fde970759e766ecb67a13399b2050f4f85949f9d', '9f9494dc1e72039a1d962fe872d35087adc89efa'], '/connect/appointments/index.html': ['835fcff698d3f11f1755f937db8452f37032800a', '090cb6eb0e1e8940b81cdd8bd696c48c7cdfe40b'], '/connect/admissions/index.html': ['67dcc8a8fefc71a62dc9d6e1e7ad89e5c0aa1bc3', '47f16834a9e462142bc6b9a6e32ff2cb99421661'], '/connect/proposals/index.html': ['69dc825fdcd78fc405c80fc810bcfcfd2deefa3f', 'a92f87f08f7931f43bd108db72de1543b3c78799'], '/connect/admissions/calculator/index.html': ['2eedddcf33f0446cb7c8c2235df925f5de7a88ad', 'f69dea330dd7d36eb25af328520776907e9bedfb'], '/intake-management/index.html': ['2e58c77ff9b0650bd4f35e221990546cee32e56d', '70a7055d55fae4466ea24de7cfc446d7fa390764'], '/management/enrollment-flow/index.html': ['fd88fa81874fbe98ec8b89403ada62dfa9ed5cb6', 'a39af2066a5410555a0538b11ab3639b656216f7'], '/management/members/index.html': ['bf4c27785dd7c6efcf0d4621012626a3826c3e80', '3caa83ff7157c9542ed780f983ebdcafaf86de5e'], '/management/pipeline-history/index.html': ['235d903e99bc39ced60246eefd8ba2e8172f5d52', '89d582f83c8bb538d6e4f67d8ece4460fc3f29f6'], '/connect/admissions-requests/index.html': ['48b7fbf65e1f987465c6d2a340f3609491f980b8', 'a9d340ba84b4bbe3e0dcd0a329faad3d27e93455'], '/management/hub/messages.html': ['dd242cc9b4e44eeadfbcface9a2d441ac6699bb3', '054ddcc695f56e06783726912aae8864b5e8296b'], '/communications/safety-review.html': ['6f2afd75822a994e0f6715d5a79d2004c42308b2', '6fb4d6ae71cd4b2ce0954d63a7f7e68803e6a320'], '/management/billing/index.html': ['8b12df04d2e34100861021a1b0c8a54b9a320bfc', 'a17c04ef1f1ccf24b7c74c65d3d05a2df8fe23df'], '/management/schedule/index.html': ['d10a4edb9a3709189186801e3b80eaeac36da93c', '3d8643919d5a79a0d84ee1dd895bc617f9f0ebd2'], '/management/competition/index.html': ['ae44a90d77fa1ec883d140123bbd8262371a90b1', '863c621c7f5e5dd3560f88aa8770f715b2b73b82'], '/management/attendance/index.html': ['3d6b342c8c198688ff9ff8bb0572e13f202c9e7f', '71f77da9b503d7edfa2b991d3b453d30da3ea7d9'], '/management/logistics/index.html': ['061dfa8afae842f63893c9184f1d32809663131d', 'e1e20f0c22675913f46c1db2c4c1554c0fecc43d'], '/management/inventory/index.html': ['927c1b1134c5b31c4ef64cc6331f258378f486fa', 'a8313cff52e44da76cb49593f22c0d04d8535741'], '/management/reports/index.html': ['c670b96ef37f7bcdff21e52bd79c83848c24639b', 'f12b19dab17f2e975b25e77df691ab0c844f61cb'], '/management/xp-adjustments/index.html': ['0167f4985bd06c6e73d9a49048c9a10d95957280', '169df9ebe9b4f7ea5a9177a58b01fa0fb409fbaa'], '/management/pricing/index.html': ['83fcf725361bc0f8b22d57e0c99c9c2c09e8ccbb', 'e687e17c7bc620429aa30857f411d9a25f6ec248'], '/management/membership-tools/index.html': ['8c917102cb0e5ca71501f600086c384328a206e4', '0a6b39005abdd922c0f7585378940c83573e684b'], '/management/manual-edge-case-proposal/index.html': ['753357901b5b873d15be261a1980d84414b3748e', '39814aeb18d63b43ecd4e32a2950b24dd019107b'], '/intake-management/parent-link-tool.html': ['0ee48a674cc3e328502bf4d3e4759bf50cf71287', '906f0e342699edeed8dd765904405d392860bbce'], '/management/schedule/schedule.css': ['94121ebe62617b96e3eeaa937684818bb6905759', '7aab6978051400ec61f89e1422e862de13af1b94'], '/connect/connect-hub.css': ['d5b9500cbb2c1e94831ec9c390bed04f5a44adad', 'bd7c7fa2c661c6ed316711dec180d99a92b12ea8'], '/management/shared/page-guide.css': [None, '5e3683edfa1f67ec4b76f54565c337911bd0e8dd']}
SOURCE_PINS = {'/management/hub/index.html': '260e6f6c6ab640319f9ed635d1cc051ecd45f2ed', '/management/inbox/index.html': 'c6f5c9e426ca4e54f40bab1a786f2446955a0ddf', '/connect/leads/index.html': '9f9494dc1e72039a1d962fe872d35087adc89efa', '/connect/appointments/index.html': '090cb6eb0e1e8940b81cdd8bd696c48c7cdfe40b', '/connect/admissions/index.html': '47f16834a9e462142bc6b9a6e32ff2cb99421661', '/connect/proposals/index.html': '0432539625a767586382a2db93badc1a33577b7d', '/connect/admissions/calculator/index.html': 'df819af1db696eddb7b07cfc8810b2f3fd87dd72', '/intake-management/index.html': '57bc976e8e5679e0a6938a6479abb09ddc2e9d3e', '/management/enrollment-flow/index.html': 'a39af2066a5410555a0538b11ab3639b656216f7', '/management/members/index.html': '3caa83ff7157c9542ed780f983ebdcafaf86de5e', '/management/pipeline-history/index.html': '89d582f83c8bb538d6e4f67d8ece4460fc3f29f6', '/connect/admissions-requests/index.html': 'b5ee54b64804469c6de00915d45b2b9054e6c11c', '/management/hub/messages.html': '054ddcc695f56e06783726912aae8864b5e8296b', '/communications/safety-review.html': '6fb4d6ae71cd4b2ce0954d63a7f7e68803e6a320', '/management/billing/index.html': 'a17c04ef1f1ccf24b7c74c65d3d05a2df8fe23df', '/management/schedule/index.html': '3d8643919d5a79a0d84ee1dd895bc617f9f0ebd2', '/management/competition/index.html': '3b27fff2b1eb529c8d125135539b28be9dacff81', '/management/attendance/index.html': '71f77da9b503d7edfa2b991d3b453d30da3ea7d9', '/management/logistics/index.html': 'e1e20f0c22675913f46c1db2c4c1554c0fecc43d', '/management/inventory/index.html': 'a8313cff52e44da76cb49593f22c0d04d8535741', '/management/reports/index.html': 'f12b19dab17f2e975b25e77df691ab0c844f61cb', '/management/xp-adjustments/index.html': '169df9ebe9b4f7ea5a9177a58b01fa0fb409fbaa', '/management/pricing/index.html': 'e687e17c7bc620429aa30857f411d9a25f6ec248', '/management/membership-tools/index.html': '0a6b39005abdd922c0f7585378940c83573e684b', '/management/manual-edge-case-proposal/index.html': '39814aeb18d63b43ecd4e32a2950b24dd019107b', '/intake-management/parent-link-tool.html': '906f0e342699edeed8dd765904405d392860bbce', '/management/schedule/schedule.css': '7aab6978051400ec61f89e1422e862de13af1b94', '/connect/connect-hub.css': 'bd7c7fa2c661c6ed316711dec180d99a92b12ea8', '/management/shared/page-guide.css': '5e3683edfa1f67ec4b76f54565c337911bd0e8dd'}
PRESERVE_LIVE = {'/connect/proposals/index.html': [('  >\n  <link rel="stylesheet" href="/assets/css/management-ui.css">\n  <link rel="stylesheet" href="/management/hub/management.css">\n  <link rel="stylesheet" href="/management/shared/management-engine-workspace.css">\n\n  <link rel="icon" href="data:,">\n  <link rel="stylesheet" href="/management/shared/page-guide.css?v=20261227">\n</head>\n\n<body>\n  <main class="hub" data-management-engine="proposal">\n\n    <header class="management-guide-group management-engine-banner">\n      <div>\n        <p class="management-engine-kicker">Engine 02 · Execute</p>\n        <h1>Proposal Management</h1>\n        <p class="management-engine-summary">Review active proposals and move each family to its next approved step.</p>\n      </div>\n      <div class="management-engine-identity" aria-label="Engine responsibility">\n        <small>Canonical responsibility</small>\n        <strong>Proposal execution</strong>\n        <small>Review · Confirm · Pay · Handoff</small>\n      </div>\n    \n<div class="management-guide-slot">\n  <details class="management-page-guide">\n    <summary><span>Guide</span></summary>\n    <div class="management-page-guide__body">\n    <div class="management-page-guide__section"><strong>Manage the issued proposal</strong><p>Open the case at its current stage. Use the appropriate Review &amp; Confirm path; correct the proposal only when the offer needs to change.</p></div>\n    <div class="management-page-guide__section"><strong>Follow payment and enrollment</strong><p>The guardian reviews and confirms the locked terms personally through in-person or secure email Review &amp; Confirm. Unpaid online arrangements go to Stripe; existing cash/check Paid-in-Full arrangements go to Management reconciliation without a second charge. Verified payment leads to Management-controlled Intake.</p></div>\n    <div class="management-page-guide__section"><strong>Respect authority</strong><p>Staff cannot confirm on the guardian’s behalf. Stripe verifies online payments; Management verifies historical cash/check deposits. Proposal acceptance, Review &amp; Confirm, payment and Intake are separate; this page does not complete waiver, medical or emergency Intake, activate athletes or award starting XP.</p></div>\n    </div>\n  </details>\n</div>\n</header>\n\n\n    \n', '  >\n  <link rel="stylesheet" href="/assets/css/management-ui.css">\n  <link rel="stylesheet" href="/management/hub/management.css">\n\n  <link rel="icon" href="data:,">\n  <link rel="stylesheet" href="/management/shared/page-guide.css?v=20261227">\n</head>\n\n<body>\n  <main class="hub">\n\n\n    \n'), ('      </div>\n    </details>\n\n    <header class="hero management-workspace-header" hidden>\n      <p class="eyebrow">\n        Academy Management\n      </p>\n', '      </div>\n    </details>\n\n    <header class="management-guide-group hero management-workspace-header">\n      <p class="eyebrow">\n        Academy Management\n      </p>\n'), ('      </h1>\n\n      <p class="subtitle">\n        Manage final confirmation, checkout, payment, and enrollment handoff.\n      </p>\n    </header>\n\n\n    <section class="grid">\n', '      </h1>\n\n      <p class="subtitle">\n        Review active proposals and move each family to its next approved step.\n      </p>\n    \n<div class="management-guide-slot">\n  <details class="management-page-guide">\n    <summary><span>Guide</span></summary>\n    <div class="management-page-guide__body">\n    <div class="management-page-guide__section"><strong>Manage the issued proposal</strong><p>Open the case at its current stage. Use the appropriate Review &amp; Confirm path; correct the proposal only when the offer needs to change.</p></div>\n    <div class="management-page-guide__section"><strong>Follow payment and enrollment</strong><p>The guardian reviews and confirms the locked terms personally through in-person or secure email Review &amp; Confirm. Unpaid online arrangements go to Stripe; existing cash/check Paid-in-Full arrangements go to Management reconciliation without a second charge. Verified payment leads to Management-controlled Intake.</p></div>\n    <div class="management-page-guide__section"><strong>Respect authority</strong><p>Staff cannot confirm on the guardian’s behalf. Stripe verifies online payments; Management verifies historical cash/check deposits. Proposal acceptance, Review &amp; Confirm, payment and Intake are separate; this page does not complete waiver, medical or emergency Intake, activate athletes or award starting XP.</p></div>\n    </div>\n  </details>\n</div>\n</header>\n\n\n    <section class="grid">\n'), ('    <strong>Sandman System™</strong>\n    <span>Internal Operations</span>\n  </footer>\n<script type="module" src="/management/shared/management-engine-workspace.js"></script>\n</body>\n</html>\n', '    <strong>Sandman System™</strong>\n    <span>Internal Operations</span>\n  </footer>\n</body>\n</html>\n')], '/connect/admissions/calculator/index.html': [('\n    <link rel="stylesheet" href="./calculator.css?v=compact-admissions-20261227" />\n    <link rel="stylesheet" href="/management/hub/management.css" />\n    <link rel="stylesheet" href="/management/shared/management-engine-workspace.css" />\n\n  <style>\n    /* Prospect Builder 3.0 alignment pass — layout only */\n', '\n    <link rel="stylesheet" href="./calculator.css?v=compact-admissions-20261227" />\n    <link rel="stylesheet" href="/management/hub/management.css" />\n\n  <style>\n    /* Prospect Builder 3.0 alignment pass — layout only */\n'), ('  <link rel="stylesheet" href="/management/shared/page-guide.css?v=20261227">\n</head>\n\n<body data-management-area="pricing">\n\n  <main class="page" data-management-engine="pricing">\n    <header class="management-guide-group topbar management-engine-banner">\n      <div>\n        <p class="management-engine-kicker">Engine 01 · Configure · Prospect Builder</p>\n        <h1>Prospect Builder</h1>\n        <p class="lead management-engine-summary">\n          Configure the family, training access, and payment terms before preparing the offer.\n        </p>\n      </div>\n\n      <div class="management-engine-identity" aria-label="Engine responsibility">\n        <small>Canonical responsibility</small>\n        <strong>Offer configuration</strong>\n        <small>Pricing prepares · Proposal executes</small>\n        <a id="backToProposalBtn" class="back-link" href="/connect/admissions/">Admissions Decision</a>\n      </div>\n    \n<div class="management-guide-slot">\n  <details class="management-page-guide">\n', '  <link rel="stylesheet" href="/management/shared/page-guide.css?v=20261227">\n</head>\n\n<body data-management-area="proposals">\n\n  <main class="page">\n    <header class="management-guide-group topbar">\n      <div>\n        <p class="eyebrow">Sandman Admissions 3.0</p>\n        <h1>Prospect Builder</h1>\n        <p class="lead">\n          Configure the family, training access, and payment terms before preparing the offer.\n        </p>\n      </div>\n\n      <a\n        id="backToProposalBtn"\n        class="back-link"\n        href="/connect/admissions/"\n      >\n        ← Admissions Decision\n      </a>\n    \n<div class="management-guide-slot">\n  <details class="management-page-guide">\n'), ('\n    <script type="module" src="/management/shared/management-shell.js"></script>\n    <script type="module" src="./calculator.js?v=prepaid-review-fee-integrity"></script>\n    <script type="module" src="/management/shared/management-engine-workspace.js"></script>\n</body>\n</html>\n', '\n    <script type="module" src="/management/shared/management-shell.js"></script>\n    <script type="module" src="./calculator.js?v=prepaid-review-fee-integrity"></script>\n</body>\n</html>\n')], '/intake-management/index.html': [('\n  <script\n    type="module"\n    src="/intake-management/management.intake.js?v=completed-intake-receipt"\n  ></script>\n\n  <script\n', '\n  <script\n    type="module"\n    src="/intake-management/management.intake.js?v=20261009-1"\n  ></script>\n\n  <script\n')], '/connect/admissions-requests/index.html': [('      <summary>Seasonal campaigns · Winter Wrestling</summary>\n      <div class="seasonal-campaign-content">\n      <p class="eyebrow">Seasonal Campaigns</p>\n      <h2>Winter Wrestling · November 16, 2026–February 27, 2027</h2>\n      <p><strong>Four free introductory days:</strong> November 16–19, 2026. <strong>Core season:</strong> November 30, 2026–February 27, 2027. Ages 7–13. Limited to the first 40 athletes, subject to confirmation.</p>\n      <p><strong>Published offer:</strong> $320 early first athlete through November 30; $350 regular first athlete beginning December 1; $150 each additional sibling with verified household relationship. $30 annual enrollment fee waived per athlete. Pay in full or three separate payments at 14-day intervals; no recurring membership autopay.</p>\n      <p><strong>Practice groups:</strong> Group A — Monday/Wednesday 6:00–7:15 PM; Group B — Tuesday/Thursday 5:00–6:15 PM; Group C — request any two weekdays (Management confirms schedule). Saturdays are sparring or scheduled competitions; times TBA.</p>\n      <p><strong>Season structure:</strong> Free introduction November 16–19; Thanksgiving break November 22–28 (gear check, no practices); structured core training November 30–February 27, with holiday adjustments.</p>\n      <p><strong>Holiday adjustments:</strong> Regular training December 21–23; closed December 24–25; optional December 26. Regular weekday schedule around New Year\'s, except January 1 closed. Saturday scheduling remains TBA.</p>\n      <p>Competition fees and competition attire are separate. Family pricing, scholarships, availability, and late-enrollment adjustments require Management review. Saved request offer labels are historical and must not override current server-side proposal pricing.</p>\n      <p><strong>Management process:</strong> Confirm campaign attribution and the family\'s details. Route qualified seasonal inquiries to the verified Prospect Builder; do not apply a trial-offer discount or a monthly membership checkout automatically. An interest request does not reserve a roster space.</p>\n      <a class="btn" href="/promotions/winter-wrestling/">Open Winter Wrestling Interest Form</a><a class="btn" href="/connect/interest/">General Interest Form</a>\n      </div>\n    </details>\n    <p id="pageStatus" class="page-status" role="status" aria-live="polite"></p>\n    <section id="requestList" class="request-list"></section>\n  </main>\n  <script type="module" src="/management/shared/management-shell.js"></script>\n  <script type="module" src="/connect/admissions-requests/admissions-requests.js?v=20261106-winter2"></script>\n\n  <footer class="management-workspace-footer">\n    <strong>Sandman System™</strong>\n', '      <summary>Seasonal campaigns · Winter Wrestling</summary>\n      <div class="seasonal-campaign-content">\n      <p class="eyebrow">Seasonal Campaigns</p>\n      <h2>Winter Wrestling · November 16, 2026–February 14, 2027</h2>\n      <p><strong>$350 per athlete for the complete season.</strong> Schedule preference: Monday/Wednesday/Saturday or Tuesday/Thursday/Saturday. Saturdays are training or scheduled competitions.</p>\n      <p><strong>Season structure:</strong> Week 1, November 16–21, is Come As You Are — a flexible introduction. Week 2, November 22–28, is Thanksgiving break with no required practices. Weeks 3–13, November 29–February 14, are the eleven-week core wrestling program.</p>\n      <p><strong>Christmas week:</strong> Regular practice Monday, December 21 and Tuesday, December 22. Regular practice Wednesday, December 23; Thursday athletes may attend. Closed Thursday, December 24 and Friday, December 25. Optional training Saturday, December 26. <strong>New Year\'s:</strong> Maintain the regular training schedule; New Year\'s Day, January 1, falls on Friday.</p>\n      <p>Family pricing and scholarship inquiries may be reviewed by Management. Competition entry fees and competition attire are separate. Membership verification and enrollment remain within the existing Management process.</p>\n      <p><strong>Campaign setup:</strong> Seasonal interest intake and campaign attribution must be verified before publishing a campaign QR link. Do not send a seasonal lead through a trial-offer discount automatically.</p>\n      <a class="btn" href="/promotions/winter-wrestling/">Open Winter Wrestling Interest Form</a><a class="btn" href="/connect/interest/">General Interest Form</a>\n    </div>\n    </details>\n    <p id="pageStatus" class="page-status" role="status" aria-live="polite"></p>\n    <section id="requestList" class="request-list"></section>\n  </main>\n  <script type="module" src="/management/shared/management-shell.js"></script>\n  <script type="module" src="/connect/admissions-requests/admissions-requests.js"></script>\n\n  <footer class="management-workspace-footer">\n    <strong>Sandman System™</strong>\n')], '/management/competition/index.html': [('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Competition Schedule | Sandman Management</title><link rel="stylesheet" href="/assets/css/management-ui.css"><link rel="stylesheet" href="/coaches/competition-schedule/competition-schedule.css?v=1"><link rel="stylesheet" href="/management/hub/management.css"><style>\n/* Scoped to Management; the Coach-owned editor and shared CSS remain untouched. */\n@media screen{\nbody[data-competition-portal="management"] .competition-page{color:var(--management-text,#172033);padding:clamp(12px,2.5vw,24px)}\n', '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Competition Schedule | Sandman Management</title><link rel="stylesheet" href="/assets/css/management-ui.css"><link rel="stylesheet" href="/coaches/competition-schedule/competition-schedule.css?v=2"><link rel="stylesheet" href="/management/hub/management.css"><style>\n/* Scoped to Management; the Coach-owned editor and shared CSS remain untouched. */\n@media screen{\nbody[data-competition-portal="management"] .competition-page{color:var(--management-text,#172033);padding:clamp(12px,2.5vw,24px)}\n'), ('</div>\n</header>\n    \n<div id="competitionStatus" class="notice" role="status" aria-live="polite">Verifying Management access…</div><div id="competitionProtected" hidden>\n<section class="toolbar"><label>Program<select id="disciplineFilter"><option value="wrestling">Wrestling</option><option value="strength-honor">Strength &amp; Honor</option></select></label><div class="segmented"><button id="upcomingFilter" class="active" type="button">Upcoming</button><button id="historyFilter" type="button">History</button></div><span id="schedulePublicationStatus" class="pill draft">DRAFT</span><button id="schedulePublicationButton" class="button secondary" type="button">Publish Schedule</button><button id="newEventButton" class="button" type="button">New Event</button></section>\n<section id="eventEditor" class="panel" hidden><div class="heading"><div><p class="eyebrow">Fallback event maintenance</p><h2 id="editorTitle">New Competition</h2></div><button id="cancelEditButton" class="button secondary" type="button">Cancel</button></div><form id="competitionForm" class="event-form"><input id="eventId" type="hidden"><label class="wide">Event name<input id="eventName" required maxlength="160"></label><label>Competition format<select id="competitionFormat"><option value="">Select format</option><option value="regular">Regular competition</option><option value="dual-meet">Dual Meet</option><option value="league-round-robin">League Round Robin</option></select></label><label>Classification<select id="eventDiscipline"><option value="wrestling">Wrestling</option><option value="strength-honor">Strength &amp; Honor</option></select></label><label>Season year<input id="seasonYear" type="number" value="2026" min="2000" max="2200" required></label><label>Start date<input id="startDate" type="date" required></label><label>End date<input id="endDate" type="date"></label><label>Time precision<select id="timePrecision"><option value="date">Date only</option><option value="datetime">Known time</option></select></label><label id="startAtField" hidden>Start date &amp; time<input id="startAt" type="datetime-local"></label><label>Location<input id="locationName" maxlength="180"></label><label>Sanction card<input id="sanctionCard" maxlength="80"></label><label class="wide">Sanction note<input id="sanctionNote" maxlength="180"></label><label class="wide">Coach / operations notes<textarea id="coachNotes" rows="3"></textarea></label><label>Status<select id="eventStatus"><option value="active">Active</option><option value="cancelled">Cancelled</option><option value="completed">Completed</option><option value="archived">Archived</option></select></label><div class="form-actions wide"><button class="button" type="submit">Save Event</button><span class="muted">New events are drafts. Saving never changes publication status.</span></div></form></section>\n<section class="panel"><div class="heading"><div><p class="eyebrow">Coach-owned plan</p><h2 id="listTitle">Upcoming</h2></div><span id="eventCount" class="pill">0 events</span></div><div id="eventList" class="event-list"><p class="empty">Loading…</p></div></section></div></main><script type="module" src="/management/shared/management-shell.js"></script><script type="module" src="/coaches/competition-schedule/competition-schedule.js?v=1"></script></body></html>\n', '</div>\n</header>\n    \n<div id="competitionStatus" class="notice" role="status" aria-live="polite">Verifying Management access…</div><nav id="competitionRetry" class="notice" aria-label="Retry Competition sign-in" hidden>\n  <p>Retry Competition sign-in through your academy or the separate owner entry.</p>\n  <a href="/login/?locationId=santa-ynez-valley&amp;returnUrl=%2Fmanagement%2Fcompetition%2F">Santa Ynez Valley</a> ·\n  <a href="/login/?locationId=lompoc&amp;returnUrl=%2Fmanagement%2Fcompetition%2F">Lompoc</a> ·\n  <a href="/login/?locationId=elk-grove&amp;returnUrl=%2Fmanagement%2Fcompetition%2F">Elk Grove</a> ·\n  <a href="/management/auth/?competitionSignIn=owner&amp;returnUrl=%2Fmanagement%2Fcompetition%2F">System-wide owner</a>\n</nav>\n<div id="competitionProtected" hidden>\n<section class="toolbar"><span id="competitionAcademyName" hidden></span><div id="competitionAcademyControl" hidden><label>Academy<select id="competitionAcademy"><option value="">Select academy</option></select></label></div><label>Program<select id="disciplineFilter" disabled><option value="">No program selected</option></select></label><label>Schedule year<input id="scheduleYear" type="number" min="2000" max="2200" required></label><div class="segmented"><button id="upcomingFilter" class="active" type="button">Upcoming</button><button id="historyFilter" type="button">History</button></div><span id="schedulePublicationStatus" class="pill draft">DRAFT</span><button id="schedulePublicationButton" class="button secondary" type="button">Publish Schedule</button><button id="newEventButton" class="button" type="button">New Event</button></section>\n<section id="eventEditor" class="panel" hidden><div class="heading"><div><p class="eyebrow">Fallback event maintenance</p><h2 id="editorTitle">New Competition</h2></div><button id="cancelEditButton" class="button secondary" type="button">Cancel</button></div><form id="competitionForm" class="event-form"><input id="eventId" type="hidden"><label class="wide">Event name<input id="eventName" required maxlength="160"></label><label>Competition format<select id="competitionFormat"><option value="">Select format</option><option value="regular">Regular competition</option><option value="dual-meet">Dual Meet</option><option value="league-round-robin">League Round Robin</option></select></label><label>Classification<select id="eventDiscipline" disabled><option value="">No program selected</option></select></label><label>Season year<input id="seasonYear" type="number" value="2026" min="2000" max="2200" required></label><label>Start date<input id="startDate" type="date" required></label><label>End date<input id="endDate" type="date"></label><label>Time precision<select id="timePrecision"><option value="date">Date only</option><option value="datetime">Known time</option></select></label><label id="startAtField" hidden>Start date &amp; time<input id="startAt" type="datetime-local"></label><label>Location<input id="locationName" maxlength="180"></label><label>Sanction card<input id="sanctionCard" maxlength="80"></label><label class="wide">Sanction note<input id="sanctionNote" maxlength="180"></label><label class="wide">Coach / operations notes<textarea id="coachNotes" rows="3"></textarea></label><label>Status<select id="eventStatus"><option value="active">Active</option><option value="cancelled">Cancelled</option><option value="completed">Completed</option><option value="archived">Archived</option></select></label><div class="form-actions wide"><button class="button" type="submit">Save Event</button><span class="muted">New events are drafts. Saving never changes publication status.</span></div></form></section>\n<section class="panel"><div class="heading"><div><p class="eyebrow">Coach-owned plan</p><h2 id="listTitle">Upcoming</h2></div><span id="eventCount" class="pill">0 events</span></div><div id="eventList" class="event-list"><p class="empty">Loading…</p></div></section></div></main><script type="module" src="/management/shared/management-shell.js"></script><script type="module" src="/coaches/competition-schedule/competition-schedule.js?v=8"></script></body></html>\n')]}
JOURNAL = Path("management-page-guides-production.jsonl")
CAP = 3_000_000
require = read.require

def log(stage, **data):
    line = json.dumps({"stage":stage, **data}, sort_keys=True)
    with JOURNAL.open("a") as out:
        out.write(line + "\n")
    print(line, flush=True)

def git_blob(raw):
    return hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()

def guard(env):
    expected = {"GITHUB_ACTOR": REPO.split("/")[0], "GITHUB_REPOSITORY": REPO,
                "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_RUN_ATTEMPT": "1", "GITHUB_WORKFLOW_REF": f"{REPO}/{WORKFLOW}@refs/heads/main",
                "CONFIRM_PROJECT": PROJECT, "RELEASE_APPROVAL": APPROVAL}
    head = env.get("GITHUB_SHA","")
    require(re.fullmatch("[a-f0-9]{40}",head) and head == env.get("CONFIRM_HEAD")
            and all(env.get(k) == v for k,v in expected.items()), "Exact protected approval required")

def candidate(root):
    head = subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
    require(head == TARGET, "Wrong approved immutable Management Page Guides source")
    assets = {p:(root/"public"/p.lstrip("/")).read_bytes() for p in PATHS}
    require(all(0 < len(raw) <= CAP and git_blob(raw) == SOURCE_PINS[p] for p,raw in assets.items()),
            "Candidate bytes differ from reviewed 29 files")
    return assets

def preserved_overlay(source):
    # All 29 candidate files are pinned; five have exact live preservation overlays.
    # Every other live Hosting path remains byte-for-byte untouched.
    require(set(source)==set(PATHS) and all(git_blob(raw)==SOURCE_PINS[p] for p,raw in source.items()),
            "Unreviewed source for Management Page Guides overlay")
    result = dict(source)
    for p, pairs in PRESERVE_LIVE.items():
        for old, new in pairs:
            old, new = old.encode(), new.encode()
            require(result[p].count(old)==1, "Preservation hunk drift: "+p)
            result[p] = result[p].replace(old,new)
    require(all(git_blob(raw)==PATHS[p][1] for p,raw in result.items()), "Unexpected release overlay bytes")
    return result

def verify_main_assets(root, assets):
    require(all((root/"public"/p.lstrip("/")).read_bytes() == raw for p,raw in assets.items()),
            "Main does not contain the exact reviewed files")

def current_main():
    req = Request(f"https://api.github.com/repos/{REPO}/git/ref/heads/main",
                  headers={"Authorization":"Bearer "+os.environ["GH_TOKEN"]})
    with build_opener(read.NoRedirect()).open(req,timeout=25) as res:
        sha = json.load(res)["object"]["sha"]
    require(sha == os.environ["CONFIRM_HEAD"],"Main advanced after dispatch")

def live_bytes(origin,path):
    require(origin in ORIGINS and path in PATHS,"Unapproved asset read")
    served_path = path.removesuffix("index.html") if path.endswith("/index.html") else path
    req = Request(origin + served_path + "?" + urlencode({"managementpageguides":time.time_ns()}),
                  headers={"Accept-Encoding":"identity","Cache-Control":"no-cache"})
    with build_opener(read.NoRedirect()).open(req,timeout=35) as res:
        raw = res.read(CAP+1)
        require(0 < len(raw) <= CAP,"Unexpected live asset size")
        return raw

def verify_public_baseline():
    for path,(baseline,_) in PATHS.items():
        for origin in ORIGINS:
            try:
                actual = git_blob(live_bytes(origin,path))
            except HTTPError as error:
                if error.code == 404 and baseline is None:
                    continue
                raise
            require(actual == baseline, f"Live baseline drift {origin}{path} {actual}")

def overlay(inventory, assets):
    require(len(PATHS)==29 and set(assets)==set(PATHS),"Unsafe release scope")
    require(all((p in inventory)==(old is not None) for p,(old,_) in PATHS.items()),
            "Existing/new asset inventory mismatch")
    require(all(git_blob(raw)==PATHS[p][1] for p,raw in assets.items()),"Unreviewed asset")
    updated, uploads = dict(inventory), {}
    for p,raw in assets.items():
        compressed = gzip.compress(raw,compresslevel=9,mtime=0)
        digest = hashlib.sha256(compressed).hexdigest()
        updated[p] = digest
        uploads[digest] = compressed
    require(set(inventory)<=set(updated) and {p for p in updated if updated[p]!=inventory.get(p)}==set(PATHS),
            "Expected exactly 29 changes and zero deletions")
    return updated,uploads

def baseline(token):
    current_main()
    read.project_identity(token)
    prior = host.latest(token)
    require(prior[1] == PRIOR_VERSION,"Live Hosting version differs from last verified release")
    permissions = {"firebasehosting.sites.get","firebasehosting.sites.update"}
    granted = read.request(token,read.CRM+f"projects/{PROJECT}:testIamPermissions",sorted(permissions))
    require(permissions<=set(granted.get("permissions",[])),"Existing Hosting identity lacks permissions")
    version = read.request(token,read.HOST+PRIOR_VERSION)
    config = version.get("config")
    require(version.get("name")==PRIOR_VERSION and version.get("status")=="FINALIZED"
            and isinstance(config,dict) and read.digest(config)==CONFIG,"Rollback/config drift")
    inventory = host.inventory(token,PRIOR_VERSION)
    require(len(inventory)==int(version["fileCount"]),"Rollback file count mismatch")
    verify_public_baseline()
    require(host.latest(token)==prior,"Hosting changed during baseline verification")
    log("ROLLBACK_VERIFIED",release=prior[0],version=PRIOR_VERSION,inventory=read.digest(inventory),config=CONFIG)
    return prior,config,inventory

def stage(token,prior,config,updated,uploads):
    require(host.latest(token)==prior,"Hosting changed before staging")
    version = host.post_host(token,host.SITE+"/versions",{"config":config})["name"]
    require(host.VERSION_PATTERN.fullmatch(version) and version!=PRIOR_VERSION,"Unexpected inactive version")
    log("INACTIVE_HOSTING_CANDIDATE",version=version,rollback=PRIOR_VERSION)
    entries,needed=sorted(updated.items()),set()
    for i in range(0,len(entries),900):
        response=host.post_host(token,version+":populateFiles",{"files":dict(entries[i:i+900])})
        missing=set(response.get("uploadRequiredHashes",[]))
        require(missing<=set(uploads) and (not missing or response.get("uploadUrl")==host.UPLOAD+version+"/files"),
                "Hosting requested an unrelated upload")
        needed.update(missing)
    for digest in sorted(needed):
        host.upload(token,version,digest,uploads[digest])
    final=host.post_host(token,version+"?updateMask=status",{"status":"FINALIZED"},method="PATCH")
    require(final.get("name")==version and final.get("status")=="FINALIZED" and final.get("config")==config
            and host.inventory(token,version)==updated,"Inactive candidate mismatch")
    return version

def release(token,assets):
    prior,config,inventory=baseline(token)
    updated,uploads=overlay(inventory,assets)
    current_main()
    version=stage(token,prior,config,updated,uploads)
    require(host.latest(token)==prior and host.inventory(token,PRIOR_VERSION)==inventory
            and read.request(token,read.HOST+PRIOR_VERSION).get("config")==config,"Rollback drift before publish")
    verify_public_baseline()
    current_main()
    require(host.latest(token)==prior,"Hosting changed before publish")
    log("HOSTING_PROMOTION_ATTEMPT",version=version,rollback=PRIOR_VERSION)
    result=host.post_host(token,host.CHANNEL+"/releases?"+urlencode({"versionName":version}),{})
    receipt,published=host.live_identity(result)
    require(published==version,"Wrong published version")
    log("RELEASE_RETURNED",release=receipt,version=version,rollback=PRIOR_VERSION)
    host.reconcile(token,prior,receipt,version)
    for i in range(6):
        require(host.latest(token)==(receipt,version),"Unexpected Hosting advance")
        try:
            if all(live_bytes(origin,p)==raw for p,raw in assets.items() for origin in ORIGINS):
                break
        except (HTTPError,RuntimeError):
            if i==5: raise
        if i<5: time.sleep(4)
    else:
        raise RuntimeError("Published bytes not confirmed on both origins")
    require(host.inventory(token,version)==updated and host.inventory(token,PRIOR_VERSION)==inventory
            and read.request(token,read.HOST+version)["config"]==config
            and host.latest(token)==(receipt,version),"Post-release inventory/config drift")
    log("PASS_LIVE_MANAGEMENT_PAGE_GUIDES",release=receipt,version=version,rollback=PRIOR_VERSION,
        paths=sorted(PATHS),writes=29,deletions=0,functionsChanged=0,recordWrites=0)

def selftest():
    import unittest
    from unittest.mock import patch
    mod=sys.modules[__name__]
    class Cases(unittest.TestCase):
        def test_guard(self):
            env={"GITHUB_ACTOR":REPO.split("/")[0],"GITHUB_REPOSITORY":REPO,"GITHUB_REF":"refs/heads/main",
                 "GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":f"{REPO}/{WORKFLOW}@refs/heads/main",
                 "CONFIRM_PROJECT":PROJECT,"RELEASE_APPROVAL":APPROVAL,"GITHUB_SHA":"a"*40,"CONFIRM_HEAD":"a"*40}
            guard(env)
            for k in env:
                with self.subTest(k=k),self.assertRaises(RuntimeError): guard({**env,k:"wrong"})
        def test_overlay(self):
            assets={p:p.encode() for p in PATHS}
            pins={p:(old,git_blob(assets[p])) for p,(old,_) in PATHS.items()}
            before={p:"0"*64 for p,(old,_) in pins.items() if old} | {"/bulletin":"1"*64}
            with patch.object(mod,"PATHS",pins):
                after,uploads=overlay(before,assets)
                self.assertEqual(after["/bulletin"],before["/bulletin"])
                self.assertEqual(set(after),set(before)|set(pins))
                self.assertEqual({gzip.decompress(v) for v in uploads.values()},set(assets.values()))
                for p,(old,_) in pins.items():
                    bad=dict(before)
                    if old: bad.pop(p)
                    else: bad[p]="0"*64
                    with self.assertRaises(RuntimeError): overlay(bad,assets)
                with self.assertRaises(RuntimeError): overlay(before,{**assets,"/extra":b"x"})
                with self.assertRaises(RuntimeError): overlay(before,{**assets,next(iter(assets)):b"tamper"})
        def test_public_baseline(self):
            missing=HTTPError("",404,"",{},None)
            with patch.object(mod,"PATHS",{"/new":(None,"x")}),patch.object(mod,"live_bytes",side_effect=missing):
                verify_public_baseline()
            with patch.object(mod,"PATHS",{"/new":(None,"x")}),patch.object(mod,"live_bytes",return_value=b"bad"):
                with self.assertRaises(RuntimeError): verify_public_baseline()
        def test_no_write_on_preflight_failure(self):
            with patch.object(mod,"baseline",side_effect=RuntimeError("stop")),patch.object(host,"post_host") as write:
                with self.assertRaises(RuntimeError): release("fixture",{})
                write.assert_not_called()
        def test_hosting_move_blocks_stage(self):
            with patch.object(host,"latest",return_value=("different",PRIOR_VERSION)),patch.object(host,"post_host") as write:
                with self.assertRaises(RuntimeError): stage("fixture",("original",PRIOR_VERSION),{}, {},{})
                write.assert_not_called()
        def test_unrelated_upload_blocked(self):
            v=host.SITE+"/versions/fixture"
            prior=("old",PRIOR_VERSION)
            with patch.object(host,"latest",return_value=prior),patch.object(host,"post_host",side_effect=[{"name":v},{"uploadRequiredHashes":["unrelated"]}]) as write,patch.object(host,"upload") as upload,patch.object(mod,"log"):
                with self.assertRaises(RuntimeError): stage("fixture",prior,{}, {"/same":"0"*64},{})
                self.assertEqual(write.call_count,2)
                upload.assert_not_called()
        def test_preservation_fails_closed(self):
            with self.assertRaises(RuntimeError): preserved_overlay({})
            with patch.object(mod,"SOURCE_PINS",{"/x":git_blob(b"expected")}),patch.object(mod,"PATHS",{"/x":("old",git_blob(b"other"))}),patch.object(mod,"PRESERVE_LIVE",{"/x":[("missing","replacement")]}):
                with self.assertRaises(RuntimeError): preserved_overlay({"/x":b"expected"})
            with patch.object(mod,"SOURCE_PINS",{"/x":git_blob(b"expected")}),patch.object(mod,"PATHS",{"/x":("old",git_blob(b"kept"))}),patch.object(mod,"PRESERVE_LIVE",{"/x":[("expected","kept")]}):
                self.assertEqual(preserved_overlay({"/x":b"expected"}),{"/x":b"kept"})
            with patch.object(mod,"SOURCE_PINS",{"/x":git_blob(b"expected")}),patch.object(mod,"PATHS",{"/x":("old",git_blob(b"wrong"))}),patch.object(mod,"PRESERVE_LIVE",{"/x":[("expected","kept")]}):
                with self.assertRaises(RuntimeError): preserved_overlay({"/x":b"expected"})
    result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Cases))
    require(result.wasSuccessful(),"Offline checks failed")

def verify_overlay_tests(root, assets):
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        fixture = Path(tmp)
        for p,raw in assets.items():
            dest = fixture / "public" / p.lstrip("/")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(raw)
        redirect = Path("public/management/experience-validation/index.html")
        dst = fixture / redirect
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes((root / redirect).read_bytes())
        test = Path("tests/public/management-page-guide-polish.test.mjs")
        dst = fixture / test
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes((root / test).read_bytes())
        subprocess.run(["node", "--test", str(dst)], check=True, cwd=fixture)

def main():
    if sys.argv[1:]==["selftest"]: return selftest()
    require(len(sys.argv)==3 and sys.argv[1] in {"verify","protected"},"Unknown mode")
    assets=candidate(Path(sys.argv[2]))
    verify_main_assets(Path.cwd(),assets)
    assets=preserved_overlay(assets)
    if sys.argv[1]=="verify":
        verify_overlay_tests(Path(sys.argv[2]), assets)
        print("PASS_EXACT_29_MANAGEMENT_PAGE_GUIDES_ASSETS")
        return
    guard(os.environ)
    token=subprocess.check_output(["gcloud","auth","print-access-token"],text=True).strip()
    require(token,"No protected Google identity")
    try: release(token,assets)
    except Exception:
        log("STOP_NO_RETRY",note="Inspect live Hosting and rollback journal before retrying.")
        raise

if __name__=="__main__": main()

