import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const read = (file) => readFile(new URL("../../" + file, import.meta.url), "utf8");
const entry = (await read("public/coaches/practice/entry.js")).replace(/^import\s+\{[\s\S]*?\}\s+from\s+"[^"]+";\s*/gm, "");
function browserFixture(response) {
  const calls = [];
  const assigned = [];
  function element() {
    return {
      children: [], hidden: true, disabled: false, value: "", classList: { toggle() {} },
      addEventListener(name, callback) { this[name] = callback; },
      replaceChildren(...nodes) { this.children = nodes; if (nodes.length && nodes[0].value !== undefined) this.value = nodes[0].value; },
      append(...nodes) { this.children.push(...nodes); },
      checkValidity: () => true,
    };
  }
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  };
  const room = { value: "solvang-mat-1", locationId: "santa-ynez-valley", roomId: "mat-1", label: "Mat 1" };
  const program = { programId: "youth-z2h-wrestling", discipline: "wrestling", label: "Wrestling" };
  const sandbox = {
    Intl, Date, URLSearchParams, encodeURIComponent, Object, Map,
    functions: {}, requireCoach: async () => ({ email: "coach@fixture.invalid" }),
    authorizedPracticeRooms: () => [room], programsForLocation: () => [program],
    Option: function(text, value) { Object.assign(this, { text, value }); },
    document: { getElementById: byId, createElement: element },
    location: { search: "?mode=after-the-fact", assign: (href) => assigned.push(href) },
    httpsCallable: (_, name) => async (payload) => {
      calls.push({ name, payload });
      return { data: payload.lookupOnly ? response : { practiceId: "new-record" } };
    },
  };
  vm.runInNewContext(entry, sandbox);
  return { calls, assigned, byId };
}

test("an existing practice is offered without creating or opening a live session", async () => {
  const fixture = browserFixture({ candidates: [{
    practiceId: "existing-record", usable: true, program: "wrestling", status: "active"
  }] });
  await new Promise(setImmediate);
  fixture.byId("sessionDateKey").value = "2026-12-03";
  fixture.byId("practiceProgram").value = "youth-z2h-wrestling";
  await fixture.byId("createPractice").click();
  assert.equal(fixture.calls.length, 1);
  assert.equal(fixture.calls[0].name, "recordCompletedPractice");
  assert.equal(fixture.calls[0].payload.lookupOnly, true);
  assert.equal(fixture.byId("newPractice").hidden, true);
  assert.equal(fixture.byId("matchingPractices").children[0].href,
    "/coaches/attendance/?session=existing-record&past=1");
  assert.deepEqual(fixture.assigned, []);
});

test("a new practice uses the real date and duration and opens only attendance", async () => {
  const fixture = browserFixture({ candidates: [] });
  await new Promise(setImmediate);
  fixture.byId("sessionDateKey").value = "2026-12-03";
  fixture.byId("practiceProgram").value = "youth-z2h-wrestling";
  fixture.byId("pastDuration").value = "40";
  fixture.byId("pastPracticeKey").value = "daily-grind";
  await fixture.byId("createPractice").click();
  await fixture.byId("createAttendanceRecord").click();
  assert.equal(fixture.calls.length, 2);
  assert.equal(fixture.calls[1].payload.durationMinutes, 40);
  assert.equal(fixture.calls[1].payload.sessionDateKey, "2026-12-03");
  assert.equal(fixture.calls[1].payload.practiceKey, "daily-grind");
  assert.deepEqual(fixture.assigned, ["/coaches/attendance/?session=new-record&past=1"]);
});

test("a missing compatible lookup does not open the creation form", async () => {
  const fixture = browserFixture({ practiceId: "unexpected" });
  await new Promise(setImmediate);
  fixture.byId("practiceProgram").value = "youth-z2h-wrestling";
  await fixture.byId("createPractice").click();
  assert.equal(fixture.byId("newPractice").hidden, true);
  assert.match(fixture.byId("entryStatus").textContent, /matching server release/);
  assert.deepEqual(fixture.assigned, []);
});
