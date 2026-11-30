"""Release the reviewed Sprint 4 delta to staging using existing cloud helpers."""
import gzip
import hashlib
import importlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.parse import urlencode
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import zipfile

api = importlib.import_module("command-center-862-release")
P = api.PROJECT
REGION = api.REGION
SHA = "58ebcd5f568ace16689a1209e47d27d54b5ec4b2"
ANCESTOR = "72d5b28a28e53b5866bfea4767dc1785c007f2bd"
TARGETS = ("spartanSessionCall", "challengeBlockCall")
PARENT = f"projects/{P}/locations/{REGION}"
NAMES = {f"{PARENT}/functions/{name}" for name in TARGETS}
MISSING = "public/assets/js/coach-lane-submissions.js"
RULEFILE = "scripts/staging/p0-containment/firestore.rules"
CF = "https://cloudfunctions.googleapis.com/v2/"
RULES = "https://firebaserules.googleapis.com/v1/"
HOST = "https://firebasehosting.googleapis.com/v1beta1/"
RULE_RELEASE = RULES + f"projects/{P}/releases/cloud.firestore"
SITE = HOST + f"sites/{P}"
require = api.require


def log(**entry):
    with Path("sprint4-release.jsonl").open("a") as output:
        output.write(json.dumps(entry, sort_keys=True) + "\n")


def receipt(path, digest):
    data = Path(path).read_bytes()
    require(api.sha(data) == digest, "Protected receipt digest differs")
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = z.namelist()
        require(len(names) == 1 and names[0] in ("sprint4-source-validation.json", "sprint4-live-evidence.json"),
                "Unexpected receipt archive")
        value = json.loads(z.read(names[0]))
    require(value["projectId" if "projectId" in value else "project"] == P and value["applicationSha"] == SHA,
            "Receipt project or source differs")
    return value


def inputs(source_zip, live_zip):
    source = receipt(source_zip, "170ded21bc9a184b4cc7f898560a41d328da45bd51b761970dfe7a9dd7e7aa86")
    live = receipt(live_zip, "d7299dbf0a7f20c365e9ba3ac18e2cab9e157193cbfe86d11d01d07c596be9b6")
    inherited = dict(source["unchangedHostingDependenciesToVerify"])
    assets = dict(source["hostingOverlay"])
    require(source["validationOnly"] is True and live["deploymentAuthorized"] is False
            and source["callableReviewTargets"] == live["absentTargets"] == list(TARGETS)
            and len(live["activeFunctions"]) == 58 and len(set(live["activeFunctions"])) == 58
            and not NAMES.intersection(live["activeFunctions"]) and len(assets) == 13 and MISSING not in assets
            and len(inherited) == 18 and live["hostingDependencies"] == {
                path: "MISSING" if path == MISSING else "MATCH" for path in inherited},
            "Live and source release boundaries differ")
    assets[MISSING] = inherited.pop(MISSING)
    return source, live, assets, inherited


def guard(mode):
    if mode == "package":
        return
    expected = {"GITHUB_REPOSITORY": api.REPO, "GITHUB_REF": "refs/heads/main",
                "GITHUB_WORKFLOW_REF": api.WORKFLOW, "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": P, "SPRINT4_ACTION": "sprint4-staging-deploy",
                "SPRINT4_APPROVAL": "APPROVE_SPRINT4_STAGING_TWO_FUNCTIONS_RULES_FOURTEEN_HOSTING"}
    require(all(os.environ.get(k) == v for k, v in expected.items()), "Protected staging release guard failed")


def get(token, url):
    return api.request(token, url)


def active(token):
    latest = get(token, SITE + "/releases?pageSize=1")["releases"][0]
    return {"release": latest["name"], "version": latest["version"]["name"]}


def baseline(token, live):
    require(active(token) == {k: live["hosting"][k] for k in ("release", "version")}, "Hosting release drift")
    ruleset = get(token, RULE_RELEASE)["rulesetName"]
    require(ruleset == live["firestore"]["ruleset"], "Rules release drift")
    files = get(token, RULES + ruleset)["source"]["files"]
    require(len(files) == 1 and files[0]["name"] == "firestore.rules", "Unexpected live Rules files")
    rules = files[0]["content"].encode()
    require(api.sha(rules) == live["firestore"]["rawSha256"], "Rules bytes differ")
    return rules


