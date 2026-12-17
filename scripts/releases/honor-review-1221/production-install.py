#!/usr/bin/env python3
"""Owner-operated, receipt-pinned production release for Honor review only."""
import importlib
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
from urllib.request import Request, build_opener

import preflight as plan

HERE = Path(__file__).resolve().parent
P, SITE_NAME, HOST = plan.TARGETS["production"]
SITE = "sites/" + SITE_NAME
REPO = "raulsandoval81-maker/SandmanSystem"
OWNER = "raulsandoval81@gmail.com"
PIN = json.loads((HERE / "production-baseline.json").read_text())
FP = PIN["function"]
HP = PIN["hostingRollback"]
INSTALL = "HONOR_1221_PRODUCTION_INSTALL_ONLY"
ROLLBACK = "HONOR_1221_PRODUCTION_ROLLBACK_ONLY"
CDNS = (HOST, "sandmancombat.com")
ASSETS = PIN["hostingPackageSha256"]
ROOT = HERE.parents[2]


def check_scope(project, phase, review_sha, env):
    plan.require(project == P and phase in {INSTALL, ROLLBACK}, "Exact Honor production authorization required")
    plan.require(re.fullmatch(r"[a-f0-9]{40}", review_sha), "Exact reviewed tooling merge required")
    blocked = {
        "CI", "GITHUB_ACTIONS", "GOOGLE_APPLICATION_CREDENTIALS", "CLOUDSDK_AUTH_ACCESS_TOKEN",
        "CLOUDSDK_AUTH_IMPERSONATE_SERVICE_ACCOUNT", "CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE",
        "CLOUDSDK_API_ENDPOINT_OVERRIDES_CLOUDFUNCTIONS", "CLOUDSDK_CORE_UNIVERSE_DOMAIN",
    }
    plan.require(not any(env.get(k) for k in blocked), "Use the existing owner Cloud Shell without credential or endpoint overrides")
    plan.require(plan.cmd("git", "rev-parse", "HEAD").decode().strip() == review_sha and
                 plan.cmd("gh", "api", "repos/" + REPO + "/commits/main", "--jq", ".sha").decode().strip() == review_sha and
                 not plan.cmd("git", "status", "--porcelain", "--untracked-files=all").strip(),
                 "Use the clean reviewed main checkout")


def package_at(root):
    plan.require(root.is_absolute() and root.resolve() == root and root.is_relative_to(Path("/tmp")) and
                 root.name == "output", "Use the original private preflight output under /tmp")
    allowed = {"receipt.json", "xpHttp.rollback.zip", "xpHttp.candidate.zip", *(p.lstrip("/") for p in ASSETS)}
    plan.require({p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()} == allowed and
                 not any(p.is_symlink() for p in root.rglob("*")), "Unexpected local package contents")
    plan.require(json.loads((root / "receipt.json").read_text()) == PIN, "Production receipt does not match")
    before, after = ((root / ("xpHttp." + n + ".zip")).read_bytes() for n in ("rollback", "candidate"))
    plan.require((plan.sha(before), plan.sha(after)) == (FP["rollbackSha256"], FP["packageSha256"]),
                 "Production archives do not match")
    a, b = plan.read_zip(before), plan.read_zip(after)
    changed = sorted(k for k in a.keys() | b.keys() if a.get(k) != b.get(k))
    plan.require(set(ASSETS) == set(plan.HOSTING) and changed == FP["changedFiles"] ==
                 sorted((plan.XP_JS, plan.POLICY_JS)), "Out-of-scope Honor package")
    assets = {p:(root / p.lstrip("/")).read_bytes() for p in ASSETS}
    for p, raw in assets.items():
        plan.require(plan.sha(raw) == ASSETS[p], "Unexpected Honor Hosting file: " + p)
    return before, after, assets


def owner_token():
    account = plan.cmd("gcloud", "auth", "list", "--filter=status:ACTIVE", "--format=value(account)").decode().strip()
    plan.require(account == OWNER, "Use the existing owner account")
    token = plan.cmd("gcloud", "auth", "print-access-token", "--account=" + OWNER).decode().strip()
    req = Request("https://www.googleapis.com/oauth2/v2/userinfo", headers={"Authorization": "Bearer " + token})
    with build_opener(plan.NoRedirect()).open(req, timeout=18) as response:
        plan.require(json.load(response)["email"] == OWNER, "Owner token identity differs")
    return token


