#!/usr/bin/env python3
"""Read-only preflight and local overlay for the reviewed Honor coach fix."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PLAN = json.loads((HERE / "candidate.json").read_text())
TARGETS = {
    "staging": ("sandman-combat-staging", "sandman-combat-staging", "sandman-combat-staging.web.app"),
    "production": ("sandmandashboard", "sandman-main", "sandman-main.web.app"),
}
HOSTING_API = "https://firebasehosting.googleapis.com/v1beta1/"
HOSTING = {
    "/coaches/lanes/honor/index.html": "/coaches/lanes/honor/",
    "/coaches/lanes/honor/review.js": "/coaches/lanes/honor/review.js",
}
HONOR_REVIEW = "public/coaches/lanes/honor/review.js"
PRODUCTION_REVIEW_BASE = "f0443bfa8a585b3ca8e1389f61501ea7902c1c06"
PRODUCTION_REVIEW_BLOB = "e7b6da394407b235016ec16e2a0f4d393339c6e4"
PRODUCTION_REVIEW_BASE_SHA256 = "aadf596f9e0b01b00074125e0c36fbd9d9354ed81fe2d8d4f4fc60fb0fef7f89"
PRODUCTION_REVIEW_PACKAGE_SHA256 = "1b286b424b5ecf5cb81c45ba16f98fc14d2b98db9a3a2e33097e575721cc5098"
PILOT_CARD = (
    b'  if (entry?.status === "closed" && entry.awardMode === "automatic") {\n'
    b'    return `<details class="submission-card" style="padding:12px;border:1px solid #27304a;border-radius:14px;margin-bottom:12px;">\n'
    b'      <summary>${esc(athleteName || athleteId)} \xc2\xb7 ${esc(key)} \xc2\xb7 Auto-awarded +${esc(String(entry.awardedXp ?? 0))} XP</summary>\n'
    b'      <div style="white-space:pre-wrap;line-height:1.45;margin-top:10px;">${esc(entry.body || "")}</div>\n'
    b'    </details>`;\n'
    b'  }\n'
)
PILOT_FILTER = b'        if (entry.status === "closed" && entry.awardMode !== "automatic") return;\n'
PRODUCTION_FILTER = b'        if (entry.status === "closed") return;\n'
XP_JS = "lib/modules/xpHttp.js"
IDENTITY_JS = "lib/services/honorSessionIdentity.js"
POLICY_JS = "lib/services/honorReviewReconciliationPolicy.js"
ENGINE_JS = "lib/services/authoritativeXpService.js"
ENTRY = b"""const admin = require('firebase-admin/app'); if (!admin.getApps().length) admin.initializeApp();
exports.xpHttp = require('./lib/modules/xpHttp.js').xpHttp;
"""
REGION = "us-central1"
MAX_ARCHIVE = 30 * 1024 * 1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def canonical(row):
    return json.dumps(row, sort_keys=True, separators=(",", ":")).encode()


def cmd(*args, data=None):
    return subprocess.run(args, cwd=ROOT, input=data, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, timeout=90, check=True).stdout


def git_blob(data):
    return hashlib.sha1(("blob %d\0" % len(data)).encode() + data).hexdigest()


def pinned():
    old, new = {}, {}
    for version, dest, ref in (("baseBlobs", old, PLAN["base"]),
                               ("candidateBlobs", new, PLAN["candidate"])):
        for path, digest in PLAN[version].items():
            raw = cmd("git", "show", ref + ":" + path)
            require(git_blob(raw) == digest, "Unexpected reviewed blob: " + path)
            dest[path] = raw
    require(old["functions/tsconfig.json"] == new["functions/tsconfig.json"], "Compiler config drift")
    changes = {k for k in old.keys() | new.keys() if old.get(k) != new.get(k)}
    require(changes == {"functions/src/modules/xpHttp.ts", "functions/src/services/honorReviewReconciliationPolicy.ts",
                        *("public" + path for path in HOSTING)}, "Unexpected release-source delta")
    return old, new


def hosting_profile(env, old, new):
    if env == "staging":
        return old, new
    require(env == "production", "Unknown Hosting profile")
    live_base = cmd("git", "show", PRODUCTION_REVIEW_BASE + ":" + HONOR_REVIEW)
    require(git_blob(live_base) == PRODUCTION_REVIEW_BLOB and
            sha(live_base) == PRODUCTION_REVIEW_BASE_SHA256,
            "Unexpected pinned production Honor review base")
    reviewed = new[HONOR_REVIEW]
    require(git_blob(reviewed) == PLAN["candidateBlobs"][HONOR_REVIEW],
            "Unexpected staged Honor review candidate")
    require(reviewed.count(PILOT_CARD) == 1 and reviewed.count(PILOT_FILTER) == 1,
            "Expected exact two pilot-only Honor review hunks")
    package = reviewed.replace(PILOT_CARD, b"", 1).replace(PILOT_FILTER, PRODUCTION_FILTER, 1)
    require(sha(package) == PRODUCTION_REVIEW_PACKAGE_SHA256,
            "Unexpected production Honor package bytes")
    return {**old, HONOR_REVIEW: live_base}, {**new, HONOR_REVIEW: package}


def compile_module(raw, config):
    parsed = json.loads(config)
    compiler = ROOT / "functions/node_modules/typescript/lib/typescript.js"
    source = """
