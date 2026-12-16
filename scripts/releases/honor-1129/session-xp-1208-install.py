"""Exact staging release of PR 1208. No project IAM or Firestore writes."""
import importlib
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen

preflight = importlib.import_module("session-xp-1208-preflight")
install = importlib.import_module("release-staging-install")
pack = importlib.import_module("release-package")
api, ready = install.api, install.ready
require = api.require
P, REPO, APP = preflight.PROJECT, preflight.REPO, preflight.CANDIDATE
TIMER = "stagingSessionAutoAwards"
OLD = ("spartanSessionCall", "xpHttp")
PHASE = "SESSION_XP_1208_STAGE_INSTALL"
# This immutable receipt predates the cadence change and pins resource rollback pointers.
BASELINE_CANDIDATE = "b4ae9ab45b8a73e40eb5b086e13f6d7882be7225"
# Only these files from the tested feature may enter existing endpoint archives.
COMPILED = {
    "lib/modules/athlete/spartanSessionCall.js",
    "lib/services/authoritativeXpService.js",
    "lib/services/sessionAutoAwardPolicy.js",
    "lib/services/spartanSessions.js",
}
HOSTING = (
    "public/assets/js/spartan-xp-proposal.js",
    "public/athletes/lanes/f4-conditioning/f4-conditioning.js",
    "public/athletes/lanes/f8-conditioning/f8-conditioning.js",
    "public/athletes/lanes/honor/honor.js",
    "public/coaches/lanes/conditioning/index.html",
    "public/coaches/lanes/conditioning/review.js",
    "public/coaches/lanes/honor/review.js",
    "public/coaches/lanes/strength/review.js",
)
INVOKER = "991554514268-compute@developer.gserviceaccount.com"
JOBROOT = "https://cloudscheduler.googleapis.com/v1/projects/" + P + "/locations/us-central1/jobs"
JOB = f"firebase-schedule-{TIMER}-us-central1"
DOCUMENTS = f"https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents/"
FIRESTORE_SETTINGS = DOCUMENTS + "sessionAutoAwardSettings/staging"
SHARED_SCHEDULE = DOCUMENTS + "spartanDeliverySettings/system"
SHARED_BACKUP = DOCUMENTS + "spartanDeliverySettings/honor1129StageTestBackup"


def build(app, root):
    require(subprocess.check_output(["git", "-C", str(app), "rev-parse", "HEAD"], text=True).strip() == APP,
            "Unexpected application SHA")
    (root / "functions").mkdir(parents=True)
    for name in OLD:
        pack.source_archive(app / "functions", name, root / "functions" / f"{name}.zip")
    pack.MODULES[TIMER] = ("modules/athlete/stagingSessionAutoAwards.js", "scheduleTrigger")
    pack.source_archive(app / "functions", TIMER, root / "functions" / f"{TIMER}.zip")
    for path in HOSTING:
        dst = root / path
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes((app / path).read_bytes())
    (root / "manifest.json").write_text(json.dumps(pack.digest_tree(root), sort_keys=True))


def verify_delta(before, after):
    old, new = install.archive_files(before), install.archive_files(after)
    changed = {p for p in old.keys() | new.keys() if old.get(p) != new.get(p)}
    require(bool(changed) and changed <= COMPILED and not (old.keys() - new.keys()),
            "Existing function archive has changes outside reviewed scope: " + ", ".join(sorted(changed - COMPILED)))


def validate_receipt(path):
    row = json.loads(path.read_text())
    require(row.get("status") == "STAGING_1208_ROLLBACK_POINTERS_CAPTURED"
            and row.get("project") == P and row.get("candidate") == BASELINE_CANDIDATE
            and row.get("deploymentPerformed") is False and row.get("timerAlreadyInstalled") is False
            and set(row.get("functions", ())) == set(OLD), "Wrong preflight receipt")
    return row


def optional(token, url):
    try:
        if url.startswith(DOCUMENTS) or url == JOBROOT + "/" + JOB:
            with urlopen(Request(url, headers={"Authorization": "Bearer " + token}), timeout=30) as response:
                return json.loads(response.read())
        return api.request(token, url)
    except HTTPError as e:
        if e.code == 404:
            return None
        raise


def verify_idle(token):
    require(optional(token, FIRESTORE_SETTINGS) is None, "Staging award pilot settings exist")
    fields = (optional(token, SHARED_SCHEDULE) or {}).get("fields", {})
    require(fields.get("enabled", {}).get("booleanValue") is not True
            and not fields.get("honor1129TestRun", {}).get("stringValue")
            and optional(token, SHARED_BACKUP) is None, "Shared staging scheduler is not idle")


def validate_prepared(evidence):
    prepared = datetime.fromisoformat(evidence["preparedAt"])
    age = (datetime.now(timezone.utc) - prepared).total_seconds()
    require(0 <= age <= 3600, "Protected preparation expired")
    require(evidence["project"] == P and evidence["candidate"] == APP
            and set(evidence["archiveHashes"]) == set(OLD), "Wrong rollback evidence")


