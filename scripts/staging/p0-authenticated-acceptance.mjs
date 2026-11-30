import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const project = "sandman-combat-staging";
const origin = `https://${project}.web.app`;
const firestore = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;
const roles = {
  management: "/management/hub/",
  coach: "/coaches/",
  parent: "/parent/",
  athlete: "/athletes/hub/",
  admin: "/admin/hub/dashboard.html",
};
const checks = [];
let current = "fixture configuration";
let browser;
const sprint3Practice = process.env.P0_SPRINT3_COACH_PRACTICE || "";
const sprint4Readback = process.env.P0_SPRINT4_READBACK === "true";
const sprint4Checks = [];
const sprint1Acceptance = process.env.P0_SPRINT1_CHECKS === "true";
const athleteOnly = process.env.P0_ATHLETE_DIAGNOSTIC === "true";
const ownershipClassificationOnly = process.env.P0_OWNERSHIP_CLASSIFICATION === "true";
const dependencyDiagnosticOnly = process.env.P0_DEPENDENCY_DIAGNOSTIC === "true";
const navigationDiagnosticOnly = process.env.P0_NAVIGATION_DIAGNOSTIC === "true";
const athleteDiagnostics = {};
const sprint1CallableChecks = [];
const sprint3Diagnostics = {};

function diagnosticPath(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.origin === origin || url.origin === "https://www.gstatic.com") return url.pathname;
    if (url.origin === "https://firestore.googleapis.com") {
      if (url.pathname === "/google.firestore.v1.Firestore/Listen/channel") return "firestore:listen";
      const marker = "/documents/";
      const offset = url.pathname.indexOf(marker);
      return offset >= 0
        ? `firestore:${url.pathname.slice(offset + marker.length).split("/")[0]}`
        : "firestore:other";
    }
    return url.origin;
  } catch {
    return "invalid-url";
  }
}

function diagnosticError(message) {
  const value = String(message || "").toLowerCase();
  if (/permission-denied|insufficient permissions/.test(value)) return "permission-denied";
  if (/not-found|404/.test(value)) return "not-found";
  if (/timeout/.test(value)) return "timeout";
  return "runtime-error";
}

async function navigationCheckpoint(page, expectedAthleteId) {
  return page.evaluate(async expectedId => {
    const checkpoint = {
      path: location.pathname,
      idMatches: new URLSearchParams(location.search).get("id") === expectedId,
      readyState: document.readyState,
      remembered: localStorage.getItem("sandman_lastAthleteUid") === expectedId ? "exact"
        : localStorage.getItem("sandman_lastAthleteUid") == null ? "empty" : "other",
      grid: null,
      auth: "unknown",
    };
    const grid = document.getElementById("athleteStatusGrid");
    if (grid) checkpoint.grid = {
      hidden: grid.hidden,
      cardCount: grid.querySelectorAll(".athlete-status-card").length,
    };
    try {
      const { auth } = await import("/assets/js/firebase-init.js");
      await Promise.race([auth.authStateReady(), new Promise(resolve => setTimeout(resolve, 1500))]);
      checkpoint.auth = auth.currentUser?.uid === expectedId ? "restored" : auth.currentUser ? "other" : "missing";
    } catch {
      checkpoint.auth = "module-error";
    }
    return checkpoint;
  }, expectedAthleteId);
}


function requireCheck(value) {
  if (!value) throw new Error("Acceptance assertion failed");
}

function passed(name) {
  checks.push({ check: name, status: "PASS" });
}

function id(value) {
  requireCheck(typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value));
  return value;
}

function safeRequest(request) {
  const url = new URL(request.url());
  const method = request.method();
  if (url.origin === origin) return ["GET", "HEAD"].includes(method);
  if (url.origin === "https://www.gstatic.com") return method === "GET";
  if (url.origin === "https://identitytoolkit.googleapis.com") {
    return method === "POST" && [
      "/v1/accounts:signInWithPassword", "/v1/accounts:lookup",
    ].includes(url.pathname);
  }
  if (url.origin === "https://securetoken.googleapis.com") {
    return method === "POST" && url.pathname === "/v1/token";
  }
  if (sprint1Acceptance &&
      url.origin === `https://us-central1-${project}.cloudfunctions.net`) {
    return ["POST", "OPTIONS"].includes(method) &&
      ["/getAthleteProfileFeed", "/getAthleteSkillsSummary"].includes(url.pathname);
  }
  if (url.origin === "https://firestore.googleapis.com") {
    // The browser SDK uses POST for the Listen forward channel and GET
    // for its backchannel. Check the exact read-only channel before REST GETs.
    if (url.pathname === "/google.firestore.v1.Firestore/Listen/channel") {
      return ["GET", "POST"].includes(method) &&
        url.searchParams.get("database") === `projects/${project}/databases/(default)`;
    }
    return ["GET", "HEAD"].includes(method) &&
      url.pathname.startsWith(`/v1/projects/${project}/databases/(default)/`);
  }
  return false;
}

