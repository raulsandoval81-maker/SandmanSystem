"""Read-only permission and rollback checks, shared by preflight and publish."""
import importlib.util
import json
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
    def act_as():
        if not existing: return "Existing callable identity is unavailable"
        runtime=existing.get("serviceConfig",{}).get("serviceAccountEmail","")
        if not runtime.endswith(f"@{project}.iam.gserviceaccount.com"): return "Runtime is outside the staging project"
        endpoint=f"https://iam.googleapis.com/v1/projects/-/serviceAccounts/{runtime}:testIamPermissions"
        if "iam.serviceAccounts.actAs" not in cloud.permission_probe(token,endpoint,{"iam.serviceAccounts.actAs"}):
            return "Missing iam.serviceAccounts.actAs"
    def archive():
        src=receipt["callable"]["source"]
        url="https://storage.googleapis.com/storage/v1/b/"+quote(src["bucket"],safe="")+"/o/"+quote(src["object"],safe="")+"?"+urlencode({"generation":src["generation"]})
        row=json.loads(context.hosting.read(url,token=token))
        if str(row.get("generation"))!=str(src["generation"]): return "Rollback object generation differs"

    for label,step in (("Existing callable read",read_callable),("Function update and source permissions",update_access),
                       ("Existing runtime actAs",act_as),("Rollback object metadata read",archive)):
        probe(label,step)
    return results

def summarize(results):
    return "; ".join(f"{label}: {row.get('detail',row['status'])}" for label,row in results.items())

def passed(results):
    return bool(results) and all(row["status"]=="pass" for row in results.values())
