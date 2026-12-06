"""Read-only rollback and scope evidence for the Athlete OS cleanup; no publish path."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PROJECT = "sandman-combat-staging"
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = f"{REPO}/.github/workflows/staging-exact-sha-release.yml@refs/heads/main"
CALLABLE = f"projects/{PROJECT}/locations/us-central1/functions/challengeBlockCall"
FUNCTIONS = "https://cloudfunctions.googleapis.com/v2/"
spec = importlib.util.spec_from_file_location("staging_hosting_helpers", HERE.parent / "arsenal-page-staging" / "publish.py")
hosting = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hosting)
require = hosting.require

def digest(data):
    return hashlib.sha256(data).hexdigest()

def canonical_digest(obj):
    return digest(json.dumps(obj, sort_keys=True, separators=(",", ":")).encode())

def package(root=ROOT, manifest=HERE / "manifest.json"):
    data = json.loads(manifest.read_text())
    require(set(data)=={"project","functions","candidate","additions"}
            and data["project"] == PROJECT and data["functions"] == ["challengeBlockCall"],
            "Wrong project or callable scope")
    paths = data["candidate"]
    require(len(paths)==19 and data["additions"] == ["/assets/js/athlete-cleanup-copy.js"]
            and set(data["additions"]) < set(paths), "Wrong Hosting scope")
    for path, expected in paths.items():
        require(re.fullmatch(r"/(?:athletes/|assets/(?:js|css)/)[A-Za-z0-9_./-]+",path)
                and ".." not in path.split("/") and re.fullmatch(r"[a-f0-9]{64}",expected), "Invalid asset entry")
        asset = (root / "public" / path.lstrip("/")).resolve()
        require(asset.is_relative_to((root / "public").resolve()) and digest(asset.read_bytes()) == expected,
                f"Candidate asset checksum mismatch: {path}")
    return data

def guard(env, head):
    expected = {"GITHUB_REPOSITORY":REPO, "GITHUB_REF":"refs/heads/main",
                "GITHUB_WORKFLOW_REF":WORKFLOW,"GITHUB_EVENT_NAME":"workflow_dispatch",
                "GITHUB_RUN_ATTEMPT":"1","CONFIRM_PROJECT":PROJECT,
                "ATHLETE_OS_ACTION":"athlete-os-cleanup-readonly",
                "ATHLETE_OS_RELEASE_ID":"athlete-os-cleanup-1039"}
    require(all(env.get(k)==v for k,v in expected.items()), "Wrong protected staging context")
    require(re.fullmatch(r"[a-f0-9]{40}",head or "") and env.get("ATHLETE_OS_SOURCE")==head
            and env.get("GITHUB_SHA")==head, "Exact reviewed staging source not confirmed")
    require(env.get("AVATAR_MODE")=="preflight", "Only read-only staging mode is supported")

def function_state(token):
    row=json.loads(hosting.read(FUNCTIONS + CALLABLE, token=token))
    build=row.get("buildConfig",{})
    service=row.get("serviceConfig",{})
    source=build.get("sourceProvenance",{}).get("resolvedStorageSource") or build.get("source",{}).get("storageSource",{})
    revision=service.get("revision")
    require(row.get("name")==CALLABLE and row.get("environment")=="GEN_2" and row.get("state")=="ACTIVE"
            and build.get("entryPoint")=="challengeBlockCall" and all(source.get(k) for k in ("bucket","object","generation"))
            and revision and service.get("serviceAccountEmail","").endswith(f"@{PROJECT}.iam.gserviceaccount.com"),
            "Cannot verify the exact existing Challenge Block callable and rollback generation")
    return {"name":CALLABLE, "revision":revision, "source":{k:source[k] for k in ("bucket","object","generation")},
            "observedConfigSha256":canonical_digest({"build":build,"service":service})}

def inspect(token, plan, head):
    release, version=hosting.active(token)
    row=hosting.api(token,"GET",version)
    live=hosting.files(token,version)
    # Firebase's JSON mapping returns int64 fileCount as a decimal string.
    # Accept that shape (and integer fixtures) without accepting coercion or drift.
    declared=row.get("fileCount")
    require(row.get("status")=="FINALIZED" and isinstance(row.get("config"),dict),
            "Staging Hosting version is not finalized or its config is missing")
    require(type(declared) is int or (isinstance(declared,str) and re.fullmatch(r"(?:0|[1-9][0-9]{0,18})",declared)),
            "Staging Hosting fileCount is missing or not an integer")
    count=int(declared)
    require(len(live)==count and len(live)>100,
            f"Incomplete staging Hosting inventory: expected {count}, read {len(live)}")
    marker=json.loads(hosting.public("/staging-environment.json",version))
    require(marker.get("projectId")==PROJECT and marker.get("environment")=="staging"
            and marker.get("syntheticDataOnly") is True, "Staging isolation marker did not pass")
    paths=set(plan["candidate"])
    additions=set(plan["additions"])
    require(paths-additions <= live.keys() and not additions.intersection(live), "Staging candidate collides with baseline")
    callable_before=function_state(token)
    require(hosting.active(token)==(release,version) and function_state(token)==callable_before,
            "Staging changed during verification")
    return {"project":PROJECT,"candidateSha":head,"readOnly":True,
            "hosting":{"release":release,"rollbackVersion":version,
                       "priorHashes":{path:live.get(path) for path in sorted(paths)},
                       "inventorySha256":canonical_digest(live),"configSha256":canonical_digest(row["config"])},
            "callable":callable_before,"candidate":plan["candidate"]}

if __name__ == "__main__":
    import sys
    try:
        plan=package()
        if sys.argv[1:]==["verify"]:
            print("19 Hosting assets and one existing callable verified offline")
        else:
            require(not sys.argv[1:], "Unexpected arguments")
            head=subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()
            guard(os.environ, head)
            token=os.environ.get("ATHLETE_OS_STAGING_TOKEN","").strip()
            require(token and not any(c.isspace() for c in token), "Missing scoped staging token")
            receipt=inspect(token,plan,head)
            output=Path("athlete-os-cleanup-staging-receipt.json")
            output.write_text(json.dumps(receipt,indent=2,sort_keys=True)+"\n")
            print("Read-only staging baseline passed: 19 Hosting entries and existing Challenge Block rollback evidence.",flush=True)
            import readiness
            result=readiness.checks(sys.modules[__name__],token,receipt)
            print("Staging release readiness (no writes): "+readiness.summarize(result),flush=True)
            require(readiness.passed(result),"Staging release readiness is blocked; no deployment attempted")
    except (OSError,ValueError,KeyError) as exc:
        raise SystemExit(f"STOP: {exc}") from None
