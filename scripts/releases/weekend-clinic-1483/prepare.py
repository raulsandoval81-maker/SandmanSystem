"""Reproduce #1483's clinic-only overlay against exact audited live engines."""
import hashlib, io, json, os, re, subprocess, sys, tempfile, zipfile
from pathlib import Path, PurePosixPath
BASE="3463f561872a4a1f28a3828a2a018dd087eb6ae9"
APP="06aff60cfcc379189d54750e3d7de91edba5ad9a"
OLD="2004d7abecd6de229a8b9f00300659130d41acaa"
STAGE_XP="91987c097e527c7c56e9010136fc2230b32ce410"
STAGE_RECEIPT="051ba94fef1e5fee93c22ecf03fc1b1db61561713f549a402c01f2dea38bf8eb"
PROD_RECEIPT="a7f86acd2e9b2bb902be0988ff6aaa7ccbd46820b5c709077c971c93416749dc"
ENGINE="lib/services/authoritativeXpService.js"
ACCESS="lib/services/weekendClinicAccess.js"
TARGETS={"xpHttp":"bfd5e1f7204377643adfa20b8c44bb8cedeae1c9b82946cf8b5510f95cd9a98d",
         "incrementXp":"d2ab6e3904ae38a9e3099f81d2f264d6635caf6eeff50103caa20c948ecd4228"}
ENGINE_OLD="7605377d292535f3f620d27a37f7b4dd398319fcbca492b08ffb29acacf42b9d"
ENGINE_NEW="c229914141353739dd69d9c00b853f6f875cf19f17d9484df448651def578319"
STAGE_ENGINE_OLD="ddb5f56b46f134763106c29a3574ec48d3bcab4be70e7972093a8a242d6fd5cf"
STAGE_ENGINE_NEW="b115391cb3636a577606d5bd6ccd07ad0ef38cb8cf0d4ec0a6a962e41bfe53ad"
ACCESS_HASH="69a96d3238769378a90004ba848be8dc33cedd1e5c88a7ddb03a4d18fe8660cc"
HOSTING={
 "public/coaches/practice/index.html":"b03a580a5e420ecdbb56f4656e307954045dc74e35a6da241c0e92fc680853ba",
 "public/coaches/daily-xp/index.html":"cb28162d3bd1c771e187dfad27dd1e222aab8ce214d2f79bac52a80b1d0a7b30",
 "public/coaches/daily-xp/daily-grind.js":"10a2d03446a3288abb9d0c40cbddfe354a30d14700b26536af1ae0129045715f",
}
HELPER="public/assets/js/scoped-coach-athletes.js"
HELPER_HASH="c47537edfb9acd3c84c2e81aa0bbc120318b4c6886b9d3b11324f7ef3df2ff16"
STAGE_PRACTICE_HASH="78db4c636f2053dfce68dba419237df2462caf8b30d5f5aaf50a4d50f1d72458"
def sha(data): return hashlib.sha256(data).hexdigest()
def require(ok,why):
    if not ok:raise RuntimeError(why)
def cmd(*args,cwd=None,data=None):
    return subprocess.run(args,cwd=cwd,input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True,timeout=90).stdout
def git_source(root,ref,p):return cmd("git","show",ref+":functions/"+p,cwd=root)
def compile_ts(root,raw,p):
    js="""
const ts=require('./node_modules/typescript'), fs=require('fs'), path=require('path');
if(ts.version!=='5.9.3')throw Error('Wrong TypeScript version');
const cfg=ts.readConfigFile('tsconfig.json',ts.sys.readFile);
const c=ts.convertCompilerOptionsFromJson(cfg.config.compilerOptions,process.cwd()).options;
const result=ts.transpileModule(fs.readFileSync(0,'utf8'),{fileName:path.join(process.cwd(),process.argv[1]),compilerOptions:c,reportDiagnostics:true});
if(result.diagnostics?.length)throw Error(JSON.stringify(result.diagnostics));
process.stdout.write(result.outputText);
"""
    return cmd("node","-e",js,p,cwd=root/"functions",data=raw)
