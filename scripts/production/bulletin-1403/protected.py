"""Protected release preparation. Never deploy an unverified combination."""

import io, json, os, re, subprocess, sys, zipfile, gzip
from pathlib import Path
from datetime import datetime, timezone
from urllib.request import Request, build_opener
from scope import EXTRA, LIVE, PRESERVED, HERE, ROOT, APP, DELETE, sha, need, git, rules, public
from kit import checked, TARGETS

sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "communications-1374"))
import portal_frame_1400_release as frame
import preflight as api
from adult_quest_1325_production_preflight import read_archive

host, read = frame.host, frame.read
PROJECT = "sandmandashboard"
PRIOR = ("1798246813490000", "sites/sandman-main/versions/5d38e0450a8c83fd")
RULE = "projects/sandmandashboard/rulesets/26633522-96da-4e8e-b7b8-7bf425d6c5d2"
FLOW = ".github/workflows/bulletin-1403-release.yml"
PERMISSIONS = """firebasehosting.sites.get firebasehosting.sites.update
cloudfunctions.functions.get cloudfunctions.functions.list cloudfunctions.functions.update
cloudfunctions.functions.sourceCodeGet cloudfunctions.functions.sourceCodeSet
cloudfunctions.operations.get run.services.get run.services.getIamPolicy
cloudfunctions.functions.getIamPolicy firebaserules.rulesets.get firebaserules.rulesets.create
firebaserules.releases.get firebaserules.releases.update datastore.databases.get datastore.entities.get datastore.entities.list""".split()


DATABASE = "projects/" + PROJECT + "/databases/(default)"
# Cloud Asset Inventory identifies Firestore databases by project number.
# IAM condition context still uses the project ID matching the exact owner binding.
DATABASE_ASSET = "projects/889326401061/databases/(default)"
DATABASE_READS = frozenset(("datastore.databases.get", "datastore.entities.get", "datastore.entities.list"))


RULES_WRITES = frozenset(("firebaserules.rulesets.create", "firebaserules.releases.update"))
IAM_PROJECT_RESOURCE = "//cloudresourcemanager.googleapis.com/projects/" + PROJECT


def conditional_iam(token, permission, database):
    """Use Google's verified project-binding query and exact request context."""
    need(permission in (DATABASE_READS if database else RULES_WRITES),
         "invalid permission scope")
    need(read.PROJECT == PROJECT and read.NUMBER == "889326401061",
         "wrong project identity")
    now = datetime.now(timezone.utc)
    context = {"request": {"receiveTime": now.isoformat()}}
    # The IAM binding is on the project; the condition is evaluated with the
    # exact database name, as in the owner-verified gcloud request.
    if database:
        context["resource"] = {"name": DATABASE}
    query = {"principal": host.PRODUCTION_PRINCIPAL,
             "fullResourceName": IAM_PROJECT_RESOURCE,
             "permission": permission, "conditionContext": context}
    request = Request("https://policytroubleshooter.googleapis.com/v3/iam:troubleshoot",
                      data=json.dumps({"accessTuple": query}).encode(),
                      headers={"Authorization": "Bearer " + token,
                               "Content-Type": "application/json",
                               "x-goog-user-project": PROJECT})
    with build_opener(read.NoRedirect()).open(request, timeout=25) as response:
        verdict = json.load(response)
    echoed = verdict.get("accessTuple", {})
    actual = echoed.get("conditionContext", {})
    try:
        received = datetime.fromisoformat(actual["request"]["receiveTime"].replace("Z", "+00:00"))
    except (KeyError, TypeError, ValueError, AttributeError):
        return False
    return (verdict.get("overallAccessState") == "CAN_ACCESS"
            and all(echoed.get(k) == query[k] for k in ("principal", "fullResourceName", "permission"))
            and received == now
            and (not database or actual.get("resource", {}).get("name") == DATABASE))


def database_iam(token, permission):
    return conditional_iam(token, permission, True)


def rules_iam(token, permission):
    return conditional_iam(token, permission, False)


