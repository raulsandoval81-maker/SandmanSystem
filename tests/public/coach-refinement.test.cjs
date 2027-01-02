const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const cp=require('node:child_process');
const read=p=>fs.readFileSync('public/'+p,'utf8');
test('only static visual rank art, correct current youth palette and no progression writes',()=>{
  const css=read('coaches/cards/coach-curriculum-workspace.css');
  for(const color of ['#e4d2b4','#f4ca52','#f19442','#40996c'])assert.ok(css.includes(color));
  assert.match(css,/Youth Wrestling[^\n]+#f4f1e8;--coach-rank-stripe:#9ca3af/);
  assert.match(css,/data-youth-rank="T0"[^\n]+#9ca3af;--coach-rank-stripe:#f4f1e8/);
  assert.match(read('coaches/cards/youth/index.html'),/champion-green-silver-v4\.png/);
  assert.ok(fs.existsSync('public/assets/images/badges/ranks-v2/champion-green-silver-v4.png'));
  const working=read('coaches/cards/youth/working-card.js');
  assert.match(working,/mark.className = "coach-rank-belt"/);
  assert.doesNotMatch(working,/setDoc|updateDoc|addDoc|earnedStripes|rankImage/);
});
test('practice support links are existing discipline libraries and original grappling game cards remain',()=>{
  const conditioning=read('coaches/cards/conditioning/index.html');
  for(const d of ['grappling','striking','mma']){
    const target='coaches/cards/support/'+d+'/conditioning/index.html';
    assert.ok(conditioning.includes('/'+target));
    assert.ok(fs.existsSync('public/'+target));
    const categories=read(target);
    for(const name of ['strength','endurance','partner'])assert.ok(categories.includes('/'+name+'/index.html'));
  }
  const games=read('coaches/cards/games/index.html');
  for(const d of ['striking/striking-games','mma/mma-games']){
    const target='coaches/cards/support/'+d+'/index.html';
    assert.ok(games.includes('/'+target));assert.ok(fs.existsSync('public/'+target));
  }
  const urls=[...games.matchAll(/href="(\/coaches\/cards\/games\/(?:youth|teen)\/[^"]+)"/g)].map(m=>m[1]);
  assert.equal(urls.length,14);for(const u of urls)assert.ok(fs.existsSync('public'+u));
});
test('open daily breakdown is display-only, no fabricated or missing counts',()=>{
  const src=read('coaches/hub/operation-counts.js');
  const body=src.slice(src.indexOf('const DAILY_GROUPS'),src.indexOf('// Communication badges'));
  const el={textContent:'',hidden:true};
  const c={document:{querySelector:()=>el}};
  vm.createContext(c);vm.runInContext(body,c);
  c.renderDailyBreakdown({dailyBreakdown:{management:2,recognition:0,strength:1,conditioning:2,conditioningRequests:0,iron:0,honor:3,testing:0}});
  assert.equal(el.textContent,'Management 2 · Strength 3 · Honor 3');assert.equal(el.hidden,false);
  c.renderDailyBreakdown({dailyBreakdown:{management:0,strength:2,recognition:-1,honor:'5'}});assert.equal(el.hidden,true);
  c.renderDailyBreakdown(null);assert.equal(el.textContent,'');
  assert.doesNotMatch(src,/setDoc|updateDoc|addDoc/);
});
test('Mat Talk preserves scripts and canonical clipboard actions while sharing theme CSS',()=>{
  const paths=cp.execFileSync('git',['ls-files','public/coaches/cards/mat-talk']).toString().trim().split('\n').filter(s=>/\/(youth|teen)\/.*\.html$/.test(s));
  assert.equal(paths.length,24);
  for(const path of paths){
    const now=fs.readFileSync(path,'utf8');
    const old=cp.execFileSync('git',['show','a22ed8675e1f57c91ee2364b82b2ce8616580951:'+path]).toString();
    const scripts=s=>[...s.matchAll(/<script(?:\s+[^>]*)?>[\s\S]*?<\/script>/g)].map(m=>m[0]).filter(s=>!s.includes('dataset.coachTheme ='));
    assert.deepEqual(scripts(now),scripts(old),path);
    assert.match(now,/mat-talk-shared\.css\?v=2/);
  }
});