def engine_variant(root,env,n):
    special=env=="staging" and n=="xpHttp"
    ref,old_hash,new_hash=(STAGE_XP,STAGE_ENGINE_OLD,STAGE_ENGINE_NEW) if special else (OLD,ENGINE_OLD,ENGINE_NEW)
    p="src/services/authoritativeXpService.ts"
    old,base,new=(git_source(root,r,p) for r in (ref,BASE,APP))
    require(sha(compile_ts(root,old,p))==old_hash,"Historical engine must match live")
    with tempfile.TemporaryDirectory() as d:
        files=[Path(d)/k for k in ("old","base","clinic")]
        for f,raw in zip(files,(old,base,new)):f.write_bytes(raw)
        merged=cmd("git","merge-file","-p",*map(str,files))
    result=compile_ts(root,merged,p)
    require(sha(result)==new_hash,"Clinic-only compiled merge drift")
    return result
def module_payload(root,env,n):
    require(env in {"staging","production"} and n in TARGETS,"Invalid target")
    out={ENGINE:engine_variant(root,env,n)}
    for p,expected in ((f"lib/modules/{n}.js",TARGETS[n]),(ACCESS,ACCESS_HASH)):
        src=p.replace("lib/","src/",1).removesuffix(".js")+".ts"
        data=compile_ts(root,git_source(root,APP,src),src)
        require(sha(data)==expected,"Pinned candidate module hash drift: "+p)
        out[p]=data
    return out
def archive_members(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=z.namelist()
        require(len(names)==len(set(names)) and all(not p.startswith("/") and ".." not in PurePosixPath(p).parts for p in names),"Unsafe archive")
        require(sum(i.file_size for i in z.infolist())<=100_000_000 and z.testzip() is None,"Archive invalid")
        return {p:z.read(p) for p in names}
def overlay_archive(raw,changes,receipt,n):
    require(sha(raw)==receipt["archiveSha256"],"Live rollback archive hash drift")
    old=archive_members(raw)
    allowed={f"lib/modules/{n}.js",ENGINE,ACCESS}
    require(set(changes)==allowed and ACCESS not in old and allowed-{ACCESS}<=set(old),"Unexpected change scope")
    for p,row in receipt["modules"].items():
        require((sha(old[p]) if p in old else None)==row["live"],"Dependency hash drift: "+p)
    new={**old,**changes}
    require({p for p in set(old)|set(new) if old.get(p)!=new.get(p)}==allowed,"Unexpected archive delta")
    b=io.BytesIO()
    with zipfile.ZipFile(b,"w",compression=zipfile.ZIP_DEFLATED) as z:
        for p,v in sorted(new.items()):z.writestr(p,v)
    payload=b.getvalue()
    require(archive_members(payload)==new,"Overlay archive readback differed")
    return payload
def receipt_at(path,env):
    raw=path.read_bytes()
    require(sha(raw)==(STAGE_RECEIPT if env=="staging" else PROD_RECEIPT),"Wrong protected audit artifact")
    z=zipfile.ZipFile(io.BytesIO(raw));require(z.namelist()==["clinic-preflight.json"],"Unexpected audit artifact contents")
    d=json.loads(z.read("clinic-preflight.json"))
    require(d["readOnly"] is True and d["application"]==APP and d["baseline"]==BASE and set(d["functions"])==set(TARGETS)
        and d["project"]==("sandman-combat-staging" if env=="staging" else "sandmandashboard"),"Unverified audit context")
    return d
def package(root,env,output):
    require(cmd("git","rev-parse","HEAD",cwd=root).decode().strip()==APP,"Wrong candidate checkout")
    for n in TARGETS:
        for p,data in module_payload(root,env,n).items():
            dst=output/"modules"/n/p;dst.parent.mkdir(parents=True,exist_ok=True);dst.write_bytes(data)
    hashes=dict(HOSTING)
    if env=="staging":hashes["public/coaches/practice/index.html"]=STAGE_PRACTICE_HASH;hashes[HELPER]=HELPER_HASH
    for p,digest in hashes.items():
        source=Path(__file__).with_name("stage-practice.html") if env=="staging" and p=="public/coaches/practice/index.html" else root/p
        data=source.read_bytes(); require(sha(data)==digest,"Hosting overlay hash drift: "+p)
        target=output/p;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
    (output/"manifest.json").write_text(json.dumps({"applicationSha":APP,"hosting":hashes,"environment":env},sort_keys=True))
if __name__=="__main__":
    package(Path(sys.argv[1]).resolve(),sys.argv[2],Path(sys.argv[3]).resolve())