def verify_permissions(token, granted):
    # No missing permission is waived. Only the five reviewed conditional
    # bindings may use a fresh, explicit Google verdict for the pinned scope.
    missing = sorted(set(PERMISSIONS) - set(granted))
    print("project probe negatives", missing)
    for permission in missing:
        if permission in DATABASE_READS:
            confirmed = database_iam(token, permission)
        elif permission in RULES_WRITES:
            confirmed = rules_iam(token, permission)
        else:
            confirmed = False
        need(confirmed, "protected identity insufficient: " + permission)


PREVIOUS = {"release":"preflight", "activate":"release", "rollback":"activate"}


def guard(e):
    owner = "raulsandoval81-maker"
    fixed = {
        "GITHUB_REPOSITORY": frame.REPO,
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": frame.REPO + "/" + FLOW + "@refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_ACTOR": owner,
        "GITHUB_TRIGGERING_ACTOR": owner,
        "CONFIRM_PROJECT": PROJECT,
    }
    need(all(e.get(k) == v for k, v in fixed.items()), "wrong invocation")
    need(
        e.get("CONFIRM_HEAD") == e["GITHUB_SHA"]
        and re.fullmatch("[a-f0-9]{40}", e["GITHUB_SHA"]),
        "wrong head",
    )
    mode = e["MODE"]
    need(
        mode in ("preflight", "diagnostic", *PREVIOUS)
        and e["APPROVAL"] == "BULLETIN_1403_" + mode.upper(),
        "confirmation",
    )
    need(
        re.fullmatch("[a-f0-9]{64}" if mode in PREVIOUS else "", e["BASELINE"]),
        "digest required",
    )
    need(
        re.fullmatch("[0-9]+" if mode in PREVIOUS else "", e["PREFLIGHT_RUN"]),
        "preflight required",
    )


def approval(e):
    guard(e)
    need(git("rev-parse", "HEAD").decode().strip() == e["CONFIRM_HEAD"], "checkout")
    frame.current_main()
    run = frame.github("actions/runs/51873980272")
    need(
        run["conclusion"] == "success"
        and run["event"] == "workflow_dispatch"
        and run["head_branch"] == "main"
        and run["path"] == frame.WORKFLOW,
        "prior release",
    )
    for rid in [e["GITHUB_RUN_ID"]] + (
        [e["PREFLIGHT_RUN"]] if e["MODE"] in PREVIOUS else []
    ):
        r = frame.github("actions/runs/" + rid)
        need(
            r["head_sha"] == e["GITHUB_SHA"]
            and r["path"] == FLOW
            and r["event"] == "workflow_dispatch"
            and r["run_attempt"] == 1
            and r["actor"]["login"] == e["GITHUB_ACTOR"],
            "run mismatch",
        )
        reviews = frame.github("actions/runs/" + rid + "/approvals")
        need(
            any(
                x["state"].lower() == "approved"
                and x["user"]["login"] == "getathleteready"
                and any(v["name"] == "production" for v in x["environments"])
                for x in reviews
            ),
            "independent reviewer required",
        )
        if rid != e["GITHUB_RUN_ID"]:
            need(
                r["conclusion"] == "success"
                and (r["display_title"] == "Bulletin 1403 " + PREVIOUS[e["MODE"]]
                     or (e["MODE"] == "rollback" and r["display_title"] == "Bulletin 1403 release")),
                "invalid prior run",
            )
            return r["display_title"]


def overlay(base, plan):
    updated = dict(base)
    for path, (prior, target) in plan["changes"].items():
        if not path.startswith("public/"):
            continue
        key = path[6:]
        need((key in base) == bool(prior), "Hosting existence drift")
        if key == DELETE:
            need(target is None, "deletion")
            continue  # cached archive.html still needs this module
        else:
            raw = git("show", APP + ":" + path)
            need(
                sha(raw) == target and b"bulletin/archive.js" not in raw,
                "invalid asset",
            )
            updated[key] = sha(gzip.compress(raw, mtime=0))
    frame.preserve(base, updated)
    # Hosting inventory hashes compressed bytes. Compare them without recompression.
    need(all(base.get(k) and updated.get(k) == base[k] for k in (*PRESERVED, *EXTRA, DELETE)),
         "preserved Hosting dependency")
    need(
        not set(base) - set(updated)
        and sum(base.get(k) != v for k, v in updated.items()) == 19,
        "overlay",
    )
    return updated