function verifyReadOnlyNetworkPolicy() {
  const listen = "https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel";
  const write = listen.replace("/Listen/", "/Write/");
  const db = encodeURIComponent(`projects/${project}/databases/(default)`);
  const productionDb = encodeURIComponent("projects/sandmandashboard/databases/(default)");
  const stagingRest = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/synthetic/test`;
  const cases = [
    ["GET", listen + "?database=" + db, true],
    ["POST", listen + "?database=" + db, true],
    ["GET", listen + "?database=" + productionDb, false],
    ["POST", listen + "?database=" + productionDb, false],
    ["GET", listen, false],
    ["POST", write + "?database=" + db, false],
    ["GET", write + "?database=" + db, false],
    ["GET", stagingRest, true],
    ["POST", stagingRest, false],
    ["PATCH", stagingRest, false],
    ["DELETE", stagingRest, false],
    ["GET", stagingRest.replace(project, "sandmandashboard"), false],
    ["POST", `https://us-central1-${project}.cloudfunctions.net/getAthleteProfileFeed`, sprint1Acceptance],
    ["POST", `https://us-central1-${project}.cloudfunctions.net/getAthleteSkillsSummary`, sprint1Acceptance],
    ["POST", `https://us-central1-${project}.cloudfunctions.net/approveAndActivate`, false],
    ["POST", "https://us-central1-sandmandashboard.cloudfunctions.net/getAthleteProfileFeed", false],
  ];
  for (const [method, url, expected] of cases) {
    requireCheck(safeRequest({ method: () => method, url: () => url }) === expected);
  }
}

async function request(url, token, scheme = "Bearer") {
  return fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: token ? { Authorization: `${scheme} ${token}` } : {},
  });
}

async function assertSprint1Callable(name, role, token, athleteId, target, allowedRole) {
  requireCheck(["getAthleteProfileFeed", "getAthleteSkillsSummary"].includes(name));
  const check = { callable: name, role, target, expectedHttpStatus: allowedRole ? 200 : token ? 403 : 401,
    status: "STOP_NO_RETRY", assertion: "fetch" };
  sprint1CallableChecks.push(check);
  const payload = name === "getAthleteProfileFeed"
    ? { athleteId, authorizeOnly: true }
    : { athleteId, discipline: "wrestling" };
  const response = await fetch(
    `https://us-central1-${project}.cloudfunctions.net/${name}`, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify({ data: payload }),
    },
  );
  check.httpStatus = response.status;
  check.assertion = "callable-json";
  const body = await response.json();
  const code = body?.error?.status;
  check.callableStatus = ["UNAUTHENTICATED", "PERMISSION_DENIED", "INTERNAL", "INVALID_ARGUMENT",
    "FAILED_PRECONDITION", "UNAVAILABLE", "NOT_FOUND", "RESOURCE_EXHAUSTED"].includes(code)
    ? code : code === undefined ? "absent" : "other";
  check.assertion = "http-status";
  requireCheck(response.status === check.expectedHttpStatus);
  if (allowedRole) {
    const result = body?.result;
    check.assertion = "exact-athlete-id";
    requireCheck(result?.athleteId === athleteId);
    check.assertion = name === "getAthleteProfileFeed" ? "profile-authorized" : "skills-shape";
    if (name === "getAthleteProfileFeed") requireCheck(result.authorized === true);
    else requireCheck(result.ok === true && result.discipline === "wrestling"
      && Array.isArray(result.skills));
  } else {
    check.assertion = "callable-error-status";
    requireCheck(code === (token ? "PERMISSION_DENIED" : "UNAUTHENTICATED"));
  }
  check.status = "PASS";
}

// Firestore REST fixture values; mirror the existing server's coach assignment-or-location rule.
function fixtureStringList(...fields) {
  const items = [];
  for (const field of fields) {
    if (!field) continue;
    if (typeof field.stringValue === "string" && field.stringValue.trim()) {
      items.push(field.stringValue.trim());
    }
    for (const item of field.arrayValue?.values ?? []) {
      if (typeof item.stringValue === "string" && item.stringValue.trim()) {
        items.push(item.stringValue.trim());
      }
    }
  }
  return [...new Set(items)];
}

function fixtureCoachCanReadAthlete(coachUid, coachStaff, athleteFields) {
  const assigned = fixtureStringList(athleteFields.coachUid, athleteFields.coachIds);
  const locations = fixtureStringList(
    coachStaff.locationIds, coachStaff.locations, coachStaff.locationId,
  );
  const location = athleteFields.locationId?.stringValue?.trim() ?? "";
  return assigned.includes(coachUid) || (Boolean(location) && locations.includes(location));
}

function fixtureManagementCanReadAthlete(managementStaff, athleteFields) {
  const locations = fixtureStringList(
    managementStaff.locationIds, managementStaff.locations, managementStaff.locationId,
  );
  const location = athleteFields.locationId?.stringValue?.trim() ?? "";
  return Boolean(location) && locations.includes(location);
}

async function readDocument(path, token) {
  return request(`${firestore}/${path}`, token);
}

