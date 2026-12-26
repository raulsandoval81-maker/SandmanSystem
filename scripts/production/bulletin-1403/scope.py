"""Offline review manifest and public Hosting checks for the immutable merge."""

import concurrent.futures, hashlib, json, posixpath, re, subprocess, time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPRedirectHandler

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
APP = "08e0bf02e4be3dc99672313f5f1e39ef064d1993"
BASE = "90297b67fb10e7e9ff1fba3c09b8c659f10640a1"
HEAD = "5bef8f5f0efc813084f3c61c5fe7542a360c6d3b"
TREE = "4eb4da93ec8dfa38ffde565ac904f86bc8376bd9"
DELETE = "/athletes/bulletin/archive.js"
ORIGINS = ("https://sandmancombat.com", "https://sandman-main.web.app")
OLD = "a0beded2afaab1fe63a9c5d601b58eecb948820e73df24b00179eb4dde59173c"
NEW = "5222070f1f33e7578a29dd9941d25a286de025a23ed33db1960929d525ec1b20"


def need(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def manifest():
    need(
        git("show", "-s", "--format=%T %P", APP).decode().strip()
        == f"{TREE} {BASE} {HEAD}",
        "merge",
    )
    need(git("rev-parse", HEAD + "^{tree}").decode().strip() == TREE, "head")
    files = {}
    for line in (
        git("diff", "--no-renames", "--name-status", BASE, APP).decode().splitlines()
    ):
        op, path = line.split("\t")
        need(op in ("A", "D", "M"), "unexpected operation")
        files[path] = [
            None if op == "A" else sha(git("show", BASE + ":" + path)),
            None if op == "D" else sha(git("show", APP + ":" + path)),
        ]
    paths = {p[6:]: v for p, v in files.items() if p.startswith("public/")}
    need(
        len(files) == 35
        and len(paths) == 20
        and sum(bool(v[1]) for v in paths.values()) == 19
        and sum(v[0] is None for v in paths.values()) == 3
        and [p for p, v in paths.items() if not v[1]] == [DELETE],
        "scope",
    )
    # Only the retired archive page may have referenced this module.
    for revision, expected in [
        (BASE, ["public/athletes/bulletin/archive.html"]),
        (APP, []),
    ]:
        grep = subprocess.run(
            [
                "git",
                "grep",
                "-IlE",
                r"(^|[/'\"])archive[.]js",
                revision,
                "--",
                "public",
            ],
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        need(
            grep.returncode in (0, 1)
            and [line.split(":", 1)[1] for line in grep.stdout.splitlines()]
            == expected,
            "archive callers changed",
        )
    deps = {}
    queue = [p for p in paths if p != DELETE]
    seen = set()
    while queue:
        p = queue.pop()
        if p in seen:
            continue
        seen.add(p)
        raw = git("show", APP + ":public" + p)
        if p not in paths:
            deps[p] = sha(raw)
        for name in re.findall(
            r"""(?:from\s*|import\s*\(?\s*|(?:src|href)\s*=\s*)["']([./][^"'?#\s]+\.(?:js|css))""",
            raw.decode(),
        ):
            if name.startswith("//"):
                continue
            dep = posixpath.normpath(posixpath.join(posixpath.dirname(p), name))
            need(dep != DELETE, "candidate references retired module")
            queue.append(dep)
    return {"changes": files, "dependencies": deps}


def rules(live):
    need(sha(live) == OLD, "unrecognized live rules")

    def block(raw):
        marker = b"    match /paraAnnouncements/{id} {"
        need(raw.count(marker) == 1, "ambiguous rules")
        start = raw.index(marker)
        return raw[start : raw.index(b"\n    }", start) + 6]

    need(block(live) == block(git("show", BASE + ":firestore.rules")), "legacy block")
    result = live.replace(block(live), block(git("show", APP + ":firestore.rules")))
    need(sha(result) == NEW, "unrelated rules changed")
    return result


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *a, **kw):
        return None


def asset(origin, path):
    need(
        origin in ORIGINS and re.fullmatch(r"/[\w./-]+", path) and ".." not in path,
        "path",
    )
    url = (
        origin + path.removesuffix("index.html") + "?review1403=" + str(time.time_ns())
    )
    try:
        with build_opener(NoRedirect()).open(
            Request(
                url,
                headers={"Accept-Encoding": "identity", "Cache-Control": "no-cache"},
            ),
            timeout=30,
        ) as response:
            raw = response.read(4000001)
            need(response.status == 200 and len(raw) <= 4000000, "asset unavailable")
            return raw
    except HTTPError as e:
        if e.code == 404:
            return None
        raise


# These bytes stay on Hosting. The Git source manifest remains independent.
PRESERVED = {
    "/assets/css/athlete-ui.css": "72a0fcb7247c2a51c72c5c7b8f8238572c6a1f4d6efa6360fa2a8a84f06ef432",
    "/assets/js/f8-strength-honor-access.js": "38f7dd1f0ca11eebeab7bcb95f5146c47426448d866d86c3f9ff20d1ca5b455c",
}


LIVE = json.loads((HERE / "live.json").read_text())
EXTRA = LIVE["extra"]


def origin_hashes(plan, after=False):
    expected = {
        p[6:]: v[int(after)]
        for p, v in plan["changes"].items()
        if p.startswith("public/")
    }
    deps = plan["dependencies"]
    need(PRESERVED.keys() <= deps.keys() and not expected.keys() & deps.keys(),
         "preserved scope")
    need(len(EXTRA) == 4 and not EXTRA.keys() & (expected.keys() | deps.keys()),
         "live-only scope")
    # The Git deletion is deferred. A cached archive.html still imports this URL.
    expected[DELETE] = plan["changes"]["public" + DELETE][0]
    return {**expected, **deps, **PRESERVED, **EXTRA}


def public(plan, after=False):
    expected = origin_hashes(plan, after)

    def check(job):
        origin, p = job
        try:
            data = asset(origin, p)
            got = None if data is None else sha(data)
            return origin, p, got, got == expected[p]
        except Exception as error:
            return origin, p, type(error).__name__, False

    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        results = list(pool.map(check, [(o, p) for o in ORIGINS for p in expected]))
    for row in results:
        print(*row)
    need(all(r[-1] for r in results), "origin drift")


if __name__ == "__main__":
    plan = manifest()
    need(plan == json.loads((HERE / "inventory.json").read_text()), "manifest drift")
    import sys
    need(sys.argv[1:] in ([], ["after"]), "phase")
    public(plan, after=bool(sys.argv[1:]))
