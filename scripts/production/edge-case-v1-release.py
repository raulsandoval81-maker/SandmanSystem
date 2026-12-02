"""Deploy the pinned Edge Case candidate behind a service-specific operator checkpoint."""
import copy
import importlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, build_opener
from zipfile import ZipFile

pf = importlib.import_module("edge-case-v1-preflight")
sys.path.insert(0, str(pf.ROOT / "scripts/staging"))
stage = importlib.import_module("edge-case-v1-staging-release")
upload = importlib.import_module("command-center-862-release").upload_gen2_source
helpers = stage.protected.original
get = helpers.get
write = helpers.write
require = pf.api.require

NAMES = tuple(pf.SCOPE["functions"])
CREATE = pf.CREATE
ORDER = ("stripeBillingWebhook", "approveIntakeCall", "hydrateEnrollmentIntakePrefill",
         "supersedeEnrollmentIntakeInvites", "saveProposalEnrollmentAgreement",
         "issueProposalEnrollmentHandoff", "acceptProposalClientReview", "issueProposalClientReview",
         "createProposalDraft", "updateProposalDraft", "createProposalAutopaySetup",
         "createProposalCheckout", "manualEdgeCaseProposal")
CANDIDATE = Path("pr614-candidate")
RECEIPT = Path("edge-production-receipt.json")
BASELINE_HASH = "9f2101cf966dedc598c18432fb5aabe1f6d7dcd3aa4ecb61f1aa0a1e49564648"
SERVICE = pf.PARENT + "/services/" + CREATE.lower()
CF = "https://cloudfunctions.googleapis.com/v2/"
COLLECTION = pf.FUNCTIONS.rstrip("/")
ACTIVE_HOSTING = pf.HOSTING + pf.api.SITE + "/releases?pageSize=1"


def guard():
    expected = {"GITHUB_REPOSITORY": pf.REPO, "GITHUB_REF": "refs/heads/main",
                "GITHUB_RUN_ATTEMPT": "1", "GITHUB_EVENT_NAME": "workflow_dispatch",
                "GITHUB_WORKFLOW_REF": pf.REPO + "/.github/workflows/edge-case-v1-production-release.yml@refs/heads/main",
                "CONFIRM_PROJECT": pf.api.PROJECT, "CONFIRM_SHA": pf.SHA,
                "DEPLOY_APPROVAL": "APPROVE_EDGE_CASE_V1_PRODUCTION_14_FUNCTIONS_10_ASSETS"}
    for key, value in expected.items():
        require(os.environ.get(key) == value, "Unexpected " + key)
    require(set(ORDER) == set(NAMES) - {CREATE} and len(NAMES) == 14, "Unexpected release scope")


def evidence():
    pf.verify_staging(Path(os.environ["STAGING_EVIDENCE"]))
    with ZipFile(os.environ["BASELINE_EVIDENCE"]) as artifact:
        raw = artifact.read("edge-case-v1-production-preflight.json")
    require(pf.api.sha(raw) == BASELINE_HASH, "Production preflight #2 digest differs")
    receipt = json.loads(raw)
    require(receipt["project"] == pf.api.PROJECT and receipt["applicationSha"] == pf.SHA
            and receipt["stagingRun"] == 46544416870 and receipt["status"] == "STOP_NO_RETRY"
            and receipt["missingPermissions"] == ["run.services.setIamPolicy"]
            and set(receipt["functions"]) == set(NAMES)
            and receipt["functions"][CREATE] == {"operation": "create-only", "rollback": "absent"}
            and all(receipt["functions"][name]["recovery"]["archiveSha256"] for name in ORDER),
            "Unqualified production baseline")
    return receipt


def package():
    stage.offline()
    helpers.guard = lambda _: guard()
    helpers.SHA = pf.SHA
    helpers.FUNCTIONS = dict.fromkeys(NAMES, 2)
    helpers.ENTRY_POINTS = {name: f"lib/{path}.js" for name, path in pf.SCOPE["functions"].items()}
    helpers.package()


def snapshot(name, token):
    url = pf.FUNCTIONS + name
    row = get(name, url, token)
    service = pf.PARENT + "/services/" + name.lower()
    require(row["name"] == pf.PARENT + "/functions/" + name and row["state"] == "ACTIVE"
            and row["serviceConfig"]["service"] == service, "Unexpected Function or Run identity: " + name)
    return {"function": row, "iam": get(name + " IAM", url + ":getIamPolicy", token),
            "run": get(name + " Run", pf.RUN + service, token),
            "runIam": get(name + " Run IAM", pf.RUN + service + ":getIamPolicy", token)}


