"""Protected preflight and exact-scope staging release for Edge Case V1."""
import importlib.util
import io
import zipfile
import json
import os
from pathlib import Path
import sys
import subprocess
import re
import time
from urllib.parse import quote, urlencode, urlsplit

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("protected_release", HERE / "pr622-staging-release.py")
protected = importlib.util.module_from_spec(spec)
spec.loader.exec_module(protected)

manifest = json.loads((HERE / "edge-case-v1-release.json").read_text())
SHA = "ac445c87c982aba8f6ba56a5c1e02ec963e3db6f"
ACTION = "edge-case-v1-readonly-preflight"
DEPLOY = "edge-case-v1-staging-deploy"
APPROVAL = "APPROVE_EDGE_CASE_V1_STAGING_14_FUNCTIONS_10_ASSETS"
ROOT = Path("pr614-candidate")
EVIDENCE = Path("edge-case-v1-preflight.json")
APPROVED_PREFLIGHT_SHA256 = "7be1a832a431c90724f8f37259c435d4f23533288718b3edd6820410e6d36e84"
CREATE_ONLY = "executeHistoricalCashDisposition"
MARKER_REPAIR = "manualEdgeCaseProposal"
require = protected.require


def guard(env):
    inventory = protected.inventory
    for key, expected in {
        "GITHUB_REPOSITORY": inventory.REPO,
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": inventory.WORKFLOW,
        "CONFIRM_PROJECT": protected.PROJECT,
        "CONFIRM_SHA": SHA,
    }.items():
        require(env.get(key) == expected, f"Unexpected {key}")
    action = env.get("REQUESTED_ACTION")
    require(action in (ACTION, DEPLOY), "Unexpected action")
    if action == DEPLOY:
        require(env.get("GITHUB_RUN_ATTEMPT") == "1" and env.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
                and env.get("DEPLOY_APPROVAL") == APPROVAL, "Protected staging deployment approval required")


def offline():
    require(manifest["applicationSha"] == SHA and manifest["project"] == protected.PROJECT,
            "Unexpected release manifest identity")
    require(len(manifest["functions"]) == 14 and len(manifest["hostingAssets"]) == 10,
            "Unexpected release manifest size")
    require(protected.git(ROOT, "rev-parse", "HEAD") == SHA, "Candidate checkout SHA mismatch")
    require(not protected.git(ROOT, "status", "--porcelain"), "Candidate checkout modified")
    hashes = {}
    for path, expected in manifest["hostingAssets"].items():
        actual = protected.inventory.sha((ROOT / path).read_bytes())
        require(actual == expected, f"Changed Hosting asset: {path}")
        hashes[path] = actual
    for module in manifest["functions"].values():
        path = f"functions/src/{module}.ts"
        hashes[path] = protected.inventory.sha((ROOT / path).read_bytes())
    return hashes


def approved_staging_baseline(path):
    """Validate the immutable #532 payload before staging mutations."""
    raw = path.read_bytes()
    require(protected.inventory.sha(raw) == APPROVED_PREFLIGHT_SHA256,
            "Protected run #532 evidence digest mismatch")
    record = json.loads(raw)
    require(record["applicationSha"] == SHA and record["project"] == protected.PROJECT
            and record["errors"] == [], "Edge Case V1 preflight did not pass")
    require(record["candidateHashes"] == offline(), "Candidate differs from protected preflight")

    existing = record["functions"]
    require(set(existing) == set(manifest["functions"]) - {CREATE_ONLY},
            "Unexpected existing Function inventory")
    require(all(entry["generation"] == 2 and entry["rollbackRevision"]
                and entry["rollbackSource"]["sha256"] and entry["actAs"]["missing"] == []
                for entry in existing.values()), "Incomplete Function rollback evidence")
    for probe in record["permissionProbes"].values():
        require(probe["evidence"]["missing"] == [], "Incomplete preflight IAM evidence")

    markers = dict.fromkeys(("SANDMAN_STAGING_ACK", "SANDMAN_STAGING_PROJECT_ID"), protected.PROJECT)
    require(record["repairPlan"] == {
        MARKER_REPAIR: {"operation": "add-staging-markers-and-update-source", "markers": markers},
        CREATE_ONLY: {"operation": "create-only", "runtimeIdentity": existing[MARKER_REPAIR]["runtimeIdentity"]},
    }, "Protected repair scope changed")

    hosting = record["hostingRollback"]
    paths = {name.removeprefix("public") for name in manifest["hostingAssets"]}
    before, after = hosting["manifest"], hosting["proposed"]
    require(before.keys() == after.keys() and set(hosting["changedPaths"]) ==
            {name for name in before if before[name] != after[name]} == paths,
            "Protected Hosting overlay differs from the ten approved assets")
    return record


