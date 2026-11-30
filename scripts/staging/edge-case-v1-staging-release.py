"""Register the cumulative Edge Case candidate for protected read-only preflight."""
import importlib.util
import io
import zipfile
import json
import os
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("protected_release", HERE / "pr622-staging-release.py")
protected = importlib.util.module_from_spec(spec)
spec.loader.exec_module(protected)

manifest = json.loads((HERE / "edge-case-v1-release.json").read_text())
SHA = "ac445c87c982aba8f6ba56a5c1e02ec963e3db6f"
ACTION = "edge-case-v1-readonly-preflight"
ROOT = Path("pr614-candidate")
EVIDENCE = Path("edge-case-v1-preflight.json")
require = protected.require


def guard(env):
    inventory = protected.inventory
    for key, expected in {
        "GITHUB_REPOSITORY": inventory.REPO,
        "GITHUB_REF": "refs/heads/main",
        "GITHUB_WORKFLOW_REF": inventory.WORKFLOW,
        "CONFIRM_PROJECT": protected.PROJECT,
        "CONFIRM_SHA": SHA,
        "REQUESTED_ACTION": ACTION,
    }.items():
        require(env.get(key) == expected, f"Unexpected {key}")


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
    if sys.argv[1:] == ["--offline"]:
        print(json.dumps(offline(), sort_keys=True))
    else:
        require(not sys.argv[1:], "Unexpected preflight arguments")
        sys.exit(run_preflight())
