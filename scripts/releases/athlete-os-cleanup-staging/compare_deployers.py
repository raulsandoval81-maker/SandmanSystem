"""Inspect the existing staging release state and probe one allowlisted principal."""
import json
import os
from urllib.error import HTTPError, URLError

import preflight as p
import readiness

BASELINE_FUNCTION = ("challengeblockcall-00001-sel", "7f29ca7c37dee2c0393a0a1887fe354a0b2cab837f731aa1df35e1478729b81e")
BASELINE_HOSTING = (
    "sites/sandman-combat-staging/releases/1796518032328000",
    "sites/sandman-combat-staging/versions/9c5848aa81e45ac3",
)
ACCOUNTS = ("sandman-staging-deployer", "sandman-practice-deployer")


def check(token, account):
    if account not in ACCOUNTS:
        raise ValueError("Unexpected staging principal")
    url = p.FUNCTIONS + p.CALLABLE
    report = {}

    def observe(label, operation):
        try:
            report[label] = operation()
        except HTTPError as exc:
            report[label] = f"HTTP {exc.code}"
        except (URLError, ValueError, RuntimeError, KeyError):
            report[label] = "Unverified"

    def function_baseline():
        state = p.function_state(token)
        return "unchanged" if (state["revision"], state["observedConfigSha256"]) == BASELINE_FUNCTION else "drifted"

    def hosting_baseline():
        return "unchanged" if tuple(p.hosting.active(token)) == BASELINE_HOSTING else "drifted"

    def update():
        needed = {"cloudfunctions.functions.update"}
        have = readiness.cloud.permission_probe(token, url + ":testIamPermissions", needed)
        return "reported granted" if needed <= have else "not granted"

    observe("Exact Challenge Block update", update)
    observe("Challenge Block revision/configuration", function_baseline)
    observe("Active staging Hosting", hosting_baseline)
    receipt = {"callable":{"source":{"bucket":"gcf-v2-sources-991554514268-us-central1",
               "object":"challengeBlockCall/function-source.zip","generation":"1796001359034606"}}}
    report["Permission probes"] = readiness.checks(p,token,receipt)
    return report


if __name__ == "__main__":
    print(json.dumps({"principal":os.environ["COMPARE_ACCOUNT"],"readOnly":True,
                      "result":check(os.environ["COMPARE_ACCESS_TOKEN"],os.environ["COMPARE_ACCOUNT"])},sort_keys=True))