# Run #527 artifact 15425811416 pinned the two raw rollback archives.
FLAGGED_ARCHIVES = {
    "3fa2ad4f6ef27fdf7e241b322dbda7bebe9f24f22ec8b8ac88e0a20632af13e1":
        (".env", "e9cbb0224c4a3d23a6019ba557e0cd568c1ad5e1582ff1e335fb7d99b7a1055d", 50),
    "cc26e3c1e66ea7aa1c84c31b5941db435203ff8f676c421b434b8eb5fae1205f":
        (".env.sandman-combat-staging", "381a6bd96aee5f32d37ed2d14cdb413756ae1cc7afd937b80f366e4938ab0137", 238),
}
# Only these exact public values can be classified as ordinary configuration.
PUBLIC_SETTINGS = {
    "SANDMAN_PUBLIC_BASE_URL": {b"https://sandman-combat-staging.web.app",
                                b"https://sandmancombat.com", b"https://www.sandmancombat.com"},
    "SANDMAN_STAGING_ACK": {b"sandman-combat-staging"},
    "SANDMAN_STAGING_PROJECT_ID": {b"sandman-combat-staging"},
    "SANDMAN_WRESTLING_RUNTIME_SERVICE_ACCOUNT": {
        b"sandman-wrestling-runtime@sandman-combat-staging.iam.gserviceaccount.com"},
}


# Only the exact createProposalDraft rollback is eligible for legacy dotenv syntax.
DRAFT_ROLLBACK_SHA256 = "cc26e3c1e66ea7aa1c84c31b5941db435203ff8f676c421b434b8eb5fae1205f"


def classify_environment(data, legacy, live_public=None):
    keys = set()
    findings = []
    for number, line in enumerate(data.splitlines(), 1):
        if not line.strip():
            continue
        key, separator, value = line.partition(b"=")
        if legacy:
            key = key.strip(b" \t")
            value = value.strip(b" \t")
            if len(value) >= 2 and value[:1] in (b"'", b'"') and value[-1:] == value[:1]:
                value = value[1:-1]
        setting = key.decode("ascii", errors="replace")
        # Run #531 identified exactly this public logging toggle in the pinned
        # Draft rollback. Require a literal boolean and independent live match;
        # do not broaden PUBLIC_SETTINGS or accept arbitrary matching values.
        approved_logging = (
            legacy and setting == "LOG_EXECUTION_ID"
            and value in (b"true", b"false")
            and value == (live_public or {}).get(setting)
        )
        if not separator or setting in keys or (
            value not in PUBLIC_SETTINGS.get(setting, ()) and not approved_logging
        ):
            if not legacy:
                raise RuntimeError("Rollback archive contains unclassified environment data")
            # Identify only repository-known public configuration names. Arbitrary
            # archive text, including unknown keys and comments, stays in memory.
            known = setting in PUBLIC_SETTINGS or setting in (live_public or {})
            live_value = (live_public or {}).get(setting)
            findings.append({
                "line": number,
                "setting": setting if known else None,
                "reason": ("invalid-assignment" if not separator else
                           "duplicate-setting" if setting in keys else
                           "value-outside-allowlist" if known else "unknown-setting"),
                "matchesLiveRuntime": value == live_value if live_value is not None else None,
            })
        keys.add(setting)
    if findings:
        raise RuntimeError(json.dumps({"error": "Rollback archive contains unclassified environment data",
                                       "findings": findings}, sort_keys=True))
    require(bool(keys), "Rollback environment file contained no recognized configuration")