TIMER_URL = ready.CF + ready.PARENT + "/functions/" + TIMER
TIMER_SERVICE = ready.PARENT + "/services/stagingsessionautoawards"
TIMER_RUN_URL = "https://run.googleapis.com/v2/" + TIMER_SERVICE
TIMER_REVISION = "stagingsessionautoawards-00001-vex"
TIMER_SOURCE = {
    "bucket": "gcf-v2-sources-991554514268-us-central1",
    "object": "stagingSessionAutoAwards/function-source.zip",
    "generation": "1797394990535584",
}
TIMER_BINDING = {"role": "roles/run.invoker", "members": ["serviceAccount:" + INVOKER]}


def read_recovery_timer(token):
    timer = api.request(token, TIMER_URL)
    build, service = timer["buildConfig"], timer["serviceConfig"]
    require(timer.get("name") == ready.PARENT + "/functions/" + TIMER
            and timer.get("state") == "ACTIVE" and timer.get("environment") == "GEN_2"
            and build.get("entryPoint") == TIMER and build.get("runtime") == "nodejs22"
            and not timer.get("eventTrigger") and service.get("service") == TIMER_SERVICE
            and service.get("revision") == TIMER_REVISION, "Unexpected staging timer revision or configuration")
    require(build["sourceProvenance"]["resolvedStorageSource"] == TIMER_SOURCE, "Unexpected timer source generation")
    require(not api.request(token, TIMER_RUN_URL).get("invokerIamDisabled", False),
            "Timer invoker IAM check is disabled")
    return timer


def verify_timer_archive(tokens, payload):
    live = install.capture_archive_at(tokens, TIMER_URL, TIMER_SOURCE)
    require(install.archive_files(live) == install.archive_files(payload), "Installed timer source differs")


def timer_policy(token, expected):
    policy = api.request(token, TIMER_RUN_URL + ":getIamPolicy?options.requestedPolicyVersion=3")
    invokers = [binding for binding in policy.get("bindings", []) if binding.get("role") == "roles/run.invoker"]
    require(invokers == expected, "Unexpected private timer invoker")
    return policy


def verify_private_timer(token):
    timer = read_recovery_timer(token)
    timer_policy(token, [TIMER_BINDING])
    return timer