def same_baseline(receipt, token, deployed=()):
    for name in ORDER:
        row = receipt["functions"][name]
        if name not in deployed:
            require(pf.api.sanitize(snapshot(name, token)) == row["configuration"], name + ": production baseline drift")
        archive = row["recovery"]
        ref = archive["reference"]
        url = (f"https://storage.googleapis.com/storage/v1/b/{ref['bucket']}/o/"
               + quote(ref["object"], safe="") + "?" + urlencode({"alt": "media", "generation": ref["generation"]}))
        require(pf.api.sha(pf.api.request(url, token)) == archive["archiveSha256"],
                name + ": pinned production rollback archive changed")
        version = row["rollbackRevision"]
        require(get("Read rollback revision", pf.RUN + version, token)["name"] == version,
                name + ": rollback revision unavailable")
    hosting = receipt["hosting"]
    active, = get("Active Hosting", ACTIVE_HOSTING, token)["releases"]
    require(active["name"] == hosting["release"] and active["version"]["name"] == hosting["rollbackVersion"],
            "Active Hosting baseline drift")
    helpers.verify_hosting_version(hosting["rollbackVersion"], hosting["config"], hosting["manifest"], token)


def apply(name, token, bundle, body, method, suffix):
    generated = write("Generate source upload", COLLECTION + ":generateUploadUrl", "POST",
                      {"environment": "GEN_2"}, token)
    storage = upload(generated, bundle)
    body["buildConfig"]["source"] = {"storageSource": storage}
    resource = pf.PARENT + "/functions/" + name
    op = write(name, suffix, method, body, token)["name"]
    require(re.fullmatch(re.escape(pf.PARENT) + r"/operations/[\w-]+", op), "Unexpected operation")
    for _ in range(120):
        row = get(name + " operation", CF + op, token)
        if row.get("done"):
            require("error" not in row and row.get("response", {}).get("name") == resource,
                    name + ": deployment operation failed")
            return
        time.sleep(5)
    raise RuntimeError(name + ": deployment operation timed out")


def verify_source(name, state, bundle, token):
    recovery = pf.api.source(name, 2, state["function"], token)
    with ZipFile(Path(os.environ["CANDIDATE_PACKAGE"])) as candidate:
        expected = {path: pf.api.sha(candidate.read(path)) for path in candidate.namelist()}
    require(recovery["files"] == expected and pf.api.sha(bundle) == pf.api.sha(Path(
            os.environ["CANDIDATE_PACKAGE"]).read_bytes()), name + ": deployed source differs")


def callable_acceptance(token):
    url = "https://us-central1-sandmandashboard.cloudfunctions.net/" + CREATE
    for auth, expected in ((None, (401, "UNAUTHENTICATED")), (token, (400, "INVALID_ARGUMENT"))):
        headers = {"Content-Type": "application/json"}
        if auth:
            headers["Authorization"] = "Bearer " + auth
        request = Request(url, b'{"data":{"confirmed":false}}', headers)
        try:
            with build_opener(pf.api.NoRedirect()).open(request, timeout=30):
                raise RuntimeError("Non-mutating acceptance unexpectedly succeeded")
        except HTTPError as error:
            body = json.load(error)
            require((error.code, body.get("error", {}).get("status")) == expected,
                    "Callable signed-out or authenticated acceptance failed")


def record(**values):
    current = json.loads(RECEIPT.read_text()) if RECEIPT.exists() else {}
    current.update(values)
    RECEIPT.write_text(json.dumps(current, indent=2, sort_keys=True) + "\n")