const fs=require('node:fs'), ts=require(process.argv[1]);
if (ts.version !== process.argv[2]) process.exit(2);
const settings=ts.convertCompilerOptionsFromJson(JSON.parse(process.argv[3]),'.').options;
const result=ts.transpileModule(fs.readFileSync(0,'utf8'),{fileName:'src/release-source.ts',compilerOptions:settings,reportDiagnostics:true});
if (result.diagnostics.length) process.exit(3);
process.stdout.write(result.outputText);
"""
    return cmd("node", "-e", source, str(compiler), PLAN["typescript"],
               json.dumps(parsed["compilerOptions"]), data=raw)


def read_zip(raw):
    require(len(raw) <= MAX_ARCHIVE, "Source package too large for this preflight")
    rows, size = {}, 0
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        for item in archive.infolist():
            name = item.filename.rstrip("/")
            require(re.fullmatch(r"[A-Za-z0-9_@./-]+", name) and
                    all(x not in ("", ".", "..") for x in name.split("/")) and
                    not stat.S_ISLNK(item.external_attr >> 16), "Unsafe source archive member")
            if item.is_dir():
                continue
            size += item.file_size
            require(size <= MAX_ARCHIVE and name not in rows, "Invalid source package inventory")
            rows[name] = archive.read(item)
    return rows


def archive_zip(files):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for k, raw in sorted(files.items()):
            archive.writestr(k, raw)
    return out.getvalue()


def binding_body(data, name):
    # Both receipt-ID helpers are plain functions with single return bodies.
    text = data.decode()
    result = re.search(r"(?m)^function " + name + r"\([^)]*\) \{\n(?:    [^\n]+\n)+\}", text)
    require(result is not None, "Live receipt-key helper is missing: " + name)
    return result.group(0)


def overlay_function(raw, old_handler, new_handler, policy, identity, known_engine):
    files = read_zip(raw)
    require(files.get("index.cjs") == ENTRY and
            json.loads(files.get("package.json", b"{}")).get("main") == "index.cjs" and
            "package-lock.json" in files, "Live rollback archive is not the known single-export xpHttp layout")
    require(files.get(XP_JS) == old_handler, "Live xpHttp does not match the reviewed pre-fix handler")
    require(POLICY_JS not in files, "Existing reconciliation policy requires separate review")
    require(files.get(IDENTITY_JS, identity) == identity, "Live Honor identity dependency differs")
    current_engine = files.get(ENGINE_JS, b"")
    require(b"exports.awardReceiptKey = awardReceiptKey;" in current_engine, "Live receipt-key export missing")
    for name in ("awardReceiptKey", "stateKey"):
        require(binding_body(current_engine, name) == binding_body(known_engine, name),
                "Live award receipt identity differs: " + name)
    patch = dict(files)
    patch[XP_JS] = new_handler
    patch[POLICY_JS] = policy
    patch.setdefault(IDENTITY_JS, identity)
    for target in (XP_JS, POLICY_JS, IDENTITY_JS):
        for relative in re.findall(r"""require\(["'](\.[^"']+)["']\)""", patch[target].decode()):
            from posixpath import dirname, join, normpath
            path = normpath(join(dirname(target), relative))
            require(path in patch or (path + ".js") in patch, "Missing single-export dependency: " + path)
    changed = sorted(k for k in patch if files.get(k) != patch[k])
    require(set(changed) <= {XP_JS, POLICY_JS, IDENTITY_JS} and XP_JS in changed and POLICY_JS in changed,
            "Unexpected function overlay")
    return archive_zip(patch), changed


def function_pointer(row, project):
    target = f"projects/{project}/locations/{REGION}/functions/xpHttp"
    build, service = row["buildConfig"], row["serviceConfig"]
    require((row["name"], row.get("environment"), row.get("state"), build["entryPoint"]) ==
            (target, "GEN_2", "ACTIVE", "xpHttp"), "Live function identity mismatch")
    require(build["runtime"] == "nodejs22" and service.get("revision"), "Live function runtime or revision differs")
    ptr = build["sourceProvenance"]["resolvedStorageSource"]
    bucket, obj, generation = ptr["bucket"], ptr["object"], str(ptr["generation"])
    require(re.fullmatch(r"gcf-v2-(?:sources|uploads)-[a-z0-9.-]+", bucket) and
            re.fullmatch(r"[A-Za-z0-9_./-]+", obj) and ".." not in obj.split("/") and
            re.fullmatch(r"[1-9][0-9]*", generation), "Invalid generation-pinned rollback path")
    return f"gs://{bucket}/{obj}#{generation}", service["revision"]


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def http_get(url, token=None):
    headers = {"Accept-Encoding": "identity"}
    if token is not None:
        require(url.startswith(HOSTING_API), "Refusing to send bearer token outside Hosting API")
        headers["Authorization"] = "Bearer " + token
    with build_opener(NoRedirect()).open(Request(url, headers=headers, method="GET"), timeout=30) as response:
        raw = response.read(4 * 1024 * 1024 + 1)
    require(len(raw) <= 4 * 1024 * 1024, "Oversized read-only Hosting response")
    return raw


def capture_hosting(get, site, live_get, expected_old):
    root = f"sites/{site}"
    def latest():
        rel = get(root + "/releases?pageSize=1")["releases"]
        require(len(rel) == 1 and rel[0]["type"] in ("DEPLOY", "ROLLBACK"), "No active Hosting release")
        release, version = rel[0]["name"], rel[0]["version"]["name"]
        require(re.fullmatch(re.escape(root) + r"/releases/[A-Za-z0-9_-]+", release) and
                re.fullmatch(re.escape(root) + r"/versions/[A-Za-z0-9_-]+", version), "Hosting identity differs")
        return release, version
    release, version = latest()
    meta = get(version)
    require(meta["name"] == version and meta["status"] == "FINALIZED" and isinstance(meta.get("config"), dict),
            "Hosting rollback version is not finalized")
    files, cursors, cursor = {}, set(), ""
    while True:
        require(cursor not in cursors and len(cursors) < 100, "Unexpected Hosting pagination")
        cursors.add(cursor)
        query = {"pageSize": 1000}
        if cursor:
            query["pageToken"] = cursor
        page = get(version + "/files?" + urlencode(query))
        for row in page.get("files", []):
            require(row["path"].startswith("/") and row["path"] not in files and
                    re.fullmatch(r"[a-f0-9]{64}", row["hash"]), "Invalid Hosting version inventory")
            files[row["path"]] = row["hash"]
        cursor = page.get("nextPageToken")
        if not cursor:
            break
    require(int(meta["fileCount"]) == len(files) and HOSTING.keys() <= files.keys(), "Hosting rollback inventory is incomplete")
    raw_hashes = {}
    for path, route in HOSTING.items():
        raw = live_get(route)
        require(raw == expected_old["public" + path], "Live page bytes do not match reviewed base: " + path)
        raw_hashes[path] = sha(raw)
    require(latest() == (release, version), "Hosting rollback version changed while checking")
    return {"release": release, "version": version, "count": len(files),
            "configSha256": sha(canonical(meta["config"])), "inventorySha256": sha(canonical(files)),
            "priorTargetHashes": {p: files[p] for p in HOSTING}, "priorRawSha256": raw_hashes}


def prepare(env, confirm_project, out):
    project, site, host = TARGETS[env]
    require(confirm_project == project, "Choose and confirm the exact project")
    require(not out.exists() and out.parent.resolve().is_relative_to(Path("/tmp").resolve()), "Use a new output directory under /tmp")
    old, new = pinned()
    hosting_old, hosting_new = hosting_profile(env, old, new)
    config = old["functions/tsconfig.json"]
    before = compile_module(old["functions/src/modules/xpHttp.ts"], config)
    after = compile_module(new["functions/src/modules/xpHttp.ts"], config)
    policy = compile_module(new["functions/src/services/honorReviewReconciliationPolicy.ts"], config)
    identity = compile_module(new["functions/src/services/honorSessionIdentity.ts"], config)
    engine = compile_module(old["functions/src/services/authoritativeXpService.ts"], config)
    def describe():
        return json.loads(cmd("gcloud", "functions", "describe", "xpHttp", "--gen2",
                              "--project", project, "--region", REGION, "--format=json"))
    live = describe()
    source, revision = function_pointer(live, project)
    raw = cmd("gcloud", "storage", "cat", source, "--project", project)
    candidate, changed = overlay_function(raw, before, after, policy, identity, engine)
    token = cmd("gcloud", "auth", "print-access-token").decode().strip()
    require(token and not re.search(r"\s", token), "No valid existing Cloud Shell token")
    hosting = capture_hosting(lambda path: json.loads(http_get(HOSTING_API + path, token)), site,
                              lambda path: http_get("https://" + host + path), hosting_old)
    require(describe() == live, "Function changed while capturing rollback evidence")
    os.umask(0o077)
    out.mkdir(mode=0o700)
    (out / "xpHttp.rollback.zip").write_bytes(raw)
    (out / "xpHttp.candidate.zip").write_bytes(candidate)
    for path in HOSTING:
        dest = out / path.lstrip("/")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(hosting_new["public" + path])
    report = {"status": "PASS_READ_ONLY_BASELINE_AND_LOCAL_HONOR_PACKAGE", "project": project,
              "reviewedCandidate": PLAN["candidate"], "function": {"target": live["name"], "revision": revision,
              "metadataSha256": sha(canonical(live)), "rollbackSource": source,
              "rollbackSha256": sha(raw), "packageSha256": sha(candidate), "changedFiles": changed},
              "hostingRollback": hosting, "hostingPackageSha256": {p: sha(hosting_new["public" + p]) for p in HOSTING}}
    if env == "production":
        report["productionHostingBaseRef"] = PRODUCTION_REVIEW_BASE
    (out / "receipt.json").write_bytes(canonical(report) + b"\n")
    print(json.dumps(report, indent=2))


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("environment", choices=TARGETS)
    ap.add_argument("confirm_project")
    ap.add_argument("out", type=Path)
    opts = ap.parse_args()
    try:
        prepare(opts.environment, opts.confirm_project, opts.out)
    except ValueError as error:
        print("STOP: " + (str(error) if type(error) is ValueError else "invalid preflight response"), file=sys.stderr)
        return 1
    except Exception as error:
        print("STOP: read-only preflight failed (" + type(error).__name__ + "); no deployment attempted", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
