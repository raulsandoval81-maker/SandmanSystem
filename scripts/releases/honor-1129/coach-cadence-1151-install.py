"""Install the reviewed #1151 two-module Spartan delta and three Coach assets in staging only."""
import importlib
import json
import os
from pathlib import Path
import subprocess
import sys

check = importlib.import_module("coach-cadence-1151-preflight")
installer, api, ready, pre = check.installer, check.api, check.ready, check.pre
require = api.require
APP, PROJECT, NAME, CANDIDATE = check.APP, check.PROJECT, check.NAME, check.CANDIDATE
PHASE = "COACH_CADENCE_1151_STAGE_INSTALL"
ZIP = NAME + ".zip"
HOSTING = {path: digest for path, digest in CANDIDATE.items() if path != ZIP}
COMPILED = {"lib/modules/athlete/spartanSessionCall.js", "lib/services/spartanDeliverySchedule.js"}


def guarded_install(env):
    require(env.get("CONFIRM_PHASE") == PHASE, "Missing exact staging install confirmation")
    check.guard({**env, "CONFIRM_PHASE": check.PHASE})


def matches(root):
    require({p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()} == set(CANDIDATE),
            "Unexpected staging package inventory")
    for path, digest in CANDIDATE.items():
        entry = root / path
        require(entry.is_file() and entry.resolve().is_relative_to(root.resolve())
                and api.sha(entry.read_bytes()) == digest, "Unapproved package bytes: " + path)


def package(app, root):
    require(subprocess.check_output(["git", "-C", str(app), "rev-parse", "HEAD"], text=True).strip() == APP,
            "Unexpected #1151 application commit")
    root.mkdir()
    pre.package.source_archive(app / "functions", NAME, root / ZIP)
    for path in HOSTING:
        target = root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes((app / path).read_bytes())
    matches(root)


def snapshot(path):
    data = json.loads(path.read_text())
    require(data.get("status") == "PASS_COACH_CADENCE_STAGING_READ_ONLY"
            and data.get("project") == PROJECT and data.get("applicationSha") == APP
            and data.get("candidateFiles") == CANDIDATE and data.get("schedulerEnabled") is False,
            "Run #25 receipt does not authorize this exact staging candidate")
    return data


def verify_delta(old, new):
    before, after = installer.archive_files(old), installer.archive_files(new)
    require(before.keys() == after.keys(), "Spartan function archive inventory changed")
    changes = {name for name in before if before[name] != after[name]}
    require(changes == COMPILED, "Spartan archive differs outside the two reviewed modules")
    return before, after