def create(receipt, bundle, token):
    fresh = {"functions": {}}
    pf.baseline(CANDIDATE, token, fresh, operator_checkpoint=True)
    require(fresh["functions"] == receipt["functions"] and fresh["hosting"] == receipt["hosting"],
            "Fresh production rollback or scope differs from preflight #2")
    sample = snapshot("manualEdgeCaseProposal", token)["function"]
    require(pf.api.sanitize(sample) == receipt["functions"]["manualEdgeCaseProposal"]["configuration"]["function"],
            "Production runtime template drift")
    config = sample["serviceConfig"]
    build = sample["buildConfig"]
    require(build["runtime"] == "nodejs22" and build.get("serviceAccount")
            and config.get("serviceAccountEmail"), "Existing production identities are incomplete")
    body = {"name": pf.PARENT + "/functions/" + CREATE, "environment": "GEN_2",
            "buildConfig": {"runtime": build["runtime"], "entryPoint": CREATE,
                            "serviceAccount": build["serviceAccount"]},
            "serviceConfig": {key: config[key] for key in
                              ("serviceAccountEmail", "availableMemory", "availableCpu", "timeoutSeconds",
                               "maxInstanceCount", "maxInstanceRequestConcurrency", "ingressSettings") if key in config},
            "labels": {"sandman-edge-case": "v1", "sandman-source-sha": pf.SHA}}
    record(stage="setup-create-only")
    apply(CREATE, token, bundle, body, "POST", COLLECTION + "?" + urlencode({"functionId": CREATE}))
    created = snapshot(CREATE, token)
    verify_source(CREATE, created, bundle, token)
    require(created["run"].get("invokerIamDisabled") is not True
            and all("allUsers" not in x["members"] and "allAuthenticatedUsers" not in x["members"]
                    for x in created["runIam"].get("bindings", [])), "New callable transport is already public")
    require(created["function"]["serviceConfig"]["serviceAccountEmail"] == config["serviceAccountEmail"],
            "New callable runtime identity differs")
    record(status="WAITING_FOR_OPERATOR", stage="service-specific-transport", service=SERVICE,
           checkpointFunction=pf.api.sanitize(created["function"]), checkpointRun=pf.api.sanitize(created["run"]),
           checkpointFunctionIam=created["iam"], checkpointRunIam=created["runIam"])


def runtime(snapshot):
    mapped = {"function": snapshot["function"], "transport": {
        "functions": snapshot["iam"], "run": snapshot["run"], "runIam": snapshot["runIam"],
    }}
    normalized = helpers.preserved_runtime_config(copy.deepcopy(mapped))
    function_id = snapshot["function"]["name"].rsplit("/", 1)[-1]
    annotations = normalized["transport"]["run"]["annotations"]
    key = "cloudfunctions.googleapis.com/function-id"
    if annotations.get(key) == function_id:
        annotations.pop(key)
    return normalized


def transport_invariant(service):
    mutable = {"invokerIamDisabled", "etag", "generation", "observedGeneration", "updateTime",
               "lastModifier", "conditions", "terminalCondition", "reconciling"}
    return {key: value for key, value in service.items() if key not in mutable}


def matches_checkpoint_transport(live, before, checkpoint_run):
    live = transport_invariant(live)
    before = transport_invariant(before)
    if checkpoint_run == "46806749956":
        expected = {
            "annotations": {"cloudfunctions.googleapis.com/function-id": "executeHistoricalCashDisposition"},
            "client": "gcloud",
            "clientVersion": "592.0.0",
        }
        if any(live.get(key) != value for key, value in expected.items()):
            return False
        for key in expected:
            live.pop(key)
            before.pop(key, None)
    return live == before


def updated_runtime_matches(name, before, after, sanitized_baseline=False):
    old = runtime(before)
    new = runtime(after)
    old_build = old["transport"]["run"]["buildConfig"]
    new_build = new["transport"]["run"]["buildConfig"]
    if old_build.get("imageUri") != new_build.get("imageUri"):
        # The build can move from a shared image to the Function's own managed image.
        image_name = re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()
        repository = ("us-central1-docker.pkg.dev/sandmandashboard/gcf-artifacts/"
                      "sandmandashboard__us--central1__" + image_name)
        image_uri = new_build.get("imageUri", "")
        containers = after["run"]["template"]["containers"]
        if (image_uri != repository + ":version_1" or len(containers) != 1
                or not re.fullmatch(re.escape(repository) + r"(?::version_1|@sha256:[a-f0-9]{64})",
                                    containers[0].get("image", ""))):
            return False
        old_build.pop("imageUri", None)
        new_build.pop("imageUri")
    return old == pf.api.sanitize(new) if sanitized_baseline else old == new