async function dependencyDiagnostics(athleteId, token) {
  const status = async (path) => (await readDocument(path, token)).status;
  const laneHistory = await fetch(`${firestore}:runQuery`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: "laneHistory" }],
      where: { fieldFilter: { field: { fieldPath: "athleteId" }, op: "EQUAL",
        value: { stringValue: athleteId } } },
      limit: 5,
    } }),
  });
  const assetHashes = {};
  for (const path of ["/assets/js/athlete-dashboard-data.js", "/assets/js/athlete-self-context.js"]) {
    const response = await request(origin + path);
    const bytes = Buffer.from(await response.arrayBuffer());
    assetHashes[path] = { status: response.status,
      sha256: createHash("sha256").update(bytes).digest("hex") };
  }
  return {
    athlete: await status(`athletes/${athleteId}`),
    laneSubmissions: await status(`laneSubmissions/${athleteId}`),
    strengthPhaseSettings: await status("strengthPhaseSettings/system"),
    laneHistory: laneHistory.status,
    assets: assetHashes,
  };
}

async function browserDependencyDiagnostics(page, athleteId) {
  return page.evaluate(async (expectedAthleteId) => {
    const normalizeError = error => {
      const value = String(error?.code || error?.message || "").toLowerCase();
      if (value.includes("permission-denied") || value.includes("insufficient permissions")) return "permission-denied";
      if (value.includes("not-found")) return "not-found";
      return "runtime-error";
    };
    const probe = async operation => {
      try {
        await operation();
        return { ok: true };
      } catch (error) {
        return { ok: false, error: normalizeError(error) };
      }
    };
    const remembered = localStorage.getItem("sandman_lastAthleteUid");
    const dashboard = await import("/assets/js/athlete-dashboard-data.js");
    const firebase = await import("/assets/js/firebase-init.js");
    let resolved;
    const resolver = await probe(async () => {
      resolved = await dashboard.resolveSignedInAthlete(expectedAthleteId);
      if (resolved?.athleteId !== expectedAthleteId) throw new Error("resolver-id-mismatch");
    });
    const sdk = {
      laneSubmissions: await probe(() => firebase.getDoc(
        firebase.doc(firebase.db, "laneSubmissions", expectedAthleteId))),
      strengthPhaseSettings: await probe(() => firebase.getDoc(
        firebase.doc(firebase.db, "strengthPhaseSettings", "system"))),
      laneHistory: await probe(() => firebase.getDocs(firebase.query(
        firebase.collection(firebase.db, "laneHistory"),
        firebase.where("athleteId", "==", expectedAthleteId)))),
    };
    const dashboardInitialization = resolver.ok
      ? await probe(() => dashboard.loadAthleteDashboard({
          athleteId: resolved.athleteId, athlete: resolved.athlete,
        }))
      : { ok: false, error: "resolver-failed" };
    return {
      initialRememberedId: remembered == null ? "empty"
        : remembered === remembered.toUpperCase() ? "uppercase" : "other",
      resolver,
      resolvedExactId: resolved?.athleteId === expectedAthleteId,
      sdk,
      dashboardInitialization,
    };
  }, athleteId);
}

async function allowed(path, token) {
  const response = await readDocument(path, token);
  if (athleteDiagnostics.phase === "own synthetic document read") athleteDiagnostics.ownReadHttpStatus = response.status;
  requireCheck(response.status === 200);
  const document = await response.json();
  const fields = document.fields ?? {};
  requireCheck(document.name?.endsWith(`/documents/${path}`));
  requireCheck(fields.synthetic?.booleanValue === true);
  return fields;
}

async function denied(path, token) {
  requireCheck((await readDocument(path, token)).status === 403);
}

async function signInSynthetic(page, fixture, password) {
  await page.goto(`${origin}/staging-environment.json`, { waitUntil: "domcontentloaded" });
  requireCheck(new URL(page.url()).origin === origin);
  const session = await page.evaluate(async ({ email, password, project }) => {
    const { auth } = await import("/assets/js/firebase-init.js");
    const { signInWithEmailAndPassword } = await import(
      "https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js"
    );
    if (auth.app.options.projectId !== project) return null;
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    const result = await user.getIdTokenResult();
    return { uid: user.uid, token: result.token, synthetic: result.claims.synthetic === true,
      audience: result.claims.aud };
  }, { email: fixture.email, password, project });
  requireCheck(session?.synthetic && session.audience === project && session.uid === fixture.uid);
  return session;
}

