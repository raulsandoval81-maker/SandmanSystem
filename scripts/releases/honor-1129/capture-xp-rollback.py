"""Read-only inventory for the two existing Honor XP Functions."""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

PROJECT = "sandmandashboard"
REGION = "us-central1"
TARGETS = ("xpHttp", "incrementXp")


def source_pointer(name, metadata):
    expected = f"projects/{PROJECT}/locations/{REGION}/functions/{name}"
    build = metadata["buildConfig"]
    service = metadata["serviceConfig"]
    if (metadata["name"], metadata["environment"], metadata["state"], build["entryPoint"]) != (
        expected, "GEN_2", "ACTIVE", name
    ):
        raise ValueError(f"Unexpected live Function identity or state: {name}")
    source = build["sourceProvenance"]["resolvedStorageSource"]
    bucket, object_name, generation = source["bucket"], source["object"], str(source["generation"])
    if (not re.fullmatch(r"[a-z0-9][a-z0-9._-]+", bucket)
            or not re.fullmatch(r"[A-Za-z0-9_./-]+", object_name)
            or not re.fullmatch(r"[1-9][0-9]*", generation)):
        raise ValueError(f"Invalid immutable source pointer: {name}")
    if not service.get("revision") or not service.get("serviceAccountEmail"):
        raise ValueError(f"Missing live revision or runtime identity: {name}")
    return f"gs://{bucket}/{object_name}#{generation}"


def gcloud_json(*args):
    return json.loads(subprocess.check_output(["gcloud", *args, "--format=json"]))


def collect():
    rows = {}
    for name in TARGETS:
        scope = ("--project", PROJECT, "--region", REGION)
        metadata = gcloud_json("functions", "describe", name, "--gen2", *scope)
        uri = source_pointer(name, metadata)
        archive = subprocess.check_output(["gcloud", "storage", "cat", uri, "--project", PROJECT])
        if not archive.startswith(b"PK\x03\x04"):
            raise ValueError(f"Rollback object is not a source archive: {name}")
        current = gcloud_json("functions", "describe", name, "--gen2", *scope)
        if current != metadata:
            raise ValueError(f"Live Function changed while capturing evidence: {name}")
        rows[name] = {
            "function": metadata["name"],
            "revision": metadata["serviceConfig"]["revision"],
            "runtime": metadata["buildConfig"]["runtime"],
            "runtimeIdentity": metadata["serviceConfig"]["serviceAccountEmail"],
            "source": metadata["buildConfig"]["sourceProvenance"]["resolvedStorageSource"],
            "sourceArchiveSha256": hashlib.sha256(archive).hexdigest(),
            "sourceArchiveBytes": len(archive),
            "functionMetadataSha256": hashlib.sha256(
                json.dumps(metadata, sort_keys=True, separators=(",", ":")).encode()
            ).hexdigest(),
        }
    return {"status": "PASS_READ_ONLY_ROLLBACK_INVENTORY", "project": PROJECT, "functions": rows}


if __name__ == "__main__":
    Path(sys.argv[1]).write_text(json.dumps(collect(), indent=2) + "\n")