def legacy():
    sys.path.insert(0, str(HERE.parent / "honor-1129"))
    # The old Hosting helper uses an unqualified 'preflight' import.
    # Bind it to its own production module for this import, then restore ours.
    sys.path.insert(0, str(HERE.parent))
    base = importlib.import_module("athlete-os-cleanup-production.preflight")
    original = sys.modules["preflight"]
    try:
        sys.modules["preflight"] = base
        mod = importlib.import_module("release-split-functions-hosting")
    finally:
        sys.modules["preflight"] = original
    plan.require(mod.old_apply.p is base, "Legacy Hosting helper bound to unexpected preflight")
    plan.require((mod.p.PROJECT, mod.p.SITE, mod.p.PARENT, mod.p.NUMBER) ==
                 (P, SITE, FP["target"].rsplit("/functions/", 1)[0], "889326401061"),
                 "Production transport identity mismatch")
    return mod


def scoped_writer(mod, api):
    raw = mod.Writes(api)
    raw.functions = ("xpHttp",)
    host_site = "/v1beta1/" + SITE
    fn = "/v2/" + FP["target"]
    upload_slot = "/v2/" + mod.p.PARENT + "/functions:generateUploadUrl"
    version = re.escape(host_site) + r"/versions/[A-Za-z0-9_-]+"
    upload = r"/upload/" + re.escape(SITE) + r"/versions/[A-Za-z0-9_-]+/files/[a-f0-9]{64}"

    def write(url, label, *, method="POST", **kw):
        u = urlsplit(url)
        path, query = u.path, u.query
        body = kw.get("body")
        allowed = False
        if u.netloc == "cloudfunctions.googleapis.com":
            allowed = ((method, path, query, body) == ("POST", upload_slot, "", {"environment": "GEN_2"}) or
                       (method, path, query) == ("PATCH", fn, "updateMask=buildConfig.source") and
                       isinstance(body, dict) and set(body) == {"name", "buildConfig"} and body["name"] == FP["target"] and
                       set(body["buildConfig"]) == {"source"} and set(body["buildConfig"]["source"]) == {"storageSource"})
        elif u.netloc == "firebasehosting.googleapis.com":
            allowed = (method == "POST" and path == host_site + "/versions" and not query or
                       method == "POST" and path == host_site + "/releases" and
                       re.fullmatch(r"versionName=sites%2Fsandman-main%2Fversions%2F[A-Za-z0-9_-]+", query) or
                       method == "POST" and re.fullmatch(version + ":populateFiles", path) and not query or
                       method == "PATCH" and re.fullmatch(version, path) and query == "updateMask=status" and
                       body == {"status": "FINALIZED"})
        elif u.netloc == "upload-firebasehosting.googleapis.com":
            allowed = method == "POST" and re.fullmatch(upload, path) and not query
        elif u.netloc == "storage.googleapis.com":
            allowed = method == "PUT" and kw.get("signed") is True and query and path.startswith("/" + mod.UPLOAD_BUCKET + "/")
        plan.require(u.scheme == "https" and not u.fragment and allowed, "Write outside exact Honor release scope")
        return raw(url, label, method=method, **kw)
    return write


def sha_archive(pointer):
    return plan.sha(plan.cmd("gcloud", "storage", "cat", pointer, "--project", P))


def check_traffic(mod, api, row):
    service_id = mod.p.PARENT + "/services/xphttp"
    service = api.get(mod.p.RUN + service_id, "Read xpHttp serving revision")
    statuses = service.get("trafficStatuses", [])
    plan.require(service.get("name") == service_id and not service.get("reconciling") and
                 service.get("terminalCondition", {}).get("state") == "CONDITION_SUCCEEDED" and
                 len(statuses) == 1 and statuses[0].get("percent") == 100 and
                 statuses[0].get("revision", "").split("/")[-1] == row["serviceConfig"]["revision"],
                 "Unexpected production xpHttp traffic")