def partial_revisions():
    if os.environ["PHASE"] != "recover":
        require(os.environ.get("CHECKPOINT_RUN") != "46806749956", "Partial deployment requires recover phase")
        return {}
    require(os.environ.get("CHECKPOINT_RUN") == "46806749956", "Unexpected recovery checkpoint")
    partial = Path(os.environ["RUNNER_TEMP"]) / "edge-partial.zip"
    require(pf.api.sha(partial.read_bytes()) ==
            "4354fcdd5c08d050f32651f199f7168b3040ff16ac1c806f75f9593986b8d79d",
            "Partial production receipt digest differs")
    with ZipFile(partial) as artifact:
        prior = json.loads(artifact.read("edge-production-receipt.json"))
    target = "createProposalAutopaySetup"
    require(prior["status"] == "STOP_NO_RETRY" and prior["stage"] == "update-source"
            and prior["target"] == target and not prior.get("hostingRelease")
            and prior["applicationSha"] == pf.SHA and prior["baselineSha256"] == BASELINE_HASH
            and prior["bundleFiles"] == json.loads(RECEIPT.read_text())["bundleFiles"]
            and set(prior["revisions"]) == {CREATE, *ORDER[:ORDER.index(target)]}, "Unexpected partial production receipt")
    return {**prior["revisions"], target: pf.PARENT + "/services/" + target.lower()
            + "/revisions/createproposalautopaysetup-00002-qaf"}


def continue_release(receipt, bundle, token):
    checkpoint = json.loads(Path(os.environ["CHECKPOINT_EVIDENCE"]).read_text())
    require(checkpoint["status"] == "WAITING_FOR_OPERATOR" and checkpoint["service"] == SERVICE
            and checkpoint["applicationSha"] == pf.SHA and checkpoint["baselineSha256"] == BASELINE_HASH
            and checkpoint["bundleFiles"] == json.loads(RECEIPT.read_text())["bundleFiles"],
            "Unexpected operator checkpoint")
    deployed = partial_revisions()
    same_baseline(receipt, token, deployed)
    created = snapshot(CREATE, token)
    require(pf.api.sanitize(created["function"]) == checkpoint["checkpointFunction"]
            and created["iam"] == checkpoint["checkpointFunctionIam"]
            and created["runIam"] == checkpoint["checkpointRunIam"]
            and matches_checkpoint_transport(pf.api.sanitize(created["run"]), checkpoint["checkpointRun"],
                                             os.environ.get("CHECKPOINT_RUN"))
            and created["run"].get("invokerIamDisabled") is True, "Exact operator transport change unverified")
    verify_source(CREATE, created, bundle, token)
    adopted = {CREATE: created["run"]["latestReadyRevision"]}
    adopted_snapshots = {CREATE: created}
    for name, revision in deployed.items():
        if name != CREATE:
            live = snapshot(name, token)
            baseline = receipt["functions"][name]["configuration"]
            require(live["run"]["latestReadyRevision"] == live["run"]["latestCreatedRevision"] == revision
                    and revision != baseline["run"]["latestReadyRevision"]
                    and updated_runtime_matches(name, baseline, live, sanitized_baseline=True),
                    name + ": partial deployment runtime or revision drift")
            verify_source(name, live, bundle, token)
            adopted[name] = revision
            adopted_snapshots[name] = live
        else:
            require(adopted[CREATE] == revision, "CREATE revision differs from partial receipt")
    callable_acceptance(fresh_acceptance_token())
    if deployed:
        for name, verified in adopted_snapshots.items():
            require(snapshot(name, token) == verified, name + ": drift after recovery verification")
    record(stage="partial-recovery-verified" if deployed else "authenticated-transport-passed",
           revisions=adopted, adoptedRevisions=adopted if deployed else {},
           pendingFunctions=[name for name in ORDER if name not in adopted])
    for name in ORDER:
        if name in adopted:
            continue
        old = snapshot(name, token)
        require(pf.api.sanitize(old) == receipt["functions"][name]["configuration"], name + ": drift before update")
        record(stage="update-source", target=name)
        resource = pf.PARENT + "/functions/" + name
        apply(name, token, bundle, {"name": resource, "buildConfig": {}}, "PATCH",
              pf.FUNCTIONS + name + "?updateMask=buildConfig.source.storageSource")
        new = snapshot(name, token)
        require(updated_runtime_matches(name, old, new)
                and new["run"]["latestReadyRevision"] == new["run"]["latestCreatedRevision"]
                and new["run"]["latestReadyRevision"] != old["run"]["latestReadyRevision"],
                name + ": runtime, IAM or serving revision differs")
        verify_source(name, new, bundle, token)
        revisions = json.loads(RECEIPT.read_text())["revisions"]
        record(revisions={**revisions, name: new["run"]["latestReadyRevision"]})

    callable_acceptance(fresh_acceptance_token())
    hosting = receipt["hosting"]
    active, = get("Active Hosting before publication", ACTIVE_HOSTING, token)["releases"]
    require(active["name"] == hosting["release"] and active["version"]["name"] == hosting["rollbackVersion"],
            "Active Hosting drift before publication")
    helpers.SITE = pf.api.SITE
    helpers.ASSETS = tuple(path.removeprefix("public") for path in pf.SCOPE["hostingAssets"])
    record(stage="prepare-hosting")
    version, expected = helpers.prepare_hosting(hosting, token)
    require(expected == hosting["proposedManifest"], "Prepared Hosting overlay differs")
    helpers.verify_hosting_version(version, hosting["config"], expected, token)
    active_again, = get("Recheck Hosting immediately before publication", ACTIVE_HOSTING, token)["releases"]
    require(active_again == active, "Hosting drift before publication")
    record(stage="publish-hosting", hostingVersion=version, rollbackVersion=hosting["rollbackVersion"])
    published = write("Publish exact production Hosting version", pf.HOSTING + pf.api.SITE +
                      "/releases?" + urlencode({"versionName": version}), "POST", {}, token)["name"]
    serving, = get("Verify live Hosting", ACTIVE_HOSTING, token)["releases"]
    require(serving["name"] == published and serving["version"]["name"] == version, "Hosting release not serving")
    for path, digest in pf.SCOPE["hostingAssets"].items():
        url = "https://sandman-main.web.app" + path.removeprefix("public") + "?" + urlencode({"release": published})
        with build_opener(pf.api.NoRedirect()).open(url, timeout=30) as response:
            require(pf.api.sha(response.read()) == digest, "Live Hosting asset differs: " + path)
    for name, revision in json.loads(RECEIPT.read_text())["revisions"].items():
        require(snapshot(name, token)["run"]["latestReadyRevision"] == revision, "Serving Function drift: " + name)
    callable_acceptance(fresh_acceptance_token())
    record(status="PASS_PRODUCTION_VERIFIED", stage="verified", hostingRelease=published, hostingAssetCount=10)


