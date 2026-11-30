"""Capture the live production rollback baseline for the verified Sprint 4 scope."""
import importlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "staging"))
cloud = importlib.import_module("command-center-v1-production-preflight")
guardian = importlib.import_module("sprint4-guardian-package")
parent = importlib.import_module("sprint4-parent-hosting")
require = cloud.require
SPARTAN = "58ebcd5f568ace16689a1209e47d27d54b5ec4b2"
ARTIFACT_SHA = "19901c549150be1887dde1aa816614088978af63e2a27da6aba95bf0aecf8ad5"
WORKFLOW = ".github/workflows/sprint4-production-preflight.yml"
TARGETS = set(guardian.TARGETS) | {"challengeBlockCall"}
OUT = Path("sprint4-production-evidence")


def git(*args):
    return subprocess.check_output(["git", *args])


def evidence(receipt):
    raw = receipt.read_bytes()
    require(cloud.digest(raw) == ARTIFACT_SHA, "Staging acceptance artifact digest differs")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        release = [json.loads(line) for line in archive.read("guardian-release.jsonl").splitlines()]
        acceptance = json.loads(archive.read("sprint4-parent-acceptance.json"))
    require(release[-1]["stage"] == "PASS_STAGING_CALLABLES_AND_RULES"
            and release[-1]["sourceSha"] == guardian.SOURCE
            and release[-1]["originalFunctions"] == 60 and release[-1]["finalFunctions"] == 63
            and {row["target"] for row in release if row["stage"] == "provenance-and-auth-verified"}
            == set(guardian.TARGETS), "Staging publication evidence differs")
    require(acceptance["status"] == "PASS" and acceptance["project"] == guardian.RECEIPT["project"]
            and sorted(row["width"] for row in acceptance["viewports"]) == [390, 1280]
            and all(row["english"] == row["spanish"] == "PASS" and row["fits"] and row["gold"]
                    and row["value"] == 1 and row["max"] == 40 for row in acceptance["viewports"]),
            "Staging Parent acceptance evidence differs")
    return {"run": 46500363549, "artifact": 15418436710, "sha256": ARTIFACT_SHA,
            "guardianRuleset": release[-1]["ruleset"]}


def source_scope():
    manifest = json.loads(git("show", "7ed3fa7321e822eb05acf05d85b7367c3d808f09:scripts/staging/approved-exact-sha-releases.json"))
    approved = manifest["sprint4-pr898-58ebcd5"]
    spartan = {path: approved["changedFileSha256"][path] for path in approved["hostingFiles"]}
    dependency = "public/assets/js/coach-lane-submissions.js"
    inherited = approved["baselineDependencySha256"].copy()
    spartan[dependency] = inherited.pop(dependency)
    require(len(spartan) == 14 and len(inherited) == 17, "Spartan Hosting scope differs")
    assets = {path.removeprefix("public"): {"sha": SPARTAN, "sha256": digest}
              for path, digest in spartan.items()}
    require(set(parent.FILES) & assets.keys() ==
            {"/parent/my-athlete/index.html", "/parent/my-athlete/my-athlete.js"},
            "Unexpected Parent Hosting overlap")
    for path in parent.FILES:
        assets[path] = {"sha": parent.SHA, "sha256": cloud.digest(git("show", parent.SHA + ":public" + path))}
    require(len(assets) == 15, "Hosting scope differs")
    for path, row in assets.items():
        require(cloud.digest(git("show", row["sha"] + ":public" + path)) == row["sha256"],
                "Pinned Hosting fingerprint differs: " + path)
    return assets, inherited


