"""Protected Bulletin transitions. Imported only from the approved workflow."""

import gzip, json, os, re, time
from pathlib import Path
from urllib.parse import urlencode
import protected as p
import scope
import owner_release as cloud

need = p.need
RULE_RELEASE = "projects/sandmandashboard/releases/cloud.firestore"
RULE_ROOT = "projects/sandmandashboard/rulesets"
CONFIRM = {
    "release": "STAGED_TESTS_PASSED_WRITERS_FROZEN",
    "activate": "HELD_VERIFIED_OPEN_SCOPED_POSTING",
    "rollback": "RESTORE_HELD_AND_PREVIOUS_HOSTING",
}


def packages(root):
    record = json.loads((p.HERE / "receipt.json").read_text())
    need(
        json.loads((root / "receipt.json").read_text()) == record
        and record["delete"] is None
        and record["retain"] == scope.DELETE,
        "kit",
    )
    pins = {k: v["archiveSha256"] for k, v in record["functions"].items()}
    need(set(pins) == set(p.TARGETS) == {"bulletin", "getMyAthlete"}, "targets")
    pins["held-bulletin"] = record["heldBulletinSha256"]
    data = {k: (root / (k + ".zip")).read_bytes() for k in pins}
    need(all(p.sha(data[k]) == v for k, v in pins.items()), "archive drift")
    return data


def rules_pointer(t):
    return p.api.j(p.api.RULES + RULE_RELEASE, t)["rulesetName"]


def verify_rules(t, name):
    need(
        re.fullmatch(RULE_ROOT + r"/[a-zA-Z0-9_-]+", name) and name != p.RULE,
        "rules scope",
    )
    src = p.api.j(p.api.RULES + name, t)["source"]["files"]
    need(
        len(src) == 1
        and src[0]["name"] == "firestore.rules"
        and p.sha(src[0]["content"].encode()) == scope.NEW,
        "rules drift",
    )


def stage_rules(t, root):
    raw = (root / "firestore.rules").read_bytes()
    need(p.sha(raw) == scope.NEW, "rules candidate")
    name = cloud.api(
        t,
        p.api.RULES + RULE_ROOT,
        "POST",
        {"source": {"files": [{"name": "firestore.rules", "content": raw.decode()}]}},
    )["name"]
    verify_rules(t, name)
    return name


def install_rules(t, name):
    verify_rules(t, name)
    need(rules_pointer(t) == p.RULE, "rules changed")
    cloud.api(
        t,
        p.api.RULES + RULE_RELEASE,
        "PATCH",
        {
            "release": {"name": RULE_RELEASE, "rulesetName": name},
            "updateMask": "rulesetName",
        },
    )
    need(rules_pointer(t) == name, "rules cutover")
    verify_rules(t, name)


def inventory(t):
    rows = p.api.pages(
        p.api.CF + p.api.PARENT + "/functions", t, "functions", {"pageSize": 100}
    )
    return sorted((r["name"], r["updateTime"]) for r in rows)


def unrelated(rows):
    return [(k, v) for k, v in rows if k.split("/")[-1] not in p.TARGETS]


def state(t, name):
    f, run, path, url, src, raw = p.active_archive(t, name)
    need(not any(x.get("tag") for x in run["trafficStatuses"]), "tagged revision")
    stable = cloud.stable(
        (
            f,
            run,
            p.api.j(p.api.CF + path + ":getIamPolicy", t),
            p.api.j(url + ":getIamPolicy", t),
        )
    )
    return dict(
        sha=p.sha(raw),
        revision=f["serviceConfig"]["revision"],
        generation=src["generation"],
        config=p.api.digest(stable),
        timeout=int(f["serviceConfig"].get("timeoutSeconds", 60)),
    )


def patch_source(t, name, raw, before, guard):
    need(name in p.TARGETS, "target")
    src = cloud.upload(t, raw)
    guard()
    need(state(t, name) == before, "predecessor changed")
    path = p.api.PARENT + "/functions/" + name
    print("Source-only update", name, p.sha(raw), flush=True)
    op = cloud.api(
        t,
        p.api.CF + path + "?updateMask=buildConfig.source",
        "PATCH",
        {"name": path, "buildConfig": {"source": {"storageSource": src}}},
    )["name"]
    cloud.wait_operation(t, op, name)
    after = state(t, name)
    need(
        after["sha"] == p.sha(raw)
        and after["config"] == before["config"]
        and after["revision"] != before["revision"],
        "revision, IAM or configuration drift",
    )
    return after


def hosting_view(t, version, expected):
    v = p.read.request(t, p.read.HOST + version)
    need(
        v["name"] == version
        and v["status"] == "FINALIZED"
        and int(v["fileCount"]) == len(expected)
        and p.read.digest(v["config"]) == p.frame.CONFIG
        and p.host.inventory(t, version) == expected,
        "Hosting mismatch",
    )
    return v["config"]


def promote(t, prev, version, expected):
    hosting_view(t, version, expected)
    need(p.host.latest(t) == prev and version != prev[1], "Hosting moved")
    result = p.host.post_host(
        t, p.host.CHANNEL + "/releases?" + urlencode({"versionName": version}), {}
    )
    latest = p.host.live_identity(result)
    need(latest[1] == version and latest == p.host.latest(t), "promotion uncertain")
    return latest


