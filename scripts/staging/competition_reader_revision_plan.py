"""Offline staging reader release checks. This module never calls a cloud API."""
from dataclasses import dataclass, field
from hashlib import sha256
import importlib
import json
import re

create = importlib.import_module("competition-stage-create")
require = create.p.require
SERVICE = create.run_service(create.READER)
BASELINE = create.READER_REVISION
BASELINE_RESOURCE = f"{SERVICE}/revisions/{BASELINE}"
PROJECT = create.PROJECT
PATCH_URL = f"https://run.googleapis.com/v2/{SERVICE}?updateMask=template,traffic"
RUNTIME = "nodejs22"


@dataclass(frozen=True)
class RevisionPlan:
    revision: str
    image: str
    baseline_etag: str
    runtime_fingerprint: str
    baseline_traffic: tuple[str, ...]

    # Keep the exact checked request in memory without exposing its environment
    # or secret references through the plan representation.
    patch_body: bytes = field(repr=False)
    patch_url: str = field(init=False, default=PATCH_URL)


def require_revision_target(revision, expected_revision):
    require(revision.get("name") == f"{SERVICE}/revisions/{expected_revision}"
            and revision.get("service") in (SERVICE, "listmycompetitionevents"),
            "Unexpected reader revision target: name, service")


def revision_image(revision):
    containers = revision.get("containers")
    require(isinstance(containers, list) and len(containers) == 1
            and isinstance(containers[0], dict), "Unexpected reader container layout")
    image = containers[0].get("image", "")
    require(isinstance(image, str) and re.fullmatch(
        rf"us-central1-docker\.pkg\.dev/{PROJECT}/[a-zA-Z0-9_./-]+@sha256:[0-9a-f]{{64}}", image
    ), "Reader immutable staging digest unverified: containers.image")
    return image


# Revision resource identity, status, and API client provenance, as documented
# by the Cloud Run v2 Revision and RevisionTemplate references. Labels and
# annotations can carry user configuration and are intentionally compared.
REVISION_METADATA = {
    "name", "uid", "generation", "createTime", "updateTime", "deleteTime", "expireTime",
    "launchStage", "service", "reconciling", "conditions", "observedGeneration", "logUri",
    "satisfiesPzs", "scalingStatus", "creator", "etag",
}
CLIENT_METADATA = {"client", "clientVersion"}


def runtime_configuration(snapshot, *, template=False):
    containers = snapshot.get("containers")
    require(isinstance(containers, list) and len(containers) == 1
            and isinstance(containers[0], dict), "Unexpected reader container layout")
    # Cloud Run marks buildInfo as output only.
    container = {key: value for key, value in containers[0].items() if key != "buildInfo"}
    ignored = CLIENT_METADATA | ({"revision"} if template else REVISION_METADATA)
    config = {key: value for key, value in snapshot.items() if key not in ignored}
    labels = config.pop("labels", {})
    require(isinstance(labels, dict), "Reader runtime equivalence unproven: labels")
    labels = labels.copy()
    # Cloud Logging lists these as Cloud Run platform labels. Exclude only the
    # exact Functions pair, with values tied to the verified reader runtime.
    for label, expected in (("goog-managed-by", "cloudfunctions"), ("goog-cloudfunctions-runtime", RUNTIME)):
        if label in labels:
            require(labels.pop(label) == expected, f"Reader provider label unverified: labels.{label}")
    if labels:
        config["labels"] = labels
    return {**config, "containers": [container]}


def pre_deploy_fingerprint(proposed_template, revision, image):
    proposed = {key: value for key, value in proposed_template.items() if key != "revision"}
    current = runtime_configuration(revision)
    require(proposed["containers"][0].get("image") == image == revision_image(revision),
            "Reader proposed digest mismatch: containers.image")
    require(create.fingerprint(proposed["containers"]) == create.fingerprint(current["containers"]),
            "Reader runtime equivalence unproven: containers")
    require(create.fingerprint(proposed.get("labels")) == create.fingerprint(current.get("labels")),
            "Reader runtime equivalence unproven: labels")
    fingerprint = create.fingerprint(current)
    require(create.fingerprint(proposed) == fingerprint,
            "Reader runtime equivalence unproven: revision template")
    return fingerprint