# Read-only witnesses for Youth admission and XP. Never add them to TARGETS.
POLICY_ENTRY = {
    "spartanSessionCall": "modules/athlete/spartanSessionCall",
    "incrementXp": "modules/incrementXp",
    "xpHttp": "modules/xpHttp",
    "createManagementXpAdjustment": "management/managementXpTools",
    "resolveManagementInactivityState": "management/managementXpTools",
    "finalizeExperienceValidation": "management/managementXpTools",
}
POLICY_HASHES = {
    "policy/f8StrengthHonorAccessPolicy": "2a4322bf774171b58e6c9240ff11d8018efaf489f1eff552dee47140519d5ef4",
    "services/authoritativeXpService": "99f87c8c927e6d0d7a3bdf67bd35876c2b58b637dd9c07cb3325e98b13ae7eda",
    "services/honorSubmission": "9f89219fa30bc1ccea431228a967af1f3cfc90aa8155663cf060f7e6ce7fc553",
    "services/spartanSessions": "c55894854d9dc7a74647c0cb14c9c7fe1ff40d3152a099d98201ffae22c89ba4",
    "modules/athlete/spartanSessionCall": "25201a8422590a850c6f81ac35264eaa3a7c7f56b1ed3775c4c4c25020779121",
    "modules/incrementXp": "64ef3552be03a4c5fff57979aa59e3230152019662665fc36339a4e90d2c94b3",
    "modules/xpHttp": "1a66c6bfbcfc5ea20a8082547cdea7b87d86718818af6ec5e772839ce21d4ae1",
    "management/managementXpTools": "c78d9f71b40b107946a46f6c29c497d86ce9a57e1147730cf856f7f2c015feaa",
}


def verify_policy(name, raw):
    # Never execute downloaded code. Reject unknown layouts and ambiguous entries.
    entry = POLICY_ENTRY[name]
    modules = {entry, "policy/f8StrengthHonorAccessPolicy", "services/authoritativeXpService"}
    if name == "spartanSessionCall":
        modules.update(("services/honorSubmission", "services/spartanSessions"))
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names = z.namelist()
        need(len(names) == len(set(names)), "duplicate source entry")
        need(json.loads(z.read("package.json"))["main"] == "lib/index.js", "policy main")
        index = z.read("lib/index.js").decode().splitlines()
        alias = entry.split("/")[-1] + "_1"
        binding = f'var {alias} = require("./{entry}");'
        export = ('Object.defineProperty(exports, "' + name +
                  '", { enumerable: true, get: function () { return ' +
                  alias + '.' + name + '; } });')
        need(index.count(binding) == index.count(export) == 1, "policy export " + name)
        for module in sorted(modules):
            path = "lib/" + module
            need(path not in names and path + ".js" in names and
                 sha(z.read(path + ".js")) == POLICY_HASHES[module],
                 "policy mismatch " + name + " " + module)


def active_archive(t, name):
    need(name in TARGETS or name in POLICY_ENTRY, "unexpected function")
    path = api.PARENT + "/functions/" + name
    f = api.j(api.CF + path, t)
    b, s = f["buildConfig"], f["serviceConfig"]
    need(
        f["name"] in (path, path.replace(PROJECT, api.NUMBER))
        and f["state"] == "ACTIVE"
        and f["environment"] == "GEN_2"
        and b["runtime"] == "nodejs22"
        and b["entryPoint"] == name
        and "eventTrigger" not in f,
        "callable drift",
    )
    srv = api.PARENT + "/services/" + name.lower()
    need(s["service"] in (srv, srv.replace(PROJECT, api.NUMBER)), "service drift")
    service = api.RUN + s["service"]
    run = api.j(service, t)
    need(
        not run.get("reconciling")
        and run["latestReadyRevision"].split("/")[-1] == s["revision"]
        and any(
            v.get("percent") == 100 and v["revision"].split("/")[-1] == s["revision"]
            for v in run["trafficStatuses"]
        ),
        "traffic split",
    )
    src = b["sourceProvenance"]["resolvedStorageSource"]
    need(
        src["bucket"] == "gcf-v2-sources-889326401061-us-central1"
        and src["object"] == name + "/function-source.zip"
        and re.fullmatch(r"\d+", src["generation"]),
        "source locator",
    )
    raw = read_archive(t, path, src["bucket"], src["object"], src["generation"])
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        need("package.json" in z.namelist() and z.testzip() is None, "rollback archive")
    return f, run, path, service, src, raw


