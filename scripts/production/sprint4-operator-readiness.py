"""Read-only release readiness using the existing authenticated production operator."""
import argparse
import importlib
import io
import json
from pathlib import Path
from urllib.request import urlopen
import zipfile

scope = importlib.import_module("sprint4-expanded-scope")
operator = importlib.import_module("execute-command-center-v1-production")
source = importlib.import_module("sprint3-group-skill-release")
cloud = scope.baseline.cloud
require = scope.require
RULES_ARTIFACT = "2f9c04ad0628eb4f39fafe3308c49f1144ef259976f49cd5c3e1dd86da55b320"
RULES_SHA = "d64698dfc0a9845c25fcb990d4cb262ba6184a7fe23e511e0d436b1d9e1bba22"
CREATES = {"spartanSessionCall", "challengeBlockCall"}


def inputs(baseline_path, rules_path):
    raw = baseline_path.read_bytes()
    approved = scope.prepare(raw)
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        baseline = json.loads(archive.read("receipt.json"))
    require(len(baseline["functions"]["inventory"]) == 132, "Original Function inventory differs")
    targets = baseline["functions"]["targets"]
    require(set(targets) == set(approved["callableSource"]) and
            all(row["operation"] == ("create" if name in CREATES else "update")
                for name, row in targets.items()), "Callable operation scope differs")
    require(cloud.digest(rules_path.read_bytes()) == RULES_ARTIFACT, "Qualified Rules artifact differs")
    with zipfile.ZipFile(rules_path) as archive:
        receipt = json.loads(archive.read("receipt.json"))
        require(receipt["deploymentAuthorized"] is False
                and receipt["baselineSha256"] == baseline["firestore"]["baselineSha256"]
                and receipt["candidateSha256"] == RULES_SHA
                and cloud.digest(archive.read("candidate.firestore.rules")) == RULES_SHA,
                "Qualified Rules bytes or baseline differ")
    return approved, baseline


def permissions(token, endpoint, required):
    granted = operator.api(token, endpoint + ":testIamPermissions", "POST",
                           {"permissions": sorted(required)}).get("permissions", [])
    missing = required - set(granted)
    require(not missing, "Missing effective permissions: " + ", ".join(sorted(missing)))


def inventory(token):
    endpoint = operator.CF + f"projects/{cloud.PROJECT}/locations/-/functions"
    rows = list(cloud.pages(endpoint, "functions", token, 100))
    result = {row["name"]: {"state": row["state"], "updateTime": row.get("updateTime"),
                            "revision": row.get("serviceConfig", {}).get("revision")} for row in rows}
    require(len(result) == len(rows), "Duplicate Function resource")
    return result


