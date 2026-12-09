"""Protected #1129 staging readiness. Never publish, change IAM, or write Firestore."""
import importlib
import io
import json
import os
from pathlib import Path
import re
import sys
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "staging"))
ready = importlib.import_module("sprint4-guardian-callable-readiness")
api = ready.api
package = importlib.import_module("release-package")
transport = importlib.import_module("increment-xp-transport")
P = ready.P
HOSTING = "https://firebasehosting.googleapis.com/v1beta1/"
SITE = f"sites/{P}"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = f"{REPO}/.github/workflows/honor-1129-protected-release.yml@refs/heads/main"
EXPECTED = {
    "spartanSessionCall":"spartansessioncall-00003-xur",
    "xpHttp":"xphttp-00003-vig",
    "incrementXp":"incrementxp-00001-niq",
}

def guard(env):
    for key, val in {
        "GITHUB_REPOSITORY": REPO, "GITHUB_REF": "refs/heads/main",
        "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_WORKFLOW_REF": WORKFLOW,
        "GITHUB_RUN_ATTEMPT": "1", "CONFIRM_PROJECT": P,
        "CONFIRM_PHASE": "STAGING_PREFLIGHT_1129_READ_ONLY",
    }.items():
        api.require(env.get(key) == val, "Unexpected " + key)

def bundle_input(root, plan):
    row = json.loads((root / "bundle.json").read_text())
    files = {k: v for k, v in package.digest_tree(root).items() if k != "bundle.json"}
    api.require(row == {"applicationSha": plan["applicationSha"], "files": files}, "Payload manifest mismatch")
    scoped = set(plan["hosting"]) | {f"functions/{n}.zip" for n in EXPECTED}
    scoped |= {f"rules/{env}/{p}" for env in ("staging", "production")
               for p in ("candidate.firestore.rules", "rollback.firestore.rules", f"{env}-rules-reconciliation.json")}
    api.require(set(files) == scoped and all(files[k] == v for k, v in plan["hosting"].items())
                and files["functions/incrementXp.zip"] == package.XP_ARCHIVE, "Payload scope differs")
    return row

def function_url(name):
    api.require(name in EXPECTED, "Unexpected function")
    return ready.CF + ready.PARENT + "/functions/" + name

def shape(value, name):
    b, s = value.get("buildConfig", {}), value.get("serviceConfig", {})
    api.require(ready.CF + value.get("name", "") == function_url(name)
                and value.get("state") == "ACTIVE" and value.get("environment") == "GEN_2"
                and b.get("entryPoint") == name and b.get("runtime") == "nodejs22"
                and s.get("revision") == EXPECTED[name] and s.get("allTrafficOnLatestRevision") is True
                and not value.get("eventTrigger"), f"Staging revision or configuration drift: {name}")
    src = b.get("sourceProvenance", {}).get("resolvedStorageSource", {})
    api.require(re.fullmatch(r"gcf-v2-sources-991554514268-us-central1", src.get("bucket", ""))
                and re.fullmatch(r"[A-Za-z0-9_/.-]+", src.get("object", ""))
                and ".." not in src["object"].split("/")
                and str(src.get("generation", "")).isdigit(), f"Unexpected source locator: {name}")
    if name == "incrementXp":
        api.require(src["object"] == "incrementXp/function-source.zip"
                    and str(src["generation"]) == "1796834289109034", "Staged XP bootstrap differs")
    return src

def capture_function(deployer, publisher, name):
    url = function_url(name)
    row = api.request(deployer, url)
    source = shape(row, name)
    for identity in {row["buildConfig"].get("serviceAccount", "").split("/")[-1],
                     row["serviceConfig"].get("serviceAccountEmail", "")}:
        api.require(re.fullmatch(r"(?:[a-z][a-z0-9-]+@sandman-combat-staging\.iam\.gserviceaccount\.com|991554514268-compute@developer\.gserviceaccount\.com)", identity),
                    "Unexpected existing staging build/runtime identity")
        ready.require_permissions(deployer,
            f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{identity}:testIamPermissions",
            {"iam.serviceAccounts.actAs"})
    raw = None
    for principal in (deployer, publisher):
        if "cloudfunctions.functions.sourceCodeGet" not in api.permission_probe(
            principal, url + ":testIamPermissions", {"cloudfunctions.functions.sourceCodeGet"}
        ):
            continue
        signed = api.request(principal, url + ":generateDownloadUrl", "POST", {})["downloadUrl"]
        raw = ready.source_download.download_resolved_source(signed, source, require_generation=True)
        break
    api.require(raw is not None, f"Existing staging identity lacks rollback source access: {name}")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        api.require(z.namelist() and len(z.namelist()) == len(set(z.namelist())), "Invalid rollback archive")
    api.require(api.request(deployer, url) == row, f"Staging function drift during capture: {name}")
    return {"revision": EXPECTED[name], "source": source, "sourceSha256": api.sha(raw),
            "sourceSize": len(raw), "configSha256": api.sha(json.dumps(row, sort_keys=True).encode())}

