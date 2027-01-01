// Run from repository root with PLAYWRIGHT_DIR pointing to the Playwright installation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR, 'package.json'))('playwright');
const origin = 'https://reference.test';
const order = require('../../public/assets/data/youth-instruction-v3.json');

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    page.setDefaultTimeout(5000);
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, origin);
      assert.equal(route.request().method(), 'GET');
      assert.doesNotMatch(url.pathname, /\/coaches\/|\/admin\/|youth-instruction\.js/);
      if (url.pathname === '/assets/js/athlete-nav.js') return route.fulfill({ contentType:'text/javascript', body:'' });
      if (url.pathname === '/assets/js/firebase-init.js') return route.fulfill({ contentType:'text/javascript', body:`
        export const db={}, functions={}, doc=(_,collection,id)=>({collection,id});
        export const ensureSignedIn=async()=>{if(window.denied==='auth')throw Error('signed out')};
        export const getDoc=async ref=>{
          if(ref.collection!=='athletes'||ref.id!=='F8_FIXTURE'||window.denied==='profile')throw Error('denied');
          return {exists:()=>true,data:()=>window.profile};
        };
        export const httpsCallable=(_,name)=>async request=>{
          window.calls.push([name,request]);
          return {data:{skills:window.progress}};
        };` });
      const file = path.join('public', url.pathname);
      if (!fs.existsSync(file)) return route.abort();
      return route.fulfill({ path:file });
    });
    for (const discipline of Object.keys(order)) {
      const slug = discipline === 'muay-thai' ? 'kickboxing' : discipline;
      const manifestUrl = '/assets/data/youth-' + discipline + '-placement-manifest.json';
      const manifest = require('../../public' + manifestUrl);
      await page.addInitScript(() => { window.calls=[]; window.profile={tier:'T0'}; });
      await page.goto(origin + '/athletes/arsenal/combat/z2h/' + slug + '/study/skilltree.html?id=F8_FIXTURE');
      await page.locator('.rank-tree').first().waitFor();
      const results = await page.evaluate(async ({discipline,manifestUrl,manifest,order}) => {
        const policy = await import('/assets/js/youth-simplified-skill-tree-policy.js');
        const { loadYouthSimplifiedSkillTree } = await import('/assets/js/youth-simplified-skill-tree.js');
        const tree = document.querySelector('.rank-tree').parentElement;
        const config = { treeElementId:tree.id, evidenceDiscipline:discipline, manifestUrl,
          expectedVersion:manifest.version, progressKeys:[discipline], allowLegacyRootFallback:discipline==='wrestling' };
        const skills = manifest.placements;
        window.progress = [{familyId:skills[0].familyId,state:'MASTERED'}];
        const progress = policy.familyProgressById(window.progress);
        // Exercise all independent progression and curriculum tiers, including T7 overrides.
        const profiles = [];
        for(let p=0;p<8;p++) for(let c=0;c<8;c++) {
          profiles.push({disciplines:{[discipline]:{progressionTier:'T'+p,curriculumTier:'T'+c}}});
        }
        profiles.push({locationId:'lompoc',disciplines:{other:{tier:'T7'}}},
                      {locationId:'santa-ynez-valley',disciplines:{[discipline]:{tier:'T1'}}});
        // Run the real renderer with local responses, keeping the initial page load above.
        const get = window.fetch;
        window.fetch = async url => {
          if(url===manifestUrl)return {ok:true,json:async()=>manifest};
          if(url==='/assets/data/youth-instruction-v3.json')return {ok:true,json:async()=>order};
          throw Error('Unexpected fetch');
        };
        for(const profile of profiles) {
          window.profile=profile;
          window.calls=[];
          await loadYouthSimplifiedSkillTree(config);
          const tiers=policy.resolveSkillTreeTiers(profile,config.progressKeys,config.allowLegacyRootFallback);
          const allowed=new Map(policy.groupPlacements(skills)
            .filter(g=>policy.canViewPlacement(g.placement,tiers.progressionTier,tiers.curriculumTier))
            .flatMap(g=>g.skills.map(e=>[e.cardId,e])));
          const ranks=[...tree.querySelectorAll('.rank-tree')];
          if(ranks.length!==6 || tree.querySelector('li a,li button,dialog,.coach-card'))throw Error('Reference-only contract');
          if(window.calls.length!==1 || window.calls[0][0]!=='getAthleteSkillsSummary' ||
             window.calls[0][1].discipline!==discipline)throw Error('Unexpected evidence read');
          for(const [i,ids] of Object.values(order[discipline]).entries()) {
            const expected=ids.filter(id=>allowed.has(id));
            const items=[...ranks[i].querySelectorAll('[data-card-id]')];
            if(!ranks[i].querySelector('.rank-tree-skills').textContent.includes(ids.length+' skills') ||
               items.length!==expected.length)throw Error('Rank size mismatch');
            for(const [j,item] of items.entries()){
              const entry=allowed.get(item.dataset.cardId);
              if(!entry || entry.cardId!==expected[j] || item.querySelector('strong').textContent!==entry.skillTitle)
                throw Error('Visibility, title or order mismatch');
              const state=policy.progressPresentation(entry,progress);
              if(item.querySelector('.exact-progress').textContent!==state.exactState ||
                (item.querySelector('.family-progress')?.textContent||'')!==state.relatedState ||
                item.closest('.skill-family').querySelector('h3').textContent!==policy.familyLabel(entry.familyId))
                throw Error('Evidence or family mismatch');
              allowed.delete(entry.cardId);
            }
          }
          if(allowed.size)throw Error('Lost authorized references');
        }
        window.fetch=get;
        for(const denial of ['auth','profile']){
          window.denied=denial;
          tree.replaceChildren();
          window.calls=[];
          let rejected=false;
          try { await loadYouthSimplifiedSkillTree(config); } catch { rejected=true; }
          if(!rejected || tree.childElementCount || window.calls.length)throw Error('Denied read exposed content');
        }
        return profiles.length;
      }, {discipline,manifestUrl,manifest,order});
      assert.equal(results,66);
      console.log('PASS',discipline,results,'visibility profiles and both denied reads');
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