def verify(approved, baseline, output):
    result = {"status": "STOP_NO_RETRY", "project": cloud.PROJECT, "site": cloud.SITE,
              "deploymentAuthorized": False, "rulesSha256": RULES_SHA,
              "baselineArtifactSha256": scope.BASELINE_SHA, "archives": {}}
    phase = "authorized production operator authentication"
    try:
        token = operator.operator_token()
        phase = "production Function, Rules and Hosting drift"
        expected_inventory = baseline["functions"]["inventory"]
        require(inventory(token) == expected_inventory, "Production Function inventory drifted")
        ruleset = cloud.get(cloud.RULES + operator.RULE_RELEASE, token)["rulesetName"]
        require(ruleset == baseline["firestore"]["rollbackRuleset"], "Production Rules pointer drifted")
        files = cloud.get(cloud.RULES + ruleset, token)["source"]["files"]
        require(len(files) == 1 and files[0]["name"] == "firestore.rules" and
                cloud.digest(files[0]["content"].encode()) == baseline["firestore"]["baselineSha256"],
                "Rules rollback bytes differ")
        host = cloud.HOST + f"sites/{cloud.SITE}/"
        live = cloud.get(host + "releases?pageSize=1", token)["releases"][0]
        version = live["version"]["name"]
        require(live["name"] == baseline["hosting"]["rollbackRelease"]
                and version == baseline["hosting"]["rollbackVersion"], "Production Hosting release drifted")
        descriptor = cloud.get(cloud.HOST + version, token)
        require(descriptor["status"] == "FINALIZED" and
                cloud.fingerprint(descriptor["config"]) == baseline["hosting"]["configSha256"],
                "Hosting rollback configuration differs")
        manifest = {}
        for row in cloud.pages(cloud.HOST + version + "/files", "files", token, 1000):
            require(row["status"] == "ACTIVE" and row["path"] not in manifest, "Invalid Hosting manifest entry")
            manifest[row["path"]] = row["hash"]
        require(cloud.fingerprint(manifest) == baseline["hosting"]["manifestSha256"], "Hosting manifest drifted")
        result["hostingRollback"] = {
            "version": version, "paths": {name: {"present": name in manifest, "hash": manifest.get(name)}
                                         for name in approved["hostingAssets"]},
        }
        phase = "inherited Hosting dependency contents"
        origin = f"https://{cloud.SITE}.web.app/"
        for path, digest in approved["inheritedHostingDependencies"].items():
            url = origin + path.removeprefix("public/")
            with urlopen(url, timeout=20) as response:
                require(response.url == url and cloud.digest(response.read()) == digest,
                        "Inherited Hosting dependency differs: " + path)
        phase = "production operator and runtime effective permissions"
        operator.verify_identities(token)
        permissions(token, f"https://cloudresourcemanager.googleapis.com/v1/projects/{cloud.PROJECT}", {
            "cloudfunctions.functions.create", "cloudfunctions.functions.update",
            "cloudfunctions.functions.sourceCodeSet", "cloudfunctions.operations.get",
            "run.services.update", "firebasehosting.versions.create",
            "firebasehosting.versions.update", "firebasehosting.releases.create",
        })
        for name, target in baseline["functions"]["targets"].items():
            if target["operation"] != "update":
                continue
            phase = "rollback archive " + name
            endpoint = operator.CF + operator.PARENT + "/functions/" + name
            require(cloud.fingerprint(operator.api(token, endpoint)) == target["configurationSha256"],
                    "Callable configuration drifted: " + name)
            require(target["runtimeIdentity"] == operator.ACCOUNT
                    and target["buildIdentity"] == operator.SERVICE_ACCOUNT,
                    "Callable runtime or build identity differs: " + name)
            permissions(token, endpoint, {"cloudfunctions.functions.sourceCodeGet"})
            signed = operator.api(token, endpoint + ":generateDownloadUrl", "POST", {})["downloadUrl"]
            raw = source.download_resolved_source(signed, target["source"], require_generation=True)
            with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                require(bool(archive.namelist()) and archive.testzip() is None, "Invalid rollback archive: " + name)
            require(cloud.fingerprint(operator.api(token, endpoint)) == target["configurationSha256"],
                    "Callable changed during rollback verification: " + name)
            result["archives"][name] = {"sha256": cloud.digest(raw), "bytes": len(raw), "source": target["source"]}
        phase = "final baseline recheck"
        require(len(result["archives"]) == 5 and inventory(token) == expected_inventory,
                "Incomplete archive verification or Function drift")
        require(cloud.get(cloud.RULES + operator.RULE_RELEASE, token)["rulesetName"] == ruleset and
                cloud.get(host + "releases?pageSize=1", token)["releases"][0]["name"] == live["name"],
                "Rules or Hosting drifted during verification")
        result["status"] = "PASS_READ_ONLY_OPERATOR_QUALIFICATION"
    finally:
        result["lastPhase"] = phase
        output.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("qualified_rules", type=Path)
    parser.add_argument("--output", type=Path, default=Path("sprint4-operator-readiness.json"))
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    approved_scope, live_baseline = inputs(args.baseline, args.qualified_rules)
    if args.offline:
        print("PASS_OFFLINE_INPUTS: seven Functions, 17 Hosting assets, and qualified Rules")
    else:
        verify(approved_scope, live_baseline, args.output)