def patched_rules(candidate, source, live_rules):
    reviewed = candidate / RULEFILE
    require(source["rulesCandidate"]["path"] == RULEFILE
            and api.sha(reviewed.read_bytes()) == source["rulesCandidate"]["sha256"], "Reviewed Rules bytes differ")
    patch = subprocess.check_output(["git", "-C", candidate, "diff", "--binary", ANCESTOR, SHA, "--", RULEFILE])
    require(patch and patch.count(b"diff --git ") == 1, "Rules delta is not isolated")
    with tempfile.TemporaryDirectory() as folder:
        target = Path(folder) / RULEFILE
        target.parent.mkdir(parents=True)
        target.write_bytes(live_rules)
        subprocess.run(["git", "apply", "--whitespace=nowarn", "-"], cwd=folder, input=patch, check=True)
        return target.read_text()


def package(candidate, assets, directory):
    require(subprocess.check_output(["git", "-C", candidate, "rev-parse", "HEAD"], text=True).strip() == SHA,
            "Wrong Sprint 4 application checkout")
    for path, digest in assets.items():
        require(api.sha((candidate / path).read_bytes()) == digest, "Reviewed Hosting bytes changed: " + path)
    root = candidate / "functions"
    directory.mkdir()
    wanted = set()

    def visit(path):
        path = path.resolve()
        require(path.is_relative_to((root / "lib").resolve()) and path.suffix == ".js", "Unapproved compiled path")
        if path in wanted:
            return
        wanted.add(path)
        for dep in re.findall(r"""require\(["'](\.[^"']+)["']\)""", path.read_text()):
            visit(path.parent / (dep if dep.endswith(".js") else dep + ".js"))

    for name in TARGETS:
        visit(root / "lib/modules/athlete" / (name + ".js"))
    metadata = api.compiled_manifest(json.loads((root / "package.json").read_text()))
    (directory / "package.json").write_text(json.dumps(metadata))
    (directory / "package-lock.json").write_bytes((root / "package-lock.json").read_bytes())
    (directory / "index.cjs").write_text(
        "const admin=require('firebase-admin/app'); if(!admin.getApps().length) admin.initializeApp();\n" +
        "".join(f"exports.{name}=require('./lib/modules/athlete/{name}.js').{name};\n" for name in TARGETS))
    for file in wanted:
        out = directory / file.relative_to(root.resolve())
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(file.read_bytes())
    subprocess.run(["node", "-e", "const a=require('node:assert/strict'),x=require(process.argv[1]);"
                    "a.deepEqual(Object.keys(x),['spartanSessionCall','challengeBlockCall']);"
                    "for(const f of Object.values(x))a.ok(f.__endpoint?.callableTrigger);",
                    str((directory / "index.cjs").resolve())], check=True,
                   env={**os.environ, "NODE_PATH": str((root / "node_modules").resolve())})


