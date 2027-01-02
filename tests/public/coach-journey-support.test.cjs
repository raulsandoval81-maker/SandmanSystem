const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
const getCards=s=>[...s.matchAll(/<a class="placement-card" href="([^"]+)"><strong>(.*?)<\/strong>/gs)].map(m=>[m[1],m[2].replaceAll('&amp;','&').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&#x27;',"'").replaceAll('&quot;','"')]);
for(const slug of ['wrestling','boxing','kickboxing','mma']){
 test(slug+' Coach index, historical rank page and athlete reference have the exact same source sequence',()=>{
  const folder='public/coaches/cards/'+(slug==='mma'?'adult/q2m-mma':'teen/p2l-'+slug);
  const manifest=JSON.parse(read('public/assets/data/'+(slug==='mma'?'quest2mastery-mma':'path2legend-'+slug)+'-skill-tree.json'));
  const index=read(folder+'/index.html');
  const rows=[...index.matchAll(/<details class="placement-section rank-entry" data-coach-rank="T([0-4])">(.*?)<\/details>/gs)];
  assert.equal(rows.length,5);
  for(let i=0;i<5;i++){
   const rank=getCards(read(folder+'/t'+i+'/index.html'));
   assert.deepEqual(getCards(rows[i][2]),rank);
   const entries=slug==='mma'?manifest[i]:manifest.placements.filter(e=>e.tier==='T'+i);
   assert.equal(rank.length,entries.length);
   rank.forEach(([href,title],j)=>{
    const e=entries[j],source=read('public'+href);
    assert.equal(source.match(/data-id="([^"]+)"/)?.[1],e.cardId);
    assert.equal(title,e.skillTitle);
    if(e.originalCardPath)assert.equal(e.originalCardPath.replace(/^public/,''),href);
   });
  }
 });
}
test('Teen family headings preserve the ordered visible entries rather than globally regrouping',()=>{
 const source=read('public/athletes/arsenal/combat/p2l/path2legend-simplified-skill-tree.js');
 const render=new Function('esc','familyLabel','rankHeading','renderSkill','discipline',source.slice(source.indexOf('function renderRank('),source.indexOf('async function loadTree()'))+'\nreturn renderRank;')(x=>x,x=>x,()=>'',e=>e.cardId+',','wrestling');
 for(const slug of ['wrestling','boxing','kickboxing']){
  const m=JSON.parse(read('public/assets/data/path2legend-'+slug+'-skill-tree.json'));
  for(let i=0;i<5;i++){
   const tier='T'+i,skills=m.placements.filter(e=>e.tier===tier),g={tier,rankName:m.rankNames[tier],skills};
   const markup=render(g,tier,new Map());
   let offset=0;
   for(const {cardId} of skills){const next=markup.indexOf(cardId+',',offset);assert.ok(next>=offset);offset=next+cardId.length+1;}
   if(i>0){const locked=render(g,'T'+(i-1),new Map());assert.match(locked,/locked-rank/);skills.forEach(e=>assert.ok(!locked.includes(e.cardId+',')));}
  }
 }
});
test('Youth display-only Shadow stripe and Champion extension belt, without earned stripe changes',async()=>{
 const {athleteBeltArt}=await import('../../public/assets/js/athlete-collection-belt-art.js');
 const {rankHeading}=await import('../../public/assets/js/simplified-skill-tree-presentation.js');
 const white=rankHeading('Shadow',17,'T0',true,true,'wrestling');
 const grey=rankHeading('Shadow',17,'T0',true,true,'boxing');
 assert.match(white,/width="296" height="8" fill="#9ca3af"/);
 assert.match(grey,/width="296" height="8" fill="#f4f1e8"/);
 assert.doesNotMatch(rankHeading('Apprentice',20,'T0',true,false,'wrestling'),/height="8"/);
 assert.match(rankHeading('Extended Development',7,'CHAMPION_EXTENDED_DEVELOPMENT',false,true,'wrestling'),/fill="#40996c"/);
 assert.doesNotMatch(athleteBeltArt('T0',{youth:true,discipline:'wrestling',presentation:true,earnedStripes:2}),/width="296" height="8"/);
 assert.equal((athleteBeltArt('T0',{youth:true,discipline:'wrestling',presentation:true,earnedStripes:2}).match(/data-earned-stripe/g)||[]).length,2);
});
test('Adult completed ranks collapse without changing visibility, titles, or duplicated card IDs',()=>{
 const source=read('public/athletes/arsenal/combat/q2m/mma/study/mma-tree.js');
 const ranks=JSON.parse(read('public/assets/data/quest2mastery-mma-skill-tree.json'));
 const render=new Function('esc','rankHeading','progressPresentation','LADDER_Q2M',source.slice(source.indexOf('function renderRank('),source.indexOf('async function load()'))+'\nreturn renderRank;')(x=>x,()=>'',()=>({exactState:'Not yet individually verified'}),['Apprentice','Warrior','Hero','Veteran','Master'].map(name=>({name})));
 for(let current=0;current<5;current++)for(let i=0;i<5;i++){
  const markup=render(ranks[i],i,current);
  if(i>current){assert.match(markup,/locked-rank/);assert.doesNotMatch(markup,/data-card-id=/);}
  else {
   assert.match(markup,i<current?/<details class="rank-tree completed-rank"/:/<section class="rank-tree current-rank"/);
   assert.deepEqual([...markup.matchAll(/data-card-id="([^"]+)" data-card-path="([^"]+)"/g)].map(m=>[m[1],m[2]]),ranks[i].map(e=>[e.cardId,e.originalCardPath]));
  }
 }
});