def install(root, receipt, journal):
    guarded_install(os.environ)
    matches(root)
    saved = snapshot(receipt)
    require(not journal.exists(), "Existing install journal; reconcile before another attempt")

    def log(stage, **fields):
        row = dict(stage=stage, project=PROJECT, applicationSha=APP, **fields)
        with journal.open("a") as stream:
            stream.write(json.dumps(row, sort_keys=True) + "\n")
        print(stage, flush=True)

    principal = ready.account_guard(f"sandman-practice-deployer@{PROJECT}.iam.gserviceaccount.com")
    publisher = os.environ.get("HONOR_STAGING_PUBLISHER_TOKEN")
    require(bool(publisher), "Missing protected staging publisher")
    ready.require_permissions(principal, ready.PROJECT_IAM, {
        "cloudfunctions.functions.get", "cloudfunctions.functions.update",
        "cloudfunctions.functions.sourceCodeSet", "cloudfunctions.operations.get"})
    ready.require_permissions(publisher, ready.PROJECT_IAM, {
        "run.services.get", "firebaserules.releases.get",
        "firebasehosting.sites.get", "firebasehosting.sites.update"})

    current = lambda: api.request(principal, pre.function_url(NAME))
    other = lambda: {name: api.request(principal, pre.function_url(name)) for name in ("xpHttp", "incrementXp")}
    runtime = lambda: api.request(publisher, "https://run.googleapis.com/v2/" + ready.PARENT + "/services/spartansessioncall")
    ingress = lambda row: (row.get("ingress"), row.get("invokerIamDisabled", False))
    sched = lambda: check.adult.inactive(publisher)
    rules = lambda: installer.rules_ptr(publisher)
    live = lambda: pre.current_hosting(publisher)
    archive = lambda row: installer.capture_archive(
        (principal, publisher), NAME, row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"])

    old = current()
    hosting = saved["hosting"]
    prior = saved["function"]
    require(old.get("name") == f"{ready.PARENT}/functions/{NAME}" and old.get("state") == "ACTIVE"
            and api.sha(json.dumps(old, sort_keys=True).encode()) == prior["configSha256"]
            and old["serviceConfig"]["revision"] == prior["revision"]
            and old["buildConfig"]["sourceProvenance"]["resolvedStorageSource"] == prior["source"],
            "Staging Spartan configuration drifted from run #25")
    require(live() == hosting and rules() == saved["ruleset"], "Staging Hosting or Rules drifted from run #25")
    scheduler, others, original_ingress = sched(), other(), ingress(runtime())
    prior_bytes = archive(old)
    require(api.sha(prior_bytes) == prior["sourceSha256"], "Staging rollback archive digest changed")
    new_bytes = (root / ZIP).read_bytes()
    orig_files, new_files = verify_delta(prior_bytes, new_bytes)

    def baseline_unchanged():
        return (current() == old and live() == hosting and rules() == saved["ruleset"]
                and sched() == scheduler and other() == others and ingress(runtime()) == original_ingress)

    require(baseline_unchanged(), "Staging changed while validating before writes")
    log("rollback-verified", oldRevision=prior["revision"], oldHosting=hosting,
        sourceSha256=prior["sourceSha256"], ruleset=saved["ruleset"], schedulerInactive=True)
    updated = published = None
    ambiguous = False
    try:
        # Creates an inactive version only, preserving every other Hosting file and configuration.
        version = installer.make_version(publisher, hosting, {"hosting": HOSTING}, root, log)
        require(baseline_unchanged(), "Staging changed while preparing Hosting")
        ambiguous = True
        updated = installer.patch(principal, NAME, old, new_bytes, log)
        ambiguous = False
        require(installer.archive_files(archive(updated)) == new_files and ingress(runtime()) == original_ingress,
                "Installed function archive or access config differs")
        status, body = pre.transport.call(
            f"https://us-central1-{PROJECT}.cloudfunctions.net/{NAME}",
            {"data": {"action": "delivery-calendar"}}, None)
        require(status == 401 and body.get("error", {}).get("status") == "UNAUTHENTICATED",
                "Signed-out callable access did not fail as expected")
        require(current() == updated and live() == hosting and other() == others
                and rules() == saved["ruleset"] and sched() == scheduler, "Staging drift before publishing Hosting")
        ambiguous = True
        published = installer.publish_hosting(publisher, hosting["release"], version)
        ambiguous = False
        installer.verify_hosted({"applicationSha": APP, "hosting": HOSTING}, root)
        require(current() == updated and live()["version"] == version and other() == others
                and rules() == saved["ruleset"] and sched() == scheduler, "Unexpected staging state after install")
        log("PASS_COACH_CADENCE_STAGING_INSTALL_ONLY", revision=updated["serviceConfig"]["revision"],
            hostingRelease=published, ruleset=saved["ruleset"], schedulerInactive=True,
            productionTouched=False, signedInAcceptancePending=True)
    except Exception:
        if ambiguous:
            log("STOP_NO_RETRY_UNCERTAIN_WRITE", knownHostingRelease=published)
            raise
        if updated is not None and current() != updated:
            log("STOP_NO_RETRY_STAGING_DRIFT")
            raise
        if published:
            restored_release = installer.publish_hosting(publisher, published, hosting["version"])
            require(live()["version"] == hosting["version"], "Hosting rollback read-back mismatch")
            log("hosting-rollback", release=restored_release)
        if updated:
            restored = installer.patch(principal, NAME, updated, prior_bytes, log)
            require(installer.archive_files(archive(restored)) == orig_files
                    and ingress(runtime()) == original_ingress, "Function rollback read-back mismatch")
            log("function-rollback", revision=restored["serviceConfig"]["revision"])
        log("STOP_NO_RETRY_AFTER_HANDLING_FAILURE")
        raise


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "package":
        package(*map(Path, sys.argv[2:]))
    elif len(sys.argv) == 5 and sys.argv[1] == "install":
        install(*map(Path, sys.argv[2:]))
    else:
        raise SystemExit("Expected package APP OUT or install BUNDLE RECEIPT JOURNAL")
