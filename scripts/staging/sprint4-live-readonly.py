"""Capture staging release facts without updating Functions, Rules, Hosting or IAM."""
import hashlib
import importlib
import io
import json
import os
from pathlib import Path
import sys
from urllib.error import HTTPError
from urllib.request import urlopen
import zipfile

api = importlib.import_module("command-center-862-release")
project = api.PROJECT
region = api.REGION
source = "58ebcd5f568ace16689a1209e47d27d54b5ec4b2"
targets = ["spartanSessionCall", "challengeBlockCall"]
receipt_sha = "170ded21bc9a184b4cc7f898560a41d328da45bd51b761970dfe7a9dd7e7aa86"

for key, expected in {"GITHUB_REPOSITORY": api.REPO, "GITHUB_REF": "refs/heads/main",
                      "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_WORKFLOW_REF": api.WORKFLOW,
                      "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": project}.items():
    api.require(os.environ.get(key) == expected, "Unexpected staging boundary: " + key)

raw = Path(sys.argv[1]).read_bytes()
api.require(hashlib.sha256(raw).hexdigest() == receipt_sha, "Invalid Sprint 4 validation receipt")
with zipfile.ZipFile(io.BytesIO(raw)) as archive:
    api.require(archive.namelist() == ["sprint4-source-validation.json"], "Unexpected receipt inventory")
    receipt = json.loads(archive.read(archive.namelist()[0]))
api.require(receipt["applicationSha"] == source and receipt["projectId"] == project
            and receipt["validationOnly"] is True and receipt["callableReviewTargets"] == targets
            and len(receipt["hostingOverlay"]) == 13, "Unreviewed candidate scope")
token = api.token()
parent = f"projects/{project}/locations/{region}"
functions = api.paged(token, f"https://cloudfunctions.googleapis.com/v2/projects/{project}/locations/-/functions", "functions")
relevant = {}
for row in functions:
    name = row["name"].rsplit("/", 1)[-1]
    if name in targets:
        relevant[name] = {"name": row["name"], "state": row.get("state"),
                          "revision": row.get("serviceConfig", {}).get("revision"),
                          "runtimeIdentity": row.get("serviceConfig", {}).get("serviceAccountEmail"),
                          "buildIdentity": row.get("buildConfig", {}).get("serviceAccount")}
rules_root = f"https://firebaserules.googleapis.com/v1/projects/{project}"
ruleset = api.request(token, rules_root + "/releases/cloud.firestore")["rulesetName"]
api.require(ruleset.startswith(f"projects/{project}/rulesets/"), "Unexpected Rules pointer")
rules = api.request(token, "https://firebaserules.googleapis.com/v1/" + ruleset)["source"]["files"]
api.require(len(rules) == 1 and rules[0]["name"] == "firestore.rules", "Unexpected Rules source")
site = f"https://firebasehosting.googleapis.com/v1beta1/sites/{project}"
hosting = api.request(token, site + "/releases?pageSize=1")["releases"][0]
version = hosting["version"]["name"]
api.require(version.startswith(f"sites/{project}/versions/"), "Unexpected Hosting pointer")
manifest = api.manifest(token, version)
dependencies = {}
for path, digest in receipt["unchangedHostingDependenciesToVerify"].items():
    api.require(path.startswith("public/") and ".." not in path, "Invalid Hosting dependency path")
    served = path.removeprefix("public")
    if served not in manifest:
        dependencies[path] = "MISSING"
        continue
    try:
        with urlopen(f"https://{project}.web.app" + served, timeout=25) as response:
            api.require(response.url.startswith(f"https://{project}.web.app/"), "Dependency redirected off staging")
            dependencies[path] = "MATCH" if hashlib.sha256(response.read()).hexdigest() == digest else "DIFFERS"
    except HTTPError as error:
        dependencies[path] = f"HTTP_{error.code}"
output = {
    "project": project, "applicationSha": source, "deploymentAuthorized": False,
    "activeFunctions": sorted(row["name"] for row in functions), "callableTargets": relevant,
    "absentTargets": [target for target in targets if target not in relevant],
    "firestore": {"ruleset": ruleset, "rawSha256": hashlib.sha256(rules[0]["content"].encode()).hexdigest()},
    "hosting": {"release": hosting["name"], "version": version, "fileCount": len(manifest)},
    "hostingDependencies": dependencies,
}
Path("sprint4-live-evidence.json").write_text(json.dumps(output, indent=2, sort_keys=True) + "\n")
print(json.dumps(output))
