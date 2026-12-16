"""Exact staging release of PR 1208. No project IAM or Firestore writes."""
import importlib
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
INVOCER = "991554514268-compute@developer.gserviceaccount.com"
JOBROOT = "https://cloudscheduler.googleapis.com/v1/projects/" + P + "/locations/us-central1/jobs"
JOB = f"firebase-schedule-{TIMER}-us-central1"
FIRESTORE_SETTINGS = f"https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents/sessionAutoAwardSettings/staging"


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
            and row.get("project") == P and row.get("candidate") == APP
            and row.get("deploymentPerformed") is False and row.get("timerAlreadyInstalled") is False
            and set(row.get("functions", ())) == set(OLD), "Wrong preflight receipt")
    return row


def optional(token, url):
    try:
        if url in {FIRESTORE_SETTINGS, JOBROOT + "/" + JOB}:
            with urlopen(Request(url, headers={"Authorization": "Bearer " + token}), timeout=30) as response:
                return json.loads(response.read())
        return api.request(token, url)
    except HTTPError as e:
        if e.code == 404:
            return None
        raise


def verify_scheduler_identity(token):
    # This is the Firebase CLI's own default identity lookup; a missing/denied
    # lookup falls back to the project-number Compute account in the pinned CLI.
    url = "https://compute.googleapis.com/compute/v1/projects/991554514268"
    try:
        with urlopen(Request(url, headers={"Authorization": "Bearer " + token}), timeout=30) as response:
            configured = json.loads(response.read()).get("defaultServiceAccount")
    except HTTPError as e:
        if e.code not in (403, 404):
            raise
        configured = INVOCER
    require(configured == INVOCER, "Firebase CLI would select a different scheduler identity")


def run(root, receipt, journal):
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
        "cloudfunctions.functions.create", "cloudfunctions.functions.delete", "cloudfunctions.functions.sourceCodeSet",
        "cloudfunctions.operations.get", "cloudscheduler.jobs.create", "cloudscheduler.jobs.get",
        "cloudscheduler.jobs.delete", "run.services.get", "run.services.getIamPolicy", "run.services.setIamPolicy"})
    ready.require_permissions(publisher, ready.PROJECT_IAM, {
        "firebasehosting.sites.get", "firebasehosting.sites.update", "firebaserules.releases.get"})
    verify_scheduler_identity(deployer)
    for sa in (INVOCER,):
        ready.require_permissions(deployer,
            f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{sa}:testIamPermissions",
            {"iam.serviceAccounts.actAs"})
    f_url = lambda n: ready.CF + ready.PARENT + "/functions/" + n
    live = lambda: preflight.check.current_hosting(publisher)
    rules = lambda: install.rules_ptr(publisher)
    before_rules = rules()
    config = lambda: optional(publisher, FIRESTORE_SETTINGS)
    require(config() is None, "Staging pilot settings already exist; reconcile before deploying")
    require(optional(deployer, f_url(TIMER)) is None and optional(deployer, JOBROOT + "/" + JOB) is None,
            "Staging timer or scheduler job already exists")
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
            require(sa == INVOCER or re.fullmatch(r"[a-z][a-z0-9-]+@sandman-combat-staging\.iam\.gserviceaccount\.com", sa),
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
    log("ROLLBACK_ARCHIVES_VERIFIED", archiveHashes={n: api.sha(archives[n]) for n in OLD})
    version = install.make_version(publisher, saved["hosting"], hosting_manifest, root, log)
    require(live() == saved["hosting"] and all(api.request(deployer, f_url(n)) == old[n] for n in OLD)
            and rules() == before_rules and config() is None, "Staging changed before deploy")
    updated, released, ambiguous, created_timer = {}, None, False, False
    try:
        for name in OLD:
            ambiguous = True
            updated[name] = install.patch(deployer, name, old[name], payloads[name], log)
            ambiguous = False
            after_source = updated[name]["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
            require(install.archive_files(install.capture_archive((deployer, publisher), name, after_source))
                    == install.archive_files(payloads[name]), "Installed source differs: " + name)
        for name in OLD:
            status, _ = preflight.check.transport.call(
                f"https://us-central1-{P}.cloudfunctions.net/{name}", {"data": {}}, None)
            require(status == 401, f"Signed-out transport did not reject {name}")
        # A CLI invocation supplies the timer's private, resource-local invoker and OIDC job.
        require(config() is None and optional(deployer, f_url(TIMER)) is None
                and optional(deployer, JOBROOT + "/" + JOB) is None, "Staging timer precondition changed")
        checkout = Path(env["RUNNER_TEMP"]) / "xp1208-scheduler"
        checkout.mkdir()
        (checkout / "functions").mkdir()
        import zipfile
        with zipfile.ZipFile(root / "functions" / f"{TIMER}.zip") as z:
            require(all(not Path(n).is_absolute() and ".." not in Path(n).parts for n in z.namelist()),
                    "Unexpected timer archive path")
            z.extractall(checkout / "functions")
        (checkout / "firebase.json").write_text(json.dumps({"functions": {"source":"functions", "runtime":"nodejs22",
                                                                          "codebase":"session-xp-1208"}}))
        ambiguous = True
        subprocess.run(["npx", "--yes", "firebase-tools@15.11.0", "deploy", "--config", "firebase.json",
                        "--project", P, "--only", f"functions:{TIMER}", "--non-interactive"],
                       cwd=checkout, check=True)
        timer = api.request(deployer, f_url(TIMER))
        job = optional(deployer, JOBROOT + "/" + JOB)
        require(job is not None, "Scheduler job was not created")
        service = timer["serviceConfig"]["service"]
        require(service.startswith(f"projects/{P}/locations/us-central1/services/"), "Unexpected timer service")
        policy = api.request(deployer, "https://run.googleapis.com/v2/" + service + ":getIamPolicy")
        invokers = [b for b in policy.get("bindings", []) if b.get("role") == "roles/run.invoker"]
        require(len(invokers) == 1 and invokers[0].get("members") == ["serviceAccount:" + INVOCER]
                and job["httpTarget"]["oidcToken"]["serviceAccountEmail"] == INVOCER,
                "Unexpected private scheduler identity")
        svc = api.request(deployer, "https://run.googleapis.com/v2/" + service)
        require(not svc.get("invokerIamDisabled", False)
                and job["httpTarget"]["uri"] == timer["serviceConfig"]["uri"]
                and config() is None, "Timer is not isolated")
        created_timer = True
        log("PRIVATE_TIMER_INSTALLED", revision=timer["serviceConfig"]["revision"], job=JOB, pilotEnabled=False)
        require(live() == saved["hosting"] and rules() == before_rules
                and all(api.request(deployer, f_url(n)) == updated[n] for n in OLD),
                "Staging changed after timer install")
        released = install.publish_hosting(publisher, saved["hosting"]["release"], version)
        install.verify_hosted(hosting_manifest, root)
        require(live()["version"] == version and rules() == before_rules and config() is None,
                "Postinstall staging drift")
        log("PASS_STAGING_INSTALL_PILOT_DISABLED", hostingRelease=released, signedInAcceptancePending=True)
    except Exception:
        if ambiguous or created_timer:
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
    elif op == "install" and len(paths) == 3:
        run(*map(Path, paths))
    else:
        raise SystemExit("Expected package APP OUT or install BUNDLE RECEIPT JOURNAL")
