"""Read the production scheduler and rules. No writes or credential output."""
from datetime import datetime, timezone
import hashlib
import json
import subprocess
import urllib.request

PROJECT = "sandmandashboard"
APP = "d61628a3a9faf62edca413fffb288421d0553bc3"
PHASE = "COACH_CADENCE_1151_PRODUCTION"
OPERATOR = "raulsandoval81@gmail.com"
RULESET = f"projects/{PROJECT}/rulesets/78f7b79e-a87e-4e7e-9cbe-e0b98d755b7f"
RULES_SHA = "cc0afae7af6cb9b15b330c4ece7bd3c60c6dde9d756dece0aaaa6372dd1d4f0a"
RULES = "https://firebaserules.googleapis.com/v1/"
RELEASE = f"{RULES}projects/{PROJECT}/releases/cloud.firestore"
DB = f"projects/{PROJECT}/databases/(default)/documents"
SYSTEM, BACKUP = (f"{DB}/spartanDeliverySettings/{name}" for name in
                  ("system", "honor1129StageTestBackup"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def scheduler(read):
    rows = read(f"https://firestore.googleapis.com/v1/{DB}:batchGet",
                {"documents": [SYSTEM, BACKUP], "mask": {"fieldPaths": ["enabled", "honor1129TestRun"]}})
    docs = {row.get("missing") or row.get("found", {}).get("name"): row for row in rows}
    require(len(rows) == 2 and set(docs) == {SYSTEM, BACKUP}
            and docs[BACKUP].get("missing") == BACKUP and "found" not in docs[BACKUP],
            "Scheduler rollback marker present or readback incomplete")
    row = docs[SYSTEM]
    if row.get("missing") == SYSTEM and "found" not in row:
        return None
    found = row.get("found", {})
    flags = found.get("fields", {})
    require("missing" not in row and found.get("name") == SYSTEM and found.get("updateTime")
            and flags.get("enabled", {"booleanValue": False}) == {"booleanValue": False}
            and "honor1129TestRun" not in flags, "Automatic workout drops not verified off")
    return found["updateTime"]


def check(read):
    version = scheduler(read)
    require(read(RELEASE)["rulesetName"] == RULESET, "Production rules pointer changed")
    files = read(RULES + RULESET)["source"]["files"]
    require(len(files) == 1 and files[0]["name"] == "firestore.rules"
            and hashlib.sha256(files[0]["content"].encode()).hexdigest() == RULES_SHA,
            "Production rules content changed")
    require(read(RELEASE)["rulesetName"] == RULESET and scheduler(read) == version,
            "Production changed during operator check")
    return {"status": "PASS_COACH_CADENCE_OPERATOR_READ_ONLY", "project": PROJECT,
            "applicationSha": APP, "phase": PHASE, "ruleset": RULESET, "rulesSha256": RULES_SHA,
            "schedulerEnabled": False, "schedulerVersion": version,
            "checkedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def main():
    account = subprocess.check_output(
        ["gcloud", "auth", "list", "--filter=status:ACTIVE", "--format=value(account)"], text=True).strip()
    require(account == OPERATOR, "Wrong Cloud Shell identity")
    token = subprocess.check_output(["gcloud", "auth", "print-access-token", f"--account={OPERATOR}"],
                                    text=True).strip()
    client = urllib.request.build_opener(NoRedirect())

    def read(url, body=None):
        request = urllib.request.Request(
            url, data=json.dumps(body).encode() if body is not None else None,
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
        with client.open(request, timeout=20) as response:
            return json.load(response)

    print(json.dumps(check(read), separators=(",", ":"), sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as err:
        raise SystemExit(f"BLOCKED: {err}")
