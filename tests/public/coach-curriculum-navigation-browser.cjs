const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createRequire}=require('node:module');
const {chromium}=createRequire(path.join(process.env.PLAYWRIGHT_DIR,'package.json'))('playwright');
const paths=['/coaches/cards/index.html','/coaches/cards/master/index.html','/coaches/cards/youth/index.html','/coaches/cards/teen/index.html','/coaches/cards/adult/index.html','/coaches/cards/warmup/index.html'];
const extra=['wrestling','boxing','kickboxing'].flatMap(slug=>['/coaches/cards/youth/z2h-'+slug+'/index.html','/coaches/cards/teen/p2l-'+slug+'/index.html',...Array.from({length:5},(_,i)=>'/coaches/cards/teen/p2l-'+slug+'/t'+i+'/index.html')]); extra.push('/coaches/cards/mat-talk/index.html');paths.push(...extra);
const base='https://curriculum-fixture.test',root=path.resolve('public');
(async()=>{
 const browser=await chromium.launch({headless:true});let checks=0;
 try{
  for(const viewport of [{width:390,height:844},{width:844,height:390},{width:1440,height:900}])for(const theme of ['light','dark']){
   const ctx=await browser.newContext({viewport,serviceWorkers:'block'});
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    assert.equal(req.method(),'GET');
    if(u.origin!==base)return route.abort();
    let p=u.pathname;if(p.endsWith('/'))p+='index.html';
    const f=path.join(root,p);
    if(fs.existsSync(f)&&fs.statSync(f).isFile()&&(p.endsWith('.html')||p.endsWith('.css')||p==='/coaches/_ui/coach-shell.js'||p==='/coaches/cards/youth/road2champion-placement-index.js'||p.endsWith('-placement-manifest.json')))
     return route.fulfill({contentType:p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':p.endsWith('.json')?'application/json':'text/html',body:fs.readFileSync(f)});
    if(p.endsWith('.js'))return route.fulfill({contentType:'application/javascript',body:'// no external service access'});
    return route.fulfill({status:404,body:'isolated fixture'});
   });
   const page=await ctx.newPage();
   await page.addInitScript(t=>{
    localStorage.setItem('coachHubTheme',t);
    localStorage.setItem('sandman_clipboard_filter_v1',JSON.stringify({discipline:'muay-thai',journey:'p2l'}));
    localStorage.setItem('sandmanMasterQueue',JSON.stringify([{title:'Synthetic reference card',href:'/fixture'}]));
   },theme);
   for(const route of paths){
    await page.goto(base+route);
    await page.locator('.coach-shell__main').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
    assert.equal(await page.locator('main h1').count(),1,route);
    assert.equal(await page.locator('main .curriculum-heading .curriculum-back').isVisible(),true,route);
    assert.equal(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+2),true,route+' '+viewport.width);
    if(route===paths[0]){
     assert.equal(await page.locator('.curriculum-feature a').getAttribute('href'),'/coaches/cards/master/index.html');
     assert.equal(await page.locator('main a[href="/coaches/cards/shared/index.html"]').count(),0);
    }
    if(route===paths[1]){
     const active=page.locator('.curriculum-card-grid [data-journey="p2l"][data-discipline="kickboxing"]');
     assert.equal(await active.count(),1);
     assert.equal(await active.evaluate(e=>e.classList.contains('active-session')),true);
     const dormant=page.locator('.curriculum-card-grid [data-journey="p2l"][data-discipline="wrestling"] a');
     assert.equal(await dormant.getAttribute('data-session-locked'),'1');
     const legacy=page.locator('details.reference').filter({hasText:'Legacy session mix'});
     await legacy.locator('summary').click();
     assert.match(await page.locator('#mixList').innerText(),/Synthetic reference card/);
     assert.equal(await page.getByRole('button',{name:'Run',exact:true}).isVisible(),true);
    }
    if(route.includes('/youth/z2h-')){
     await page.locator('.placement-section').first().waitFor();
     assert.equal(await page.locator('.placement-section').count(),6,route);
     const expected=['Shadow','Prospect','Competitor','Contender','Champion'];
     for(let i=0;i<5;i++)assert.match(await page.locator('.placement-summary').nth(i).innerText(),new RegExp('^'+expected[i]+' —'));
     await page.locator('.placement-summary').first().click();
     assert.equal(await page.locator('.placement-card').first().isVisible(),true);
     assert.equal(await page.locator('[data-legacy-base],.legacy-reference').count(),0);
    }
    if(route.includes('/teen/p2l-')&&!/\/t[0-4]\//.test(route)){
     assert.equal(await page.locator('.rank-entry').count(),5);
     assert.match(await page.locator('.rank-title').last().innerText(),/^Legend ·/);
    }
    if(extra.includes(route)){
     const selector=route.includes('/youth/')?'.placement-card strong':route.includes('/mat-talk/')?'.mat-tile h3':/\/t[0-4]\//.test(route)?'.placement-card strong':'.rank-title';
     const contrast=await page.locator(selector).first().evaluate(el=>{
      const rgb=v=>v.match(/[\d.]+/g).slice(0,3).map(Number);
      const lum=c=>rgb(c).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
      let bg=el;while(bg&&getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)')bg=bg.parentElement;
      const a=lum(getComputedStyle(el).color),b=lum(getComputedStyle(bg).backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
     });
     assert.ok(contrast>=4.5,route+' contrast '+contrast);
     assert.equal(await page.locator('main').evaluate(e=>e.scrollWidth<=e.clientWidth+2),true,route+' open content '+viewport.width);
    }
    checks++;
   }
   await ctx.close();console.log('PASS',viewport.width,theme);
  }
 }finally{await browser.close()}
 console.log('PASS',checks,'isolated page checks; no actual service calls');
})().catch(e=>{console.error(e);process.exit(1)});