def create(token, live, directory):
    previous = api.inventory(token)
    require(set(previous) == set(live["activeFunctions"]), "The reviewed 58-Function inventory differs")
    privileges = {"cloudfunctions.functions.create", "cloudfunctions.functions.sourceCodeSet"}
    endpoint = f"https://cloudresourcemanager.googleapis.com/v1/projects/{P}:testIamPermissions"
    require(privileges <= api.permission_probe(token, endpoint, privileges), "Missing create or source permissions")
    for account in (api.RUNTIME, api.BUILDER):
        act = {"iam.serviceAccounts.actAs"}
        require(act <= api.permission_probe(token, f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{account}:testIamPermissions", act),
                "Existing staging build/runtime actAs denied")
    publisher = json.loads(Path("sprint4-publisher-verified.json").read_text())
    require(publisher == {"runId": os.environ.get("GITHUB_RUN_ID"), "sourceSha": SHA,
                         "hosting": live["hosting"], "firestore": live["firestore"]},
            "Missing same-run verification by the authorized Rules and Hosting publisher")
    Path("sprint4-before.json").write_text(json.dumps(previous))
    bundle = api.zip_source(directory)
    for name in TARGETS:
        log(stage="create-only", target=name)
        upload = api.request(token, CF + PARENT + "/functions:generateUploadUrl", "POST", {"environment": "GEN_2"})
        storage = api.upload_gen2_source(upload, bundle)
        body = {"name": f"{PARENT}/functions/{name}", "environment": "GEN_2",
                "buildConfig": {"runtime": "nodejs22", "entryPoint": name, "source": {"storageSource": storage},
                                "serviceAccount": f"projects/{P}/serviceAccounts/{api.BUILDER}"},
                "serviceConfig": {"serviceAccountEmail": api.RUNTIME, "availableMemory": "256Mi", "availableCpu": "1",
                                  "timeoutSeconds": 60, "maxInstanceCount": 20, "maxInstanceRequestConcurrency": 80,
                                  "ingressSettings": "ALLOW_ALL"},
                "labels": {"sandman-athlete-sprint4": "v1", "sandman-source-sha": SHA}}
        operation = api.request(token, CF + PARENT + "/functions?" + urlencode({"functionId": name}), "POST", body)
        log(stage="create-submitted", operation=operation["name"])
        api.wait_operation(token, operation["name"], body["name"])
    verify_functions(token)


def verify_functions(token):
    old = json.loads(Path("sprint4-before.json").read_text())
    current = api.inventory(token)
    require(len(old) == 58 and len(current) == 60 and set(current) - set(old) == NAMES
            and all(current.get(key) == value for key, value in old.items()), "Existing staging Function changed")
    for resource in NAMES:
        row = get(token, CF + resource)
        require(row["state"] == "ACTIVE" and row["labels"]["sandman-source-sha"] == SHA
                and row["buildConfig"]["entryPoint"] == resource.rsplit("/", 1)[-1]
                and row["serviceConfig"]["serviceAccountEmail"] == api.RUNTIME, "Created target configuration differs")


def prepare_publication(token, candidate, source, live, inherited):
    api.publisher_permissions(token)
    rules = patched_rules(candidate, source, baseline(token, live))
    base_manifest = api.manifest(token, live["hosting"]["version"])
    require(len(base_manifest) == live["hosting"]["fileCount"] and MISSING.removeprefix("public") not in base_manifest,
            "Hosting baseline manifest differs")
    for path, digest in inherited.items():
        served = path.removeprefix("public")
        require(served in base_manifest, "Inherited dependency missing: " + path)
        with urlopen(f"https://{P}.web.app" + served, timeout=25) as response:
            require(response.url.startswith(f"https://{P}.web.app/") and api.sha(response.read()) == digest,
                    "Inherited dependency differs: " + path)
    return rules, base_manifest


def publish(token, candidate, source, live, assets, inherited):
    rules, base_manifest = prepare_publication(token, candidate, source, live, inherited)
    for name in TARGETS:
        log(stage="configure-transport", target=name)
        subprocess.run(["gcloud", "run", "services", "update", name.lower(), "--project=" + P, "--region=" + REGION,
                        "--no-invoker-iam-check", "--quiet"], check=True)
        url = f"https://{REGION}-{P}.cloudfunctions.net/{name}"
        try:
            with urlopen(Request(url, b'{"data":{}}', {"Content-Type": "application/json"}), timeout=30):
                raise RuntimeError("Signed-out callable request unexpectedly succeeded")
        except HTTPError as error:
            require(error.code == 401 and json.load(error).get("error", {}).get("status") == "UNAUTHENTICATED",
                    "Signed-out request did not reach application authentication")
    verify_functions(token)
    bodies, proposed = {}, dict(base_manifest)
    for path, expected in assets.items():
        raw = (candidate / path).read_bytes()
        require(api.sha(raw) == expected, "Overlay bytes differ")
        zipped = gzip.compress(raw, mtime=0)
        digest = api.sha(zipped)
        bodies[digest] = zipped
        proposed[path.removeprefix("public")] = digest
    previous = get(token, HOST + live["hosting"]["version"])
    require(previous["status"] == "FINALIZED", "Rollback version is not finalized")
    log(stage="prepare-rules-and-hosting", rollback=live["hosting"], rulesRollback=live["firestore"]["ruleset"])
    ruleset = api.request(token, RULES + f"projects/{P}/rulesets", "POST",
                          {"source": {"files": [{"name": "firestore.rules", "content": rules}]}})["name"]
    require(re.fullmatch(rf"projects/{P}/rulesets/[A-Za-z0-9_-]+", ruleset)
            and get(token, RULES + ruleset)["source"]["files"] == [{"name": "firestore.rules", "content": rules}],
            "Prepared Rules differ")
    version = api.request(token, SITE + "/versions", "POST", {"config": previous["config"]})["name"]
    require(re.fullmatch(rf"sites/{P}/versions/[A-Za-z0-9_-]+", version), "Unexpected Hosting version")
    log(stage="prepared-resources", ruleset=ruleset, version=version)
    items = list(proposed.items())
    for offset in range(0, len(items), 900):
        chunk = dict(items[offset:offset + 900])
        populated = api.request(token, HOST + version + ":populateFiles", "POST", {"files": chunk})
        requested = populated.get("uploadRequiredHashes", [])
        if requested:
            upload = f"https://upload-firebasehosting.googleapis.com/upload/{version}/files"
            require(populated["uploadUrl"].rstrip("/") == upload and set(requested) <= set(bodies) & set(chunk.values()),
                    "Unapproved Hosting upload request")
            for digest in requested:
                api.request(token, upload + "/" + digest, "POST", bodies[digest], True)
    require(api.manifest(token, version) == proposed, "Prepared Hosting manifest differs")
    finalized = api.request(token, HOST + version + "?update_mask=status", "PATCH", {"status": "FINALIZED"})
    require(finalized["status"] == "FINALIZED" and get(token, HOST + version)["config"] == previous["config"]
            and api.manifest(token, version) == proposed, "Finalized Hosting differs")
    baseline(token, live)
    verify_functions(token)
    log(stage="activate-rules", ruleset=ruleset)
    result = api.request(token, RULE_RELEASE, "PATCH", {"release": {"name": f"projects/{P}/releases/cloud.firestore",
                         "rulesetName": ruleset}, "updateMask": "rulesetName"})
    require(result["rulesetName"] == ruleset, "Unexpected Rules publication")
    require(active(token)["version"] == live["hosting"]["version"], "Hosting drift before publication")
    log(stage="publish-hosting", version=version)
    hosting = api.request(token, SITE + "/releases?" + urlencode({"versionName": version}), "POST", {})["name"]
    require(active(token) == {"release": hosting, "version": version} and api.manifest(token, version) == proposed
            and get(token, RULE_RELEASE)["rulesetName"] == ruleset, "Published state differs")
    verify_functions(token)
    log(status="DEPLOYED_PENDING_AUTHENTICATED_ACCEPTANCE", functionCount=60, hosting=hosting,
        hostingVersion=version, ruleset=ruleset, assets=len(assets))


if __name__ == "__main__":
    mode, source_zip, live_zip, checkout, package_path = sys.argv[1:]
    guard(mode)
    source, live, assets, inherited = inputs(source_zip, live_zip)
    candidate, directory = Path(checkout), Path(package_path)
    if mode == "package":
        package(candidate, assets, directory)
    elif mode == "verify-publisher":
        prepare_publication(api.token(), candidate, source, live, inherited)
        Path("sprint4-publisher-verified.json").write_text(json.dumps({
            "runId": os.environ["GITHUB_RUN_ID"], "sourceSha": SHA,
            "hosting": live["hosting"], "firestore": live["firestore"],
        }))
        log(stage="publisher-baseline-verified", hosting=live["hosting"], firestore=live["firestore"])
    elif mode == "create":
        create(api.token(), live, directory)
    elif mode == "publish":
        publish(api.token(), candidate, source, live, assets, inherited)
    else:
        raise SystemExit("Unsupported release operation")
