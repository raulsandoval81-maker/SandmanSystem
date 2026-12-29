"""Protected, staging-only practice/visitor/Daily Grind acceptance. No installer.
All writes use one run-unique synthetic athlete or its exact canonical practice.
Only signed-in Firebase fixture calls may exercise the application; only the
existing staging publisher can seed and conditionally clean exact test records.
"""
import hashlib
import importlib
import json
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, HTTPRedirectHandler
from zoneinfo import ZoneInfo

PROJECT = "sandman-combat-staging"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = REPO + "/.github/workflows/staging-xp-http-bootstrap.yml@refs/heads/main"
ACTION = "cross-city-practice-stage-accept"
APPROVAL = "CROSS_CITY_PRACTICE_SYNTHETIC_ONLY"
HOST, HOME, DISCIPLINE = "santa-ynez-valley", "lompoc", "wrestling"
PROGRAM = "youth-z2h-wrestling"
COACH = "staging-coach-wrestling"
OUTSIDER = "staging-outsider-coach"
DB = f"projects/{PROJECT}/databases/(default)"
DOCS = f"https://firestore.googleapis.com/v1/{DB}/documents"
CALL = f"https://us-central1-{PROJECT}.cloudfunctions.net/"
ORIGIN = f"https://{PROJECT}.web.app"
FUNCTIONS = ("createOrRecoverCanonicalPractice", "searchPracticeAttendanceAthletes",
             "updatePracticeCheckIn", "upsertAthleteCrossTrainingAssignment",
             "getPracticeAttendanceReview", "finalizePracticeAttendance",
             "incrementXp", "completePracticeDailyGrind", "closePracticeSession")

def need(ok, msg):
    if not ok:
        raise RuntimeError(msg)

def guard(env):
    expected = {"GITHUB_REPOSITORY": REPO, "GITHUB_ACTOR": "raulsandoval81-maker",
                "GITHUB_REF": "refs/heads/main", "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_RUN_ATTEMPT": "1", "GITHUB_WORKFLOW_REF": WORKFLOW,
                "CONFIRM_PROJECT": PROJECT, "CONFIRM_APP": APPROVAL, "ACCEPT_PHASE": ACTION}
    need(all(env.get(k) == v for k, v in expected.items()), "Wrong protected staging context")
    run = env.get("GITHUB_RUN_ID", "")
    need(re.fullmatch(r"[1-9][0-9]{5,18}", run), "Invalid fixture run ID")
    return run

def key(*parts):
    return hashlib.sha256("|".join(parts).encode()).hexdigest()[:32]

def val(x):
    if x is None: return {"nullValue": None}
    if isinstance(x, bool): return {"booleanValue": x}
    if isinstance(x, int): return {"integerValue": str(x)}
    if isinstance(x, str): return {"stringValue": x}
    if isinstance(x, list): return {"arrayValue": {"values": [val(v) for v in x]}}
    if isinstance(x, dict): return {"mapValue": {"fields": {k: val(v) for k, v in x.items()}}}
    raise RuntimeError("Unexpected fixture value")

def unval(x):
    for k in ("stringValue", "booleanValue", "timestampValue", "nullValue", "referenceValue"):
        if k in x: return x[k]
    if "integerValue" in x: return int(x["integerValue"])
    if "doubleValue" in x: return x["doubleValue"]
    if "arrayValue" in x: return [unval(v) for v in x["arrayValue"].get("values", [])]
    if "mapValue" in x: return {k: unval(v) for k, v in x["mapValue"].get("fields", {}).items()}
    raise RuntimeError("Unexpected Firestore value")

def fields(row):
    return {k: unval(v) for k, v in row.get("fields", {}).items()}

def locations(row):
    result = set()
    for key_name in ("locationIds", "locations", "locationId"):
        raw = row.get(key_name, [])
        for v in (raw if isinstance(raw, list) else [raw]):
            if isinstance(v, str) and v.strip(): result.add(v.strip().lower())
    return result