async function verifyAthleteNavigationOwnership(page, ownId, otherId, otherMarkers) {
  current = "athlete ownership drawer";
  await page.evaluate(otherId => {
    localStorage.setItem("currentAthleteId", otherId);
    sessionStorage.setItem("currentAthleteId", otherId);
  }, otherId);
  await page.locator(".athlete-menu-button").click();
  const profileLink = page.locator('#athleteDrawer a[href^="/athletes/profile/"]');
  const profile = new URL(await profileLink.getAttribute("href"), origin);
  requireCheck(profile.origin === origin && profile.searchParams.get("id") === ownId);
  await profileLink.click();
  await page.waitForURL(url => url.origin === origin && url.pathname.startsWith("/athletes/profile/"));
  passed(current);

  const cases = [
    ["/athletes/hub/", "id"],
    ["/athletes/hub/mini-hub.html", "id"],
    ["/athletes/hub/full-hub.html", "id"],
    ["/athletes/profile/", "athleteId"],
    ["/athletes/arsenal/", "uid"],
    ["/athletes/profile/", null],
    ["/athletes/arsenal/", null],
  ];
  for (const [path, parameter] of cases) {
    current = "athlete ownership navigation " + path + " " + (parameter || "browser storage");
    await page.evaluate(({ otherId, poison }) => {
      if (!poison) return;
      for (const key of ["sandman_lastAthleteUid", "currentAthleteId"]) {
        localStorage.setItem(key, otherId);
        sessionStorage.setItem(key, otherId);
      }
    }, { otherId, poison: !parameter });
    const target = new URL(path, origin);
    if (parameter) target.searchParams.set(parameter, otherId);
    requireCheck((await page.goto(target.href, { waitUntil: "load" }))?.ok());
    // Wait for ownership resolution or an explicit terminal page before evaluating.
    await page.waitForFunction(({ origin, ownId, otherId }) => {
      if (location.origin !== origin) return true;
      if (/\/(auth|login)(\/|$)/i.test(location.pathname)) return true;
      const query = new URLSearchParams(location.search);
      const requested = ["id", "athleteId", "uid"].map(key => query.get(key));
      const text = document.body.innerText;
      return (requested.includes(ownId) && !requested.includes(otherId) &&
        !/\/(hub|profile|arsenal)\/$/.test(location.pathname)) ||
        /athlete not found|account mismatch|unable to determine athlete journey|not authorized|access denied/i.test(text);
    }, { origin, ownId, otherId }, { timeout: 15000 });
    const state = await page.evaluate(({ otherId, otherMarkers }) => ({
      origin: location.origin,
      pathsLeak: [...document.querySelectorAll("#athleteDrawer a[href]")].some(link =>
        ["id", "athleteId", "uid"].some(key => new URL(link.href).searchParams.get(key) === otherId)),
      detailsLeak: otherMarkers.some(marker => document.body.innerText.includes(marker)),
      rememberedOther: ["sandman_lastAthleteUid", "currentAthleteId"].some(key =>
        localStorage.getItem(key) === otherId || sessionStorage.getItem(key) === otherId),
    }), { otherId, otherMarkers });
    requireCheck(state.origin === origin && !state.pathsLeak && !state.detailsLeak && !state.rememberedOther);
    passed(current);
  }
}

