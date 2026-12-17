#!/usr/bin/env python3
"""Owner-operated, receipt-pinned production release for Honor review only."""
import importlib
import json
import os
from pathlib import Path
import re
import signal
import sys
from urllib.parse import urlencode, urlsplit
from urllib.error import HTTPError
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
RESUME = "HONOR_1221_PRODUCTION_RESUME_ONLY"
READ_ONLY = "HONOR_1221_PRODUCTION_HOSTING_READ_ONLY"
ORIGINAL_APPROVAL = "37f31c9cdad58e37cc47fe5966eda531ce33abd8"
PREPARED_HOSTING = "sites/sandman-main/versions/75ac48e1e9bdb5dc"
ROLLBACK = "HONOR_1221_PRODUCTION_ROLLBACK_ONLY"
CDNS = (HOST, "sandmancombat.com")
ASSETS = PIN["hostingPackageSha256"]
ROOT = HERE.parents[2]


def check_scope(project, phase, review_sha, env):
    plan.require(project == P and phase in {INSTALL, RESUME, ROLLBACK, READ_ONLY}, "Exact Honor production authorization required")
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


def hosting_read(token, url, label):
    # Exact same read-only urllib transport as the successful production preflight.
    allowed = re.escape(plan.HOSTING_API + SITE)
    plan.require(re.fullmatch(allowed + r"/(?:releases\?pageSize=1|versions/[A-Za-z0-9_-]+(?:/files\?[^#]+)?)", url),
                 "Unexpected Honor Hosting read path")
    try:
        return json.loads(plan.http_get(url, token))
    except HTTPError as error:
        raise ValueError(label + " returned HTTP " + str(error.code)) from None
    except TimeoutError:
        raise
    except Exception as error:
        # Only print the requested checkpoint and exception class, never headers or tokens.
        raise ValueError(label + " failed (" + type(error).__name__ + ")") from None


def production_api(mod, session, token):
    class HonorProductionAPI(mod.p.API):
        def get(self, url, label):
            if url.startswith(plan.HOSTING_API):
                return hosting_read(token, url, label)
            return super().get(url, label)
    return HonorProductionAPI(session, token)


def hosting_inventory(api, version):
    files, seen, cursor = {}, set(), ""
    while True:
        plan.require(cursor not in seen and len(seen) < 100, "Invalid Hosting inventory pagination")
        seen.add(cursor)
        query = {"pageSize": 1000}
        if cursor:
            query["pageToken"] = cursor
        label = "read Hosting inventory page " + str(len(seen)) + " for " + version
        print("CHECK: " + label, flush=True)
        page = api.get(plan.HOSTING_API + version + "/files?" + urlencode(query), label)
        for entry in page.get("files", []):
            path, digest = entry["path"], entry["hash"]
            plan.require(path.startswith("/") and path not in files and
                         re.fullmatch(r"[a-f0-9]{64}", digest), "Invalid Hosting inventory entry")
            files[path] = digest
        print("PASS CHECK: " + label, flush=True)
        cursor = page.get("nextPageToken")
        if not cursor:
            return files


def hosting_snapshot(mod, api, version, config_sha, inventory_sha=None):
    label = "read finalized Hosting config for " + version
    print("CHECK: " + label, flush=True)
    meta = api.get(plan.HOSTING_API + version, label)
    print("PASS CHECK: " + label, flush=True)
    files = hosting_inventory(api, version)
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


def bounded_check(label, action, *, seconds=45, log=None):
    """Use elapsed wall time, not just the HTTP transport's idle timeout."""
    def deadline(_signum, _frame):
        raise TimeoutError(label)

    plan.require(signal.getitimer(signal.ITIMER_REAL) == (0.0, 0.0), "Another read deadline is active")
    if log:
        log("START_READ_CHECK", check=label, maxSeconds=seconds)
    else:
        print("CHECK: " + label, flush=True)
    prior_handler = signal.signal(signal.SIGALRM, deadline)
    try:
        signal.setitimer(signal.ITIMER_REAL, seconds)
        result = action()
    except TimeoutError as error:
        raise ValueError("Timed out during read-only check: " + label) from error
    except Exception as error:
        # Transport exceptions can contain URLs. Do not dump them to the operator.
        if type(error) is ValueError:
            raise ValueError(label + ": " + str(error)) from error
        raise ValueError(label + " failed (" + type(error).__name__ + ")") from error
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.signal(signal.SIGALRM, prior_handler)
    if log:
        log("PASS_READ_CHECK", check=label)
    else:
        print("PASS CHECK: " + label, flush=True)
    return result