def read_cdn(origin, expected):
    for path, route in plan.HOSTING.items():
        raw = plan.http_get("https://" + origin + route + "?honor-1221=" + expected[path][:12])
        plan.require(plan.sha(raw) == expected[path], "Honor CDN bytes differ: " + origin + path)


def signed_out(api):
    endpoint = "https://us-central1-sandmandashboard.cloudfunctions.net/xpHttp"
    payload = {"action": "closeRecordedHonorReview", "kind": "HONOR_RECONCILE_EXISTING"}
    with api.session.post(endpoint, json=payload, allow_redirects=False, timeout=(10, 30)) as response:
        plan.require(response.status_code == 401 and response.json() ==
                     {"ok": False, "error": "Authentication required"}, "xpHttp signed-out response differs")


def hosting_snapshot(mod, api, version, config_sha, inventory_sha=None):
    meta = api.get(mod.p.base.HOSTING + version, "Read pinned Hosting version")
    files = mod.p.base.inventory(api.get, version)
    plan.require(meta["name"] == version and meta["status"] == "FINALIZED" and
                 int(meta["fileCount"]) == len(files) == HP["count"] and
                 plan.sha(plan.canonical(meta["config"])) == config_sha and
                 (inventory_sha is None or plan.sha(plan.canonical(files)) == inventory_sha),
                 "Hosting configuration or inventory drift")
    return meta["config"], files


def baseline_function(mod, api):
    row = mod.p.function(api, "xpHttp")
    cli = json.loads(plan.cmd("gcloud", "functions", "describe", "xpHttp", "--gen2",
                              "--project", P, "--region", plan.REGION, "--format=json"))
    expected = (FP["rollbackSource"], FP["revision"])
    plan.require(plan.function_pointer(row, P) == plan.function_pointer(cli, P) == expected and
                 plan.sha(plan.canonical(cli)) == FP["metadataSha256"] and
                 sha_archive(expected[0]) == FP["rollbackSha256"], "Live xpHttp or rollback baseline drift")
    check_traffic(mod, api, row)
    return row


def permissions(mod, api, row):
    api.permits("https://cloudresourcemanager.googleapis.com/v1/projects/" + P,
                {"cloudfunctions.functions.update", "cloudfunctions.functions.sourceCodeSet",
                 "cloudfunctions.operations.get", "firebasehosting.sites.update"}, "Honor production update permissions")
    identities = {row["buildConfig"].get("serviceAccount", "").split("/")[-1],
                  row["serviceConfig"]["serviceAccountEmail"]}
    for identity in identities:
        plan.require(re.fullmatch(r"(?:[a-z][a-z0-9-]+@sandmandashboard\.iam\.gserviceaccount\.com|889326401061-compute@developer\.gserviceaccount\.com)", identity),
                     "Unexpected xpHttp build or runtime identity")
        api.permits("https://iam.googleapis.com/v1/projects/-/serviceAccounts/" + identity,
                    {"iam.serviceAccounts.actAs"}, "Use existing production identity")


def verify_revision(mod, api, row, config, runtime, digest):
    source, revision = plan.function_pointer(row, P)
    check_traffic(mod, api, row)
    plan.require(mod.config_invariants(row) == config and mod.run_invariants(api, "xpHttp", row) == runtime and
                 sha_archive(source) == digest, "Serving xpHttp source or protected config differs")
    return revision


def hosting_overlay(files, assets):
    import gzip
    out, blobs = dict(files), {}
    plan.require(set(assets) == set(ASSETS) <= files.keys(), "Unexpected Hosting overlay paths")
    for path, asset in assets.items():
        zipped = gzip.compress(asset, compresslevel=9, mtime=0)
        out[path] = plan.sha(zipped)
        blobs[out[path]] = zipped
    return out, blobs


def current_hosting(mod, api):
    return mod.p.base.latest(api.get)