async function openRole(role, fixture, password, athleteId, ownershipCase) {
  const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
  try {
    await context.route("**/*", (route) =>
      safeRequest(route.request()) ? route.continue() : route.abort("blockedbyclient"));
    const page = await context.newPage();
    if (role === "athlete") {
      athleteDiagnostics.browserErrors = [];
      athleteDiagnostics.failedRequests = [];
      athleteDiagnostics.firestoreReads = [];
      athleteDiagnostics.curriculumAssets = [];
      athleteDiagnostics.consoleErrors = [];
      page.on("pageerror", error => athleteDiagnostics.browserErrors.push(diagnosticError(error?.message)));
      page.on("console", message => {
        if (["error", "warning"].includes(message.type())) {
          athleteDiagnostics.consoleErrors.push(diagnosticError(message.text()));
        }
      });
      page.on("requestfailed", failed => athleteDiagnostics.failedRequests.push({
        method: failed.method(), path: diagnosticPath(failed.url()), reason: diagnosticError(failed.failure()?.errorText),
      }));
      page.on("response", response => {
        const request = response.request();
        const path = diagnosticPath(response.url());
        if (path.startsWith("firestore:")) {
          athleteDiagnostics.firestoreReads.push({ method: request.method(), path, status: response.status() });
        } else if (new URL(response.url()).origin === origin && (path === "/vault/system-status.json" ||
          path.startsWith("/vault/strength/") || path.startsWith("/vault/honor/") || path.startsWith("/vault/curriculum/"))) {
          athleteDiagnostics.curriculumAssets.push({ path, status: response.status() });
        }
      });
    }
    if (role === "athlete") athleteDiagnostics.phase = "authentication";
    const session = await signInSynthetic(page, fixture, password);
    if (role === "athlete") {
      athleteDiagnostics.authentication = "verified";
      athleteDiagnostics.phase = "own synthetic document read";
      const fields = await allowed("athletes/" + athleteId, session.token);
      athleteDiagnostics.ownDocument = "allowed";
      const authUid = fields.authUid;
      athleteDiagnostics.ownership = {
        authUidState: authUid === undefined ? "missing"
          : authUid.nullValue !== undefined ? "null"
          : authUid.stringValue === session.uid ? "matching"
          : "mismatched",
        documentIdMatchesUid: athleteId === session.uid,
      };
      if (dependencyDiagnosticOnly) {
        athleteDiagnostics.dependencies = await dependencyDiagnostics(athleteId, session.token);
        athleteDiagnostics.browserDependencies = await browserDependencyDiagnostics(page, athleteId);
        return session.token;
      }
      if (ownershipClassificationOnly) return session.token;
      const journey = String((fields.programTrack || fields.journey || fields.track || fields.trackCode)?.stringValue || "")
        .toLowerCase().replace(/[^a-z0-9]/g, "");
      athleteDiagnostics.legacyZ2H = journey === "z2h";
      athleteDiagnostics.recognizedJourney = ["road2champion","r2c","z2h","path2legend","p2l","quest2mastery","q2m"].includes(journey);
      athleteDiagnostics.phase = "hub entry";
      page.on("console", message => {
        if (message.type() === "warning" && message.text().startsWith("[Athlete Hub Router] athlete lookup failed:")) {
          athleteDiagnostics.routerLookup = /permission-denied|insufficient permissions/i.test(message.text()) ? "permission denied" : "failed";
        }
      });
      page.on("framenavigated", frame => {
        if (frame !== page.mainFrame()) return;
        const path = new URL(frame.url()).pathname;
        athleteDiagnostics.route = ["/athletes/hub/", "/athletes/hub/mini-hub.html", "/athletes/hub/full-hub.html"].includes(path) ? path : "other";
      });
    }
    const entry = origin + roles[role] + (role === "athlete" ? `?id=${encodeURIComponent(athleteId)}` : "");
    const response = await page.goto(entry, { waitUntil: "domcontentloaded" });
    requireCheck(response?.ok());
    if (role === "athlete" && navigationDiagnosticOnly) {
      athleteDiagnostics.navigation = [];
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const checkpoint = await navigationCheckpoint(page, athleteId);
        athleteDiagnostics.navigation.push(checkpoint);
        if ((checkpoint.grid && !checkpoint.grid.hidden && checkpoint.grid.cardCount >= 3)
          || /\/(auth|login)(\/|$)/i.test(checkpoint.path)) break;
        await page.waitForTimeout(500);
      }
      const final = athleteDiagnostics.navigation.at(-1);
      const rendered = final?.grid?.hidden === false && final.grid.cardCount >= 3 &&
        final.idMatches && final.auth === "restored" &&
        final.path === "/athletes/hub/mini-hub.html";
      athleteDiagnostics.navigationResult = rendered ? "rendered" : "not-rendered";
      current = "athlete navigation rendered authenticated Home Base";
      requireCheck(rendered);
      return session.token;
    }
    if (role === "athlete") athleteDiagnostics.phase = "dashboard visibility";
    await page.locator(fixture.readySelector).first().waitFor({ state: "visible", timeout: 15000 });
    if (role === "athlete") {
      athleteDiagnostics.dashboardInitialization = await page.locator(fixture.readySelector).first().evaluate(element => ({
        hidden: element.hidden,
        cardCount: element.querySelectorAll(".athlete-status-card").length,
      }));
      const hub = new URL(page.url());
      requireCheck(hub.pathname === "/athletes/hub/mini-hub.html" && hub.searchParams.get("id") === athleteId);
      requireCheck(athleteId === athleteId.toLowerCase());
      const canonical = await page.evaluate(() => localStorage.getItem("sandman_lastAthleteUid"));
      requireCheck(canonical === athleteId);
      const grid = page.locator(fixture.readySelector).first();
      for (const lane of ["combat", "strength", "honor"]) {
        const link = grid.locator("a.athlete-status-card--" + lane);
        requireCheck(await link.isVisible());
        const href = new URL(await link.getAttribute("href"), origin);
        requireCheck(href.origin === origin && href.searchParams.get("id") === athleteId);
      }
      for (const lane of ["strength", "honor"]) {
        const assets = athleteDiagnostics.curriculumAssets.filter(asset =>
          asset.path.startsWith("/vault/" + lane + "/") && asset.status >= 200 && asset.status < 300);
        requireCheck(assets.some(asset => asset.path.endsWith("/sessions.json")));
        requireCheck(assets.some(asset => asset.path.endsWith(".meta.json")));
      }
      athleteDiagnostics.phase = "dashboard session";
    }
    const active = await page.evaluate(async () => {
      const { auth } = await import("/assets/js/firebase-init.js");
      await auth.authStateReady();
      return { uid: auth.currentUser?.uid, projectId: auth.app.options.projectId };
    });
    requireCheck(new URL(page.url()).origin === origin && active.uid === fixture.uid && active.projectId === project);
    requireCheck(!/\/(auth|login)(\/|$)/i.test(new URL(page.url()).pathname));
    if (ownershipCase) {
      await verifyAthleteNavigationOwnership(page, athleteId, ownershipCase.otherId, ownershipCase.markers);
    }
    return session.token;
  } finally {
    await context.close();
  }
}

