"""Staging-only inventory for Coach cadence. Do not deploy or change live data."""
import importlib
import io
import json
import os
from pathlib import Path
import re
import sys
import zipfile

installer = importlib.import_module("release-staging-install")
adult = importlib.import_module("stage-adult-spartan")
pre, api, ready = installer.pre, installer.api, installer.ready
PROJECT = "sandman-combat-staging"
NAME = "spartanSessionCall"
APP = "513c7a4e89a14a14b55cab700639346b49b69b7d"
PHASE = "COACH_CADENCE_1151_STAGING_READ_ONLY"
CANDIDATE = {
    "spartanSessionCall.zip": "78eccad51d3e3cb7a1aba1a0f4845841630cb57ac2c6913f9695822f1d9525a1",
    "public/assets/js/pacific-calendar-date.js": "8fc7a3e62403ebebde95f798845763d16e7277a1c9d4f1cd33b8170e16dd4583",
    "public/coaches/lanes/conditioning/index.html": "5efead00161f587480afe87b2274876ee986152e980d815f632361e91adcea5c",
    "public/coaches/lanes/conditioning/review.js": "f925db62045a3327fbb821a427a7400f7909eb61676774a47b0070260b2f61bb",
}

def guard(env):
    expected = {
        "GITHUB_REPOSITORY": pre.REPO,
        "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": pre.WORKFLOW,
        "GITHUB_RUN_ATTEMPT": "1",
        "CONFIRM_PROJECT": PROJECT,
        "CONFIRM_PHASE": PHASE,
    }
    api.require(pre.P == PROJECT and ready.PARENT == f"projects/{PROJECT}/locations/us-central1",
                "Unexpected staging project wiring")
    for key, value in expected.items():
        api.require(env.get(key) == value, "Unexpected " + key)

def inspect(receipt):
    guard(os.environ)
    deployer = ready.account_guard(f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com")
    publisher = os.environ.get("HONOR_STAGING_PUBLISHER_TOKEN")
    api.require(bool(publisher), "Missing protected staging publisher")
    ready.require_permissions(deployer, ready.PROJECT_IAM, {
        "cloudfunctions.functions.get", "cloudfunctions.functions.update",
        "cloudfunctions.functions.sourceCodeSet", "cloudfunctions.operations.get"})
    ready.require_permissions(publisher, ready.PROJECT_IAM, {
        "run.services.get", "firebaserules.releases.get",
        "firebasehosting.sites.get", "firebasehosting.sites.update"})
    scheduler = adult.inactive(publisher)
    start_hosting = pre.current_hosting(publisher)
    start_rules = installer.rules_ptr(publisher)
    api.require(re.fullmatch(f"projects/{PROJECT}/rulesets/[a-zA-Z0-9_-]+", start_rules),
                "Unexpected staging Rules pointer")
    endpoint = pre.function_url(NAME)
    function = api.request(deployer, endpoint)
    build, service = function["buildConfig"], function["serviceConfig"]
    revision = service.get("revision")
    api.require(function["name"] == f"{ready.PARENT}/functions/{NAME}"
                and function["state"] == "ACTIVE" and function["environment"] == "GEN_2"
                and build.get("entryPoint") == NAME and build.get("runtime") == "nodejs22"
                and re.fullmatch(r"spartansessioncall-[0-9]+-[a-z0-9]+", revision or "")
                and service.get("allTrafficOnLatestRevision") is True and not function.get("eventTrigger"),
                "Unexpected staging callable configuration")
    source = build["sourceProvenance"]["resolvedStorageSource"]
    api.require(source.get("bucket") == "gcf-v2-sources-991554514268-us-central1"
                and source.get("object") == "spartanSessionCall/function-source.zip"
                and str(source.get("generation", "")).isdigit(), "Unexpected staging source pointer")
    old = installer.capture_archive((deployer, publisher), NAME, source)
    with zipfile.ZipFile(io.BytesIO(old)) as archive:
        api.require(archive.namelist() and len(archive.namelist()) == len(set(archive.namelist()))
                    and archive.testzip() is None, "Invalid rollback archive")
    api.require(api.request(deployer, endpoint) == function
                and pre.current_hosting(publisher) == start_hosting
                and installer.rules_ptr(publisher) == start_rules
                and adult.inactive(publisher) == scheduler, "Staging changed during inventory")
    data = {"status": "PASS_COACH_CADENCE_STAGING_READ_ONLY", "project": PROJECT, "applicationSha": APP,
            "candidateFiles": CANDIDATE, "hosting": start_hosting, "ruleset": start_rules,
            "schedulerEnabled": False, "function": {"revision": revision, "source": source,
                "sourceSha256": api.sha(old),
                "configSha256": api.sha(json.dumps(function, sort_keys=True).encode())}}
    receipt.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n")

if __name__ == "__main__":
    inspect(Path(sys.argv[1]))