def deploy(mod, api, write, row, runtime, prior, config, inventory, candidate, assets, log):
    stable = mod.config_invariants(row)
    rules = mod.rules_live(api)
    target, blobs = hosting_overlay(inventory, assets)
    previous_log = mod.old_apply.save
    try:
        mod.old_apply.save = log
        version = mod.old_apply.prepare_hosting(api.get, write, config, target, blobs)
    finally:
        mod.old_apply.save = previous_log
    config_sha, config_inventory = HP["configSha256"], plan.sha(plan.canonical(target))
    hosting_snapshot(mod, api, version, config_sha, config_inventory)
    plan.require(current_hosting(mod, api) == prior and mod.p.function(api, "xpHttp") == row and
                 mod.rules_live(api) == rules, "Production drift before xpHttp update")
    log("START_XP_HTTP_SOURCE_UPDATE", candidateVersion=version)
    updated = mod.patch(api, write, "xpHttp", row, candidate, log)
    revision = verify_revision(mod, api, updated, stable, runtime, FP["packageSha256"])
    log("XP_HTTP_SOURCE_VERIFIED", revision=revision, metadataSha256=plan.sha(plan.canonical(updated)),
        candidateVersion=version, inventorySha256=config_inventory, rules=rules)
    signed_out(api)
    plan.require(current_hosting(mod, api) == prior and mod.p.function(api, "xpHttp") == updated and
                 mod.rules_live(api) == rules, "Production drift before Honor Hosting publish")
    log("START_HONOR_HOSTING_PUBLISH", candidateVersion=version)
    live = mod.publish_hosting(api, write, prior[0], version)
    log("HONOR_HOSTING_PUBLISHED", release=live)
    for origin in CDNS:
        read_cdn(origin, ASSETS)
    plan.require(current_hosting(mod, api) == (live, version) and mod.p.function(api, "xpHttp") == updated and
                 mod.rules_live(api) == rules, "Production changed during final readback")
    log("PASS_HONOR_1221_PRODUCTION_RELEASE_ONLY", revision=revision, release=live, version=version)


def rollback_state(rows):
    plan.require(rows and all(r.get("project") == P and r.get("candidate") == PIN["reviewedCandidate"] for r in rows),
                 "Install journal identity differs")
    backend = [r for r in rows if r.get("stage") == "XP_HTTP_SOURCE_VERIFIED"]
    publication = [r for r in rows if r.get("stage") == "HONOR_HOSTING_PUBLISHED"]
    started = [r for r in rows if r.get("stage") == "START_HONOR_HOSTING_PUBLISH"]
    plan.require(rows[0].get("stage") == "START_HONOR_PRODUCTION_INSTALL" and
                 len(backend) == 1 and len(publication) == len(started) <= 1 and
                 rows[-1].get("stage") in {"PASS_HONOR_1221_PRODUCTION_RELEASE_ONLY", "STOP_NO_RETRY_RECONCILE_LIVE"},
                 "Install outcome is unverified; reconcile before any rollback")
    row = backend[0]
    plan.require(re.fullmatch(r"xphttp-[A-Za-z0-9-]+", row.get("revision", "")) and
                 row["revision"] != FP["revision"] and
                 re.fullmatch(re.escape(SITE) + r"/versions/[A-Za-z0-9_-]+", row.get("candidateVersion", "")) and
                 all(re.fullmatch(r"[a-f0-9]{64}", row.get(k, "")) for k in ("metadataSha256","inventorySha256")),
                 "Install journal revision proof differs")
    if publication:
        plan.require(started[0].get("candidateVersion") == row["candidateVersion"] and
                     re.fullmatch(re.escape(SITE) + r"/releases/[A-Za-z0-9_-]+", publication[0].get("release", "")),
                     "Install Hosting publication proof differs")
    return row, publication[0]["release"] if publication else None


