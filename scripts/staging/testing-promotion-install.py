"""Create-only backend release for the approved staging Testing and Promotion slice."""
import importlib, json, os, subprocess, sys
from pathlib import Path
from urllib.error import HTTPError

api = importlib.import_module("command-center-862-release")
PROJECT, REGION = "sandman-combat-staging", "us-central1"
RUNTIME = "sandman-wrestling-runtime@" + PROJECT + ".iam.gserviceaccount.com"
BUILDER = "sandman-practice-build@" + PROJECT + ".iam.gserviceaccount.com"
SOURCE = "d38a917752f38b6f52989a5527a6d091c1bc9ea2"
PARENT = f"projects/{PROJECT}/locations/{REGION}"
CF = "https://cloudfunctions.googleapis.com/v2/"
FUNCTIONS = {
    "scheduleTesting": "scheduleTesting",
    "startTesting": "startTesting",
    "finalizeTestingSession": "finalizeTestingSession",
    "retestAthlete": "retestAthlete",
    "promoteTier": "promotion/promoteTierAction",
}
RECEIPT = Path("testing-promotion-install-receipt.json")
APPROVAL = "APPROVE_TESTING_PROMOTION_ONLY_ON_STAGING"
require = api.require


def package(src, out):
    require(subprocess.check_output(["git", "-C", src, "rev-parse", "HEAD"], text=True).strip() == SOURCE, "Wrong reviewed source")
    fn = src / "functions"
    out.mkdir(mode=0o700)
    lib = out / "lib"
    lib.mkdir()
    for f in sorted((fn / "lib").rglob("*.js")):
        require(f.is_file() and not f.is_symlink() and f.resolve().is_relative_to((fn / "lib").resolve()), "Invalid source path")
        rel = f.relative_to(fn / "lib")
        dest = lib / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(f.read_bytes())
    for module in FUNCTIONS.values():
        require((lib / "modules" / (module + ".js")).is_file(), "Compiled module missing: " + module)
    pkg = api.compiled_manifest(json.loads((fn / "package.json").read_text()))
    (out / "package.json").write_text(json.dumps(pkg, sort_keys=True) + "\n")
    (out / "package-lock.json").write_bytes((fn / "package-lock.json").read_bytes())
    lines = ["require('firebase-admin/app').initializeApp();"]
    for name, module in FUNCTIONS.items():
        lines.append(f"exports.{name} = require('./lib/modules/{module}.js').{name};")
    (out / "index.cjs").write_text("\n".join(lines) + "\n")


def guard(create):
    expected = {
        "GITHUB_REPOSITORY": api.REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_WORKFLOW_REF": api.WORKFLOW,
        "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": PROJECT, "CONFIRM_SOURCE": SOURCE,
        "INSTALL_ACTION": "testing-promotion-install" if create else "testing-promotion-install-check",
    }
    require(all(os.getenv(k) == v for k, v in expected.items()), "Protected staging guard failed")
    require(os.getenv("INSTALL_APPROVAL", "") == (APPROVAL if create else ""), "Wrong install approval")


def absent(token, name):
    for url in (CF + PARENT + "/functions/" + name, "https://run.googleapis.com/v2/" + PARENT + "/services/" + name.lower()):
        try:
            api.request(token, url)
        except HTTPError as e:
            if e.code != 404:
                raise
        else:
            raise RuntimeError("Create-only target already exists: " + name)


def snapshot(token):
    current = api.inventory(token)
    require(len(current) > 20, "Incomplete staging function inventory")
    require(not any(k.rsplit("/", 1)[-1] in FUNCTIONS for k in current), "One of the approved names already exists")
    for name in FUNCTIONS:
        absent(token, name)
    return current


def permissions(token):
    need = {"cloudfunctions.functions.create", "cloudfunctions.functions.sourceCodeSet", "cloudfunctions.operations.get"}
    have = api.permission_probe(token, "https://cloudresourcemanager.googleapis.com/v1/projects/" + PROJECT + ":testIamPermissions", need)
    require(need <= have, "Missing staging creation permissions: " + ", ".join(sorted(need-have)))
    for account in (RUNTIME, BUILDER):
        url = "https://iam.googleapis.com/v1/projects/-/serviceAccounts/" + account + ":testIamPermissions"
        require("iam.serviceAccounts.actAs" in api.permission_probe(token, url, {"iam.serviceAccounts.actAs"}),
                "Missing existing staging actAs for " + account)


def execute(create, src):
    guard(create)
    token = api.token()
    before = snapshot(token)
    permissions(token)
    receipt = {"project": PROJECT, "pinnedSource": SOURCE, "planned": list(FUNCTIONS), "created": {}, "existingCount": len(before), "phase": "preflight-passed"}
    RECEIPT.write_text(json.dumps(receipt, indent=2) + "\n")
    print("PASS: staging target absence and existing create permissions confirmed.", flush=True)
    if not create:
        return
    require(not (src / "node_modules").exists(), "Dependency cache must not ship")
    archive = api.zip_source(src)
    receipt["archiveSha256"] = api.sha(archive)
    upload = api.request(token, CF + PARENT + "/functions:generateUploadUrl", "POST", {"environment": "GEN_2"})
    storage = api.upload_gen2_source(upload, archive)
    for name in FUNCTIONS:
        absent(token, name)
        target = PARENT + "/functions/" + name
        service = PARENT + "/services/" + name.lower()
        body = {
            "name": target, "environment": "GEN_2",
            "buildConfig": {"runtime": "nodejs22", "entryPoint": name, "source": {"storageSource": storage},
                            "serviceAccount": f"projects/{PROJECT}/serviceAccounts/{BUILDER}"},
            "serviceConfig": {"serviceAccountEmail": RUNTIME, "availableMemory": "256Mi",
                              "timeoutSeconds": 60, "maxInstanceCount": 2},
            "labels": {"sandman-release": "testing-promotion-1012"},
        }
        op = api.request(token, CF + PARENT + "/functions?functionId=" + name, "POST", body)
        receipt["created"][name] = {"operation": op["name"], "state": "submitted"}
        RECEIPT.write_text(json.dumps(receipt, indent=2) + "\n")
        api.wait_operation(token, op["name"], target)
        f = api.request(token, CF + target)
        sc = f.get("serviceConfig", {})
        require(f.get("state") == "ACTIVE" and sc.get("service") == service and
                sc.get("serviceAccountEmail") == RUNTIME and f["buildConfig"]["entryPoint"] == name,
                "New staging function did not match its reviewed config")
        receipt["created"][name].update(state="ACTIVE", revision=sc["revision"])
        RECEIPT.write_text(json.dumps(receipt, indent=2) + "\n")
        print("Created private staging function " + name, flush=True)
    after = api.inventory(token)
    require(set(after) - set(before) == {PARENT + "/functions/" + name for name in FUNCTIONS} and
            all(after.get(k) == v for k, v in before.items()), "Unrelated staging function drift")
    receipt["phase"] = "private-functions-installed"
    RECEIPT.write_text(json.dumps(receipt, indent=2) + "\n")


if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "package":
        package(Path(sys.argv[2]).resolve(), Path(sys.argv[3]).resolve())
    elif mode in {"check", "create"}:
        execute(mode == "create", Path(sys.argv[2]).resolve())
    else:
        raise RuntimeError("Unknown mode")
