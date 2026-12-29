import assert from "node:assert/strict";
import fs from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import path from "node:path";
const {chromium}=await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR,"node_modules/playwright/index.mjs")));
let markup=fs.readFileSync("public/coaches/competition/index.html","utf8");
const read=(file,pin)=>{const b=fs.readFileSync(file);assert.equal(createHash("sha256").update(b).digest("hex"),pin);return b.toString();};
const styles=read(process.env.SHELL_CSS,"f35be6de0cf7b19bdaafed0617e5be02bcdcab327f65b9795b1c76cfc81bfe44")+read(process.env.OPS_CSS,"278295c8dd6e57e2ad8556fa02ab7f10328bfc741077c7b94c0e47c3a1351ce7");
markup=markup.replace(/<link rel="stylesheet"[^>]+>/g,"").replace(/<script[^>]+><\/script>/g,"");
const b=await chromium.launch({headless:true});
try {
 for(const width of [360,390,768,1366])for(const theme of ["light","dark"]){
   const page=await b.newPage({viewport:{width,height:950}});
   await page.route("**/*",r=>r.abort());
   const shellConstraint=width>=900?"main.operations-hub{margin-left:250px;width:calc(100% - 250px);padding-left:24px;padding-right:24px}":"main.operations-hub{padding-left:16px;padding-right:16px}";
   await page.setContent(markup.replace('<html lang="en">',`<html lang="en" data-theme="${theme}">`).replace("</head>",`<style>${styles}\n${shellConstraint}</style></head>`));
   const hero=page.locator(".operations-hero"),flow=hero.locator(".operations-flow");
   assert.equal(await flow.count(),1);assert.equal(await flow.locator("span").count(),6);
   assert.equal(await page.locator(".operations-card").count(),6);
   assert.equal(await flow.evaluate(e=>getComputedStyle(e).flexDirection),"row");
   assert.ok(await flow.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   const h=await hero.boundingBox(),f=await flow.boundingBox(),g=await page.locator(".operations-grid").boundingBox();
   assert.ok(f.x>=h.x-1&&f.x+f.width<=h.x+h.width+1&&f.y+f.height<=h.y+h.height+1);
   assert.ok(g.y>=h.y+h.height);
   if(process.env.SCREENSHOT_DIR){fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,`competition-${width}-${theme}.png`),fullPage:true});}
   await page.close();
 }
 console.log("PASS 8 isolated responsive checks; merged hero, 6 cards, both themes");
}finally{await b.close();}