def verify_acceptance_token(firebase_token):
    require(firebase_token and len(firebase_token.split(".")) == 3,
            "Protected production acceptance token missing or malformed")
    require("FIREBASE_AUTH_EMULATOR_HOST" not in os.environ,
            "Firebase Auth emulator is forbidden in production acceptance")
    try:
        verified = subprocess.run(["node", "-e", r"""
async function verify() {
  const token = require("node:fs").readFileSync(0, "utf8");
  const projectId = "sandmandashboard";
  const uid = "edge-case-v1-acceptance";
  let claims;
  try {
    const { initializeApp } = require("firebase-admin/app");
    const { getAuth } = require("firebase-admin/auth");
    claims = await getAuth(initializeApp({ projectId })).verifyIdToken(token);
  } catch (error) {
    const code = typeof error?.code === "string" &&
      /^(?:auth|app)\/[a-z0-9-]{1,56}$/.test(error.code) ? error.code : "UNAVAILABLE";
    if (code === "auth/id-token-expired") {
      return { status: "TOKEN_EXPIRED", code };
    }
    // Decode only for a failure label. Unverified claims cannot pass this gate.
    if (code === "auth/argument-error" || code === "auth/invalid-id-token") {
      try {
        const parts = token.split(".");
        const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
        if (typeof payload.aud === "string" && payload.aud !== projectId) {
          return { status: "AUDIENCE_MISMATCH_UNVERIFIED", code };
        }
      } catch {
        // Keep the original SDK failure code for malformed tokens.
      }
    }
    return { status: "SDK_VERIFICATION_FAILED", code };
  }
  if (claims.aud !== projectId) return { status: "AUDIENCE_MISMATCH" };
  if (claims.uid !== uid || claims.email !== "edge-case-v1-acceptance@example.invalid") {
    return { status: "IDENTITY_MISMATCH" };
  }
  if (claims.synthetic !== true) return { status: "SYNTHETIC_CLAIM_MISMATCH" };
  return { status: "PASS" };
}

verify().then(result => {
  process.stdout.write(JSON.stringify(result));
  if (result.status !== "PASS") process.exitCode = 1;
});
        """], cwd=Path("pr614-build/functions"), input=firebase_token, capture_output=True, timeout=30, text=True)
    except subprocess.TimeoutExpired:
        raise RuntimeError("Acceptance token SDK verification timed out") from None
    except OSError:
        raise RuntimeError("Acceptance token SDK verifier could not start") from None

    try:
        result = json.loads(verified.stdout)
    except ValueError:
        raise RuntimeError("Acceptance token SDK verifier returned no diagnostic") from None
    require(isinstance(result, dict), "Acceptance token SDK diagnostic was malformed")
    status = result.get("status")
    if status == "PASS" and verified.returncode == 0:
        return
    require(status in {"TOKEN_EXPIRED", "AUDIENCE_MISMATCH", "AUDIENCE_MISMATCH_UNVERIFIED",
                       "IDENTITY_MISMATCH", "SYNTHETIC_CLAIM_MISMATCH", "SDK_VERIFICATION_FAILED"},
            "Acceptance token SDK verifier returned an unexpected result")
    code = result.get("code")
    if not isinstance(code, str) or not re.fullmatch(r"(?:auth|app)/[a-z0-9-]{1,56}", code):
        code = "UNAVAILABLE"
    raise RuntimeError(f"Acceptance token verification failed: {status} ({code})")


