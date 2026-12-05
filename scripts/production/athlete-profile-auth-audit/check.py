"""Read-only production metadata; does not invoke any callable or read any athlete."""
import json
import os
import re
import sys
import urllib.error
import urllib.request

PROJECT = "sandmandashboard"
RESOURCE = f"projects/{PROJECT}/locations/us-central1/functions/getAthleteProfileFeed"
URL = "https://cloudfunctions.googleapis.com/v2/" + RESOURCE
REPO = "raulsandoval81-maker/SandmanSystem"
WORKFLOW = REPO + "/.github/workflows/athlete-profile-auth-audit.yml@refs/heads/main"
HEX = re.compile(r"^[a-f0-9]{40}$")
TIME = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_): return None

def validate_context(env):
    expected = {"CONFIRM_PROJECT": PROJECT, "GITHUB_REPOSITORY": REPO,
                "GITHUB_REF": "refs/heads/main", "GITHUB_WORKFLOW_REF": WORKFLOW,
                "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_RUN_ATTEMPT": "1"}
    if any(env.get(key) != value for key, value in expected.items()):
        raise ValueError("Production audit context not verified")

def safe_metadata(data):
    if data.get("name") != RESOURCE:
        raise ValueError("Unexpected function name")
    code = data.get("buildConfig") or {}
    if code.get("entryPoint") not in {"getAthleteProfileFeed", None}:
        raise ValueError("Unexpected function entry point")
    src = code.get("sourceProvenance", {}).get("resolvedStorageSource", {})
    git = code.get("sourceProvenance", {}).get("resolvedRepoSource", {}).get("commitSha", "")
    known = {git} if isinstance(git, str) and HEX.fullmatch(git) else set()
    allowed_labels = {"deployment-sha", "source-sha", "release-sha", "github-sha", "commit-sha", "sandman-release-sha"}
    known |= {v for k,v in data.get("labels", {}).items()
              if k in allowed_labels and isinstance(v, str) and HEX.fullmatch(v)}
    updated = data.get("updateTime", "")
    runtime = code.get("runtime", "")
    rev = data.get("serviceConfig", {}).get("revision", "")
    return {
        "state": data.get("state") if data.get("state") in {"ACTIVE","FAILED","DEPLOYING","DELETING","UNKNOWN"} else "UNKNOWN",
        "updated": updated if isinstance(updated, str) and TIME.fullmatch(updated) else None,
        "runtime": runtime if isinstance(runtime, str) and re.fullmatch(r"nodejs\d+",runtime) else None,
        "revision": rev if isinstance(rev, str) and re.fullmatch(r"getathleteprofilefeed-[a-z0-9-]{1,60}",rev) else None,
        "repositoryCommitCandidates": sorted(known),
        "hasStorageGeneration": str(src.get("generation", "")).isdigit(),
        "provesAuthorizeOnly": False,
    }

def metadata_get(token):
    req = urllib.request.Request(URL, headers={"Authorization":"Bearer "+token, "Accept":"application/json"}, method="GET")
    with urllib.request.build_opener(NoRedirect).open(req, timeout=18) as result:
        return json.load(result)

def main():
    validate_context(os.environ)
    import google.auth
    from google.auth.transport.requests import Request
    creds, project = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
    if project != PROJECT: raise ValueError("Unexpected authenticated project")
    creds.refresh(Request())
    print("ATHLETE PROFILE PRODUCTION FUNCTION METADATA: "+json.dumps(safe_metadata(metadata_get(creds.token)),sort_keys=True))

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        a = {"name": RESOURCE, "state":"ACTIVE","buildConfig":{"runtime":"nodejs22","entryPoint":"getAthleteProfileFeed","environmentVariables":{"SECRET":"test"}},
             "serviceConfig":{"uri":"unshared","revision":"getathleteprofilefeed-00001-abc"}}
        out = safe_metadata(a)
        assert out["state"] == "ACTIVE" and out["provesAuthorizeOnly"] is False
        assert "SECRET" not in json.dumps(out) and "unshared" not in json.dumps(out)
        for data in ({"name":"wrong"},):
            try: safe_metadata(data)
            except ValueError: pass
            else: raise AssertionError("wrong target accepted")
        try: validate_context({"CONFIRM_PROJECT": PROJECT, "GITHUB_REF":"refs/heads/demo"})
        except ValueError: pass
        else: raise AssertionError("wrong context accepted")
        print("PASS: read-only audit target and safe output")
    else:
        try: main()
        except urllib.error.HTTPError as err:
            raise SystemExit(f"STOP: Cloud Functions metadata GET returned HTTP {err.code}. No callable invocation or production changes.")
        except (urllib.error.URLError, ValueError) as err:
            raise SystemExit(f"STOP: metadata check did not complete ({type(err).__name__}). No production changes.")
