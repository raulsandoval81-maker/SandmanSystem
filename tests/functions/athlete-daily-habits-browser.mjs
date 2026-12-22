import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {resolve,sep} from "node:path";
const {chromium}=createRequire(process.env.HABITS_DEPS || new URL("../../package.json",import.meta.url))("playwright");
const root=resolve("public");
const types={html:"text/html",js:"text/javascript",mjs:"text/javascript",css:"text/css"};
const server=createServer(async(req,res)=>{
  try {
    const {pathname}=new URL(req.url,"http://localhost");
    const file=resolve(root,"."+pathname+(pathname.endsWith("/")?"index.html":""));
    if(!file.startsWith(root+sep)) throw Error();
    const content=await readFile(file);
    res.writeHead(200,{"Content-Type":types[file.split(".").pop()]||"application/octet-stream"}).end(content);
  } catch {res.writeHead(404).end();}
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
const url="http://127.0.0.1:"+server.address().port+"/athletes/daily-habits/";
let browser;
const dbMock=`
 export const auth={currentUser:{uid:"fixture",isAnonymous:false}},db={};
 const read=()=>JSON.parse(localStorage.getItem("fixture-entries")||"[]");
 const save=rows=>localStorage.setItem("fixture-entries",JSON.stringify(rows));
 export const collection=(_db,...path)=>{
   if(path.join("/")!=="athleteDailyHabits/fixture/profiles/F8_FIXTURE/entries" && path.join("/")!=="athleteDailyHabits/fixture/profiles/F4_FIXTURE/entries") throw Error("Used unverified profile");
   return path;
 };
 export const doc=(path,id)=>id,where=()=>null,limit=()=>null,query=scope=>scope,serverTimestamp=()=>null;
 export async function addDoc(_scope,entry){save([...read(),{...entry,id:crypto.randomUUID()}]);}
 export async function deleteDoc(id){save(read().filter(e=>e.id!==id));}
 export async function getDocsFromServer(){return {docs:read().map(e=>({data:()=>e,id:e.id}))};}
`;
try {
  browser=await chromium.launch();
  for(const [width,profile] of [[320,"youth"],[390,"teen"],[1000,"adult"]]){
    const page=await browser.newPage({viewport:{width,height:850},isMobile:width<700,hasTouch:width<700});
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    const js=body=>({contentType:"text/javascript",body});
    await page.route("**/assets/js/firebase-init.js",route=>route.fulfill(js(dbMock)));
    await page.route("https://www.gstatic.com/firebasejs/10.13.1/firebase-firestore.js",route=>route.fulfill(js('export {getDocsFromServer} from "/assets/js/firebase-init.js";')));
    await page.route("https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js",route=>route.fulfill(js('export const onAuthStateChanged=()=>()=>{};')));
    await page.route("**/assets/js/athlete-dashboard-data.js",route=>route.fulfill(js('export async function resolveSignedInSelfAthlete(){return '+JSON.stringify({athleteId:(profile==="youth"?"F8":"F4")+"_FIXTURE",athlete:{profileType:profile}})+';}')));
    await page.route("**/assets/js/athlete-nav.js",route=>route.fulfill(js('document.body.classList.add("athlete-app");')));
    await page.goto(url+"?id=UNTRUSTED_PROFILE");
    for(const [kind,values] of [["Food",{"What did you have?":"Oatmeal and berries"}],["Water",{"Amount (fl oz)":"8"}],["Training",{"Minutes (optional)":"45"}],["Sleep",{"Hours slept last night":"7.25"}]]){
      const open=page.getByRole("button",{name:"+ "+kind,exact:true});
      assert.ok((await open.boundingBox()).height>=48);
      await open.click();
      for(const [name,val] of Object.entries(values)) await page.getByLabel(name,{exact:true}).fill(val);
      await page.getByRole("button",{name:"Save entry",exact:true}).click();
      await page.getByText("Entry saved.",{exact:true}).waitFor();
      const expected={Food:"Oatmeal",Water:"8 fl oz",Training:"45 min",Sleep:"7.25 hr"}[kind];
      await page.locator("#entries").getByText(expected,{exact:false}).waitFor();
    }
    await page.getByText("1 day logged · private",{exact:true}).waitFor();
    await page.reload();
    await page.locator("#entries").getByText("7.25 hr",{exact:false}).waitFor();
    page.once("dialog",d=>d.accept());
    await page.getByRole("button",{name:"Remove water entry",exact:true}).click();
    await page.getByText("Entry removed.",{exact:true}).waitFor();
    assert.equal(await page.locator("#entries").getByText("8 fl oz",{exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log("PASS Daily Habits "+profile+" "+width+"px: four saves, weekly count, reload, remove.");
  }
} finally {await browser?.close();server.close();}
