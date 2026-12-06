"""Read-only permission and rollback checks, shared by preflight and publish."""
import importlib.util
import json
import re
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode

spec=importlib.util.spec_from_file_location("athlete_staging_cloud",Path(__file__).resolve().parents[3]/"scripts/staging/command-center-862-release.py")
cloud=importlib.util.module_from_spec(spec)
spec.loader.exec_module(cloud)

def checks(context, token, receipt, before=None):
    project=context.PROJECT
    resource=context.FUNCTIONS+context.CALLABLE
    existing=before
    results={}

    def probe(label, operation):
        try:
            detail=operation()
            results[label]={"status":"pass"} if detail is None else {"status":"blocked","detail":detail}
        except HTTPError as e:
            results[label]={"status":"blocked","detail":f"HTTP {e.code}"}
        except URLError:
            results[label]={"status":"blocked","detail":"Network error"}
        except (ValueError,KeyError,RuntimeError):
            results[label]={"status":"blocked","detail":"Unexpected response or scope"}
    def read_callable():
        nonlocal existing
        if existing is None: existing=cloud.request(token,resource)
        if existing.get("name")!=context.CALLABLE: return "Callable identity differs"
    def update_access():
        need={"cloudfunctions.functions.update","cloudfunctions.functions.sourceCodeSet"}
        have=cloud.permission_probe(token,f"https://cloudresourcemanager.googleapis.com/v1/projects/{project}:testIamPermissions",need)
        if need-have: return "Missing "+", ".join(sorted(need-have))
    def verify_act_as(account):
        endpoint=f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{account}:testIamPermissions"
        if "iam.serviceAccounts.actAs" not in cloud.permission_probe(token,endpoint,{"iam.serviceAccounts.actAs"}):
            return "Missing iam.serviceAccounts.actAs"

    def staging_account(value):
        return isinstance(value,str) and re.fullmatch(
            r"[a-z][a-z0-9-]{4,29}@" + re.escape(project) + r"\.iam\.gserviceaccount\.com", value)

    def runtime_act_as():
        if not existing: return "Existing callable identity is unavailable"
        runtime=existing.get("serviceConfig",{}).get("serviceAccountEmail","")
        if not staging_account(runtime): return "Runtime is not a verified staging service account"
        return verify_act_as(runtime)

    def build_act_as():
        if not existing: return "Existing callable identity is unavailable"
        configured=existing.get("buildConfig",{}).get("serviceAccount","")
        if not isinstance(configured,str): return "Build service account is not explicit"
        parts=configured.split("/")
        if (len(parts)!=4 or parts[0]!="projects" or parts[1] not in (project,"991554514268","-")
            or parts[2]!="serviceAccounts" or not staging_account(parts[3])):
            return "Build service account is not an explicit staging identity"
        return verify_act_as(parts[3])

    def archive():
        src=receipt["callable"]["source"]
        url="https://storage.googleapis.com/storage/v1/b/"+quote(src["bucket"],safe="")+"/o/"+quote(src["object"],safe="")+"?"+urlencode({"generation":src["generation"]})
        row=json.loads(context.hosting.read(url,token=token))
        if str(row.get("generation"))!=str(src["generation"]): return "Rollback object generation differs"

    for label,step in (("Existing callable read",read_callable),("Function update and source permissions",update_access),
                       ("Existing runtime actAs",runtime_act_as),("Existing build actAs",build_act_as),
                       ("Rollback object metadata read",archive)):
        probe(label,step)
    return results

def summarize(results):
    return "; ".join(f"{label}: {row.get('detail',row['status'])}" for label,row in results.items())

def passed(results):
    return bool(results) and all(row["status"]=="pass" for row in results.values())