def verify_witness(name, revision, generation, raw):
    pin = LIVE["witnesses"][name]
    need(revision == pin["revision"] and generation == pin["generation"]
         and sha(raw) == pin["archive"], "Youth revision drift " + name)
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        for module, expected in pin["modules"].items():
            key = "lib/" + module + ".js"
            need(z.namelist().count(key) == 1 and sha(z.read(key)) == expected,
                 "Youth dependency drift " + name)


def policy_evidence(t):
    need(set(POLICY_ENTRY) == set(LIVE["witnesses"]) and
         not POLICY_ENTRY.keys() & TARGETS.keys(), "witness scope")
    evidence = {}
    for name in POLICY_ENTRY:
        f, _, _, _, src, raw = active_archive(t, name)
        verify_witness(name, f["serviceConfig"]["revision"], src["generation"], raw)
        evidence[name] = [f["serviceConfig"]["revision"], src["generation"], sha(raw)]
    return evidence


def snapshot(t, name):
    need(name in TARGETS, "callable")
    f, run, path, service, src, raw = active_archive(t, name)
    b, s = f["buildConfig"], f["serviceConfig"]
    for acct in {s["serviceAccountEmail"], b["serviceAccount"].split("/")[-1]}:
        need(
            re.fullmatch(r"[\w.-]+@[\w.-]+\.gserviceaccount\.com", acct),
            "service account",
        )
        got = read.request(
            t,
            read.IAM
            + "projects/"
            + PROJECT
            + "/serviceAccounts/"
            + acct
            + ":testIamPermissions",
            ["iam.serviceAccounts.actAs"],
        )
        need(
            "iam.serviceAccounts.actAs" in got.get("permissions", []),
            "existing account permission",
        )
    return {
        "revision": s["revision"],
        "generation": src["generation"],
        "archive": sha(raw),
        "metadata": api.digest(
            [
                f,
                run,
                api.j(service + ":getIamPolicy", t),
                api.j(api.CF + path + ":getIamPolicy", t),
            ]
        ),
    }


def audit_report():
    result = subprocess.run(
        ["node", str(HERE / "audit.cjs")],
        env={**os.environ, "BULLETIN_AUDIT": "protected-1403"},
        capture_output=True,
        timeout=120,
    )
    need(result.returncode == 0, "aggregate audit unavailable")
    return json.loads(result.stdout)


def audit():
    report = audit_report()
    need(report.get("readScope") == DATABASE, "wrong audit database")
    print("aggregate coverage", json.dumps(report["counts"], sort_keys=True))
    need(not report["stop"], "ambiguous scope or possible reader loss")
    return report["version"]