def previous_stop(original):
    plan.require(original.is_file() and not original.is_symlink(), "Preserve the original install journal")
    base = {"candidate": PIN["reviewedCandidate"], "project": P}
    expected = [
        dict(base, stage="START_HONOR_PRODUCTION_INSTALL", approvalMerge=ORIGINAL_APPROVAL,
             previousHosting=HP["version"], previousRevision=FP["revision"]),
        dict(base, stage="hosting-candidate-created", version=PREPARED_HOSTING),
        dict(base, stage="hosting-candidate-verified", version=PREPARED_HOSTING),
    ]
    plan.require([json.loads(line) for line in original.read_text().splitlines()] == expected,
                 "Prior journal is not the exact pre-update stop; do not resume")
    # Any matching old invocation in this Cloud Shell may still write. Do not start.
    processes = plan.cmd("ps", "-eo", "pid=,args=").decode().splitlines()
    for process in processes:
        fields = process.strip().split(maxsplit=1)
        if len(fields) == 2 and fields[0].isdigit() and int(fields[0]) != os.getpid():
            plan.require(not re.search(r"(?:^|/|\s)production-install\.py\s+sandmandashboard\s+", fields[1]),
                         "Another Honor production installer is still running")
    return PREPARED_HOSTING


def deploy(mod, api, write, row, runtime, prior, config, inventory, candidate, assets, log, *, prepared=None):
    def check(label, action, seconds=45):
        return bounded_check(label, action, seconds=seconds, log=log)

    stable = mod.config_invariants(row)
    rules = check("read active Firestore Rules pointer", lambda: mod.rules_live(api))
    target, blobs = hosting_overlay(inventory, assets)
    if prepared:
        plan.require(prepared == PREPARED_HOSTING, "Unexpected recovery Hosting version")
        version = prepared
    else:
        previous_log = mod.old_apply.save
        try:
            mod.old_apply.save = log
            version = mod.old_apply.prepare_hosting(api.get, write, config, target, blobs)
        finally:
            mod.old_apply.save = previous_log
    config_inventory = plan.sha(plan.canonical(target))
    check("verify finalized Honor candidate config and complete inventory",
          lambda: hosting_snapshot(mod, api, version, HP["configSha256"], config_inventory), 120)
    live_hosting = check("read active Hosting release before function update", lambda: current_hosting(mod, api))
    plan.require(live_hosting == prior, "Hosting drift before xpHttp update")
    live_function = check("read active xpHttp before function update", lambda: mod.p.function(api, "xpHttp"))
    plan.require(live_function == row, "Function drift before xpHttp update")
    live_rules = check("recheck active Rules before function update", lambda: mod.rules_live(api))
    plan.require(live_rules == rules, "Rules drift before xpHttp update")
    log("START_XP_HTTP_SOURCE_UPDATE", candidateVersion=version)
    updated = mod.patch(api, write, "xpHttp", row, candidate, log)
    revision = check("verify serving xpHttp revision and source",
                     lambda: verify_revision(mod, api, updated, stable, runtime, FP["packageSha256"]), 120)
    log("XP_HTTP_SOURCE_VERIFIED", revision=revision, metadataSha256=plan.sha(plan.canonical(updated)),
        candidateVersion=version, inventorySha256=config_inventory, rules=rules)
    check("verify signed-out xpHttp denial", lambda: signed_out(api))
    plan.require(check("read active Hosting before publish", lambda: current_hosting(mod, api)) == prior and
                 check("read verified xpHttp before publish", lambda: mod.p.function(api, "xpHttp")) == updated and
                 check("read active Rules before publish", lambda: mod.rules_live(api)) == rules,
                 "Production drift before Honor Hosting publish")
    log("START_HONOR_HOSTING_PUBLISH", candidateVersion=version)
    live = mod.publish_hosting(api, write, prior[0], version)
    log("HONOR_HOSTING_PUBLISHED", release=live)
    for origin in CDNS:
        check("verify published Honor files at " + origin, lambda: read_cdn(origin, ASSETS), 70)
    plan.require(check("verify active Hosting after publish", lambda: current_hosting(mod, api)) == (live, version) and
                 check("verify active xpHttp after publish", lambda: mod.p.function(api, "xpHttp")) == updated and
                 check("verify active Rules after publish", lambda: mod.rules_live(api)) == rules,
                 "Production changed during final readback")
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


