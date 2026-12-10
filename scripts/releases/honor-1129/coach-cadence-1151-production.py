"""Promote only the exact, staging-verified Coach cadence package."""
from datetime import datetime, timedelta, timezone
import importlib
import json
import os
from pathlib import Path
import re
import sys

sealed = importlib.import_module("coach-cadence-1151-install")
release = importlib.import_module("release-split-functions-hosting")
p, require = release.p, release.require
NAME, HEAD = sealed.NAME, sealed.APP
APP = "d61628a3a9faf62edca413fffb288421d0553bc3"
WORKFLOW = ".github/workflows/coach-cadence-1151-production.yml"
PHASE = "COACH_CADENCE_1151_PRODUCTION"
OPERATOR_STATUS = "PASS_COACH_CADENCE_OPERATOR_READ_ONLY"
MAX_OPERATOR_AGE = timedelta(minutes=20)
OLD_SOURCE = release.PACKAGE_SHA[NAME]
RULES = f"projects/{p.PROJECT}/rulesets/78f7b79e-a87e-4e7e-9cbe-e0b98d755b7f"


def guard(env):
    for key, value in {
        "GITHUB_REPOSITORY": p.REPO, "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_REF": "refs/heads/main", "GITHUB_RUN_ATTEMPT": "1",
        "GITHUB_WORKFLOW_REF": f"{p.REPO}/{WORKFLOW}@refs/heads/main",
        "CONFIRM_PROJECT": p.PROJECT, "CONFIRM_APPLICATION": APP, "CONFIRM_PHASE": PHASE,
    }.items():
        require(env.get(key) == value, "Unexpected " + key)


def verify_operator(raw, now=None):
    require(0 < len(raw) <= 2048, "Missing or oversized Cloud Shell receipt")
    receipt = json.loads(raw)
    expected = {"status": OPERATOR_STATUS, "project": p.PROJECT,
                "applicationSha": APP, "phase": PHASE, "ruleset": RULES,
                "rulesSha256": release.RULES_CANDIDATE_SHA}
    require(isinstance(receipt, dict)
            and set(receipt) == set(expected) | {"checkedAt", "schedulerEnabled", "schedulerVersion"}
            and all(receipt[k] == v for k, v in expected.items())
            and receipt["schedulerEnabled"] is False,
            "Cloud Shell receipt does not match the exact release or scheduler state")
    timestamp = receipt["checkedAt"]
    require(isinstance(timestamp, str)
            and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", timestamp),
            "Invalid Cloud Shell receipt timestamp")
    checked = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
    version = receipt["schedulerVersion"]
    if version is not None:
        require(isinstance(version, str)
                and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z", version)
                and datetime.fromisoformat(version.replace("Z", "+00:00")) <= checked + timedelta(seconds=1),
                "Invalid scheduler document version")
    require(timedelta(0) <= (now or datetime.now(timezone.utc)) - checked <= MAX_OPERATOR_AGE,
            "Cloud Shell receipt expired or dated in the future")
    return receipt


def verify_staging(root, receipt):
    sealed.matches(root)
    result = json.loads(receipt.read_text())
    for key, value in {
        "stage": "PASS_COACH_CADENCE_STAGING_INSTALL_ONLY", "applicationSha": HEAD,
        "project": sealed.PROJECT, "schedulerInactive": True, "productionTouched": False,
    }.items():
        require(result.get(key) == value, "Staging receipt differs: " + key)


class CoachWrites(release.Writes):
    def __init__(self, api):
        super().__init__(api)
        self.functions = (NAME,)


def traffic(api, row):
    sid = f"{p.PARENT}/services/{NAME.lower()}"
    service = api.get(p.RUN + sid, "Read Spartan serving revision")
    live = service.get("trafficStatuses", [])
    revision = row["serviceConfig"]["revision"]
    require(service["name"] == sid and not service.get("reconciling")
            and service.get("terminalCondition", {}).get("state") == "CONDITION_SUCCEEDED"
            and len(live) == 1 and live[0].get("percent") == 100
            and live[0].get("revision", "").split("/")[-1] == revision,
            "Production Spartan traffic does not match the exact active revision")