def run(receipt, offline=False):
    staging = evidence(receipt)
    assets, inherited = source_scope()
    record = {"status": "PASS_OFFLINE_SCOPE", "deploymentAuthorized": False, "project": cloud.PROJECT,
              "site": cloud.SITE, "stagingEvidence": staging,
              "source": {"spartan": SPARTAN, "guardian": guardian.SOURCE, "parent": parent.SHA},
              "hostingAssets": assets, "inheritedHostingDependencies": inherited,
              "callableSource": {name: guardian.SOURCE if name in guardian.TARGETS else SPARTAN
                                 for name in sorted(TARGETS)}}
    if offline:
        print(json.dumps(record, indent=2))
        return
    for key, expected in {
        "GITHUB_REPOSITORY": cloud.REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": cloud.REPO + "/" + WORKFLOW + "@refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": cloud.PROJECT,
    }.items():
        require(os.environ.get(key) == expected, "Unexpected " + key)
    OUT.mkdir(exist_ok=False)
    record["status"] = "STOP_NO_RETRY"
    phase = "production project identity"
    try:
        token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
        project = cloud.get(f"https://firebase.googleapis.com/v1beta1/projects/{cloud.PROJECT}", token)
        require(project["projectId"] == cloud.PROJECT and str(project["projectNumber"]) == cloud.NUMBER,
                "Unexpected production project")
        phase = "live Functions and immutable source pointers"
        rows = list(cloud.pages(f"https://cloudfunctions.googleapis.com/v2/projects/{cloud.PROJECT}/locations/-/functions",
                                "functions", token, 100))
        inventory = {row["name"]: {"state": row["state"], "updateTime": row.get("updateTime"),
                                   "revision": row.get("serviceConfig", {}).get("revision")} for row in rows}
        require(inventory and len(rows) == len(inventory), "Incomplete Function inventory")
        targets = {}
        for row in rows:
            name = row["name"].rsplit("/", 1)[-1]
            if name not in TARGETS:
                continue
            require(name not in targets and row["name"] ==
                    f"projects/{cloud.PROJECT}/locations/us-central1/functions/{name}"
                    and row["environment"] == "GEN_2" and row["state"] == "ACTIVE",
                    "Production callable requires reconciliation: " + name)
            build, service = row["buildConfig"], row["serviceConfig"]
            source = build["sourceProvenance"]["resolvedStorageSource"]
            require(build["entryPoint"] == name and str(source["generation"]).isdigit()
                    and int(source["generation"]) > 0 and source["bucket"] and source["object"],
                    "Missing immutable rollback pointer: " + name)
            targets[name] = {"operation": "update", "runtime": build["runtime"],
                             "runtimeIdentity": service["serviceAccountEmail"], "buildIdentity": build.get("serviceAccount"),
                             "source": source, "configurationSha256": cloud.fingerprint(row)}
        for name in TARGETS - targets.keys():
            targets[name] = {"operation": "create"}
        record["functions"] = {"inventory": inventory, "targets": targets}
        phase = "deployed Firestore Rules"
        release = cloud.get(f"{cloud.RULES}projects/{cloud.PROJECT}/releases/cloud.firestore", token)
        ruleset = release["rulesetName"]
        require(re.fullmatch(rf"projects/{cloud.PROJECT}/rulesets/[A-Za-z0-9_-]+", ruleset), "Wrong Rules project")
        files = cloud.get(cloud.RULES + ruleset, token)["source"]["files"]
        require(len(files) == 1 and files[0]["name"] == "firestore.rules", "Unexpected Rules source shape")
        live = files[0]["content"].encode()
        (OUT / "rollback.firestore.rules").write_bytes(live)
        record["firestore"] = {"rollbackRuleset": ruleset, "baselineSha256": cloud.digest(live)}
        phase = "active and finalized Hosting rollback baseline"
        release = cloud.get(f"{cloud.HOST}sites/{cloud.SITE}/releases?pageSize=1", token)["releases"][0]
        version = release["version"]["name"]
        require(re.fullmatch(rf"sites/{cloud.SITE}/versions/[A-Za-z0-9_-]+", version)
                and re.fullmatch(rf"sites/{cloud.SITE}/releases/[0-9]+", release["name"]), "Wrong Hosting site")
        config = cloud.get(cloud.HOST + version, token)
        require(config["status"] == "FINALIZED", "Hosting rollback version is not finalized")
        manifest = {}
        for item in cloud.pages(cloud.HOST + version + "/files", "files", token, 1000):
            path, digest = item["path"], item["hash"]
            require(path.startswith("/") and path not in manifest and re.fullmatch(r"[0-9a-f]{64}", digest)
                    and item["status"] == "ACTIVE", "Invalid Hosting manifest item")
            manifest[path] = digest
        require(set(cloud.ENTRYPOINTS.values()) <= manifest.keys(), "Production OS entry point missing")
        record["hosting"] = {"rollbackRelease": release["name"], "rollbackVersion": version,
                             "configSha256": cloud.fingerprint(config["config"]),
                             "manifestSha256": cloud.fingerprint(manifest), "fileCount": len(manifest),
                             "rollbackOverlayHashes": {path: manifest.get(path) for path in assets}}
        record["status"] = "PASS_READ_ONLY_BASELINE"
    except RuntimeError as error:
        record["blocker"] = str(error)
        raise
    finally:
        record["lastPhase"] = phase
        (OUT / "receipt.json").write_text(json.dumps(record, indent=2, sort_keys=True) + "\n")


if __name__ == "__main__":
    run(Path(sys.argv[1]), sys.argv[2:] == ["--offline"])