def archive_diagnostic(archive, strict_check, sha, live_public=None):
    try:
        return strict_check(archive)
    except RuntimeError as exc:
        if str(exc) != "Source archive contains a credential-like file":
            raise
    raw_digest = sha(archive)
    expected = FLAGGED_ARCHIVES.get(raw_digest)
    require(expected is not None, "Credential-like member in unapproved rollback archive")
    with zipfile.ZipFile(io.BytesIO(archive)) as package:
        flagged = [member for member in package.infolist()
                   if Path(member.filename).name.startswith(".env")
                   or Path(member.filename).name.endswith((".pem", ".key"))]
        require(len(flagged) == 1, "Unexpected flagged rollback member count")
        member, = flagged
        require((Path(member.filename).name, sha(member.filename.encode()), member.file_size) == expected,
                "Flagged rollback member does not match run #527")
        classify_environment(package.read(member), legacy=raw_digest == DRAFT_ROLLBACK_SHA256,
                             live_public=live_public if raw_digest == DRAFT_ROLLBACK_SHA256 else None)
        # Validate every other member using the unchanged strict checker.
        cleaned = io.BytesIO()
        with zipfile.ZipFile(cleaned, "w", zipfile.ZIP_DEFLATED) as validated:
            for item in package.infolist():
                if item is not member:
                    validated.writestr(item, package.read(item))
        strict_check(cleaned.getvalue())
    return {"sha256": raw_digest, "bytes": len(archive),
            "environmentClassification": "allowlisted-public-configuration",
            "classifiedMemberCount": 1}


def bind_scope():
    protected.SHA = SHA
    protected.ENTRY_POINTS = manifest["functions"]
    protected.ASSETS = tuple(path.removeprefix("public") for path in manifest["hostingAssets"])
    protected.guard = guard
    protected.offline = offline
    protected.bind_scope()


