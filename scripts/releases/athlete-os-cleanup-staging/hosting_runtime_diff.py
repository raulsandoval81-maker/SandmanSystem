"""Read-only, field-name-only diagnosis for the exact pair from run #587."""
import json
import os
import re
import subprocess
from urllib.error import HTTPError

import hosting_resume as h

def guard(env, head):
    expected = {"GITHUB_REPOSITORY":h.p.REPO, "GITHUB_REF":"refs/heads/main",
                "GITHUB_WORKFLOW_REF":h.p.WORKFLOW, "GITHUB_EVENT_NAME":"workflow_dispatch",
                "GITHUB_RUN_ATTEMPT":"1", "CONFIRM_PROJECT":h.p.PROJECT, "AVATAR_MODE":"preflight",
                "ATHLETE_OS_ACTION":"athlete-os-compare-readonly", "ATHLETE_OS_RELEASE_ID":"athlete-os-cleanup-1039"}
    h.require(all(env.get(k)==v for k,v in expected.items()) and not env.get("ATHLETE_OS_RELEASE_APPROVAL"),
              "Wrong protected read-only context")
    h.require(re.fullmatch(r"[a-f0-9]{40}",head or "") and env.get("GITHUB_SHA")==head
              and env.get("ATHLETE_OS_SOURCE")==head, "Reviewed diagnostic SHA differs")

def field_diffs(old, new, path):
    if type(old) is not type(new):
        return [path+" (type changed)"]
    if isinstance(old,dict):
        changes=[]
        for key in sorted(old.keys() | new.keys()):
            label=key if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.-]{0,79}",key) else "[redacted-key]"
            field=path+"."+label
            if key not in old:
                changes.append(field+" (added)")
            elif key not in new:
                changes.append(field+" (removed)")
            else:
                changes.extend(field_diffs(old[key],new[key],field))
        return changes
    if isinstance(old,list):
        if len(old)!=len(new):
            return [path+" (length changed)"]
        return [d for i,(a,b) in enumerate(zip(old,new)) for d in field_diffs(a,b,f"{path}[{i}]")]
    return [path] if old!=new else []

def normalize_environment(rows):
    normalized=[]
    for container in rows:
        row=dict(container)
        if "env" in row:
            env=row["env"]
            h.require(isinstance(env,list) and all(isinstance(e.get("name"),str) for e in env),
                      "Unexpected environment variable schema")
            by_name={e["name"]:e for e in env}
            h.require(len(by_name)==len(env),"Duplicate environment names cannot be normalized")
            row["env"]=by_name
        normalized.append(row)
    return normalized

def inspect(token):
    verified=h.p.function_state(token)
    h.require(verified.get("revision")==h.REVISION and verified.get("source")==h.SOURCE, "Active callable drifted")
    base="https://run.googleapis.com/v2/"+h.SERVICE+"/revisions/"
    before,after=(h.normalize_revision(json.loads(h.h.read(base+rev, token=token)),rev)
                  for rev in (h.PREVIOUS,h.REVISION))
    report={"readOnly":True, "revisions":[h.PREVIOUS,h.REVISION], "totalChanges":0, "fields":[]}
    a,b=before["containers"],after["containers"]
    diffs=field_diffs(normalize_environment(a),normalize_environment(b),"containers")
    h.require(h.p.function_state(token)==verified,"Active callable changed during diagnosis")
    report.update(environmentOrderOnly=(a!=b and not diffs),totalChanges=len(diffs),fields=diffs[:100])
    return report

if __name__ == "__main__":
    try:
        head=subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()
        guard(os.environ,head)
        token=os.environ.get("COMPARE_ACCESS_TOKEN","").strip()
        h.require(token and not any(c.isspace() for c in token),"Missing read-only staging token")
        print(json.dumps(inspect(token), sort_keys=True))
    except HTTPError as exc:
        raise SystemExit(f"STOP_NO_RETRY: diagnostic read returned HTTP {exc.code}") from None
    except (ValueError, KeyError, OSError, RuntimeError) as exc:
        raise SystemExit("STOP_NO_RETRY: runtime diagnostic did not verify its staging scope or response") from None
