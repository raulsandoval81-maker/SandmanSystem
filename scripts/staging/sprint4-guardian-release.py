"""Publish the exact Sprint 4 guardian staging candidate qualified by runs 521 and 524."""
import importlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import zipfile

ready = importlib.import_module("sprint4-guardian-callable-readiness")
api, package = ready.api, ready.package
require = api.require
APPROVAL = "APPROVE_SPRINT4_GUARDIAN_SIX_CALLABLES_AND_RULES"
DIGEST = "fee3186bf030569a237d5ae4110a4f6ac5ae500dfea4ffb9d96725b1086db8af"
RELEASE = ready.RULES + f"projects/{ready.P}/releases/cloud.firestore"
BEFORE = Path("guardian-release-before.json")
JOURNAL = Path("guardian-release.jsonl")


def log(stage, **fields):
    row = {"stage": stage, **fields}
    with JOURNAL.open("a") as journal:
        journal.write(json.dumps(row) + "\n")
    print(json.dumps(row), flush=True)


def inputs(receipt, rules, source):
    require(api.sha(receipt.read_bytes()) == DIGEST, "Readiness artifact digest differs")
    with zipfile.ZipFile(receipt) as archive:
        evidence = json.loads(archive.read("guardian-callable-readiness.json"))
    local = json.loads(Path("sprint4-guardian-package.json").read_text())
    require(all(evidence[key] == expected for key, expected in {
        "status": "PASS_READ_ONLY", "project": ready.P, "sourceSha": package.SOURCE,
        "rulesPreflightRun": 46444509334, "rulesPreflightArtifact": 15390817669,
        "rulesBaseline": package.RECEIPT["ruleset"], "package": local,
    }.items()), "Readiness does not bind the rebuilt package")
    actual = {str(p.relative_to(source)): api.sha(p.read_bytes()) for p in source.rglob("*") if p.is_file()}
    require(actual == local["files"], "Callable package files differ")
    require(api.sha(rules.read_bytes()) == package.RECEIPT["candidateSha256"], "Candidate Rules differ")
    callables = evidence["callables"]
    require(set(callables) == set(package.TARGETS), "Callable scope differs")
    for name, row in callables.items():
        if name not in ready.EXISTING:
            require(row == {"operation": "create"}, "Create-only scope differs")
            continue
        rollback = row["rollback"]
        require(row["operation"] == "update" and rollback["revision"] == ready.EXISTING[name]
                and len(rollback["archiveSha256"]) == 64 and rollback["archiveSize"] > 0,
                "Rollback evidence missing: " + name)
    return callables, actual


def resource(name):
    return ready.PARENT + "/functions/" + name


def live_function(token, name):
    return api.request(token, ready.CF + resource(name))


def rules_baseline(token):
    ruleset = api.request(token, RELEASE)["rulesetName"]
    require(ruleset == package.RECEIPT["ruleset"], "Rules rollback pointer changed")
    files = api.request(token, ready.RULES + ruleset)["source"]["files"]
    require(len(files) == 1 and api.sha(files[0]["content"].encode()) ==
            package.RECEIPT["baselineSha256"], "Rules rollback bytes changed")


def configuration(row):
    build, service = row["buildConfig"], row["serviceConfig"]
    return ({k: v for k, v in build.items() if k not in {"build", "source", "sourceProvenance"}},
            {k: v for k, v in service.items() if k not in {"revision", "uri"}},
            row.get("eventTrigger"), row.get("labels"))


def original(token, name, row):
    body = live_function(token, name)
    pinned = {k: v for k, v in row["rollback"].items() if k not in {"archiveSha256", "archiveSize"}}
    require(ready.verify_existing(body, name) == pinned, "Callable rollback configuration changed: " + name)
    return body


def deploy(token, callables, source):
    inventory = api.inventory(token)
    for name, row in callables.items():
        if row["operation"] == "update":
            original(token, name, row)
        else:
            require(not any(k.endswith("/" + name) for k in inventory), "Create target already exists: " + name)
    BEFORE.write_text(json.dumps(inventory) + "\n")
    archive = api.zip_source(source)
    for name, row in callables.items():
        target = resource(name)
        log("source-upload", target=name)
        upload = api.request(token, ready.CF + ready.PARENT + "/functions:generateUploadUrl",
                             "POST", {"environment": "GEN_2"})
        storage = {"storageSource": api.upload_gen2_source(upload, archive)}
        if row["operation"] == "update":
            before = original(token, name, row)
            op = api.request(token, ready.CF + target + "?updateMask=buildConfig.source", "PATCH",
                             {"name": target, "buildConfig": {"source": storage}})
        else:
            op = api.request(token, ready.CF + ready.PARENT + "/functions?" + urlencode({"functionId": name}),
                             "POST", {"name": target, "environment": "GEN_2",
                                      "buildConfig": {"runtime": "nodejs22", "entryPoint": name, "source": storage,
                                                      "serviceAccount": f"projects/{ready.P}/serviceAccounts/{api.BUILDER}"},
                                      "serviceConfig": {"serviceAccountEmail": api.RUNTIME, "availableMemory": "256Mi",
                                                        "availableCpu": "1", "timeoutSeconds": 60, "maxInstanceCount": 20,
                                                        "maxInstanceRequestConcurrency": 80, "ingressSettings": "ALLOW_ALL"}})
        log("operation-submitted", target=name, operation=op["name"])
        api.wait_operation(token, op["name"], target)
        after = live_function(token, name)
        require(after["state"] == "ACTIVE", "Callable inactive: " + name)
        if row["operation"] == "update":
            require(configuration(after) == configuration(before)
                    and after["serviceConfig"]["revision"] != before["serviceConfig"]["revision"],
                    "Source update did not preserve configuration: " + name)
        else:
            require(after["buildConfig"]["entryPoint"] == name
                    and after["buildConfig"]["runtime"] == "nodejs22"
                    and after["serviceConfig"]["serviceAccountEmail"] == api.RUNTIME,
                    "Created callable configuration differs: " + name)
        log("callable-active", target=name, revision=after["serviceConfig"]["revision"])