def run(root, receipt, journal, prepared=None):
    env = os.environ
    preflight.guard({**env, "SESSION_XP_PHASE": "SESSION_XP_1208_READ_ONLY"})
    require(env["GITHUB_WORKFLOW_REF"] == preflight.TRUSTED_WORKFLOW and env.get("CONFIRM_PHASE") == PHASE,
            "Exact staging install not confirmed")
    saved = validate_receipt(receipt)
    raw_manifest = json.loads((root / "manifest.json").read_text())
    actual = pack.digest_tree(root)
    del actual["manifest.json"]
    require(actual == raw_manifest and set(actual) ==
            set(HOSTING) | {f"functions/{n}.zip" for n in (*OLD, TIMER)}, "Invalid package")
    require(not journal.exists(), "Install journal already exists")

    def log(stage, **details):
        with journal.open("a") as f:
            f.write(json.dumps(dict(stage=stage, project=P, candidate=APP, **details), sort_keys=True) + "\n")
        print(stage, flush=True)

    deployer = ready.account_guard(f"sandman-practice-deployer@{P}.iam.gserviceaccount.com")
    publisher = env.get("SESSION_XP_HOSTING_TOKEN")
    require(bool(publisher), "Missing staging publisher token")
    ready.require_permissions(deployer, ready.PROJECT_IAM, {
        "cloudfunctions.functions.get", "cloudfunctions.functions.list", "cloudfunctions.functions.update",
        "cloudfunctions.functions.sourceCodeSet", "cloudfunctions.operations.get",
        "run.services.get", "run.services.getIamPolicy"})
    ready.require_permissions(publisher, ready.PROJECT_IAM, {
        "firebasehosting.sites.get", "firebasehosting.sites.update", "firebaserules.releases.get"})
    f_url = lambda n: ready.CF + ready.PARENT + "/functions/" + n
    live = lambda: preflight.check.current_hosting(publisher)
    rules = lambda: install.rules_ptr(publisher)
    before_rules = rules()
    verify_idle(publisher)
    timer = read_recovery_timer(deployer)
    if prepared is None:
        timer_policy(deployer, [])
    verify_timer_archive((deployer, publisher), (root / "functions" / f"{TIMER}.zip").read_bytes())
    old, archives, payloads = {}, {}, {}
    for name in OLD:
        row, seen = api.request(deployer, f_url(name)), saved["functions"][name]
        require(api.sha(json.dumps(row, sort_keys=True).encode()) == seen["configSha256"]
                and row["serviceConfig"]["revision"] == seen["revision"]
                and row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"] == seen["source"],
                "Staging function drift: " + name)
        ids = {row["buildConfig"].get("serviceAccount", "").split("/")[-1],
               row["serviceConfig"].get("serviceAccountEmail", "")}
        for sa in ids:
            require(sa == INVOKER or re.fullmatch(r"[a-z][a-z0-9-]+@sandman-combat-staging\.iam\.gserviceaccount\.com", sa),
                    "Unverified existing staging runtime identity")
            ready.require_permissions(deployer,
                f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{sa}:testIamPermissions",
                {"iam.serviceAccounts.actAs"})
        old[name] = row
        archives[name] = install.capture_archive((deployer, publisher), name, seen["source"])
        payloads[name] = (root / "functions" / f"{name}.zip").read_bytes()
        verify_delta(archives[name], payloads[name])

    hosting_manifest = {"applicationSha": APP, "hosting": {p: actual[p] for p in HOSTING}}
    require(live() == saved["hosting"] and rules() == before_rules, "Staging Hosting or Rules drift")
    evidence = {
        "run": env["GITHUB_RUN_ID"], "commit": env["GITHUB_SHA"], "project": P, "candidate": APP,
        "baselineSha256": api.sha(receipt.read_bytes()), "manifest": actual, "rules": before_rules,
        "archiveHashes": {name: api.sha(archives[name]) for name in OLD},
        "timer": timer,
    }
    if prepared is None:
        with journal.open("x") as handle:
            json.dump({**evidence, "preparedAt": datetime.now(timezone.utc).isoformat()}, handle, sort_keys=True)
        print("PASS_STAGING_ROLLBACK_VERIFIED_NO_WRITES", flush=True)
        return
    approved = json.loads(prepared.read_text())
    validate_prepared(approved)
    require({key: approved.get(key) for key in evidence} == evidence, "Protected preparation drift")
    require(verify_private_timer(deployer) == timer, "Staging timer drift")
    log("ROLLBACK_ARCHIVES_VERIFIED", archiveHashes=evidence["archiveHashes"],
        timerRevision=timer["serviceConfig"]["revision"])
    log("STOP_RECONCILE_IF_HOSTING_VERSION_PREPARATION_INTERRUPTED")
    version = install.make_version(publisher, saved["hosting"], hosting_manifest, root, log)
    require(live() == saved["hosting"] and all(api.request(deployer, f_url(n)) == old[n] for n in OLD)
            and rules() == before_rules, "Staging changed before deploy")
    verify_idle(publisher)
    updated, released, ambiguous = {}, None, False
    try:
        for name in OLD:
            ambiguous = True
            updated[name] = install.patch(deployer, name, old[name], payloads[name], log)
            ambiguous = False
            ambiguous = True
            after_source = updated[name]["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
            require(install.archive_files(install.capture_archive((deployer, publisher), name, after_source))
                    == install.archive_files(payloads[name]), "Installed source differs: " + name)
            ambiguous = False
        for name in OLD:
            status, _ = preflight.check.transport.call(
                f"https://us-central1-{P}.cloudfunctions.net/{name}", {"data": {}}, None)
            require(status == 401, f"Signed-out transport did not reject {name}")
        ambiguous = True
        verify_idle(publisher)
        require(verify_private_timer(deployer) == timer
                and live() == saved["hosting"] and rules() == before_rules
                and all(api.request(deployer, f_url(n)) == updated[n] for n in OLD),
                "Staging changed after endpoint install")
        released = install.publish_hosting(publisher, saved["hosting"]["release"], version)
        install.verify_hosted(hosting_manifest, root)
        verify_idle(publisher)
        require(live()["version"] == version and rules() == before_rules,
                "Postinstall staging drift")
        log("PASS_STAGING_INSTALL_PILOT_DISABLED", hostingRelease=released, signedInAcceptancePending=True)
    except Exception:
        if ambiguous:
            log("STOP_RECONCILE_MUTATION_BEFORE_RETRY", knownHostingRelease=released)
            raise
        for name, after in reversed(list(updated.items())):
            require(api.request(deployer, f_url(name)) == after, "Endpoint changed; no automatic rollback")
            restored = install.patch(deployer, name, after, archives[name], log)
            src = restored["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
            require(install.archive_files(install.capture_archive((deployer, publisher), name, src))
                    == install.archive_files(archives[name]), "Rollback read-back differs: " + name)
        log("STOP_INSTALL_FAILED")
        raise


if __name__ == "__main__":
    op, *paths = sys.argv[1:]
    if op == "package" and len(paths) == 2:
        build(*map(Path, paths))
    elif (op, len(paths)) in {("prepare", 3), ("install", 4)}:
        run(*map(Path, paths))
    else:
        raise SystemExit("Expected package APP OUT or prepare BUNDLE RECEIPT EVIDENCE or install BUNDLE RECEIPT JOURNAL EVIDENCE")