def inspect(t, plan):
    read.project_identity(t)
    need(host.latest(t) == PRIOR, "Hosting moved")
    version = read.request(t, read.HOST + PRIOR[1])
    files = host.inventory(t, PRIOR[1])
    need(
        version["name"] == PRIOR[1]
        and version["status"] == "FINALIZED"
        and int(version["fileCount"]) == len(files)
        and read.digest(version["config"]) == frame.CONFIG,
        "rollback/config drift",
    )
    need(read.digest(files) == LIVE["hosting"], "production inventory changed")
    updated = overlay(files, plan)
    # Only the four inventoried additions are allowed. No script is retired.
    source_paths = {
        "/" + p[7:]
        for p in git("ls-tree", "-r", "--name-only", APP, "--", "public")
        .decode()
        .splitlines()
    }
    unknown = [
        p
        for p in files
        if p.endswith((".html", ".js", ".mjs", ".htm"))
        and p != DELETE
        and p not in source_paths
    ]
    need(set(unknown) == set(EXTRA), "unreviewed live caller inventory")
    frame.verify_ceremony()
    rp = api.j(api.RULES + "projects/" + PROJECT + "/releases/cloud.firestore", t)
    need(rp["rulesetName"] == RULE, "rules pointer")
    source = api.j(api.RULES + RULE, t)["source"]["files"]
    need(len(source) == 1 and source[0]["name"] == "firestore.rules", "rules source")
    candidate = rules(source[0]["content"].encode())
    perms = read.request(
        t, read.CRM + "projects/" + PROJECT + ":testIamPermissions", PERMISSIONS
    )
    verify_permissions(t, perms.get("permissions", []))
    policy = policy_evidence(t)
    print("verified unchanged Youth revisions (older than #1340)", json.dumps(policy, sort_keys=True))
    functions = {n: snapshot(t, n) for n in TARGETS}
    inventory = api.pages(
        api.CF + api.PARENT + "/functions", t, "functions", {"pageSize": 100}
    )
    rollback = {
        "hosting": PRIOR,
        "files": read.digest(files),
        "config": frame.CONFIG,
        "rules": RULE,
        "rulesSha": sha(source[0]["content"].encode()),
        "functions": functions,
        "allFunctions": api.digest(
            sorted((f["name"], f["updateTime"]) for f in inventory)
        ),
    }
    need(functions == LIVE["rollback"] and rollback["allFunctions"] == LIVE["functions"],
         "rollback baseline drift")
    print("rollback locators", json.dumps(rollback, sort_keys=True))
    public(plan)
    version = audit()
    need(host.latest(t) == PRIOR, "Hosting changed")
    return api.digest(
        [
            rollback,
            policy,
            version,
            sha(candidate),
            read.digest(updated),
            os.environ["GITHUB_SHA"],
        ]
    )


def cutover(verified_hold, callers_clear, same_baseline, step):
    need(
        verified_hold and callers_clear and same_baseline,
        "cutover prerequisites missing",
    )
    for phase in (
        "restrict-rules",
        "verify-denials",
        "held-bulletin",
        "drain-old-reader",
        "verify-hold-and-reaudit",
        "getMyAthlete",
        "verify-callables",
        "hosting",
        "verify-origins-and-receipts",
        "verify-witnesses-and-approval",
        "bulletin",
        "verify-scoped-publication",
    ):
        need(step(phase) is True, "halt at " + phase)


def rollback_under_hold(step):
    # Only after reconciling any uncertain operation. Never revert Rules,
    # restore an unscoped reader, or replay writes from an earlier snapshot.
    for phase in ("verify-restrictive-rules", "held-bulletin", "drain-publisher",
                  "verify-denials-and-notices", "verify-previous-client-compatibility",
                  "restore-verified-hosting", "verify-origins-and-receipts"):
        need(step(phase) is True, "halt at " + phase)


def access_token(e):
    cred = json.loads(Path(e["GOOGLE_APPLICATION_CREDENTIALS"]).read_text())
    need(
        cred["project_id"] == PROJECT
        and cred["client_email"] == host.PRODUCTION_PRINCIPAL
        and cred["type"] == "service_account",
        "identity",
    )
    return subprocess.check_output(
        [
            "gcloud",
            "auth",
            "print-access-token",
            "--account",
            host.PRODUCTION_PRINCIPAL,
        ],
        text=True,
    ).strip()


def main():
    e = os.environ
    approval(e)
    if sys.argv[1:] == ["guard"]:
        return
    need(sys.argv[1:] == ["inspect"], "command")
    need(e["MODE"] != "diagnostic", "diagnostic cannot supply a baseline")
    t = access_token(e)
    plan = checked()
    if e["MODE"] in PREVIOUS:
        import executor
        executor.execute(t, plan, e)
        return
    digest = inspect(t, plan)
    frame.current_main()
    print("baseline", digest)
    print("READ ONLY. No activation authority.")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(
            "STOP",
            type(error).__name__,
            (
                str(error)
                if type(error) == RuntimeError and len(str(error)) < 80
                else "verification failed"
            ),
        )
        sys.exit(1)