def staging_deploy():
    bind_scope()
    original = protected.original
    release = protected.release
    inventory = protected.inventory
    baseline = approved_staging_baseline(Path(os.environ["EDGE_APPROVED_EVIDENCE"]))
    archive = Path(os.environ["CANDIDATE_PACKAGE"]).read_bytes()
    inventory.archive_evidence(archive)
    token = inventory.command("Acquire Function credentials", ["gcloud", "auth", "print-access-token"]).decode().strip()
    hosting_token = inventory.hosting_access_token(os.environ)
    transport = protected.preflight.permission_probe(
        "Callable transport", "https://cloudresourcemanager.googleapis.com/v1/projects/" + protected.PROJECT,
        hosting_token, ["run.services.update", "run.services.setIamPolicy"])
    require(not transport["missing"], "Staging callable transport permissions missing")
    hosting = baseline["hostingRollback"]
    first = (ROOT / ("public" + protected.ASSETS[0])).read_bytes()
    write, get = release.write, release.get
    endpoint = release.endpoint(CREATE_ONLY)
    parent = endpoint.rsplit("/", 1)[0]
    expected_resource = endpoint.split("/", 4)[-1]
    plan = baseline["repairPlan"]
    existing = baseline["functions"]

    def check_hosting():
        current = original.current_hosting(hosting_token, first)
        require(all(current[key] == hosting[key] for key in ("release", "version", "config", "manifest")),
                "Staging Hosting changed after #532")

    def check_absent():
        try:
            get(CREATE_ONLY, endpoint, token)
        except RuntimeError as exc:
            if str(exc) == f"{CREATE_ONLY}: HTTP 404":
                return
            raise
        raise RuntimeError("Create-only Function already exists")

    def upload(name):
        base = release.endpoint(name).rsplit("/", 1)[0]
        source = write("Generate staging source upload", base + ":generateUploadUrl", "POST",
                       {"environment": "GEN_2"}, token)
        parsed = urlsplit(source["uploadUrl"])
        require(parsed.scheme == "https" and parsed.netloc == "storage.googleapis.com",
                "Unexpected staging source upload destination")
        write("Upload exact staging package", source["uploadUrl"], "PUT", archive,
              content_type="application/zip")
        return source["storageSource"]

    def complete(operation, resource):
        name = operation["name"]
        require(name.startswith(resource.rsplit("/functions/", 1)[0] + "/operations/")
                and re.fullmatch(r"[\w/-]+", name), "Unexpected Gen 2 operation")
        for _ in range(150):
            if operation.get("done"):
                require(not operation.get("error") and operation.get("response", {}).get("name") == resource,
                        "Gen 2 operation failed")
                return
            time.sleep(5)
            operation = get("Check Gen 2 operation", release.FUNCTION_API + "v2/" + name, token)
        raise RuntimeError("Gen 2 operation timed out")

    result = {"applicationSha": SHA, "preflightSha256": APPROVED_PREFLIGHT_SHA256,
              "status": "STOP_NO_RETRY", "revisions": {}, "rollbackVersion": hosting["version"]}
    output = Path("edge-case-v1-deploy-result.json")

    def record(**values):
        result.update(values)
        output.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")

    record(lastOperation="verify rollback and drift")
    check_hosting()
    check_absent()
    live = {}
    for name, item in existing.items():
        live[name] = release.function_config(name, token)
        protected.continuation.verify_snapshot(name, live[name], item)
        revision = item["rollbackRevision"]
        require(revision == live[name]["transport"]["run"]["latestReadyRevision"]
                and get("Verify pinned rollback revision", "https://run.googleapis.com/v2/" + revision, token)["name"] == revision,
                f"{name}: rollback revision changed")
        evidence = item["rollbackSource"]
        reference = evidence["reference"]
        if reference.get("retrievedVia") == "v2alpha.generateDownloadUrl":
            rollback = original.deployed_source(name, live[name], token)
        else:
            bucket, obj, generation = (reference[key] for key in ("bucket", "object", "generation"))
            url = (f"https://storage.googleapis.com/storage/v1/b/{bucket}/o/{quote(obj, safe='')}?"
                   + urlencode({"alt": "media", "generation": generation}))
            rollback = inventory.read("Read exact rollback generation", url, token)
        require(inventory.sha(rollback) == evidence["sha256"] and len(rollback) == evidence["bytes"],
                f"{name}: rollback source differs from #532")

    # Publish the Function consumers before Hosting exposes the new controls.
    manual = live[MARKER_REPAIR]["function"]
    build = manual["buildConfig"]
    runtime = manual["serviceConfig"]
    service_config = {key: runtime[key] for key in (
        "availableMemory", "availableCpu", "timeoutSeconds", "maxInstanceCount",
        "maxInstanceRequestConcurrency", "ingressSettings") if key in runtime}
    service_config.update(serviceAccountEmail=plan[CREATE_ONLY]["runtimeIdentity"],
                          environmentVariables=plan[MARKER_REPAIR]["markers"])
    check_absent()
    record(lastOperation="create " + CREATE_ONLY)
    body = {"name": expected_resource, "environment": "GEN_2",
            "buildConfig": {"runtime": build["runtime"], "entryPoint": CREATE_ONLY,
                            "serviceAccount": build["serviceAccount"],
                            "source": {"storageSource": upload(CREATE_ONLY)}},
            "serviceConfig": service_config}
    complete(write("Create exact staging callable", parent + "?" + urlencode({"functionId": CREATE_ONLY}),
                   "POST", body, token), expected_resource)
    created = release.function_config(CREATE_ONLY, token)
    require(created["function"]["serviceConfig"]["serviceAccountEmail"] == service_config["serviceAccountEmail"],
            "Create-only Function runtime identity differs")
    record(lastOperation="verify source and configure transport for " + CREATE_ONLY)
    protected.continuation.verify_deployed_archive(
        CREATE_ONLY, original.deployed_source(CREATE_ONLY, created, token), archive)
    service = created["function"]["serviceConfig"]["service"]
    update = subprocess.run(
        ["gcloud", "run", "services", "update", CREATE_ONLY.lower(), "--project=" + protected.PROJECT,
         "--region=us-central1", "--no-invoker-iam-check", "--quiet"],
        env={**os.environ, "CLOUDSDK_AUTH_ACCESS_TOKEN": hosting_token}, capture_output=True, timeout=300,
    )
    require(update.returncode == 0, "Create-only callable transport update failed")
    require(get("Verify application-auth transport", "https://run.googleapis.com/v2/" + service,
                hosting_token).get("invokerIamDisabled") is True, "Callable transport was not enabled")
    protected.continuation.verify_deployed_archive(
        CREATE_ONLY, original.deployed_source(CREATE_ONLY, release.function_config(CREATE_ONLY, token), token), archive)
    result["revisions"][CREATE_ONLY] = protected.continuation.expected_revision(
        CREATE_ONLY, release.function_config(CREATE_ONLY, token))

    # Deploy the payment event consumer before the callable producers.
    order = ("stripeBillingWebhook", "approveIntakeCall", "hydrateEnrollmentIntakePrefill",
             "supersedeEnrollmentIntakeInvites", "saveProposalEnrollmentAgreement",
             "issueProposalEnrollmentHandoff", "acceptProposalClientReview", "issueProposalClientReview",
             "createProposalDraft", "updateProposalDraft", "createProposalAutopaySetup",
             "createProposalCheckout", MARKER_REPAIR)
    require(set(order) == set(existing), "Unexpected staging update order")
    for name in order:
        require(release.function_config(name, token) == live[name], f"{name}: staging drift")
        record(lastOperation="update " + name)
        if name == MARKER_REPAIR:
            config = live[name]["function"]
            env = config["serviceConfig"].get("environmentVariables", {})
            markers = plan[name]["markers"]
            require(not (env.keys() & markers.keys()), "Staging markers already present")
            url = release.endpoint(name)
            resource = config["name"]
            payload = {"name": resource, "buildConfig": {"source": {"storageSource": upload(name)}},
                       "serviceConfig": {"environmentVariables": {**env, **markers}}}
            mask = "buildConfig.source.storageSource,serviceConfig.environmentVariables"
            complete(write("Update staging source and exact markers", url + "?" + urlencode({"updateMask": mask}),
                           "PATCH", payload, token), resource)
        else:
            release.source_update(name, archive, token)
        after = release.function_config(name, token)
        before_config = original.preserved_runtime_config(live[name])
        after_config = original.preserved_runtime_config(after)
        if name == MARKER_REPAIR:
            for config in (before_config, after_config):
                config["transport"]["run"]["template"]["containers"][0].pop("env", None)
            service_config = after_config["function"]["serviceConfig"]
            require(service_config.pop("environmentVariables") == {**env, **markers}, "Staging marker drift")
            before_config["function"]["serviceConfig"].pop("environmentVariables", None)
        require(after_config == before_config, f"{name}: serving runtime changed")
        protected.continuation.verify_deployed_archive(name, original.deployed_source(name, after, token), archive)
        result["revisions"][name] = protected.continuation.expected_revision(name, after)

    record(lastOperation="authenticated browser callable acceptance")
    subprocess.run(["node", "scripts/staging/edge-case-v1-acceptance.mjs", "transport"], check=True)
    check_hosting()
    record(lastOperation="prepare ten-asset overlay")
    version, files = original.prepare_hosting(hosting, hosting_token)
    require(files == hosting["proposed"], "Hosting overlay differs from #532")
    original.verify_hosting_version(version, hosting["config"], files, hosting_token)
    check_hosting()
    record(lastOperation="publish ten-asset overlay", hostingVersion=version)
    published = write("Publish protected staging overlay", original.HOSTING_API + protected.SITE +
                      "/releases?" + urlencode({"versionName": version}), "POST", {}, hosting_token)["name"]
    active = get("Read active staging release", original.HOSTING_API + protected.SITE +
                 "/releases?pageSize=1", hosting_token)["releases"][0]
    require(active["name"] == published and active["version"]["name"] == version, "Hosting release not active")
    for asset in protected.ASSETS:
        source = inventory.read("Verify live staging asset",
                                f"https://{protected.PROJECT}.web.app{asset}?" + urlencode({"release": published}))
        require(inventory.sha(source) == manifest["hostingAssets"]["public" + asset], "Live asset mismatch: " + asset)
    record(status="PASS_STAGING_DEPLOY", lastOperation="verified staging infrastructure", hostingRelease=published)