class Window:
    def __init__(self, t, plan, root, mode):
        self.t, self.plan, self.root = t, plan, root
        self.data = packages(root)
        self.base = p.host.inventory(t, p.PRIOR[1])
        need(p.read.digest(self.base) == p.LIVE["hosting"], "rollback changed")
        self.config = hosting_view(t, p.PRIOR[1], self.base)
        self.updated = p.overlay(self.base, plan)
        self.pointer = p.host.latest(t)
        self.rule = rules_pointer(t)
        self.views = {name: state(t, name) for name in p.TARGETS}
        rows = inventory(t)
        self.other = unrelated(rows)
        self.audit = p.audit()
        self.after = mode != "release"
        if not self.after:
            need(
                self.pointer == p.PRIOR
                and self.rule == p.RULE
                and p.api.digest(rows) == p.LIVE["functions"],
                "initial state",
            )
            for name, s in self.views.items():
                pin = p.LIVE["rollback"][name]
                need(
                    (s["sha"], s["revision"], s["generation"])
                    == (pin["archive"], pin["revision"], pin["generation"]),
                    "original source",
                )
        else:
            verify_rules(t, self.rule)
            hosting_view(t, self.pointer[1], self.updated)
            need(
                self.views["getMyAthlete"]["sha"] == p.sha(self.data["getMyAthlete"]),
                "roster",
            )
            need(
                self.views["bulletin"]["sha"]
                == p.sha(
                    self.data["held-bulletin" if mode == "activate" else "bulletin"]
                ),
                "publishing phase",
            )
        self.verify()

    def guard(self):
        p.frame.current_main()
        need(
            p.host.latest(self.t) == self.pointer
            and rules_pointer(self.t) == self.rule,
            "live pointer drift",
        )
        need(unrelated(inventory(self.t)) == self.other, "unrelated Functions drift")
        for name, expected in self.views.items():
            need(state(self.t, name) == expected, "callable drift")

    def verify(self):
        p.public(self.plan, after=self.after)
        p.frame.verify_ceremony()
        p.policy_evidence(self.t)
        hosting_view(self.t, self.pointer[1], self.updated if self.after else self.base)
        if self.rule != p.RULE:
            verify_rules(self.t, self.rule)
        need(p.audit() == self.audit, "audit drift")
        self.guard()

    def seal(self):
        # Durable phase identity. Legitimate activity can occur between approvals.
        return p.api.digest(
            [
                os.environ["GITHUB_SHA"],
                self.pointer,
                self.rule,
                self.other,
                self.views,
                p.read.digest(self.updated),
            ]
        )

    def install(self, variant):
        name = "bulletin" if variant == "held-bulletin" else variant
        old = self.views[name]
        self.views[name] = patch_source(
            self.t, name, self.data[variant], old, self.guard
        )
        if variant == "held-bulletin":
            # No tagged traffic, wait out requests accepted by the previous revision.
            time.sleep(old["timeout"] + 30)
        self.guard()

    def stage(self):
        uploads = {}
        for path, digest in self.updated.items():
            if self.base.get(path) == digest:
                continue
            raw = (self.root / "public" / path[1:]).read_bytes()
            blob = gzip.compress(raw, mtime=0)
            need(p.sha(blob) == digest, "wrong upload")
            uploads[digest] = blob
        self.guard()
        self.version = p.frame.stage(
            self.t, self.pointer, self.config, self.updated, uploads
        )
        need(self.version != self.pointer[1], "inactive candidate")
        candidate = stage_rules(self.t, self.root)
        self.verify()
        install_rules(self.t, candidate)
        self.rule = candidate
        # Existing listeners can take up to ten minutes to observe new Rules.
        time.sleep(630)
        self.guard()
        verify_rules(self.t, self.rule)
        self.install("held-bulletin")
        self.verify()
        self.install("getMyAthlete")
        self.verify()
        hosting_view(self.t, p.PRIOR[1], self.base)
        self.pointer = promote(self.t, self.pointer, self.version, self.updated)
        self.after = True
        self.verify()

    def open(self):
        self.verify()
        self.install("bulletin")
        try:
            self.verify()
        except Exception:
            # Only after the normal patch completed and the new revision
            # was positively identified. Never retry an uncertain operation.
            print(
                "Final verification failed. Re-establishing hold under guard.",
                flush=True,
            )
            self.guard()
            self.install("held-bulletin")
            raise

    def recover(self, already_held=False):
        if not already_held:
            self.install("held-bulletin")
        self.verify()
        self.pointer = promote(self.t, self.pointer, p.PRIOR[1], self.base)
        self.after = False
        self.verify()


def execute(t, plan, e):
    mode = e["MODE"]
    need(mode in CONFIRM and e.get("WINDOW") == CONFIRM[mode], "window confirmation")
    prior = p.approval(e)
    p.read.project_identity(t)
    root = Path(e["RUNNER_TEMP"]) / "kit"
    held_recovery = mode == "rollback" and prior == "Bulletin 1403 release"
    window = Window(t, plan, root, "activate" if held_recovery else mode)
    if mode == "release":
        need(p.inspect(t, plan) == e["BASELINE"], "preflight drift")
    if mode != "release":
        need(window.seal() == e["BASELINE"], "approved phase drift")
    if mode == "release":
        window.stage()
    elif mode == "activate":
        window.open()
    else:
        window.recover(held_recovery)
    print("verified phase", mode, window.seal(), flush=True)