class Fixture:
    def __init__(self, run, now, coach_scope):
        need(re.fullmatch(r"[1-9][0-9]{5,18}", run), "Invalid fixture run")
        need(HOST in coach_scope, "Synthetic Coach is not assigned to host")
        self.run = run
        self.uid = "F8_9" + run
        self.now = now
        date = now.astimezone(ZoneInfo("America/Los_Angeles")).date()
        # Regular Sunday attendance remains blocked; use a synthetic Saturday
        # practice date on Sunday, not a clinic or a fabricated real record.
        if date.weekday() == 6: date -= timedelta(days=1)
        self.date = date.isoformat()
        self.months = sorted({now.astimezone(timezone.utc).strftime("%Y-%m"),
                              (now + timedelta(days=1)).astimezone(timezone.utc).strftime("%Y-%m")})
        self.practice_key = "staging-cross-city-practice-" + run
        self.identity = "|".join(("canonical-practice-v1", "coach-directed", self.date, HOST,
                                  DISCIPLINE, PROGRAM, self.practice_key))
        self.practice_id = "practice_" + hashlib.sha256(self.identity.encode()).hexdigest()[:32]
        self.assignment_id = f"{self.uid}_{HOST}_{self.practice_id}"
        self.receipt_id = key("xp-award-v1", self.uid, "attendance:" + self.practice_id)
        self.day_id = key(self.uid, self.date, DISCIPLINE)
        self.name = "Synthetic Cross-City Practice " + run
        self.coach_mode = "both-academies" if HOME in coach_scope else "explicit-fixture-coach"
        self.athlete = {"synthetic": True, "acceptanceRun": run, "uid": self.uid,
                        "fullName": self.name, "publicName": self.name, "locationId": HOME,
                        "rosterStatus": "current", "journey": "Z2H", "trackBase": "F8",
                        "primaryDiscipline": DISCIPLINE, "discipline": DISCIPLINE,
                        "disciplineIds": [DISCIPLINE], "xp": 0, "xpCap": 800, "stripeCount": 0,
                        "progressionTier": "T0", "tier": "T0", "rankName": "Rookie",
                        "testing": {"state": "ACTIVE"}, "tierStatus": "active"}
        # No existing staff scope changes. If the established fixture Coach is
        # only host-assigned, explicitly assign this one synthetic athlete.
        # The local two-city test independently covers actual multi-city scope.
        if self.coach_mode == "explicit-fixture-coach":
            self.athlete["coachUid"] = COACH

    def exact_paths(self):
        p, u = self.practice_id, self.uid
        return [f"athletes/{u}", f"athletes/{u}/historyRevisions/{DISCIPLINE}",
                f"practiceSessions/{p}", f"practiceSessions/{p}/athletes/{u}",
                f"attendance_sessions/{p}", f"athleteCrossTrainingAssignments/{self.assignment_id}",
                f"xpAwardReceipts/{self.receipt_id}", f"f8PracticeDayState/{self.day_id}",
                *[f"xp_monthly/{u}_{m}" for m in self.months]]

    def queries(self):
        return [("", col, "uid") for col in ("xpLogs", "xp_logs", "xp_monthly", "xpAwardReceipts", "f8PracticeDayState")] + [
            ("leaderboards/foundry8/lifetime/summary", "entries", "uid"),
            *[(f"leaderboards/foundry8/months/{m}", "entries", "uid") for m in self.months],
            ("", "parentAthleteLinks", "athleteUid"),
            ("", "athleteAssessmentPins", "athleteUid"),
        ]

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs): return None

