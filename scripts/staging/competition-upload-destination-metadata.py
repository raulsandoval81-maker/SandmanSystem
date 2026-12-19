"""Request one signed staging upload destination and emit only safe metadata."""
import importlib
import json
import os
import re
import sys
from urllib.parse import urlsplit

p = importlib.import_module("competition-schedule-readonly")
ACTION = "competition-upload-destination-metadata"


def destination_metadata(response):
    hostname = urlsplit(response.get("uploadUrl", "")).hostname or ""
    bucket = response.get("storageSource", {}).get("bucket", "")
    p.require(re.fullmatch(r"[a-zA-Z0-9.-]{1,253}", hostname), "Upload hostname unavailable or malformed")
    p.require(re.fullmatch(r"[a-z0-9._-]{3,222}", bucket), "Upload bucket unavailable or malformed")
    # Match the project number and region independently. No validator is changed.
    parts = re.fullmatch(
        r"gcf-v2-uploads-(?P<project>[0-9]+)-(?P<region>[a-z0-9-]+)(?:\.cloudfunctions\.appspot\.com)?",
        bucket,
    )
    return {
        "hostname": hostname,
        "bucket": bucket,
        "projectMatches": bool(parts and parts["project"] == p.NUMBER),
        "regionMatches": bool(parts and parts["region"] == "us-central1"),
    }


def main(env):
    p.guard(env)
    p.require(env.get("ACTION") == ACTION and env.get("RELEASE_ID") == "competition-schedule-2b2562cf",
              "Unexpected metadata-only action or release")
    token = env.get("STAGING_TOKEN")
    p.require(token, "Missing authorized staging identity")
    result = p.read_json("Request upload destination metadata", p.FUNCTIONS + p.PARENT + "/functions:generateUploadUrl",
                         token, {"environment": "GEN_2"})
    print(json.dumps(destination_metadata(result)))


if __name__ == "__main__":
    try:
        main(os.environ)
    except p.Blocked as error:
        sys.exit(f"STOP: {error}")
    except (AttributeError, TypeError, ValueError, OSError):
        sys.exit("STOP: Unreadable upload metadata. Raw response withheld.")
