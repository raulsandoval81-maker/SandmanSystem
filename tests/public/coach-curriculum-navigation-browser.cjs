const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createRequire}=require('node:module');
const {chromium}=createRequire(path.join(process.env.PLAYWRIGHT_DIR,'package.json'))('playwright');
const paths=['/coaches/cards/index.html','/coaches/cards/master/index.html','/coaches/cards/youth/index.html','/coaches/cards/teen/index.html','/coaches/cards/adult/index.html','/coaches/cards/warmup/index.html'];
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
    if(fs.existsSync(f)&&fs.statSync(f).isFile()&&(p.endsWith('.html')||p.endsWith('.css')||p==='/coaches/_ui/coach-shell.js'))
     return route.fulfill({contentType:p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'text/html',body:fs.readFileSync(f)});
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
    assert.equal(await page.locator('main .curriculum-back').isVisible(),true,route);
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
    checks++;
   }
   await ctx.close();console.log('PASS',viewport.width,theme);
  }
 }finally{await browser.close()}
 console.log('PASS',checks,'isolated page checks; no actual service calls');
})().catch(e=>{console.error(e);process.exit(1)});
