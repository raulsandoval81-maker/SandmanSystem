import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const entry=readFileSync(new URL('../../scripts/staging/leaderboard-staging-runtime.cjs',import.meta.url));
const plan=JSON.parse(readFileSync(new URL('../../scripts/staging/leaderboard-1092-staging-release.json',import.meta.url)));
const project='sandman-combat-staging';
function runtime(meta,options={}){
  const state={reads:0,initialized:0,env:options.env||{}};
  const mod={exports:{}};
  runInNewContext(entry.toString(),{
    require(name){
      if(name==='firebase-admin/app')return {initializeApp({projectId}){assert.equal(projectId,project);state.initialized++;}};
      if(name==='firebase-functions/v2/core')return {onInit(cb){state.init=cb}};
      if(name==='./lib/modules/athlete/getAthleteLeaderboard')return {getAthleteLeaderboard(){}};
      throw Error('Unexpected dependency');
    },
    module:mod,process:{env:state.env},AbortSignal,
    fetch:async(url,opts)=>{
      state.reads++;assert.equal(url,'http://metadata.google.internal/computeMetadata/v1/project/project-id');
      assert.equal(opts.headers['Metadata-Flavor'],'Google');assert.equal(opts.redirect,'error');
      return new Response(meta,{headers:{'Metadata-Flavor':options.flavor||'Google'}});
    },
  });
  state.exported=mod.exports.getAthleteLeaderboard;
  return state;
}
test('repair boots without a project environment variable or network',()=>{
 const r=runtime(project);
 assert.equal(typeof r.exported,'function');
 assert.equal(r.reads,0);
 assert.equal(r.initialized,1);
 assert.equal(createHash('sha256').update(entry).digest('hex'),plan.repair615.entrySha256);
});
test('staging metadata is verified once before enabling the pinned fixture guard',async()=>{
 const r=runtime(project);
 await Promise.all([r.init(),r.init()]);
 assert.equal(r.reads,1);assert.equal(r.env.GCLOUD_PROJECT,project);
});
test('wrong project, forged metadata and explicit production are rejected',async()=>{
 for(const r of [runtime('sandmandashboard'),runtime(project,{flavor:'Other'})]){
   await assert.rejects(r.init(),/staging runtime metadata mismatch/);
   assert.equal(r.env.GCLOUD_PROJECT,undefined);
 }
 assert.throws(()=>runtime(project,{env:{GCLOUD_PROJECT:'sandmandashboard'}}),/staging project mismatch/);
});