def anchors(api):
    # Read other function resources only. Never open their archives or touch their configuration.
    others = {n: api.get(p.CF + p.PARENT + "/functions/" + n, "Read unchanged function anchor")
              for n in ("xpHttp", "incrementXp")}
    return {"rules": release.rules_live(api), "otherFunctions": others}


def baseline(api, payload):
    project = api.get("https://firebase.googleapis.com/v1beta1/projects/" + p.PROJECT, "Verify Firebase project")
    require(project.get("projectId") == p.PROJECT and str(project.get("projectNumber")) == p.NUMBER,
            "Wrong production Firebase project")
    keep = anchors(api)
    require(keep["rules"] == RULES, "Production Rules pointer changed since the Honor rollout")
    rule_files = api.get(p.RULES + RULES, "Read production Rules fingerprint only")["source"]["files"]
    require(len(rule_files) == 1 and rule_files[0]["name"] == "firestore.rules"
            and p.sha(rule_files[0]["content"].encode()) == release.RULES_CANDIDATE_SHA,
            "Unexpected current Rules content")
    old = p.function(api, NAME)
    require(old["buildConfig"].get("runtime") == "nodejs22", "Unexpected Spartan runtime")
    traffic(api, old)
    runtime = release.run_invariants(api, NAME, old)
    source = old["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
    old_bytes = p.get_archive(api, NAME, source)
    require(p.sha(old_bytes) == OLD_SOURCE, "Production rollback source is not the verified prior Spartan build")
    sealed.verify_delta(old_bytes, payload)
    previous = p.base.latest(api.get)
    hosting = api.get(p.base.HOSTING + previous[1], "Read exact Hosting rollback version")
    require(hosting.get("status") == "FINALIZED" and hosting.get("name") == previous[1],
            "Hosting rollback version is not finalized")
    config, manifest = hosting["config"], p.base.inventory(api.get, previous[1])
    require(bool(manifest) and all(re.fullmatch(r"[0-9a-f]{64}", digest) for digest in manifest.values()),
            "Hosting rollback file inventory is incomplete")
    api.permits("https://cloudresourcemanager.googleapis.com/v1/projects/" + p.PROJECT,
                {"cloudfunctions.functions.update", "cloudfunctions.functions.sourceCodeSet",
                 "cloudfunctions.operations.get", "firebasehosting.sites.update"}, "Production update and rollback permissions")
    identities = {old["buildConfig"].get("serviceAccount", "").split("/")[-1],
                  old["serviceConfig"]["serviceAccountEmail"]}
    for identity in identities:
        require(re.fullmatch(rf"(?:[a-z][a-z0-9-]+@{p.PROJECT}\.iam\.gserviceaccount\.com|{p.NUMBER}-compute@developer\.gserviceaccount\.com)", identity),
                "Unexpected production build or runtime identity")
        api.permits("https://iam.googleapis.com/v1/projects/-/serviceAccounts/" + identity,
                    {"iam.serviceAccounts.actAs"}, "Use existing runtime and build identity")
    require(anchors(api) == keep and p.function(api, NAME) == old and p.base.latest(api.get) == previous,
            "Production drift while reading the rollback baseline")
    return old, old_bytes, runtime, previous, config, manifest, keep


def verify_callable(api, row, previous, runtime, digest):
    traffic(api, row)
    require(release.config_invariants(row) == release.config_invariants(previous)
            and release.run_invariants(api, NAME, row) == runtime, "Unexpected Spartan runtime or access change")
    source = row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
    require(p.sha(p.get_archive(api, NAME, source)) == digest, "Serving Spartan source digest differs")
    url = f"https://us-central1-{p.PROJECT}.cloudfunctions.net/{NAME}"
    with api.session.post(url, json={"data": {"action": "delivery-calendar"}},
                          allow_redirects=False, timeout=(10, 30)) as res:
        require(res.status_code == 401 and res.json().get("error", {}).get("status") == "UNAUTHENTICATED",
                "Signed-out access did not fail as expected")


def install(root, receipt, journal):
    guard(os.environ)
    verify_staging(root, receipt)
    raw_operator = os.environ.get("OPERATOR_RECEIPT", "")
    operator = verify_operator(raw_operator)
    require(not journal.exists(), "Existing production journal; reconcile before retrying")
    api = p.auth()
    payload = (root / sealed.ZIP).read_bytes()
    old, rollback, runtime, prior, cfg, inv, keep = baseline(api, payload)

    def log(stage, **fields):
        with journal.open("a") as stream:
            stream.write(json.dumps({"stage": stage, "project": p.PROJECT, "applicationSha": APP, **fields},
                                    sort_keys=True) + "\n")
        print(stage, flush=True)

    verify_operator(raw_operator)
    log("PASS_COACH_PRODUCTION_READ_ONLY", schedulerOperatorReceiptAt=operator["checkedAt"],
        schedulerVersion=operator["schedulerVersion"], ruleset=keep["rules"],
        rollbackRevision=old["serviceConfig"]["revision"], rollbackSourceSha256=p.sha(rollback),
        rollbackHostingRelease=prior[0], rollbackHostingVersion=prior[1],
        rollbackHostingInventorySha256=p.canonical(inv))
    write = CoachWrites(api)
    asset_paths = {"/" + path.removeprefix("public/"): digest for path, digest in sealed.HOSTING.items()}
    overlay, blobs = release.old_apply.safe_overlay(inv, asset_paths, root)
    release.old_apply.save = log
    updated = live = None
    uncertain = None
    try:
        version = release.old_apply.prepare_hosting(api.get, write, cfg, overlay, blobs)
        require(anchors(api) == keep and p.base.latest(api.get) == prior and p.function(api, NAME) == old,
                "Production drift before Spartan update")
        verify_operator(raw_operator)
        log("reconcile-if-interrupted", resource=NAME, rollbackRevision=old["serviceConfig"]["revision"])
        uncertain = NAME
        updated = release.patch(api, write, NAME, old, payload, log)
        uncertain = None
        verify_callable(api, updated, old, runtime, sealed.CANDIDATE[sealed.ZIP])
        require(anchors(api) == keep and p.function(api, NAME) == updated, "Production drift before Hosting switch")
        verify_operator(raw_operator)
        log("reconcile-if-interrupted", resource="hosting", candidateHostingVersion=version)
        uncertain = "hosting"
        live = release.publish_hosting(api, write, prior[0], version)
        uncertain = None
        release.verify_hosting(api, sealed.HOSTING)
        require(anchors(api) == keep and p.function(api, NAME) == updated
                and p.base.latest(api.get) == (live, version), "Production read-back changed after verification")
    except Exception:
        if uncertain:
            log("STOP_NO_RETRY_RECONCILE_LIVE", resource=uncertain)
            raise
        if updated is not None:
            if anchors(api) != keep or p.function(api, NAME) != updated or (
                    p.base.latest(api.get) != ((live, version) if live else prior)):
                log("STOP_NO_RETRY_PRODUCTION_DRIFT")
                raise
            if live:
                log("reconcile-if-interrupted", resource="hosting-rollback", rollbackHostingVersion=prior[1])
                log("restored-hosting", release=release.publish_hosting(api, write, live, prior[1]))
            log("reconcile-if-interrupted", resource="function-rollback", rollbackSourceSha256=p.sha(rollback))
            restored = release.patch(api, write, NAME, updated, rollback, log)
            verify_callable(api, restored, old, runtime, p.sha(rollback))
            require(anchors(api) == keep and p.base.latest(api.get)[1] == prior[1],
                    "Production drift after rollback")
            log("STOP_NO_RETRY_AFTER_VERIFIED_SOURCE_ROLLBACK", revision=restored["serviceConfig"]["revision"])
        else:
            log("STOP_NO_RETRY_BEFORE_LIVE_SWITCH")
        raise
    log("PASS_COACH_CADENCE_PRODUCTION", revision=updated["serviceConfig"]["revision"],
        sourceSha256=sealed.CANDIDATE[sealed.ZIP], hostingRelease=live, hostingVersion=version,
        ruleset=keep["rules"], schedulerOperatorReceiptAt=operator["checkedAt"],
        schedulerVersion=operator["schedulerVersion"], schedulerChanged=False, schedulerReadbackRequired=True)


if __name__ == "__main__":
    action, *args = sys.argv[1:]
    if action == "verify-artifacts":
        verify_staging(*map(Path, args))
    elif action == "install":
        install(*map(Path, args))
    else:
        raise SystemExit("Unknown Coach production release action")