class Firestore:
    def __init__(self, token, fixture):
        self.token, self.fixture = token, fixture
    def http(self, url, body=None):
        # All Firestore access is pinned to the synthetic-only staging project.
        need(url == DOCS + ":commit" or url == DOCS + ":runQuery" or url.startswith(DOCS + "/"),
             "Non-staging Firestore endpoint denied")
        request = Request(url, data=None if body is None else json.dumps(body).encode(),
                          method="GET" if body is None else "POST",
                          headers={"Authorization": "Bearer " + self.token, "Content-Type": "application/json"})
        try:
            with build_opener(NoRedirect()).open(request, timeout=45) as response:
                return response.status, json.load(response)
        except HTTPError as e:
            return e.code, {}
    def read(self, path):
        need(path in self.fixture.exact_paths() or re.fullmatch(r"staff/(staging-coach-wrestling|staging-outsider-coach)", path),
             "Unexpected direct document read")
        status, row = self.http(DOCS + "/" + path)
        if status == 404: return None
        need(status == 200 and row.get("name") == DB + "/documents/" + path and row.get("updateTime"), "Exact staging read failed")
        return row
    def query(self, parent, collection, field):
        need((parent, collection, field) in self.fixture.queries(), "Unapproved query")
        body = {"structuredQuery": {"from": [{"collectionId": collection}],
                "where": {"fieldFilter": {"field": {"fieldPath": field}, "op": "EQUAL",
                                          "value": val(self.fixture.uid)}}, "limit": 21}}
        url = DOCS + ("/" + parent if parent else "") + ":runQuery"
        status, result = self.http(url, body)
        need(status == 200 and isinstance(result, list), "Fixture-only query failed")
        prefix = DB + "/documents/" + (parent + "/" if parent else "") + collection + "/"
        rows = {}
        for item in result:
            row = item.get("document")
            if not row: continue
            name = row.get("name", "")
            need(name.startswith(prefix) and "/" not in name[len(prefix):] and row.get("updateTime")
                 and fields(row).get(field) == self.fixture.uid, "Unexpected query document")
            rows[name.removeprefix(DB + "/documents/")] = row
        need(len(rows) < 21, "Fixture query exceeded cleanup limit")
        return rows
    def collect(self):
        result = {}
        for path in self.fixture.exact_paths():
            row = self.read(path)
            if row is not None: result[path] = row
        for query in self.fixture.queries():
            result.update(self.query(*query))
        return result
    def create(self):
        path = "athletes/" + self.fixture.uid
        doc = {"name": DB + "/documents/" + path, "fields": {k: val(v) for k, v in self.fixture.athlete.items()}}
        status, _ = self.http(DOCS + ":commit", {"writes": [{"update": doc, "currentDocument": {"exists": False}}]})
        need(status == 200, "Temporary athlete create failed")
    def delete(self, rows):
        need(len(rows) <= 20, "Cleanup count out of bounds")
        if not rows: return
        writes = [{"delete": DB + "/documents/" + p, "currentDocument": {"updateTime": r["updateTime"]}} for p, r in rows.items()]
        status, _ = self.http(DOCS + ":commit", {"writes": writes})
        need(status == 200, "Atomic exact cleanup failed")

def verify_cleanup_rows(f, rows):
    """Only this run's synthetic athlete, its practice, and attributable award rows."""
    u, p = f.uid, f.practice_id
    logs = {path.split("/")[-1] for path in rows if re.fullmatch(r"xpLogs/[^/]+", path)}
    for path, row in rows.items():
        d = fields(row)
        if path == f"athletes/{u}":
            ok = d.get("synthetic") is True and d.get("acceptanceRun") == f.run and d.get("uid") == u and d.get("locationId") == HOME and d.get("fullName") == f.name
        elif path == f"athletes/{u}/historyRevisions/{DISCIPLINE}":
            ok = d.get("lastPracticeId") == p
        elif path == f"practiceSessions/{p}":
            ok = d.get("practiceId") == p and d.get("intendedSessionIdentity") == f.identity and d.get("practiceKey") == f.practice_key and d.get("coachUid") == COACH and d.get("locationId") == HOST and d.get("discipline") == DISCIPLINE and not d.get("liveSessionId")
        elif path == f"practiceSessions/{p}/athletes/{u}":
            ok = d.get("practiceId") == p and d.get("athleteId") == u
        elif path == f"attendance_sessions/{p}":
            ok = d.get("practiceId") == p and d.get("locationId") == HOST and d.get("coachUid") == COACH and d.get("discipline") == DISCIPLINE
            for name in ("checkedInIds", "presentIds", "dailyGrindCompletedIds", "dailyGrindRemainingIds", "removedFromReviewIds"):
                ok = ok and set(d.get(name, [])) <= {u}
            for name in ("checkedIn", "present", "pendingGuests"):
                ok = ok and all(isinstance(x, dict) and x.get("id", x.get("uid")) == u for x in d.get(name, []))
        elif path == f"athleteCrossTrainingAssignments/{f.assignment_id}":
            ok = d.get("athleteId") == u and d.get("homeLocationId") == HOME and d.get("hostLocationId") == HOST and d.get("rosterId") == p and d.get("approvedBy") == COACH and d.get("disciplineIds") == [DISCIPLINE]
        elif path == f"xpAwardReceipts/{f.receipt_id}":
            ok = d.get("uid") == u and d.get("awardIdentity") == "attendance:" + p and d.get("kind") == "ATTENDANCE" and d.get("logId") in logs
        elif path == f"f8PracticeDayState/{f.day_id}":
            ok = d.get("uid") == u and d.get("dayKey") == f.date and d.get("discipline") == DISCIPLINE
        elif path in {f"xp_monthly/{u}_{m}" for m in f.months}:
            ok = d.get("uid") == u and d.get("month") in f.months
        elif re.fullmatch(r"xpLogs/[^/]+|xp_logs/[^/]+", path):
            ok = d.get("uid") == u and d.get("coachUid") == COACH and d.get("kind") == "ATTENDANCE" and d.get("meta", {}).get("attendanceSessionId") == p
        elif any(path.startswith(parent + "/entries/") for parent, col, _ in f.queries() if col == "entries"):
            ok = d.get("uid") == u and d.get("kind") == "ATTENDANCE" and d.get("sourceLogId") in logs
        else:
            ok = False
        need(ok, "Unexpected document ownership; cleanup stopped")

