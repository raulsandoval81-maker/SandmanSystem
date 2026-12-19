"""Offline staging reader release checks. This module never calls a cloud API."""
from dataclasses import dataclass
from hashlib import sha256
import importlib
import re

create = importlib.import_module("competition-stage-create")
require = create.p.require
SERVICE = create.run_service(create.READER)
BASELINE = create.READER_REVISION
BASELINE_RESOURCE = f"{SERVICE}/revisions/{BASELINE}"
PROJECT = create.PROJECT
REGION = "us-central1"


@dataclass(frozen=True)
class RevisionPlan:
    revision: str
    image: str
    baseline_etag: str
    runtime_fingerprint: str
    baseline_traffic: tuple[str, ...]

    def private_deploy_args(self):
        return (
            "gcloud", "run", "deploy", SERVICE.rsplit("/", 1)[-1],
            f"--project={PROJECT}", f"--region={REGION}", f"--image={self.image}",
            f"--revision-suffix={self.revision.removeprefix(SERVICE.rsplit('/', 1)[-1] + '-')}",
            "--no-traffic",
        )


def revision_image(revision):
    containers = revision.get("containers")
    require(isinstance(containers, list) and len(containers) == 1
            and isinstance(containers[0], dict), "Unexpected reader container layout")
    image = containers[0].get("image", "")
    require(isinstance(image, str) and re.fullmatch(
        rf"us-central1-docker\.pkg\.dev/{PROJECT}/[a-zA-Z0-9_./-]+@sha256:[0-9a-f]{{64}}", image
    ), "Reader revision must identify an immutable staging image")
    return image


def runtime_fingerprint(revision):
    # Cloud Run supplies independent metadata for each revision. Compare runtime settings.
    fields = (
        "containers", "serviceAccount", "timeout", "maxInstanceRequestConcurrency",
        "scaling", "executionEnvironment", "volumes", "vpcAccess", "encryptionKey",
        "sessionAffinity", "serviceMesh", "nodeSelector", "gpuZonalRedundancyDisabled",
    )
    return create.fingerprint({key: revision[key] for key in fields if key in revision})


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
    require(service.get("template", {}).get("revision") == BASELINE and revision.get("name") == BASELINE_RESOURCE,
            "Reader rollback revision drifted")
    require(isinstance(service.get("etag"), str) and bool(service["etag"]), "Missing reader service ETag")
    require(isinstance(run_id, str) and re.fullmatch(r"[1-9][0-9]{0,19}", run_id), "Invalid rollout run ID")
    name = f"{SERVICE.rsplit('/', 1)[-1]}-repair-{run_id}"
    require(isinstance(existing_revisions, set) and BASELINE_RESOURCE in existing_revisions
            and f"{SERVICE}/revisions/{name}" not in existing_revisions, "Reader revision inventory missing or name already exists")
    return RevisionPlan(name, revision_image(revision), service["etag"], runtime_fingerprint(revision),
                        (f"{BASELINE}=100",))


def verify_private_canary(plan, service, revision):
    """Stop on an unexpected response before any access or traffic change."""
    assert_private_service(service, plan.revision, BASELINE)
    require(revision.get("name") == f"{SERVICE}/revisions/{plan.revision}"
            and revision_image(revision) == plan.image, "Unexpected canary revision or image")
    require(runtime_fingerprint(revision) == plan.runtime_fingerprint, "Reader canary runtime changed")