def assert_private_service(service, latest, serving):
    require(service.get("name") == SERVICE and service.get("invokerIamDisabled", False) is False
            and service.get("reconciling", False) is False
            and isinstance(service.get("generation"), str)
            and service.get("generation") == service.get("observedGeneration"),
            "Unexpected staging service identity, access, or reconciliation state")
    resource = f"{SERVICE}/revisions/{latest}"
    require(service.get("latestCreatedRevision") == resource and service.get("latestReadyRevision") == resource,
            "Unexpected latest staging reader revision")
    statuses = service.get("trafficStatuses")
    require(isinstance(statuses, list) and len(statuses) == 1 and isinstance(statuses[0], dict)
            and statuses[0].get("revision") == serving and statuses[0].get("percent") == 100
            and not statuses[0].get("tag"), "Unexpected reader traffic or tag")


def prepare(function, service, revision, archive, run_id, existing_revisions):
    labels = function.get("labels", {})
    config = function.get("serviceConfig", {})
    build = function.get("buildConfig", {})
    require(function.get("name") == create.resource(create.READER) and function.get("state") == "ACTIVE"
            and function.get("environment") == "GEN_2" and config.get("service") == SERVICE
            and config.get("revision") == BASELINE and build.get("entryPoint") == create.READER
            and build.get("runtime") == RUNTIME
            and labels.get("sandman-create-run") == create.READER_RUN
            and labels.get("sandman-source-sha") == create.p.CANDIDATE,
            "Unexpected reader Function or reviewed candidate")
    source = build.get("sourceProvenance", {}).get("resolvedStorageSource", {})
    expected_buckets = {
        f"gcf-v2-sources-{create.NUMBER}-us-central1",
        f"gcf-v2-uploads-{create.NUMBER}.us-central1.cloudfunctions.appspot.com",
    }
    require(source.get("bucket") in expected_buckets and isinstance(source.get("object"), str)
            and bool(source["object"]) and re.fullmatch(r"[1-9][0-9]*", str(source.get("generation", ""))),
            "Missing generation-pinned staging reader source")
    require(isinstance(archive, bytes) and 0 < len(archive) <= 10_000_000
            and sha256(archive).hexdigest() == create.READER_SHA256, "Reader archive does not match run #730")
    assert_private_service(service, BASELINE, BASELINE)
    template = service.get("template")
    require(isinstance(template, dict) and template.get("revision") == BASELINE,
            "Reader rollback revision drifted")
    require_revision_target(revision, BASELINE)
    require(isinstance(service.get("etag"), str) and bool(service["etag"]), "Missing reader service ETag")
    require(isinstance(run_id, str) and re.fullmatch(r"[1-9][0-9]{0,19}", run_id), "Invalid rollout run ID")
    name = f"{SERVICE.rsplit('/', 1)[-1]}-repair-{run_id}"
    require(isinstance(existing_revisions, set) and BASELINE_RESOURCE in existing_revisions
            and f"{SERVICE}/revisions/{name}" not in existing_revisions, "Reader revision inventory missing or name already exists")
    image = revision_image(revision)
    proposed = runtime_configuration(template, template=True)
    container = proposed["containers"][0]
    require(not container.get("sourceCode") and not container.get("baseImageUri")
            and service.get("buildConfig", {}).get("enableAutomaticUpdates", False) is False,
            "Reader runtime equivalence unproven: containers.sourceCode, containers.baseImageUri, buildConfig.enableAutomaticUpdates")
    proposed["revision"] = name
    # Replace the saved image reference explicitly. Never resolve or trust its tag.
    container["image"] = image
    body = json.dumps({
        "name": SERVICE,
        "etag": service["etag"],
        "template": proposed,
        "traffic": [{"type": "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION", "revision": BASELINE, "percent": 100}],
    }, sort_keys=True, allow_nan=False).encode("utf-8")
    fingerprint = pre_deploy_fingerprint(json.loads(body)["template"], revision, image)
    return RevisionPlan(name, image, service["etag"], fingerprint, (f"{BASELINE}=100",), body)


def verify_private_canary(plan, service, revision):
    """Stop on an unexpected response before any access or traffic change."""
    assert_private_service(service, plan.revision, BASELINE)
    require_revision_target(revision, plan.revision)
    require(revision_image(revision) == plan.image, "Unexpected canary revision or image")
    require(create.fingerprint(runtime_configuration(revision)) == plan.runtime_fingerprint,
            "Reader canary runtime changed")
