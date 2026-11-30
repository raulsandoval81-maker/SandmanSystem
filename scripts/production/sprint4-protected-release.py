"""Build and execute the approved Sprint 4 production release with the existing operator."""
import argparse
import importlib
import io
import json
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import Request
from urllib.parse import urlencode
import zipfile

readiness = importlib.import_module("sprint4-operator-readiness")
operator = readiness.operator
cloud = readiness.cloud
scope = readiness.scope
stage = importlib.import_module("sprint4-staging-release")
guardian = importlib.import_module("sprint4-guardian-package")
require = readiness.require
WORKFLOW = ".github/workflows/sprint4-production-execution-approval.yml"
OPERATOR_SHA = "69c9e046fc21e2d5b57c563d9534f7915cad5e99e6a2a17f8091716111ee8001"
GUARDIAN_READINESS_SHA = "fee3186bf030569a237d5ae4110a4f6ac5ae500dfea4ffb9d96725b1086db8af"


def files(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names = archive.namelist()
        require(len(names) == len(set(names)) and archive.testzip() is None,
                "Invalid callable package member inventory")
        return {name: cloud.digest(archive.read(name)) for name in names}


def scoped_assets(approved):
    assets = {path: scope.baseline.git("show", row["sha"] + ":public" + path)
              for path, row in approved["hostingAssets"].items()}
    require(len(assets) == 17 and all(cloud.digest(raw) == approved["hostingAssets"][path]["sha256"]
                                     for path, raw in assets.items()), "Hosting source differs")
    return assets


def prepare(baseline_path, rules_path, preflight, guardian_ready, guardian_tree, spartan_tree, output):
    approved, _ = readiness.inputs(baseline_path, rules_path)
    scoped_assets(approved)
    require(cloud.digest(guardian_ready.read_bytes()) == GUARDIAN_READINESS_SHA,
            "Guardian package evidence digest differs")
    with zipfile.ZipFile(guardian_ready) as archive:
        known = json.loads(archive.read("sprint4-guardian-package.json"))
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        guardian_dir, spartan_dir = root / "guardian", root / "spartan"
        actual = guardian.prepare(guardian_tree, preflight, guardian_dir)
        require(actual == known, "Guardian package no longer matches approved staging bytes")
        stage.package(spartan_tree, {}, spartan_dir)
        bundles = {"guardian": operator.staging.zip_source(guardian_dir),
                   "spartan": operator.staging.zip_source(spartan_dir)}
    output.mkdir(exist_ok=False)
    for name, raw in bundles.items():
        (output / (name + ".zip")).write_bytes(raw)
    record = {"rulesSha256": readiness.RULES_SHA, "operatorReceiptSha256": OPERATOR_SHA,
              "scope": approved,
              "bundles": {name: {"sha256": cloud.digest(raw), "files": files(raw)}
                          for name, raw in bundles.items()}}
    (output / "manifest.json").write_text(json.dumps(record, indent=2, sort_keys=True) + "\n")


def approval(run_id, output):
    require(run_id.isdecimal(), "Invalid protected run ID")
    prefix = f"repos/{cloud.REPO}/actions/runs/{run_id}"
    run = json.loads(operator.command("gh", "api", prefix))
    head = operator.command("git", "rev-parse", "HEAD")
    require(run["path"] == WORKFLOW and run["event"] == "workflow_dispatch"
            and run["run_attempt"] == 1 and run["head_branch"] == "main"
            and run["conclusion"] == "success" and run["repository"]["full_name"] == cloud.REPO
            and run["head_sha"] == head
            and not operator.command("git", "status", "--porcelain", "--untracked-files=no"),
            "Protected approval does not cover this clean checkout")
    jobs = json.loads(operator.command("gh", "api", prefix + "/attempts/1/jobs"))["jobs"]
    require({row["name"]: row["conclusion"] for row in jobs} == {"package": "success", "approve": "success"},
            "Exact package and protected approval jobs did not succeed")
    operator.command("gh", "run", "download", run_id, "--repo", cloud.REPO,
                     "--name", "sprint4-production-operator-package-" + run_id, "--dir", str(output))


def released_source(token, endpoint, expected):
    row = operator.api(token, endpoint)
    build = row["buildConfig"]["build"]
    require(re.fullmatch(r"projects/(?:sandmandashboard|889326401061)/locations/us-central1/builds/[\w-]+", build),
            "Unexpected release Cloud Build reference")
    actual_build = operator.api(token, "https://cloudbuild.googleapis.com/v1/" + build)
    require(actual_build["status"] == "SUCCESS"
            and actual_build["serviceAccount"].endswith("/serviceAccounts/" + operator.ACCOUNT),
            "Actual build identity differs from reviewed production identity")
    resolved = row["buildConfig"]["sourceProvenance"]["resolvedStorageSource"]
    signed = operator.api(token, endpoint + ":generateDownloadUrl", "POST", {})["downloadUrl"]
    raw = readiness.source.download_resolved_source(signed, resolved, require_generation=True)
    require(files(raw) == expected, "Served callable source does not match approved package")


def transport(row, name):
    url = f"https://{operator.REGION}-{cloud.PROJECT}.cloudfunctions.net/{name}"
    require(row["url"] == url, "Unapproved callable URL")
    try:
        with operator.build_opener(operator.NoRedirect).open(
            Request(url, b'{"data":{}}', {"Content-Type": "application/json"}), timeout=30
        ):
            raise RuntimeError("Signed-out callable request unexpectedly succeeded")
    except HTTPError as error:
        require(error.code == 401 and json.load(error).get("error", {}).get("status") == "UNAUTHENTICATED",
                "Callable did not enforce application authentication")


def update(token, name, bundle, reference, journal):
    resource = operator.PARENT + "/functions/" + name
    endpoint = operator.CF + resource
    before = operator.api(token, endpoint)
    require(cloud.fingerprint(before) == reference["configurationSha256"], "Callable drifted: " + name)
    upload = operator.api(token, operator.CF + operator.PARENT + "/functions:generateUploadUrl",
                          "POST", {"environment": "GEN_2"})
    storage = operator.staging.upload_gen2_source(upload, bundle)
    require(cloud.fingerprint(operator.api(token, endpoint)) == reference["configurationSha256"],
            "Callable drifted before update: " + name)
    op = operator.api(token, endpoint + "?updateMask=buildConfig.source", "PATCH", {
        "name": resource, "buildConfig": {"source": {"storageSource": storage}},
    })["name"]
    require(re.fullmatch(re.escape(operator.PARENT) + r"/operations/[\w-]+", op), "Unexpected Function operation")
    journal(target=name, operation=op)
    for _ in range(120):
        state = operator.api(token, operator.CF + op)
        if state.get("done"):
            require("error" not in state and state.get("response", {}).get("name") == resource,
                    "Source-only update failed: " + name)
            break
        time.sleep(5)
    else:
        raise RuntimeError("Source-only update timed out: " + name)
    after = operator.api(token, endpoint)
    scoped = importlib.import_module("sprint4-guardian-release")
    require(after["state"] == "ACTIVE" and scoped.configuration(after) == scoped.configuration(before)
            and after["serviceConfig"]["revision"] != before["serviceConfig"]["revision"],
            "Updated callable configuration or revision differs: " + name)


def retain_rollback(token, baseline, receipt, directory):
    directory.mkdir(mode=0o700, exist_ok=False)
    for name, reference in receipt["archives"].items():
        target = baseline["functions"]["targets"][name]
        require(reference["source"] == target["source"], "Rollback source pointer differs: " + name)
        endpoint = operator.CF + operator.PARENT + "/functions/" + name
        require(cloud.fingerprint(operator.api(token, endpoint)) == target["configurationSha256"],
                "Callable drifted before rollback retention: " + name)
        signed = operator.api(token, endpoint + ":generateDownloadUrl", "POST", {})["downloadUrl"]
        raw = readiness.source.download_resolved_source(signed, reference["source"], require_generation=True)
        require(len(raw) == reference["bytes"] and cloud.digest(raw) == reference["sha256"],
                "Rollback archive disagrees with passing operator receipt: " + name)
        (directory / (name + ".zip")).write_bytes(raw)


def release(args):
    approved, baseline = readiness.inputs(args.baseline, args.qualified_rules)
    raw = args.operator_receipt.read_bytes()
    require(cloud.digest(raw) == OPERATOR_SHA, "Passing operator receipt digest differs")
    receipt = json.loads(raw)
    targets = baseline["functions"]["targets"]
    require(receipt["status"] == "PASS_READ_ONLY_OPERATOR_QUALIFICATION" and
            set(receipt["archives"]) == set(targets) - readiness.CREATES and
            set(receipt["hostingRollback"]["paths"]) == set(approved["hostingAssets"]),
            "Passing operator receipt scope differs")
    assets = scoped_assets(approved)
    with zipfile.ZipFile(args.qualified_rules) as archive:
        rules = archive.read("candidate.firestore.rules").decode()
    with tempfile.TemporaryDirectory() as folder:
        directory = Path(folder)
        approval(args.approval_run, directory)
        manifest = json.loads((directory / "manifest.json").read_text())
        require(manifest["scope"] == approved and manifest["rulesSha256"] == readiness.RULES_SHA
                and manifest["operatorReceiptSha256"] == OPERATOR_SHA, "Protected package manifest differs")
        bundles = {}
        for name in ("guardian", "spartan"):
            bundle = (directory / (name + ".zip")).read_bytes()
            require(manifest["bundles"][name] == {"sha256": cloud.digest(bundle), "files": files(bundle)},
                    "Protected callable package bytes differ")
            bundles[name] = bundle

    with args.journal.open("x") as log:
        def journal(**fields):
            log.write(json.dumps(fields, sort_keys=True) + "\n")
            log.flush()

        token = operator.operator_token()
        original = baseline["functions"]["inventory"]
        require(readiness.inventory(token) == original, "Function inventory drifted before mutation")
        operator.gate.verify_rollback(token, baseline)
        operator.verify_identities(token)
        rollback = args.journal.with_suffix(".rollback")
        retain_rollback(token, baseline, receipt, rollback)
        journal(stage="retained-pinned-rollback-archives", count=len(receipt["archives"]))
        require(readiness.inventory(token) == original, "Function inventory changed while retaining rollback")
        operator.gate.verify_rollback(token, baseline)
        approved_names = {operator.PARENT + "/functions/" + name for name in targets}
        created_names = {operator.PARENT + "/functions/" + name for name in readiness.CREATES}
        journal(stage="authorized-operator-start", approvalRun=args.approval_run)
        for name, target in targets.items():
            resource = operator.PARENT + "/functions/" + name
            endpoint = operator.CF + resource
            package_name = "spartan" if name == "challengeBlockCall" else "guardian"
            bundle = bundles[package_name]
            journal(stage=target["operation"], target=name)
            if target["operation"] == "create":
                operator.create(token, name, bundle, journal, labels={
                    "sandman-athlete-sprint4": "v1", "sandman-source-sha": approved["callableSource"][name],
                })
            else:
                update(token, name, bundle, target, journal)
            released_source(token, endpoint, manifest["bundles"][package_name]["files"])
            transport(operator.api(token, endpoint), name)
            journal(stage="verified", target=name)

        def preserve():
            current = readiness.inventory(token)
            require(set(current) == set(original) | created_names
                    and all(current[name] == old for name, old in original.items() if name not in approved_names)
                    and all(current[name]["state"] == "ACTIVE" for name in approved_names),
                    "Unrelated Function inventory changed")

        preserve()
        operator.publish(token, baseline, rules, assets, journal, preserve)
        preserve()
        for path, expected in assets.items():
            url = "https://sandman-main.web.app" + path
            with operator.build_opener(operator.NoRedirect).open(url, timeout=25) as response:
                require(response.read() == expected, "Published Hosting asset differs: " + path)
        journal(status="PASS_PRODUCTION_DEPLOYMENT_PENDING_AUTHENTICATED_ACCEPTANCE",
                finalFunctionCount=len(original) + len(created_names))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    pack = sub.add_parser("prepare")
    for name in ("baseline_path", "rules_path", "preflight", "guardian_ready", "guardian_tree", "spartan_tree", "output"):
        pack.add_argument(name, type=Path)
    deploy = sub.add_parser("release")
    for name in ("baseline", "qualified_rules", "operator_receipt", "journal"):
        deploy.add_argument(name, type=Path)
    deploy.add_argument("approval_run")
    args = parser.parse_args()
    if args.action == "prepare":
        prepare(args.baseline_path, args.rules_path, args.preflight, args.guardian_ready,
                args.guardian_tree, args.spartan_tree, args.output)
    else:
        release(args)
