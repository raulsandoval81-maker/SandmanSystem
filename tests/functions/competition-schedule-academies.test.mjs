import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const functions = "../../functions/lib/competitions/";
const pages = {
  coach: "public/coaches/competition-schedule/index.html",
  management: "public/management/competition/index.html",
};
const scheduler = readFileSync("public/coaches/competition-schedule/competition-schedule.js", "utf8")
  .replace(/^import .*;$/gm, "");
const academy = "santa-ynez-valley";
const other = "lompoc";
const year = 2098;
const viewers = {
  parent: { uid: "parent1", athleteId: "ATH1" },
  athlete: { uid: "athlete1", athleteId: "ATH1" },
  otherParent: { uid: "parent2", athleteId: "ATH2" },
};

function localCallables(role, locationIds = [academy]) {
  const fixtures = new Map([
    ["athletes/ATH1", { locationId: academy, authUid: "athlete1", parentUid: "parent1" }],
    ["athletes/ATH2", { locationId: other, authUid: "athlete2", parentUid: "parent2" }],
  ]);
  const snap = (path) => ({
    id: path.split("/").at(-1), ref: { path }, exists: fixtures.has(path), data: () => fixtures.get(path),
  });
  const collection = (path) => ({
    where: () => collection(path),
    get: async () => ({ docs: [...fixtures.keys()].filter((key) => key.startsWith(path + "/")).map(snap) }),
  });
  const db = {
    doc: (path) => ({ path, get: async () => snap(path) }),
    collection,
    runTransaction: async (fn) => fn({
      get: async (ref) => ref.get ? ref.get() : snap(ref.path),
      set: (ref, row) => fixtures.set(ref.path, { ...fixtures.get(ref.path), ...row }),
      update: (ref, row) => fixtures.set(ref.path, { ...fixtures.get(ref.path), ...row }),
    }),
  };
  class HttpsError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  const modules = {
    "firebase-admin/firestore": {
      getFirestore: () => db,
      FieldValue: { serverTimestamp: () => "fixture-time" },
      Timestamp: { now: () => Date.now() },
    },
    "firebase-functions/v2/https": { HttpsError, onCall: (fn) => fn },
    "../services/staffAuthorization": {
      OPERATIONAL_STAFF_ROLES: ["admin", "management", "coach"],
      requireActiveStaff: async (uid) => ({ uid, role, scope: { locationIds } }),
    },
    "../services/guardianRelationship": {
      canReadAsGuardian: async (_db, caller, _athlete, parentUid) => caller === parentUid,
    },
    "../schedules/crossTrainingPolicy": {
      athleteHomeLocationId: (row) => row.locationId,
      athleteScheduleDisciplineIds: () => ["wrestling"],
    },
    "./competitionPolicy": require(functions + "competitionPolicy.js"),
  };
  function load(name) {
    const exports = {};
    runInNewContext(readFileSync(require.resolve(functions + name + ".js"), "utf8"), {
      exports,
      require: (id) => {
        if (id === "./competitionAcademy") return load("competitionAcademy");
        if (id === "node:crypto") return require(id);
        assert.ok(modules[id], id);
        return modules[id];
      },
    });
    return name === "competitionAcademy" ? exports : exports[name];
  }
  const handlers = Object.fromEntries([
    "listCompetitionEvents", "upsertCompetitionEvent", "setCompetitionPublication", "listMyCompetitionEvents",
  ].map((name) => [name, load(name)]));
  return {
    fixtures,
    call: async (name, data, uid = role) => structuredClone(await handlers[name]({ auth: { uid }, data })),
    view: async ({ uid, athleteId }) => structuredClone(await handlers.listMyCompetitionEvents({ auth: { uid }, data: { athleteId } })),
  };
}

async function openPage(role, backend, locationIds = [academy]) {
  const html = readFileSync(pages[role], "utf8");
  const elements = new Map();
  function element() {
    const handlers = {};
    return {
      value: "", dataset: {}, validity: { valid: true }, classList: { add() {}, remove() {} },
      hidden: false, textContent: "", innerHTML: "", addEventListener: (event, fn) => { handlers[event] = fn; },
      querySelector: () => ({}), after: install, closest: () => ({ after: install }),
      fire: async function (name) { await handlers[name]?.({ preventDefault() {}, currentTarget: this }); },
    };
  }
  function install(label) {
    for (const [, id] of label.innerHTML.matchAll(/\bid="([^"]+)"/g)) elements.set(id, element());
  }
  install({ innerHTML: html });
  assert.equal(elements.has("competitionLocation"), false);
  assert.equal(elements.has("registrationUrl"), role === "coach");
  elements.get("competitionProtected").hidden = true;
  elements.get("disciplineFilter").value = "wrestling";
  const calls = [];
  const guard = async () => ({ scope: { locationIds } });
  await runInNewContext("(async () => {\n" + scheduler + "\n})()", {
    document: {
      body: { dataset: { competitionPortal: /data-competition-portal="management"/.test(html) ? "management" : "" } },
      getElementById: (id) => elements.get(id) ?? null,
      createElement: element,
    },
    requireCoach: async () => { assert.equal(role, "coach"); return guard(); },
    requireManagement: async () => { assert.equal(role, "management"); return guard(); },
    isCoachAuthenticationError: () => false,
    managementLoginUrl: () => "/login",
    window: { location: { pathname: "/", search: "" } },
    functions: {}, URL, URLSearchParams,
    httpsCallable: (_functions, name) => async (data) => {
      calls.push({ name, data: structuredClone(data) });
      return { data: await backend.call(name, data) };
    },
  });
  return { get: (id) => elements.get(id), calls };
}

