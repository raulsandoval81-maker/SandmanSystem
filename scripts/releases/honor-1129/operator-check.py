"""Read-only: check Rules operator permissions, rollback bytes, and scheduler."""
import hashlib, json, subprocess, urllib.request

P = "sandmandashboard"
APP = "604ff4fcb6986dce3fa42ca3c334d574f86c20a7"
OP = "raulsandoval81@gmail.com"
RULE = f"projects/{P}/rulesets/ec1d8209-4d35-4650-b0cb-e6f304d04216"
SHA = "d64698dfc0a9845c25fcb990d4cb262ba6184a7fe23e511e0d436b1d9e1bba22"
R = "https://firebaserules.googleapis.com/v1/"
PTR = R + f"projects/{P}/releases/cloud.firestore"
DB = f"projects/{P}/databases/(default)/documents"
SYSTEM, BACKUP = [f"{DB}/spartanDeliverySettings/{x}" for x in ("system", "honor1129StageTestBackup")]
PERMS = {"firebaserules.rulesets.create", "firebaserules.releases.update"}

def require(ok, why):
    if not ok:
        raise ValueError(why)

def schedule(rows):
    mapped = {r.get("missing") or r.get("found", {}).get("name"): r for r in rows}
    require(len(rows) == 2 and set(mapped) == {SYSTEM, BACKUP}
            and mapped[BACKUP].get("missing") == BACKUP and "found" not in mapped[BACKUP], "Scheduler backup present or response unexpected")
    r = mapped[SYSTEM]
    if r.get("missing") == SYSTEM and "found" not in r:
        return None
    found = r.get("found", {})
    fields = found.get("fields", {})
    require(found.get("name") == SYSTEM and found.get("updateTime")
            and fields.get("enabled", {"booleanValue": False}) == {"booleanValue": False}
            and "honor1129TestRun" not in fields, "Scheduler not verified off")
    return found["updateTime"]

def verify(read):
    iam = f"https://cloudresourcemanager.googleapis.com/v1/projects/{P}:testIamPermissions"
    url = f"https://firestore.googleapis.com/v1/{DB}:batchGet"
    body = {"documents": [SYSTEM, BACKUP], "mask": {"fieldPaths": ["enabled", "honor1129TestRun"]}}
    require(PERMS <= set(read(iam, {"permissions": sorted(PERMS)}).get("permissions", [])), "Required Rules permissions missing")
    v = schedule(read(url, body))
    require(read(PTR)["rulesetName"] == RULE, "Live Rules pointer drift")
    files = read(R + RULE)["source"]["files"]
    require(len(files) == 1 and files[0]["name"] == "firestore.rules"
            and hashlib.sha256(files[0]["content"].encode()).hexdigest() == SHA, "Rollback Rules bytes differ")
    require(schedule(read(url, body)) == v and read(PTR)["rulesetName"] == RULE, "Production drift during check")
    return {"status":"PASS_OPERATOR_READ_ONLY", "project":P, "applicationSha":APP,
            "schedulerEnabled":False, "schedulerVersion":v, "rollbackRuleset":RULE, "rollbackRulesSha256":SHA}

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def main():
    account = subprocess.check_output(["gcloud","auth","list","--filter=status:ACTIVE","--format=value(account)"], text=True).strip()
    require(account == OP, "Wrong Cloud Shell identity")
    token = subprocess.check_output(["gcloud","auth","print-access-token",f"--account={OP}"], text=True).strip()
    client = urllib.request.build_opener(NoRedirect())
    def read(url, body=None):
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(url, data, {"Authorization":"Bearer " + token,"Content-Type":"application/json"})
        with client.open(request, timeout=20) as response:
            return json.load(response)
    print(json.dumps(verify(read), sort_keys=True))

if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as err:
        raise SystemExit(f"BLOCKED: {err}")