def current_hosting(token):
    response = api.request(token, HOSTING + SITE + "/releases?pageSize=1")
    rel = response["releases"][0]
    version = rel["version"]["name"]
    api.require(rel["name"].startswith(SITE+"/releases/") and version.startswith(SITE+"/versions/"),
                "Unverified staging Hosting rollback pointer")
    cfg = api.request(token, HOSTING + version)
    api.require(cfg.get("status") == "FINALIZED" and isinstance(cfg.get("config"), dict),
                "Staging Hosting rollback version is not deployable")
    files = api.manifest(token, version)
    api.require(files and "/staging-environment.json" in files, "Staging Hosting inventory not verified")
    return {"release":rel["name"], "version":version, "configSha256":api.sha(json.dumps(cfg["config"],sort_keys=True).encode()),
            "inventorySha256":api.sha(json.dumps(files,sort_keys=True).encode()), "fileCount":len(files)}

def current_rules(token, package_root):
    ptr = api.request(token, ready.RULES + f"projects/{P}/releases/cloud.firestore")["rulesetName"]
    root = package_root / "rules/staging"
    reconcile = json.loads((root / "staging-rules-reconciliation.json").read_text())
    old = (root / "rollback.firestore.rules").read_bytes()
    new = (root / "candidate.firestore.rules").read_bytes()
    api.require(ptr == reconcile["rollbackRuleset"] and api.sha(old) == reconcile["rollbackSha256"]
                and api.sha(new) == reconcile["candidateSha256"], "Staging Rules baseline/reconciliation drift")
    files = api.request(token, ready.RULES + ptr)["source"]["files"]
    api.require(len(files) == 1 and files[0]["content"].encode() == old, "Staging Rules rollback bytes differ")
    return {"release":f"projects/{P}/releases/cloud.firestore", "ruleset":ptr, "sha256":api.sha(old),
            "candidateSha256":api.sha(new)}

def inspect(bundle, receipt):
    guard(os.environ)
    plan = json.loads(Path(__file__).with_name("candidate.json").read_text())
    manifest = bundle_input(bundle, plan)
    deployer = ready.account_guard(f"sandman-practice-deployer@{P}.iam.gserviceaccount.com")
    publisher = os.environ.get("HONOR_STAGING_PUBLISHER_TOKEN")
    api.require(bool(publisher), "Missing staging publisher")
    ready.require_permissions(deployer, ready.PROJECT_IAM, {
        "cloudfunctions.functions.get", "cloudfunctions.functions.update",
        "cloudfunctions.functions.sourceCodeSet", "cloudfunctions.operations.get"})
    ready.require_permissions(publisher, ready.PROJECT_IAM, {
        "firebaserules.releases.get", "firebaserules.releases.update",
        "firebaserules.rulesets.get", "firebaserules.rulesets.create",
        "firebasehosting.sites.get", "firebasehosting.sites.update"})
    transport.sessions(publisher)
    rules = current_rules(publisher, bundle)
    hosting = current_hosting(publisher)
    functions = {name: capture_function(deployer, publisher, name) for name in EXPECTED}
    api.require(current_rules(publisher, bundle) == rules and current_hosting(publisher) == hosting,
                "Staging Rules/Hosting changed during capture")
    receipt.write_text(json.dumps({"status":"PASS_STAGING_RELEASE_PREFLIGHT_READ_ONLY",
                  "applicationSha":plan["applicationSha"], "project":P, "rules":rules,
                  "hosting":hosting, "functions":functions,
                  "bundleSha256":api.sha((bundle/"bundle.json").read_bytes()),
                  "functionArchives":{n:manifest["files"][f"functions/{n}.zip"] for n in EXPECTED}},
                 indent=2, sort_keys=True) + "\n")

if __name__ == "__main__":
    inspect(*map(Path, sys.argv[1:]))