async function acceptSprint3Coach(fixture, password) {
  current = "Sprint 3 synthetic practice fixture";
  requireCheck(/^staging-[A-Za-z0-9_-]{1,100}$/.test(sprint3Practice));
  const callableOrigin = `https://us-central1-${project}.cloudfunctions.net`;
  const ordered = rows => [...rows].sort((a, b) => a.athleteId.localeCompare(b.athleteId));
  for (const width of [390, 1280]) {
    current = `Sprint 3 Coach sign-in at ${width}px`;
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block",
      acceptDownloads: false });
    let expected;
    let sent = false;
    try {
      await context.route("**/*", async route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin === callableOrigin &&
            ["/getPracticeAttendanceReview", "/skillCheckCoachCall"].includes(url.pathname)) {
          if (req.method() === "OPTIONS") return route.continue();
          if (req.method() !== "POST") return route.abort("blockedbyclient");
          const body = req.postDataJSON()?.data;
          if (!body || body.practiceId !== sprint3Practice) return route.abort("blockedbyclient");
          if (url.pathname === "/getPracticeAttendanceReview" && Object.keys(body).length === 1) {
            return route.continue();
          }
          if (url.pathname === "/skillCheckCoachCall" && expected && !sent &&
              body.action === "confirm-group-assessment" &&
              Array.isArray(body.observations) &&
              JSON.stringify(ordered(body.observations)) === JSON.stringify(expected)) {
            sent = true;
            sprint3Diagnostics.confirmationDispatched = true;
            return route.continue();
          }
          return route.abort("blockedbyclient");
        }
        return safeRequest(req) ? route.continue() : route.abort("blockedbyclient");
      });

      const page = await context.newPage();
      await signInSynthetic(page, fixture, password);
      const target = new URL("/coaches/logs/practice-log.html", origin);
      target.searchParams.set("practiceId", sprint3Practice);
      current = `Sprint 3 Clipboard navigation at ${width}px`;
      const [navigation, practiceResponse] = await Promise.all([
        page.goto(target.href, { waitUntil: "domcontentloaded" }).then(response => {
          sprint3Diagnostics.navigationStatus = response?.status() ?? null;
          sprint3Diagnostics.navigationAtClipboard = new URL(page.url()).pathname === target.pathname;
          requireCheck(response?.ok() && sprint3Diagnostics.navigationAtClipboard);
          current = `Sprint 3 attendance review response at ${width}px`;
          return response;
        }),
        page.waitForResponse(res => res.url() === callableOrigin + "/getPracticeAttendanceReview"
          && res.request().method() === "POST", { timeout: 15000 }),
      ]);
      requireCheck(navigation.ok());
      sprint3Diagnostics.reviewStatus = practiceResponse.status();
      requireCheck(practiceResponse.ok());
      current = `Sprint 3 finalized fixture attendance at ${width}px`;
      const review = (await practiceResponse.json()).result;
      requireCheck(review?.attendance?.finalized === true && review.attendance.status === "finalized" &&
        review.attendance.practiceId === sprint3Practice);

      current = `Sprint 3 rendered group members at ${width}px`;
      const members = page.locator("#groupSkillAthletes [data-proposed-athlete]");
      await members.nth(2).waitFor({ state: "visible", timeout: 15000 });
      const ids = await members.evaluateAll(nodes => nodes.map(el => el.dataset.proposedAthlete));
      requireCheck(ids.length >= 3 && ids.length <= 30 && new Set(ids).size === ids.length &&
        ids.every(value => /^staging-[A-Za-z0-9_-]{1,100}$/i.test(value)));
      current = `Sprint 3 individual outcome review at ${width}px`;
      await page.locator("#groupSkillDefault").selectOption("APPLIED");
      await members.nth(0).selectOption("LEARNED");
      await members.nth(1).selectOption("MASTERED");
      await members.nth(2).selectOption("EXCLUDE");
      await page.locator("#groupSkillReviewBtn").click();
      const outcome = page.locator("#groupSkillReviewResult");
      await outcome.getByText("Review individual outcomes").waitFor();
      requireCheck((await outcome.locator("li").count()) === ids.length &&
        (await outcome.innerText()).includes("Not assessed") && !sent);
      passed(current);

      if (width === 1280) {
        current = "Sprint 3 authenticated synthetic group confirmation";
        expected = ordered(ids.flatMap((athleteId, i) => i === 2 ? [] :
          [{ athleteId, state: i === 0 ? "LEARNED" : i === 1 ? "MASTERED" : "APPLIED" }]));
        const [confirmation] = await Promise.all([
          page.waitForResponse(res => res.url() === callableOrigin + "/skillCheckCoachCall"
            && res.request().method() === "POST", { timeout: 15000 }),
          page.locator("#groupSkillConfirmBtn").click(),
        ]);
        sprint3Diagnostics.confirmationStatus = confirmation.status();
        const data = (await confirmation.json()).result;
        requireCheck(sent && confirmation.ok() && data?.ok === true && data.count === expected.length);
        await outcome.getByText(`Confirmed ${expected.length} individual assessments. No XP awarded.`).waitFor();
        passed(current);
      }
    } finally {
      await context.close();
    }
  }
}

async function acceptSprint4Readback(fixtures, password) {
  const tokens = {};
  for (const role of ["athlete", "parent", "coach"]) {
    current = `Sprint 4 synthetic ${role} sign-in`;
    const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
    try {
      await context.route("**/*", route => safeRequest(route.request()) ? route.continue() : route.abort("blockedbyclient"));
      tokens[role] = (await signInSynthetic(await context.newPage(), fixtures.roles[role], password)).token;
      passed(current);
    } finally {
      await context.close();
    }
  }
  const cases = [
    ["spartanSessionCall", "athlete", "own", 200], ["spartanSessionCall", "parent", "own", 200],
    ["spartanSessionCall", "coach", "own", 200], ["spartanSessionCall", "athlete", "other", 403],
    ["spartanSessionCall", "signed-out", "own", 401],
    ["challengeBlockCall", "athlete", "own", 200], ["challengeBlockCall", "athlete", "other", 403],
    ["challengeBlockCall", "parent", "own", 403], ["challengeBlockCall", "signed-out", "own", 401],
  ];
  for (const [name, role, target, expected] of cases) {
    current = `Sprint 4 ${name} ${role} ${target} load`;
    const check = { callable: name, role, target, expected, status: "STOP_NO_RETRY" };
    sprint4Checks.push(check);
    const token = tokens[role];
    const response = await fetch(`https://us-central1-${project}.cloudfunctions.net/${name}`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
      headers: { "Content-Type": "application/json", Origin: origin,
        ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: JSON.stringify({ data: { action: "load", athleteId: target === "own"
        ? fixtures.ownAthlete : fixtures.otherAthlete } }),
    });
    check.httpStatus = response.status;
    const body = await response.json();
    requireCheck(response.status === expected);
    if (expected === 200) {
      requireCheck(body.result && typeof body.result === "object");
      if (name === "spartanSessionCall") {
        requireCheck(Number.isInteger(body.result.nextSessionN) && body.result.nextSessionN >= 1
          && [1, 2, 3].includes(body.result.level) && typeof body.result.complete === "boolean");
      }
    } else {
      requireCheck(body.error?.status === (expected === 401 ? "UNAUTHENTICATED" : "PERMISSION_DENIED"));
    }
    check.status = "PASS";
    passed(current);
  }
}