def fresh_acceptance_token():
    require("FIREBASE_AUTH_EMULATOR_HOST" not in os.environ,
            "Firebase Auth emulator is forbidden in production acceptance")
    password = os.environ.get("EDGE_CASE_V1_ACCEPTANCE_PASSWORD", "")
    api_key = os.environ.get("EDGE_CASE_V1_ACCEPTANCE_WEB_API_KEY", "")
    require(password and api_key, "Protected acceptance sign-in credentials are missing")
    uid = "edge-case-v1-acceptance"
    email = uid + "@example.invalid"
    request = Request(
        "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?" + urlencode({"key": api_key}),
        data=json.dumps({"email": email, "password": password, "returnSecureToken": True}).encode(),
        headers={"Content-Type": "application/json"},
    )
    try:
        with build_opener(pf.api.NoRedirect()).open(request, timeout=30) as response:
            session = json.load(response)
    except HTTPError as error:
        code = "UNAVAILABLE"
        try:
            message = json.load(error).get("error", {}).get("message", "")
            if isinstance(message, str) and re.fullmatch(r"[A-Z_0-9]{1,64}", message):
                code = message
        except (ValueError, AttributeError, OSError):
            pass
        raise RuntimeError(f"Acceptance sign-in rejected: HTTP {error.code} ({code})") from None
    except (URLError, TimeoutError, ValueError):
        raise RuntimeError("Acceptance sign-in transport failed or returned invalid JSON") from None

    require(isinstance(session, dict) and session.get("localId") == uid and session.get("email") == email,
            "Acceptance sign-in returned an unexpected identity")
    token = session.get("idToken")
    require(isinstance(token, str), "Acceptance sign-in returned no ID token")
    verify_acceptance_token(token)
    return token


def main():
    guard()
    if sys.argv[1:] == ["--verify-acceptance"]:
        require(os.environ["PHASE"] == "diagnose", "Acceptance diagnostic requires diagnose phase")
        fresh_acceptance_token()
        print("PASS: cryptographically verified production acceptance identity")
        return
    require(os.environ["PHASE"] in ("create", "continue", "recover"), "Unknown deployment phase")
    if sys.argv[1:] == ["--package"]:
        package()
        return
    require(sys.argv[1:] == [], "Unexpected release arguments")
    stage.offline()
    old = evidence()
    bundle = Path(os.environ["CANDIDATE_PACKAGE"]).read_bytes()
    with ZipFile(Path(os.environ["CANDIDATE_PACKAGE"])) as archive:
        bundle_files = {path: pf.api.sha(archive.read(path)) for path in archive.namelist()}
    # Check credentials before any production writes. Each later probe signs in anew.
    fresh_acceptance_token()
    token = subprocess.check_output(["gcloud", "auth", "print-access-token"], text=True).strip()
    require(not RECEIPT.exists(), "Release journal already exists")
    record(status="STOP_NO_RETRY", applicationSha=pf.SHA, baselineSha256=BASELINE_HASH,
           stage="preflight", bundleFiles=bundle_files)
    if os.environ["PHASE"] == "create":
        create(old, bundle, token)
    elif os.environ["PHASE"] in ("continue", "recover"):
        continue_release(old, bundle, token)
    else:
        raise RuntimeError("Unknown deployment phase")


if __name__ == "__main__":
    main()