def cleanup(fs):
    rows = fs.collect()
    verify_cleanup_rows(fs.fixture, rows)
    fs.delete(rows)
    need(not fs.collect(), "Cleanup readback not empty")
    return len(rows)

def endpoint(transport, name, token, body, expected=None):
    need(name in FUNCTIONS, "Callable outside test allowlist")
    try:
        status, result = transport.call(CALL + name, {"data": body}, token, {"Origin": ORIGIN})
    except (OSError, URLError, TimeoutError):
        # Never retry an uncertain write. Active callable timeouts were bounded
        # before fixture creation; wait for an ambiguous request to settle.
        time.sleep(125)
        raise RuntimeError(f"Uncertain staging callable outcome: {name}; stopped without retry") from None
    if expected:
        need((status, result.get("error", {}).get("status")) == expected, f"Expected denial not proven for {name}: HTTP {status}")
        return {}
    value = result.get("result", {})
    need(status == 200 and isinstance(value, dict) and value.get("ok") is True, f"Staging callable failed: {name}, HTTP {status}")
    return value

def run_test(transport, fs, coach, outsider):
    f = fs.fixture
    p, u = f.practice_id, f.uid
    q = {"practiceId": p}
    test = lambda name, body: endpoint(transport, name, coach, body)
    result = test("createOrRecoverCanonicalPractice", {
        "entryMode": "coach-directed", "sessionDateKey": f.date, "locationId": HOST,
        "discipline": DISCIPLINE, "program": PROGRAM, "practiceKey": f.practice_key})
    need(result.get("practiceId") == p and result.get("idempotent") is False, "Canonical new practice mismatch")
    initial = test("searchPracticeAttendanceAthletes", q)
    need(not any(a.get("id") == u for a in initial.get("athletes", [])), "Unapproved visitor listed")
    lookup = test("searchPracticeAttendanceAthletes", {**q, "guestLookupId": u}).get("guestCandidate", {})
    need(lookup.get("id") == u and lookup.get("homeLocationId") == HOME and lookup.get("discipline") == DISCIPLINE, "Exact visitor discovery failed")
    endpoint(transport, "searchPracticeAttendanceAthletes", outsider, {**q, "guestLookupId": u}, (403, "PERMISSION_DENIED"))
    test("updatePracticeCheckIn", {**q, "action": "request_guest", "athleteId": u})
    endpoint(transport, "updatePracticeCheckIn", coach, {**q, "action": "approve_guest", "athleteId": u}, (403, "PERMISSION_DENIED"))
    now = datetime.now(timezone.utc)
    a = test("upsertAthleteCrossTrainingAssignment", {"athleteId": u, "hostLocationId": HOST,
        "disciplineIds": [DISCIPLINE], "rosterId": p, "status": "active",
        "activeFrom": (now - timedelta(seconds=5)).isoformat(), "activeTo": (now + timedelta(hours=12)).isoformat()})
    need(a.get("assignmentId") == f.assignment_id, "Unexpected visitor assignment identity")
    checked = test("updatePracticeCheckIn", {**q, "action": "approve_guest", "athleteId": u})
    need(checked.get("attendance", {}).get("checkedInIds") == [u], "Guest did not join regular check-in")
    review = test("getPracticeAttendanceReview", q)
    need(any(a.get("id") == u and a.get("homeLocationId") == HOME for a in review.get("roster", [])), "Visitor absent from verified review")
    test("finalizePracticeAttendance", {**q, "presentIds": [u], "notes": "Synthetic staging verification"})
    review = test("getPracticeAttendanceReview", q)
    need(review.get("attendance", {}).get("presentIds") == [u] and review["attendance"].get("finalized") is True, "Finalized visitor evidence missing")
    award = {"uid": u, "kind": "ATTENDANCE", "amount": 10,
             "meta": {"source": "daily-grind", "attendanceSessionId": p, "sessionId": p}}
    endpoint(transport, "incrementXp", outsider, award, (403, "PERMISSION_DENIED"))
    first = test("incrementXp", award)
    need(first.get("delta") == 10 and first.get("idempotent") is False, "Expected 10 XP not issued")
    retry = test("incrementXp", award)
    need(retry.get("delta") == 0 and retry.get("idempotent") is True and retry.get("logId") == first.get("logId"), "Duplicate award protection failed")
    completed = test("completePracticeDailyGrind", {**q, "athleteIds": [u]})
    need(completed.get("readyForDailyGrind") is False, "Daily Grind completion failed")
    closed = test("closePracticeSession", {**q, "attendanceSessionId": p})
    need(closed.get("status") == "closed", "Practice did not close")
    athlete = fields(fs.read(f"athletes/{u}"))
    need(athlete.get("synthetic") is True and athlete.get("locationId") == HOME and athlete.get("xp") == 10, "Athlete XP or home mismatch")
    rows = fs.collect()
    verify_cleanup_rows(f, rows)
    need(f"xpAwardReceipts/{f.receipt_id}" in rows and len([x for x in rows if x.startswith("xpLogs/")]) == 1, "Expected unique award evidence missing")

