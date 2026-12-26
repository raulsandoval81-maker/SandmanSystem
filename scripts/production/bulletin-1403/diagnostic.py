"""Protected read-only evidence. Never return a release baseline or success."""

import concurrent.futures
import json
import os
import posixpath
import re
from datetime import datetime, timezone, timedelta
from urllib.error import HTTPError
from urllib.request import Request, build_opener
from urllib.parse import unquote, urljoin, urlsplit

import protected as p
import scope


def emit(check, status, **evidence):
    # JSON escapes control characters. Never print exceptions or downloaded content.
    print(json.dumps(dict(check=check, status=status, **evidence), sort_keys=True))


def safe_iam_http_error(err):
    """Return only fixed Google status/reason codes, never error text or metadata."""
    allowed_status = {"INVALID_ARGUMENT", "PERMISSION_DENIED", "UNAUTHENTICATED",
                      "NOT_FOUND", "FAILED_PRECONDITION", "UNAVAILABLE",
                      "RESOURCE_EXHAUSTED", "INTERNAL"}
    allowed_reason = {"INVALID_RESOURCE_NAME", "RESOURCE_NOT_FOUND",
                      "RESOURCE_TYPE_NOT_SUPPORTED", "INVALID_ARGUMENT",
                      "UNSUPPORTED_RESOURCE_TYPE", "PERMISSION_DENIED",
                      "IAM_PERMISSION_DENIED", "SERVICE_DISABLED", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"}
    try:
        body = err.read(16385)
        if len(body) > 16384:
            return {}
        error = json.loads(body).get("error", {})
        if not isinstance(error, dict):
            return {}
        result = {}
        status = error.get("status")
        if isinstance(status, str) and status in allowed_status:
            result["googleStatus"] = status
        details = error.get("details", [])
        if isinstance(details, list):
            reasons = {d.get("reason") for d in details if isinstance(d, dict)
                       and isinstance(d.get("reason"), str) and d["reason"] in allowed_reason}
            if reasons:
                result["googleReasons"] = sorted(reasons)
        return result
    except (ValueError, TypeError, AttributeError, OSError):
        return {}


def attempt(label, fn):
    try:
        return fn()
    except HTTPError as err:
        evidence = safe_iam_http_error(err) if label.startswith(("default database IAM ", "conditional Rules IAM ", "IAM binding evidence ", "conditional database IAM ")) else {}
        emit(label, "BLOCK", http=err.code, **evidence)
    except RuntimeError as err:
        # Only allow fixed validation messages and reviewed module names.
        safe = {
            "traffic split",
            "source locator",
            "rollback archive",
            "callable drift",
            "service drift",
            "rules source",
            "unrecognized live rules",
            "actAs",
            "aggregate audit unavailable",
            "policy main",
            "duplicate source entry",
            "origin drift",
            "metadata moved",
            "rollback moved",
            "Hosting drift",
        }
        for name in p.POLICY_ENTRY:
            safe.add("policy export " + name)
            safe.update("policy mismatch " + name + " " + m for m in p.POLICY_HASHES)
        emit(
            label, "BLOCK", reason=str(err) if str(err) in safe else "validation failed"
        )
    except Exception:
        emit(label, "BLOCK", reason="unavailable or failed validation")
    return None


def check(label, fn):
    def run():
        fn()
        emit(label, "PASS")

    attempt(label, run)


RULES_WRITES = frozenset(("firebaserules.rulesets.create", "firebaserules.releases.update"))
OWNER_ROLES = {
    "bulletinFacilityAudit": (p.DATABASE_READS, 'resource.name == "' + p.DATABASE + '" && '),
    "bulletinRulesRelease": (RULES_WRITES, ""),
}


def google_iam_read(token, url, body):
    # Only fixed read-only Google queries. No mutation endpoints are permitted.
    allowed = {
        "https://policytroubleshooter.googleapis.com/v3/iam:troubleshoot",
        "https://cloudresourcemanager.googleapis.com/v3/projects/" + p.PROJECT + ":getIamPolicy",
    }
    p.need(url in allowed, "unexpected IAM endpoint")
    req = Request(url, data=json.dumps(body).encode(), method="POST",
                  headers={"Authorization": "Bearer " + token, "Content-Type": "application/json",
                           "x-goog-user-project": p.PROJECT})
    with build_opener(p.read.NoRedirect()).open(req, timeout=25) as response:
        return json.load(response)


def match_binding(policy, role, role_id, now):
    expected, prefix = OWNER_ROLES[role_id]
    name = "projects/" + p.PROJECT + "/roles/" + role_id
    member = "serviceAccount:" + p.host.PRODUCTION_PRINCIPAL
    p.need(policy.get("version") == 3 and isinstance(policy.get("bindings"), list),
           "conditional policy unavailable")
    p.need(role.get("name") == name and not role.get("deleted", False)
           and role.get("stage") != "DISABLED"
           and set(role.get("includedPermissions", [])) == expected, "role scope mismatch")
    bindings = [b for b in policy["bindings"] if b.get("role") == name
                and member in b.get("members", [])]
    p.need(len(bindings) == 1, "role missing or ambiguous")
    condition = bindings[0].get("condition", {})
    pattern = re.escape(prefix) + r'request\.time < timestamp\("(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)"\)'
    match = re.fullmatch(pattern, condition.get("expression", ""))
    p.need(match is not None, "binding scope mismatch")
    expires = datetime.fromisoformat(match.group(1).replace("Z", "+00:00"))
    p.need(timedelta(0) < expires - now <= timedelta(hours=2), "window expired or too wide")
    return expires.isoformat()


def binding_evidence(token, role_id):
    p.need(role_id in OWNER_ROLES, "unknown owner role")
    policy = google_iam_read(token, "https://cloudresourcemanager.googleapis.com/v3/projects/" +
                             p.PROJECT + ":getIamPolicy", {"options":{"requestedPolicyVersion":3}})
    role = p.read.request(token, p.read.IAM + "projects/" + p.PROJECT + "/roles/" + role_id)
    expiration = match_binding(policy, role, role_id, datetime.now(timezone.utc))
    emit("IAM binding evidence " + role_id, "PASS", expires=expiration,
         grantsReleaseAuthority=False)


def troubleshoot_evidence(token, permission, database=False):
    p.need(permission in (p.DATABASE_READS if database else RULES_WRITES), "unexpected IAM permission")
    resource = p.IAM_PROJECT_RESOURCE
    context = {"request":{"receiveTime": datetime.now(timezone.utc).isoformat()}}
    if database:
        context["resource"] = {"name": p.DATABASE}
    query = {"principal": p.host.PRODUCTION_PRINCIPAL, "fullResourceName": resource,
             "permission": permission, "conditionContext": context}
    out = google_iam_read(token, "https://policytroubleshooter.googleapis.com/v3/iam:troubleshoot",
                          {"accessTuple": query})
    echoed = out.get("accessTuple", {})
    p.need(all(echoed.get(k) == query[k] for k in ("principal", "fullResourceName", "permission")),
           "IAM resource mismatch")
    received = echoed.get("conditionContext", {}).get("request", {}).get("receiveTime")
    p.need(isinstance(received, str) and datetime.fromisoformat(received.replace("Z","+00:00")) ==
           datetime.fromisoformat(query["conditionContext"]["request"]["receiveTime"]), "IAM time mismatch")
    if database:
        p.need(echoed.get("conditionContext", {}).get("resource", {}).get("name") == p.DATABASE, "IAM resource mismatch")
    decision = out.get("overallAccessState")
    emit(("conditional database IAM " if database else "conditional Rules IAM ") + permission,
         "PASS" if decision == "CAN_ACCESS" else "BLOCK",
         verdict=decision if decision in ("CAN_ACCESS", "CANNOT_ACCESS", "UNKNOWN_INFO",
                                          "UNKNOWN_CONDITIONAL", "OVERALL_ACCESS_STATE_UNSPECIFIED")
         else "UNRECOGNIZED", grantsReleaseAuthority=False)


def conditional_permission_evidence(token, granted):
    for role_id in OWNER_ROLES:
        attempt("IAM binding evidence " + role_id, lambda role_id=role_id: binding_evidence(token, role_id))
    for permission in sorted(RULES_WRITES - granted):
        attempt("conditional Rules IAM " + permission,
                lambda permission=permission: troubleshoot_evidence(token, permission))
    for permission in sorted(p.DATABASE_READS - granted):
        attempt("conditional database IAM " + permission,
                lambda permission=permission: troubleshoot_evidence(token, permission, database=True))


def references(path, raw, affected):
    text = unquote(raw.decode("utf-8").replace(r"\/", "/"))
    hits = {target for target in affected if target in text}
    text = re.sub(r"\s+", " ", text)
    for literal in re.findall(r"""["'` ]([^"'\s`<>]+)["'` ]""", text):
        try:
            absolute = urljoin("https://sandmancombat.com" + path, literal)
            resolved = posixpath.normpath(urlsplit(absolute).path)
            if resolved in affected:
                hits.add(resolved)
        except ValueError:
            continue
    return sorted(hits)


def scan_extra(path, affected):
    # Only public, static Hosting paths. No credentials or execution.
    row = {"path": path, "origins": {}}
    for origin in scope.ORIGINS:
        try:
            raw = scope.asset(origin, path)
            hits = references(path, raw, affected)
            row["origins"][origin] = dict(
                result="literal reference" if hits else "no literal found",
                targets=hits,
                sha256=scope.sha(raw),
            )
        except Exception:
            row["origins"][origin] = {"result": "unknown"}
    return row


def callers(files, plan):
    tracked = {
        "/" + f[7:]
        for f in p.git("ls-tree", "-r", "--name-only", p.APP, "--", "public")
        .decode()
        .splitlines()
    }
    extra = sorted(
        path
        for path in files
        if path != scope.DELETE
        and path.lower().endswith((".js", ".mjs", ".html", ".htm", ".cjs"))
        and path not in tracked
    )
    affected = {k[6:] for k in plan["changes"] if k.startswith("public/")}
    emit("extra caller inventory", "PASS" if set(extra) == set(scope.EXTRA) else "BLOCK", count=len(extra))
    # Emit the complete list first, even if a public fetch later times out.
    for path in extra:
        emit("public path", "OBSERVED" if path in scope.EXTRA else "BLOCK", path=path)
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        for row in pool.map(lambda path: scan_extra(path, affected), extra):
            pin = scope.EXTRA.get(row["path"])
            safe = pin and all(item.get("sha256") == pin and item.get("targets") == []
                               for item in row["origins"].values())
            emit("static references", "PASS" if safe else "BLOCK", **row)


def hosting(t, plan):
    live = p.host.latest(t)
    emit(
        "Hosting pointer",
        "PASS" if live == p.PRIOR else "BLOCK",
        release=live[0],
        version=live[1],
    )
    version = attempt(
        "Hosting metadata", lambda: p.read.request(t, p.read.HOST + live[1])
    )
    files = attempt("Hosting files", lambda: p.host.inventory(t, live[1]))

    def rollback():
        config = p.read.digest(version["config"])
        ok = (
            version["name"] == live[1]
            and version["status"] == "FINALIZED"
            and int(version["fileCount"]) == len(files)
            and config == p.frame.CONFIG
        )
        emit(
            "Hosting rollback",
            "PASS" if ok and live == p.PRIOR else "BLOCK",
            config=config,
            inventory=p.read.digest(files),
            count=len(files),
        )

    if version and files:
        attempt("Hosting rollback", rollback)
    else:
        emit("Hosting rollback", "UNKNOWN")
    if files:
        check("Hosting overlay preservation", lambda: p.overlay(files, plan))
        attempt("caller inventory", lambda: callers(files, plan))
    else:
        emit("caller inventory", "UNKNOWN", reason="Hosting files unavailable")


def rules(t):
    base = "projects/" + p.PROJECT
    pointer = p.api.j(p.api.RULES + base + "/releases/cloud.firestore", t)[
        "rulesetName"
    ]
    p.need(re.fullmatch(base + r"/rulesets/[a-zA-Z0-9_-]+", pointer), "ruleset path")
    emit("Rules pointer", "PASS" if pointer == p.RULE else "BLOCK", ruleset=pointer)
    files = p.api.j(p.api.RULES + pointer, t)["source"]["files"]
    p.need(len(files) == 1 and files[0]["name"] == "firestore.rules", "rules source")
    raw = files[0]["content"].encode()
    emit(
        "Rules rollback",
        "PASS" if scope.sha(raw) == scope.OLD else "BLOCK",
        sha256=scope.sha(raw),
        expected=scope.OLD,
    )
    candidate = scope.rules(raw)
    emit("isolated paraAnnouncements", "PASS", sha256=scope.sha(candidate))


def permissions(t):
    result = p.read.request(
        t, p.read.CRM + "projects/" + p.PROJECT + ":testIamPermissions", p.PERMISSIONS
    )
    granted = set(result.get("permissions", []))
    for permission in p.PERMISSIONS:
        emit(permission, "PASS" if permission in granted else "BLOCK", scope="project")
    return granted


def account(t, email):
    p.need(re.fullmatch(r"[\w.-]+@[\w.-]+\.gserviceaccount\.com", email), "account")
    result = p.read.request(
        t,
        p.read.IAM
        + "projects/"
        + p.PROJECT
        + "/serviceAccounts/"
        + email
        + ":testIamPermissions",
        ["iam.serviceAccounts.actAs"],
    )
    p.need("iam.serviceAccounts.actAs" in result.get("permissions", []), "actAs")


def function(t, name):
    path = p.api.PARENT + "/functions/" + name
    p.need(name in p.TARGETS or name in p.POLICY_ENTRY, "function scope")
    f = p.api.j(p.api.CF + path, t)
    build, service = f["buildConfig"], f["serviceConfig"]
    emit(
        name + " metadata",
        "OBSERVED",
        digest=p.api.digest(f),
        revision=service.get("revision"),
        runtime=build.get("runtime"),
    )
    if name in p.TARGETS:
        check(
            name + " runtime actAs", lambda: account(t, service["serviceAccountEmail"])
        )
        check(
            name + " build actAs",
            lambda: account(t, build["serviceAccount"].split("/")[-1]),
        )
        for kind, url in (
            ("function", p.api.CF + path),
            ("service", p.api.RUN + p.api.PARENT + "/services/" + name.lower()),
        ):
            check(
                name + " " + kind + " IAM read",
                lambda: p.api.j(url + ":getIamPolicy", t),
            )
    archive = attempt(
        name + " serving revision and archive", lambda: p.active_archive(t, name)
    )
    if not archive:
        emit(
            name + (" Youth policy" if name in p.POLICY_ENTRY else " rollback"),
            "UNKNOWN",
            reason="verified archive unavailable",
        )
        return
    active, run, _, _, src, raw = archive
    p.need(f == active, "metadata moved")
    emit(
        name + " active archive",
        "PASS",
        generation=src["generation"],
        sha256=p.sha(raw),
        traffic=p.api.digest(run),
    )
    if name in p.POLICY_ENTRY:
        check(name + " unchanged production witness",
              lambda: p.verify_witness(name, service["revision"], src["generation"], raw))
        # Enumerate individual mismatches even when the export check will fail.
        modules = {
            p.POLICY_ENTRY[name],
            "policy/f8StrengthHonorAccessPolicy",
            "services/authoritativeXpService",
        }
        if name == "spartanSessionCall":
            modules.update(("services/honorSubmission", "services/spartanSessions"))
        with p.zipfile.ZipFile(p.io.BytesIO(raw)) as z:
            for module in sorted(modules):
                key = "lib/" + module + ".js"
                actual = p.sha(z.read(key)) if z.namelist().count(key) == 1 else None
                emit(
                    name + " " + module,
                    "PASS" if actual == p.POLICY_HASHES[module] else "BLOCK",
                    actual=actual,
                    expected=p.POLICY_HASHES[module],
                )
        check(name + " Youth policy", lambda: p.verify_policy(name, raw))
    else:
        evidence = p.snapshot(t, name)
        p.need(evidence["archive"] == p.sha(raw), "rollback moved")
        emit(name + " rollback", "PASS", **evidence)


def inventory(t):
    rows = p.api.pages(
        p.api.CF + p.api.PARENT + "/functions", t, "functions", {"pageSize": 100}
    )
    emit(
        "Functions inventory",
        "PASS",
        count=len(rows),
        digest=p.api.digest(sorted((f["name"], f["updateTime"]) for f in rows)),
    )


def facility():
    report = p.audit_report()
    # Additional evidence only. Keep every project permission check intact.
    exact = report.get("readScope") == "projects/" + p.PROJECT + "/databases/(default)"
    emit("effective default database transaction, queries and projected get",
         "PASS" if exact else "BLOCK", grantsReleaseAuthority=False)
    p.need(exact, "database mismatch")
    # Only the existing aggregate projection, never document paths or raw labels.
    p.need(
        type(report["stop"]) is bool
        and all(
            re.fullmatch(r"[A-Za-z0-9_. -]+", k) and type(v) is int and v >= 0
            for k, v in report["counts"].items()
        ),
        "invalid aggregates",
    )
    emit(
        "facility scope", "BLOCK" if report["stop"] else "PASS", counts=report["counts"]
    )


def collect(t, plan):
    emit("posting hold", "BLOCK", reason="held revision and restrictive Rules not confirmed live")
    emit(
        "cached clients",
        "BLOCK",
        reason="archive.js retained, old server drain unverified",
    )
    granted = attempt("project permissions", lambda: permissions(t))
    for permission in sorted(p.DATABASE_READS - (granted or set())):
        check("default database IAM " + permission,
              lambda: p.need(p.database_iam(t, permission), "database IAM not confirmed"))
    conditional_permission_evidence(t, set(granted or []))
    attempt("live Rules and isolated block", lambda: rules(t))
    attempt("Functions inventory", lambda: inventory(t))
    attempt("facility scope", facility)
    for name in (*p.TARGETS, *p.POLICY_ENTRY):
        attempt(name + " source and rollback", lambda: function(t, name))
    check("Ceremonies exclusion", p.frame.verify_ceremony)
    attempt("Hosting baseline", lambda: hosting(t, plan))
    check("both public origins", lambda: scope.public(plan))
    check(
        "Hosting unchanged",
        lambda: p.need(p.host.latest(t) == p.PRIOR, "Hosting drift"),
    )
    check("current main", p.frame.current_main)
    emit("activation", "BLOCK", reason="diagnostic only, no release baseline")


def main():
    p.approval(os.environ)
    p.need(os.environ["MODE"] == "diagnostic", "diagnostic only")
    plan = p.checked()
    token = p.access_token(os.environ)
    p.read.project_identity(token)
    collect(token, plan)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        emit(
            "diagnostic incomplete",
            "BLOCK",
            reason="authorization or prerequisite failure",
        )
    raise SystemExit(1)