def restore(mod, api, write, row, runtime, old_source, installed, live_release, log):
    prior = HP["release"], HP["version"]
    active = (live_release, installed["candidateVersion"]) if live_release else prior
    rules = installed["rules"]
    stable = mod.config_invariants(row)
    plan.require(plan.sha(plan.canonical(row)) == installed["metadataSha256"] and
                 plan.function_pointer(row, P)[1] == installed["revision"] and
                 sha_archive(FP["rollbackSource"]) == FP["rollbackSha256"] and
                 current_hosting(mod, api) == active and mod.rules_live(api) == rules,
                 "A newer production release or configuration exists; do not roll back")
    verify_revision(mod, api, row, stable, runtime, FP["packageSha256"])
    hosting_snapshot(mod, api, prior[1], HP["configSha256"], HP["inventorySha256"])
    if live_release:
        hosting_snapshot(mod, api, active[1], HP["configSha256"], installed["inventorySha256"])
    plan.require(current_hosting(mod, api) == active and mod.p.function(api, "xpHttp") == row and
                 mod.rules_live(api) == rules, "Production drift before rollback")
    if live_release:
        log("START_HONOR_HOSTING_ROLLBACK", version=prior[1])
        active = mod.publish_hosting(api, write, active[0], prior[1]), prior[1]
    for origin in CDNS:
        read_cdn(origin, HP["priorRawSha256"])
    plan.require(current_hosting(mod, api) == active and mod.p.function(api, "xpHttp") == row and
                 mod.rules_live(api) == rules, "Production drift before xpHttp rollback")
    log("START_XP_HTTP_SOURCE_ROLLBACK", rollbackSha256=FP["rollbackSha256"])
    restored = mod.patch(api, write, "xpHttp", row, old_source, log)
    rev = verify_revision(mod, api, restored, stable, runtime, FP["rollbackSha256"])
    signed_out(api)
    plan.require(current_hosting(mod, api) == active and mod.p.function(api, "xpHttp") == restored and
                 mod.rules_live(api) == rules, "Production drift after rollback")
    log("PASS_HONOR_1221_PRODUCTION_ROLLBACK", revision=rev, release=active[0], version=active[1])


def execute(project, phase, review_sha, root):
    check_scope(project, phase, review_sha, os.environ)
    plan.require(root == Path("/tmp/honor1221-prod.xVrroG/output"), "Use the exact passed preflight output")
    before, candidate, assets = package_at(root)
    original = root.parent / "honor-production-install.jsonl"
    journal = original if phase == INSTALL else root.parent / "honor-production-rollback.jsonl"
    plan.require(not os.path.lexists(journal), "Existing release journal; reconcile before taking further action")
    states = None if phase == INSTALL else rollback_state([json.loads(line) for line in original.read_text().splitlines()])
    import requests
    mod = legacy()
    api = mod.p.API(requests.Session(), owner_token())
    api.session.trust_env = False
    write = scoped_writer(mod, api)
    if phase == INSTALL:
        row = baseline_function(mod, api)
        prior = HP["release"], HP["version"]
        plan.require(current_hosting(mod, api) == prior, "Production Hosting version drift")
        cfg, inv = hosting_snapshot(mod, api, prior[1], HP["configSha256"], HP["inventorySha256"])
        plan.require({k: inv[k] for k in ASSETS} == HP["priorTargetHashes"], "Live Honor Hosting hashes drift")
        for origin in CDNS:
            read_cdn(origin, HP["priorRawSha256"])
    else:
        row = mod.p.function(api, "xpHttp")
    runtime = mod.run_invariants(api, "xpHttp", row)
    permissions(mod, api, row)
    os.umask(0o077)
    with journal.open("x") as output:
        def log(stage, **fields):
            output.write(json.dumps({"stage":stage, "project":P, "candidate":PIN["reviewedCandidate"], **fields}, sort_keys=True) + "\n")
            output.flush()
            os.fsync(output.fileno())
            print(stage, flush=True)
        log("START_HONOR_PRODUCTION_INSTALL" if phase == INSTALL else "START_HONOR_PRODUCTION_ROLLBACK",
            approvalMerge=review_sha, previousHosting=HP["version"], previousRevision=FP["revision"])
        try:
            if phase == INSTALL:
                deploy(mod, api, write, row, runtime, prior, cfg, inv, candidate, assets, log)
            else:
                restore(mod, api, write, row, runtime, before, *states, log)
        except Exception:
            log("STOP_NO_RETRY_RECONCILE_LIVE")
            raise


if __name__ == "__main__":
    try:
        plan.require(len(sys.argv) == 5, "Expected PROJECT PHASE REVIEWED_MERGE PREFLIGHT_OUTPUT")
        execute(*sys.argv[1:4], Path(sys.argv[4]))
    except ValueError as error:
        print("STOP: " + (str(error) if type(error) is ValueError else "invalid production response"), file=sys.stderr)
        sys.exit(1)
    except Exception as error:
        print("STOP: Honor production tooling stopped (" + type(error).__name__ + "); do not rerun", file=sys.stderr)
        sys.exit(1)