def probe_hosting(api, assets):
    """Read-only Hosting probe: no deploy transport, journal, Auth or Firestore."""
    def latest():
        rs = api.get(plan.HOSTING_API + SITE + "/releases?pageSize=1",
                     "read active Hosting release")["releases"]
        plan.require(len(rs) == 1 and rs[0].get("type") in ("DEPLOY", "ROLLBACK"), "Unexpected Hosting release")
        return rs[0]["name"], rs[0]["version"]["name"]

    prior = HP["release"], HP["version"]
    plan.require(bounded_check("read existing active Hosting release", latest) == prior, "Live Hosting release moved")
    _, files = bounded_check("read active Honor rollback version",
        lambda: hosting_snapshot(None, api, HP["version"], HP["configSha256"], HP["inventorySha256"]), seconds=120)
    plan.require({path:files[path] for path in ASSETS} == HP["priorTargetHashes"], "Live Honor Hosting hashes drift")
    target, _ = hosting_overlay(files, assets)
    bounded_check("read inactive Honor candidate version", lambda: hosting_snapshot(
        None, api, PREPARED_HOSTING, HP["configSha256"], plan.sha(plan.canonical(target))), seconds=120)
    plan.require(bounded_check("recheck existing active Hosting release", latest) == prior, "Live Hosting release moved")
    print("PASS_HONOR_PRODUCTION_HOSTING_READ_ONLY", flush=True)


def execute(project, phase, review_sha, root):
    check_scope(project, phase, review_sha, os.environ)
    plan.require(root == Path("/tmp/honor1221-prod.xVrroG/output"), "Use the exact passed preflight output")
    before, candidate, assets = package_at(root)
    if phase == READ_ONLY:
        from types import SimpleNamespace
        token = bounded_check("verify existing operator identity", owner_token)
        probe_hosting(SimpleNamespace(get=lambda url, label: hosting_read(token, url, label)), assets)
        return
    original = root.parent / "honor-production-install.jsonl"
    resume = root.parent / "honor-production-resume.jsonl"
    journal = {INSTALL: original, RESUME: resume, ROLLBACK: root.parent / "honor-production-rollback.jsonl"}[phase]
    plan.require(not os.path.lexists(journal), "Existing release journal; reconcile before taking further action")
    prepared = bounded_check("verify the prior pre-update stop and no running installer",
                             lambda: previous_stop(original)) if phase == RESUME else None
    states = None
    if phase == ROLLBACK:
        proof = resume if resume.exists() else original
        states = rollback_state([json.loads(line) for line in proof.read_text().splitlines()])
    import requests
    mod = legacy()
    api = production_api(mod, requests.Session(), bounded_check("verify existing operator identity", owner_token))
    api.session.trust_env = False
    write = scoped_writer(mod, api)
    if phase in (INSTALL, RESUME):
        row = bounded_check("verify live xpHttp and rollback source", lambda: baseline_function(mod, api), seconds=120)
        prior = HP["release"], HP["version"]
        plan.require(bounded_check("read active Hosting release", lambda: current_hosting(mod, api)) ==
                     prior, "Production Hosting version drift")
        cfg, inv = bounded_check("verify active Hosting config and rollback inventory",
                                lambda: hosting_snapshot(mod, api, prior[1], HP["configSha256"], HP["inventorySha256"]),
                                seconds=120)
        plan.require({k: inv[k] for k in ASSETS} == HP["priorTargetHashes"], "Live Honor Hosting hashes drift")
        for origin in CDNS:
            bounded_check("verify existing Honor CDN files at " + origin,
                          lambda: read_cdn(origin, HP["priorRawSha256"]), seconds=70)
    else:
        row = bounded_check("read installed xpHttp", lambda: mod.p.function(api, "xpHttp"))
    runtime = bounded_check("read xpHttp runtime settings", lambda: mod.run_invariants(api, "xpHttp", row), seconds=80)
    bounded_check("verify existing operator permissions", lambda: permissions(mod, api, row), seconds=80)
    os.umask(0o077)
    with journal.open("x") as output:
        def log(stage, **fields):
            output.write(json.dumps({"stage":stage, "project":P, "candidate":PIN["reviewedCandidate"], **fields}, sort_keys=True) + "\n")
            output.flush()
            os.fsync(output.fileno())
            print(stage, flush=True)
        log("START_HONOR_PRODUCTION_INSTALL" if phase in (INSTALL, RESUME) else "START_HONOR_PRODUCTION_ROLLBACK",
            approvalMerge=review_sha, previousHosting=HP["version"], previousRevision=FP["revision"])
        try:
            if phase in (INSTALL, RESUME):
                deploy(mod, api, write, row, runtime, prior, cfg, inv, candidate, assets, log, prepared=prepared)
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