def main(output):
    run = guard(os.environ)
    # Shared, already reviewed staging-only auth transport checks marker and
    # synthetic Firebase claims. No token, response private data, or password printed.
    root = Path(__file__).resolve().parent
    sys.path.insert(0, str(root.parent / "honor-1129"))
    install = importlib.import_module("release-staging-install")
    pre, ready, api = install.pre, install.ready, install.api
    principal = ready.account_guard(f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com")
    revision_receipt = {}
    for name in FUNCTIONS:
        resource = f"projects/{PROJECT}/locations/us-central1/functions/{name}"
        row = api.request(principal, "https://cloudfunctions.googleapis.com/v2/" + resource)
        config = row.get("serviceConfig", {})
        need(row.get("name") == resource and row.get("state") == "ACTIVE" and 0 < int(config.get("timeoutSeconds", 0)) <= 120 and config.get("revision"),
             f"Staging callable not qualified: {name}")
        revision_receipt[name] = config["revision"]
    publisher = os.environ["CROSS_CITY_STAGE_PUBLISHER_TOKEN"]
    ready.require_permissions(publisher, ready.PROJECT_IAM, {"datastore.entities.get", "datastore.entities.list", "datastore.entities.create", "datastore.entities.delete"})
    cfg = json.loads(os.environ["P0_STAGING_FIXTURES"])["roles"]["coach"]
    need(cfg.get("uid") == COACH, "Unexpected synthetic Coach")
    _, (coach, _, outsider) = pre.transport.sessions(publisher)
    now = datetime.now(timezone.utc)
    preliminary = Fixture(run, now, {HOST})
    fs = Firestore(publisher, preliminary)
    staff = fields(fs.read("staff/" + COACH))
    foreign = fields(fs.read("staff/" + OUTSIDER))
    need(staff.get("synthetic") is True and staff.get("role") == "coach" and staff.get("status") == "active" and HOST in locations(staff), "Synthetic host Coach not qualified")
    need(foreign.get("synthetic") is True and foreign.get("role") == "coach" and foreign.get("status") == "active" and not locations(foreign) & {HOME, HOST}, "Synthetic outsider not qualified")
    f = Fixture(run, now, locations(staff))
    fs = Firestore(publisher, f)
    need(not fs.collect(), "Existing fixture data or relation; no writes")
    passed = False
    cleaned = False
    count = 0
    try:
        fs.create()
        row = fields(fs.read("athletes/" + f.uid))
        need(row == f.athlete, "Synthetic athlete readback differs")
        run_test(pre.transport, fs, coach, outsider)
        passed = True
    finally:
        try:
            count = cleanup(fs)
            cleaned = True
        finally:
            result = {"status": "PASS_CROSS_CITY_STAGING_ACCEPTANCE" if passed and cleaned else "STOP_NO_RETRY",
                      "project": PROJECT, "run": run, "fixture": f.uid, "practiceId": f.practice_id,
                      "coachAuthMode": f.coach_mode, "functionRevisions": revision_receipt, "verifiedVisitor": passed, "awardedXp": 10 if passed else None,
                      "duplicateZero": passed, "homePreserved": passed, "finalClose": passed,
                      "cleanupVerified": cleaned, "deletedDocuments": count, "productionTouched": False}
            Path(output).write_text(json.dumps(result, sort_keys=True) + "\n")
    need(passed and cleaned, "Staging acceptance incomplete")
    print("PASS staging visitor admission, finalized attendance, 10 synthetic XP exactly once, closeout, and exact cleanup.")

if __name__ == "__main__":
    main(sys.argv[1])
