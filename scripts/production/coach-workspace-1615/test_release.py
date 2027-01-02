"""Offline scoped release tests; no credentials, data or real endpoints."""
import io,unittest,os,json
from unittest.mock import Mock,patch
from pathlib import Path
import coach_release as p
class Contract(unittest.TestCase):
 def archives(self):
    pkg=json.dumps({'main':'index.cjs','engines':{'node':'22'},'dependencies':{'firebase-admin':'12','firebase-functions':'4'}}).encode()
    common={x:b'previous dependency' for x in p.DEPS}|{'index.cjs':b'callable only','package.json':pkg,'package-lock.json':b'original lock'}
    old=common|{p.MODULE:b'previous source'}
    new=common|{p.MODULE:b'new source',p.NEW_DEP:b'new staff dependency','package-lock.json':b'candidate lock'}
    previous={x:old[x] for x in p.DEPS|{p.MODULE}}
    return old,new,previous
 def test_source_only(self):
    old,new,previous=self.archives()
    out=p.zip_files(p.function_overlay(p.zip_bytes(old),p.zip_bytes(new),previous))
    self.assertEqual(out,old|{p.MODULE:new[p.MODULE],p.NEW_DEP:new[p.NEW_DEP]})
    for wrong in [old|{'unexpected.js':b'other'},old|{p.MODULE:b'changed live'},old|{next(iter(p.DEPS)):b'wrong'}]:
      with self.assertRaises(RuntimeError):p.function_overlay(p.zip_bytes(wrong),p.zip_bytes(new),previous)
 def test_hosting_only_scope(self):
    rows={p:'a'*64 for p in p.pkg.PATHS}|{'/safe/'+str(i):'a'*64 for i in range(3251)}
    assets={x:x.encode() for x in p.pkg.PATHS}
    plan,blobs=p.hosting_overlay(rows,assets)
    self.assertEqual(len(plan),3262);self.assertEqual({k for k in rows if rows[k]!=plan[k]},p.pkg.PATHS)
    with self.assertRaises(RuntimeError):p.hosting_overlay(rows,assets|{'/unapproved':b'bad'})
 def test_guard(self):
    e={'GITHUB_REPOSITORY':p.r.REPO,'GITHUB_ACTOR':'raulsandoval81-maker','GITHUB_TRIGGERING_ACTOR':'raulsandoval81-maker',
       'GITHUB_REF':'refs/heads/main','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_WORKFLOW_REF':p.r.REPO+'/'+p.FLOW+'@refs/heads/main',
       'GITHUB_RUN_ATTEMPT':'1','CONFIRM_PROJECT':p.r.P,'MODE':'preflight','CONFIRM_APP':p.pkg.APP,'CONFIRM_HEAD':'a'*40,'GITHUB_SHA':'a'*40,
       'APPROVAL':p.INSPECT,'PREFLIGHT_RUN':'','REVIEWED':''}
    p.guard(e,'preflight')
    with self.assertRaises(RuntimeError):p.guard(e|{'MODE':'release'},'release')
    p.guard(e|{'MODE':'release','APPROVAL':p.APPROVAL,'PREFLIGHT_RUN':'123','REVIEWED':'b'*64},'release')
    for k,v in [('CONFIRM_PROJECT','sandman-combat-staging'),('GITHUB_REF','refs/heads/other'),('GITHUB_ACTOR','wrong')]:
        with self.assertRaises(RuntimeError):p.guard(e|{k:v},'preflight')
 def test_read_only_and_receipt_gate(self):
    receipt={'hosting':p.HOSTING,'quickMessages':{'revision':'prior'}}
    baseline=(receipt,{}, {}, {}, {},b'old',b'new')
    with patch.object(p,'baseline',return_value=baseline),patch.object(p,'write_receipt'),patch.object(p,'HostingWriter') as writer,patch.object(p,'patch') as patcher,patch.object(p,'assert_unchanged'),patch.dict(os.environ,REVIEWED='not-reviewed'):
      p.run('synthetic',None,'preflight',Path('unused'),Mock())
      writer.assert_not_called();patcher.assert_not_called()
      with self.assertRaises(RuntimeError):p.run('synthetic',None,'release',Path('unused'),Mock())
      writer.assert_not_called();patcher.assert_not_called()
 def test_patch_only_exact_target(self):
    prior={'stableDigest':'same','revision':'old'};after={'stableDigest':'same','revision':'new'}
    raw=p.zip_bytes({'index.cjs':b'fixture'})
    with patch.multiple(p.cloud,upload=Mock(return_value={'bucket':'reviewed','object':'source.zip'}),api=Mock(return_value={'name':'op'}),wait_operation=Mock()),patch.object(p,'snapshot',side_effect=[(prior,b'old'),(after,raw)]):
      self.assertEqual(p.patch('synthetic',raw,prior,Mock()),after)
      p.cloud.api.assert_called_once_with('synthetic',p.r.CF+p.TARGET+'?updateMask=buildConfig.source','PATCH',{'name':p.TARGET,'buildConfig':{'source':{'storageSource':{'bucket':'reviewed','object':'source.zip'}}}})
if __name__=='__main__':unittest.main()