def run_preflight():
    protected.SHA = SHA
    protected.ENTRY_POINTS = manifest["functions"]
    protected.ASSETS = tuple(path.removeprefix("public") for path in manifest["hostingAssets"])
    protected.offline = offline
    protected.bind_scope()
    # Diagnose missing create permission without granting it or creating anything.
    protected.preflight.REQUIREMENTS["functions"] = list(dict.fromkeys(
        protected.preflight.REQUIREMENTS["functions"] + ["cloudfunctions.functions.create"]))
    strict_check = protected.inventory.archive_evidence
    original_get = protected.preflight.get
    live_public = {}

    def capture_draft_runtime(label, url, token):
        record = original_get(label, url, token)
        expected = (f"https://cloudfunctions.googleapis.com/v2/projects/{protected.PROJECT}"
                    "/locations/us-central1/functions/createProposalDraft")
        if url == expected and label == "createProposalDraft":
            settings = record.get("serviceConfig", {}).get("environmentVariables", {})
            for name in (*PUBLIC_SETTINGS, "GCLOUD_PROJECT", "LOG_EXECUTION_ID", "FUNCTION_TARGET",
                         "FIREBASE_CONFIG", "EVENTARC_CLOUD_EVENT_SOURCE"):
                if isinstance(settings.get(name), str):
                    live_public[name] = settings[name].encode()
        return record

    protected.preflight.get = capture_draft_runtime
    protected.inventory.archive_evidence = lambda archive: archive_diagnostic(
        archive, strict_check, protected.inventory.sha, live_public)
    try:
        protected.preflight.live(include_rules=False, output=EVIDENCE)
    finally:
        protected.inventory.archive_evidence = strict_check
        protected.preflight.get = original_get
    evidence = json.loads(EVIDENCE.read_text())
    # A missing create-only callable and missing legacy markers are expected
    # only when the existing authorized identity and rollback evidence qualify.
    manual_name = "manualEdgeCaseProposal"
    create_name = "executeHistoricalCashDisposition"
    manual = evidence["functions"].get(manual_name, {})
    permissions = evidence["permissionProbes"].get("functions", {}).get("evidence") or {}
    manual_qualified = (
        bool(manual.get("rollbackSource"))
        and manual.get("actAs", {}).get("missing") == []
        and manual.get("markers") == {"SANDMAN_STAGING_ACK": False, "SANDMAN_STAGING_PROJECT_ID": False}
        and not set(manual["markers"]) & set(
            manual["configuration"]["serviceConfig"].get("environmentVariables", {}).get("keys", []))
    )
    create_qualified = manual_qualified and "cloudfunctions.functions.create" in permissions.get("granted", [])
    plan = {}
    remaining = []
    for error in evidence["errors"]:
        if manual_qualified and error["check"] == manual_name and error.get("error") == "Missing or incorrect staging runtime markers":
            plan[manual_name] = {"operation": "add-staging-markers-and-update-source",
                                 "markers": dict.fromkeys(manual["markers"], protected.PROJECT)}
        elif create_qualified and error["check"] == create_name and error.get("error") == f"{create_name}: HTTP 404":
            plan[create_name] = {"operation": "create-only",
                                 "runtimeIdentity": manual["runtimeIdentity"]}
        else:
            remaining.append(error)
    require(set(plan) == {manual_name, create_name} or bool(remaining),
            "Expected #527 repair baseline changed; review before publishing")
    evidence["errors"] = remaining
    evidence["repairPlan"] = plan
    EVIDENCE.write_text(json.dumps(evidence, indent=2, sort_keys=True) + "\n")
    digest = protected.inventory.sha(EVIDENCE.read_bytes())
    print(json.dumps({
        "applicationSha": SHA, "preflightSha256": digest,
        "status": "PASS_READ_ONLY" if not remaining else "BLOCKED",
        "failedChecks": [item["check"] for item in remaining],
    }), flush=True)
    return int(bool(remaining))


if __name__ == "__main__":
    guard(os.environ)
    if sys.argv[1:] == ["--guard-only"]:
        sys.exit(0)
    if len(sys.argv) == 3 and sys.argv[1] == "--verify-approved-evidence":
        approved_staging_baseline(Path(sys.argv[2]))
        print(json.dumps({"status": "PASS_PINNED_EVIDENCE", "applicationSha": SHA,
                          "preflightSha256": APPROVED_PREFLIGHT_SHA256}))
    elif sys.argv[1:] == ["--offline"]:
        print(json.dumps(offline(), sort_keys=True))
    elif sys.argv[1:] == ["--package"]:
        require(os.environ["REQUESTED_ACTION"] == DEPLOY, "Packaging is deploy-only")
        offline()
        bind_scope()
        protected.original.package()
    else:
        require(not sys.argv[1:], "Unexpected release arguments")
        if os.environ["REQUESTED_ACTION"] == DEPLOY:
            staging_deploy()
        else:
            sys.exit(run_preflight())