def publish(token, callables, files, rules):
    rules_baseline(token)
    before, current = json.loads(BEFORE.read_text()), api.inventory(token)
    created = {resource(n) for n, row in callables.items() if row["operation"] == "create"}
    targets = {resource(n) for n in callables}
    require(set(current) == set(before) | created
            and all(current[k] == v for k, v in before.items() if k not in targets),
            "Unrelated staging Function inventory changed")
    for name in callables:
        row = live_function(token, name)
        source = row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
        signed = api.request(token, ready.CF + resource(name) + ":generateDownloadUrl", "POST", {})["downloadUrl"]
        raw = ready.source_download.download_resolved_source(signed, source, require_generation=True)
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            names = archive.namelist()
            require(len(names) == len(files) and set(names) == set(files)
                    and all(api.sha(archive.read(member)) == files[member] for member in names),
                    "Deployed source differs: " + name)
        if resource(name) in created:
            log("configure-transport", target=name)
            service = ready.PARENT + "/services/" + name.lower()
            require(row["serviceConfig"]["service"] == service, "Unexpected Cloud Run service")
            subprocess.run(["gcloud", "run", "services", "update", name.lower(), "--project=" + ready.P,
                            "--region=us-central1", "--no-invoker-iam-check", "--quiet"],
                           env={**os.environ, "CLOUDSDK_AUTH_ACCESS_TOKEN": token}, check=True)
            require(api.request(token, "https://run.googleapis.com/v2/" + service).get("invokerIamDisabled") is True,
                    "Application-auth transport did not persist: " + name)
        request = Request(f"https://us-central1-{ready.P}.cloudfunctions.net/{name}",
                          b'{"data":{}}', {"Content-Type": "application/json"})
        try:
            with urlopen(request, timeout=30):
                raise RuntimeError("Signed-out invocation succeeded: " + name)
        except HTTPError as error:
            require(error.code == 401 and json.load(error).get("error", {}).get("status") == "UNAUTHENTICATED",
                    "Application authentication was not reached: " + name)
        log("provenance-and-auth-verified", target=name)
    current = api.inventory(token)
    require(set(current) == set(before) | created
            and all(current[k] == v for k, v in before.items() if k not in targets)
            and all(current[k]["state"] == "ACTIVE" for k in targets),
            "Final staging Function inventory differs")
    contents = [{"name": "firestore.rules", "content": rules.read_text()}]
    ruleset = api.request(token, ready.RULES + f"projects/{ready.P}/rulesets", "POST",
                          {"source": {"files": contents}})["name"]
    log("rules-prepared", ruleset=ruleset, rollback=package.RECEIPT["ruleset"])
    require(api.request(token, ready.RULES + ruleset)["source"]["files"] == contents, "Prepared Rules differ")
    rules_baseline(token)
    api.request(token, RELEASE, "PATCH", {
        "release": {"name": f"projects/{ready.P}/releases/cloud.firestore", "rulesetName": ruleset},
        "updateMask": "rulesetName",
    })
    require(api.request(token, RELEASE)["rulesetName"] == ruleset, "Rules release readback differs")
    log("PASS_STAGING_CALLABLES_AND_RULES", ruleset=ruleset, sourceSha=package.SOURCE,
        originalFunctions=len(before), finalFunctions=len(current))


def main(phase, receipt, rules, source):
    for key, expected in {
        "GITHUB_REPOSITORY": api.REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": api.WORKFLOW, "GITHUB_EVENT_NAME": "workflow_dispatch",
        "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": ready.P, "GUARDIAN_RELEASE_APPROVAL": APPROVAL,
        "GUARDIAN_TRANSPORT_APPROVAL": "APPROVE_STAGING_APPLICATION_AUTH_TRANSPORT",
    }.items():
        require(os.environ.get(key) == expected, "Unexpected " + key)
    callables, files = inputs(receipt, rules, source)
    if phase == "deployer":
        deploy(ready.account_guard(f"sandman-practice-deployer@{ready.P}.iam.gserviceaccount.com"), callables, source)
    elif phase == "publisher":
        publish(ready.account_guard(f"sandman-staging-deployer@{ready.P}.iam.gserviceaccount.com"),
                callables, files, rules)
    else:
        require(phase == "baseline", "Unexpected release phase")
        rules_baseline(ready.account_guard(f"sandman-staging-deployer@{ready.P}.iam.gserviceaccount.com"))


if __name__ == "__main__":
    main(sys.argv[1], *map(Path, sys.argv[2:]))