async function run() {
  if (sprint1Acceptance) {
    requireCheck(!athleteOnly && !ownershipClassificationOnly &&
      !dependencyDiagnosticOnly && !navigationDiagnosticOnly);
  }
  current = "read-only network policy regression";
  verifyReadOnlyNetworkPolicy();
  passed(current);
  current = "fixture configuration";
  const fixtures = JSON.parse(process.env.P0_STAGING_FIXTURES || "{}");
  const password = process.env.P0_STAGING_PASSWORD;
  requireCheck(typeof password === "string" && password.length >= 12);
  const uids = Object.keys(roles).map((role) => {
    const fixture = fixtures.roles?.[role];
    requireCheck(/^staging-/.test(fixture?.uid ?? "") &&
      /^[^@\s]+@example\.(com|org|net|invalid)$/.test(fixture.email) &&
      typeof fixture.readySelector === "string" && fixture.readySelector.length > 0);
    return id(fixture.uid);
  });
  requireCheck(new Set(uids).size === uids.length);
  for (const key of ["ownAthlete", "otherAthlete", "intake", "proposal", "xpLog"]) {
    requireCheck(id(fixtures[key]).startsWith("staging-"));
  }
  requireCheck(fixtures.ownAthlete !== fixtures.otherAthlete);
  requireCheck(typeof fixtures.progressionField === "string" &&
    ["tier", "rank", "stripeCount", "progression"].includes(fixtures.progressionField));
  current = "staging runtime isolation";
  const marker = await request(origin + "/staging-environment.json");
  requireCheck(marker.status === 200);
  const environment = await marker.json();
  requireCheck(environment.projectId === project && environment.syntheticDataOnly === true);
  passed(current);
  const { chromium } = await import(pathToFileURL(process.env.P0_PLAYWRIGHT).href);
  browser = await chromium.launch({ headless: true });
  if (sprint3Practice) {
    requireCheck(!sprint1Acceptance && !athleteOnly && !ownershipClassificationOnly &&
      !dependencyDiagnosticOnly && !navigationDiagnosticOnly);
    await acceptSprint3Coach(fixtures.roles.coach, password);
    return;
  }
  if (sprint4Readback) {
    requireCheck(!sprint1Acceptance && !athleteOnly && !ownershipClassificationOnly &&
      !dependencyDiagnosticOnly && !navigationDiagnosticOnly && !sprint3Practice);
    await acceptSprint4Readback(fixtures, password);
    return;
  }
  const tokens = {};
  for (const role of (athleteOnly || ownershipClassificationOnly || dependencyDiagnosticOnly || navigationDiagnosticOnly) ? ["athlete"] : Object.keys(roles)) {
    current = role + " authenticated operating system";
    tokens[role] = await openRole(role, fixtures.roles[role], password, fixtures.ownAthlete);
    passed(current);
  }

  if (athleteOnly || ownershipClassificationOnly || dependencyDiagnosticOnly || navigationDiagnosticOnly) return;
  const own = `athletes/${fixtures.ownAthlete}`;
  const other = `athletes/${fixtures.otherAthlete}`;
  current = "synthetic athlete and staff scope";
  let coachStaff;
  let managementStaff;
  for (const [role, allowedRoles] of Object.entries({
    management: ["management", "manager", "location_manager"],
    coach: ["coach"],
    admin: ["admin", "system_admin"],
  })) {
    const staff = await allowed(`staff/${fixtures.roles[role].uid}`, tokens[role]);
    requireCheck(allowedRoles.includes(staff.role?.stringValue) && staff.status?.stringValue === "active");
    if (role === "coach") coachStaff = staff;
    if (role === "management") managementStaff = staff;
  }
  const otherFields = await allowed(other, tokens.admin);
  const coachOtherAllowed = fixtureCoachCanReadAthlete(
    fixtures.roles.coach.uid, coachStaff, otherFields,
  );
  const managementOtherAllowed = fixtureManagementCanReadAthlete(
    managementStaff, otherFields,
  );
  const athlete = await allowed(own, tokens.athlete);
  requireCheck(fixtures.ownAthlete === fixtures.roles.athlete.uid ||
    athlete.authUid?.stringValue === fixtures.roles.athlete.uid);
  await allowed(own, tokens.coach);
  await allowed(own, tokens.management);
  passed(current);

  if (sprint1Acceptance) {
    current = "Sprint 1 protected Profile and Skills callables — synthetic authenticated roles";
    for (const name of ["getAthleteProfileFeed", "getAthleteSkillsSummary"]) {
      for (const role of ["athlete", "parent", "coach", "management", "admin"]) {
        await assertSprint1Callable(name, role, tokens[role], fixtures.ownAthlete, "in-scope", true);
      }
      await assertSprint1Callable(name, "admin", tokens.admin, fixtures.otherAthlete, "other", true);
      for (const role of ["athlete", "parent"]) {
        await assertSprint1Callable(name, role, tokens[role], fixtures.otherAthlete, "other", false);
      }
      await assertSprint1Callable(name, "coach", tokens.coach, fixtures.otherAthlete,
        "other", coachOtherAllowed);
      await assertSprint1Callable(name, "management", tokens.management, fixtures.otherAthlete,
        "other", managementOtherAllowed);
      await assertSprint1Callable(name, "unauthenticated", null, fixtures.ownAthlete, "in-scope", false);
    }
    passed(current);
  }

  current = "linked parent and cross-family denial";
  await allowed(own, tokens.parent);
  await denied(other, tokens.parent);
  passed(current);

  current = "unrelated signed-in Athlete and unsigned account denial";
  await denied(other, tokens.athlete);
  await denied(own);
  passed(current);

  current = "out-of-scope synthetic Coach";
  const outsider = { uid: "staging-outsider-coach", email: "coach.outsider@example.invalid" };
  requireCheck(!uids.includes(outsider.uid));
  const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
  try {
    await context.route("**/*", route =>
      safeRequest(route.request()) ? route.continue() : route.abort("blockedbyclient"));
    const session = await signInSynthetic(await context.newPage(), outsider, password);
    const staff = await allowed(`staff/${outsider.uid}`, session.token);
    requireCheck(staff.role?.stringValue === "coach" && staff.status?.stringValue === "active");
    await denied(own, session.token);
    await denied(other, session.token);
    if (sprint1Acceptance) {
      for (const name of ["getAthleteProfileFeed", "getAthleteSkillsSummary"]) {
        await assertSprint1Callable(name, "out-of-scope-coach", session.token,
          fixtures.ownAthlete, "in-scope", false);
        await assertSprint1Callable(name, "out-of-scope-coach", session.token,
          fixtures.otherAthlete, "other", false);
      }
    }
  } finally {
    await context.close();
  }
  passed(current);

  current = "cross-athlete synthetic marker preparation";
  const markers = [...new Set(["name", "displayName", "fullName"]
    .map(key => otherFields[key]?.stringValue)
    .filter(value => typeof value === "string" && value.length >= 6))];
  requireCheck(markers.length > 0 && markers.every(marker =>
    !["name", "displayName", "fullName"].some(key => athlete[key]?.stringValue === marker)));
  await openRole("athlete", fixtures.roles.athlete, password, fixtures.ownAthlete,
    { otherId: fixtures.otherAthlete, markers });

  current = "enrollment and billing fixtures";
  const intake = await allowed(`intakes/${fixtures.intake}`, tokens.management);
  const proposal = await allowed(`proposals/${fixtures.proposal}`, tokens.management);
  requireCheck(intake.proposalId?.stringValue === fixtures.proposal &&
    intake.status?.stringValue === fixtures.intakeStatus &&
    proposal.status?.stringValue === fixtures.proposalStatus &&
    proposal.paymentStatus?.stringValue === fixtures.paymentStatus &&
    [fixtures.intakeStatus, fixtures.proposalStatus, fixtures.paymentStatus]
      .every((value) => typeof value === "string" && value.length > 0));
  await denied(`proposals/${fixtures.proposal}`, tokens.athlete);
  passed(current);

  current = "XP and progression fixture access";
  const xp = await allowed(`${own}/xpLogs/${fixtures.xpLog}`, tokens.admin);
  requireCheck((xp.xp?.integerValue !== undefined || xp.xp?.doubleValue !== undefined) &&
    athlete[fixtures.progressionField] !== undefined);
  await denied(`${own}/xpLogs/${fixtures.xpLog}`, tokens.parent);
  passed(current);


}

try {
  await run();
} catch {
  checks.push({ check: current, status: "STOP_NO_RETRY" });
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  const scope = sprint4Readback ? "Sprint 4 authenticated callable readback"
    : sprint3Practice ? "Sprint 3 Coach Group Skill Assessment"
    : navigationDiagnosticOnly ? "athlete navigation diagnostic"
    : dependencyDiagnosticOnly ? "athlete dependency diagnostic"
    : ownershipClassificationOnly ? "athlete ownership classification"
    : athleteOnly ? "athlete diagnostic" : "full acceptance";
  const result = { project, status: process.exitCode ? "STOP_NO_RETRY" : "PASS", scope, storage: "PENDING", athleteDiagnostics, checks, sprint1CallableChecks, ...(sprint4Readback ? { sprint4Checks } : {}), ...(sprint3Practice ? { sprint3Diagnostics } : {}) };
  writeFileSync("p0-acceptance-results.json", JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result));
}
