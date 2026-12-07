// Offline only: this module does not authenticate, connect to Firebase, or deploy.
import {createHash} from 'node:crypto';
import {lstat, readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';

const plan = JSON.parse(await readFile(new URL('./leaderboard-1092-staging-release.json', import.meta.url)));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function list(root, prefix='') {
  const out=[];
  for(const ent of await readdir(join(root,prefix),{withFileTypes:true})) {
    const path=prefix+ent.name;
    if(ent.isDirectory()) out.push(...await list(root,path+'/'));
    else if(ent.isFile()) out.push(path);
    else throw Error('Unexpected file type: '+path);
  }
  return out;
}
try {
  const [dir, evidencePath, ...rest]=process.argv.slice(2);
  if(!dir||!evidencePath||rest.length) throw Error('Usage: pass the package path and baseline receipt JSON');
  const evidence=JSON.parse(await readFile(evidencePath));
  const base=plan.baseline;
  if(!['result','project','release','rollbackVersion'].every(k=>evidence[k]===base[k]) ||
     evidence.callable?.exists!==false || evidence.callable?.name!==base.callable.name ||
     !/^[a-f0-9]{40}$/.test(evidence.source || '')) throw Error('Staging baseline drift or unverified endpoint');
  if(!(await lstat(dir)).isDirectory()) throw Error('Package must be a real directory');
  const expected=plan.package;
  const all=await list(dir);
  if(JSON.stringify(all.sort())!==JSON.stringify([...Object.keys(expected.files),'receipt.json'].sort())) throw Error('Unexpected package inventory');
  const receipt=JSON.parse(await readFile(join(dir,'receipt.json')));
  const sameKeys=(a,b)=>a&&b&&JSON.stringify(Object.keys(a).sort())===JSON.stringify(Object.keys(b).sort());
  if(!sameKeys(receipt,expected)||!sameKeys(receipt.files,expected.files)||
     ['project','hostingSite','candidate','endpoint','disposition'].some(k=>expected[k]!==receipt[k])) throw Error('Unexpected package scope');
  for(const [path,digest] of Object.entries(expected.files)) {
    if(receipt.files[path]!==digest||hash(await readFile(join(dir,path)))!==digest) throw Error('Wrong package hash: '+path);
  }
  console.log(JSON.stringify({result:'PASS_OFFLINE_REVIEW_ONLY',readyToDeploy:false,scope:plan.scope},null,2));
} catch(e) {
  console.error('STOP: '+e.message);
  process.exitCode=1;
}