function event(locationIds, seasonYear, name) {
  return {
    locationIds, seasonYear, name, programScopes: ["wrestling"], disciplineId: "wrestling",
    visibility: "internal", status: "active", eventType: "competition", publicationStatus: "draft",
    startDate: `${seasonYear}-08-01`, timePrecision: "date",
  };
}

for (const role of Object.keys(pages)) {
  test(`${role} page saves and publishes the signed-in academy and selected year`, async () => {
    const backend = localCallables(role);
    const untouched = new Map([
      ["events/other-city", event([other], year, "Other-city fixture")],
      ["events/other-year", event([academy], year - 1, "Other-year fixture")],
      ["events/shared", event([academy, other], year, "Shared fixture")],
    ]);
    for (const [path, row] of untouched) backend.fixtures.set(path, structuredClone(row));
    const { get, calls } = await openPage(role, backend);
    get("scheduleYear").value = String(year);
    await get("scheduleYear").fire("input");
    assert.doesNotMatch(get("eventList").innerHTML, /Other-city|Shared fixture|Other-year/);
    await get("newEventButton").fire("click");
    assert.equal(Number(get("seasonYear").value), year);
    get("eventName").value = "Local fixture";
    get("startDate").value = `${year}-08-01`;
    get("competitionFormat").value = "regular";
    await get("competitionForm").fire("submit");
    assert.match(get("competitionStatus").textContent, /^Saved/);
    const save = calls.find(({ name }) => name === "upsertCompetitionEvent").data;
    assert.equal(save.registrationUrl, null);
    assert.equal(save.registrationDeadline, null);
    assert.deepEqual(save.locationIds, [academy]);
    const [savedPath, draft] = [...backend.fixtures].find(([, row]) => row.name === "Local fixture");
    assert.equal(draft.publicationStatus, "draft");
    assert.equal(draft.seasonYear, year);
    assert.deepEqual(structuredClone(draft.locationIds), [academy]);
    assert.deepEqual((await backend.view(viewers.parent)).events, []);

    await get("schedulePublicationButton").fire("click");
    assert.match(get("competitionStatus").textContent, /1 2098 schedule events published/);
    const scope = calls.find(({ name }) => name === "setCompetitionPublication").data;
    assert.deepEqual(scope, { seasonYear: year, programScope: "wrestling", locationId: academy, publicationStatus: "published" });
    assert.equal(backend.fixtures.get(savedPath).publicationStatus, "published");
    for (const [path, record] of untouched) assert.deepEqual(backend.fixtures.get(path), record);
    for (const viewer of [viewers.parent, viewers.athlete]) {
      assert.deepEqual((await backend.view(viewer)).events.map((row) => row.name), ["Local fixture"]);
    }
    assert.deepEqual((await backend.view(viewers.otherParent)).events, []);
    assert.deepEqual((await backend.call("listCompetitionEvents", { locationId: other })).events.map((row) => row.locationIds), [[academy], [academy]]);

    const denied = { code: "permission-denied" };
    await assert.rejects(backend.call("upsertCompetitionEvent", { ...save, eventId: "other-city" }), denied);
    await assert.rejects(backend.call("upsertCompetitionEvent", { ...save, locationIds: [other] }), denied);
    await assert.rejects(backend.call("setCompetitionPublication", { ...scope, locationId: other }), denied);
    await assert.rejects(backend.call("setCompetitionPublication", { ...scope, eventId: "other-city" }), denied);
    for (const [path, record] of untouched) assert.deepEqual(backend.fixtures.get(path), record);
  });

  test(`${role} page and callable stop without a single assigned academy`, async () => {
    for (const locations of [[], [academy, other]]) {
      const backend = localCallables(role, locations);
      const { get, calls } = await openPage(role, backend, locations);
      assert.equal(get("competitionProtected").hidden, true);
      assert.match(get("competitionStatus").textContent, /exactly one assigned academy/);
      assert.deepEqual(calls, []);
      for (const name of ["listCompetitionEvents", "upsertCompetitionEvent", "setCompetitionPublication"]) {
        await assert.rejects(backend.call(name, {}), { code: "failed-precondition" });
      }
    }
  });
}

test("the existing quick meet caller gets independent academy drafts for the same meet", async () => {
  const locations = [academy];
  const backend = localCallables("coach", locations);
  const input = {
    createOnly: true, name: "Shared tournament name", startDate: `${year}-08-01`,
    competitionFormat: "dual-meet", disciplineId: "wrestling", programScopes: ["wrestling"],
    seasonYear: year, locationName: "Tournament venue",
  };
  const a = await backend.call("upsertCompetitionEvent", input);
  await assert.rejects(backend.call("upsertCompetitionEvent", input), { code: "already-exists" });
  locations[0] = other;
  const b = await backend.call("upsertCompetitionEvent", input);
  assert.notEqual(b.eventId, a.eventId);
  assert.deepEqual((await backend.call("listCompetitionEvents", {})).events.map((row) => row.eventId), [b.eventId]);
  assert.deepEqual(structuredClone(backend.fixtures.get(`events/${a.eventId}`).locationIds), [academy]);
});
