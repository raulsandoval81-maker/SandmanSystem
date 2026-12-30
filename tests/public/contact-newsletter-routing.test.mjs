import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const moduleBody = path => read(path).replace(/^import\s*\{[\s\S]*?\}\s*from\s*"[^"]+";\s*/, "");
const noOp = () => {};
const status = () => ({textContent: "", classList: {remove: noOp, add: noOp}});

function routingCheck(value, local) {
  assert.equal(value.routingStage, local ? "MANAGEMENT_TRIAGE" : "ADMIN_REVIEW");
  assert.equal(value.nextRoutingStage, local ? "COACH_ASSIGNED" : "MANAGEMENT_TRIAGE");
  assert.equal(value.routingPolicy, local ? "LOCAL_TO_LOCATION_MANAGER" : "ADMIN_TO_ORGANIZATION_LOCATION_MANAGER");
  assert.equal(value.requiredManagerLevel, "LOCATION_MANAGER");
  assert.equal(value.assignmentStatus, local ? "PENDING_MANAGEMENT" : "UNASSIGNED");
  assert.equal(value.preferredOrganization, "sandman-academy");
  assert.equal(value.preferredLocation, local ? "santa-ynez-valley" : "not-sure");
  assert.equal(value.organizationId, local ? "sandman-academy" : null);
  assert.equal(value.academyId, local ? "sandman-academy" : null);
  assert.equal(value.locationId, local ? "santa-ynez-valley" : null);
  assert.equal(value.locationName, local ? "Santa Ynez Valley" : "");
  assert.equal(value.contactConsent, true);
  assert.equal(value.assignedManagerUid, null);
}
async function simulateMessage(search) {
  let handler;
  const writes = [], nodes = {
    messageForm: {reportValidity: () => true, addEventListener: (_, fn) => handler = fn, reset: noOp,
      contactName: {value: "Fixture User"}, email: {value: "fixture@example.invalid"}, phone: {value: ""},
      messageTopic: {value: "other"}, passType: {value: ""}, message: {value: "fixture question"}, contactConsent: {checked: true}},
    submitBtn: {}, formStatus: status(), preferredLanguage: {}, messageRoutingEn: {}, messageRoutingEs: {}
  };
  runInNewContext(moduleBody("public/connect/message.js"), {
    document: {documentElement: {lang: "en"}, getElementById: id => nodes[id]},
    window: {location: {pathname: "/connect/message.html", search}},
    URLSearchParams, MutationObserver: class {observe(){}}, db: {},
    collection: (_, name) => name,
    addDoc: async (name, payload) => {writes.push({name,payload}); return {id:"fixture"};},
    ensureSignedIn: async () => {}, serverTimestamp: () => 123, sessionStorage: {setItem:noOp}, console
  });
  await handler({preventDefault:noOp});
  assert.equal(writes.length, 1);
  assert.equal(writes[0].name, "general_messages");
  return {payload:writes[0].payload, nodes};
}
test("public contact uses allowed Admin route", async () => routingCheck((await simulateMessage("")).payload,false));
test("known academy contact goes to local Management", async () => {
  const {payload,nodes} = await simulateMessage("?location=santa-ynez-valley");
  routingCheck(payload,true);
  assert.match(nodes.messageRoutingEn.textContent,/Santa Ynez Valley Management/);
});
test("unknown location cannot route to arbitrary Management", async () => routingCheck((await simulateMessage("?location=other")).payload,false));

async function simulateSignup(pathname, consent=true, profile=null) {
  let handler;
  const writes = [], form = {addEventListener: (_, fn) => handler=fn, reset:noOp,
    querySelectorAll:()=>profile?.boxes??[]}, nodes={
    homeNewsletterForm:form, homeNewsletterEmail:{value:"fixture@example.invalid",checkValidity:()=>true,focus:noOp},
    homeNewsletterConsent:{checked:consent,focus:noOp}, homeNewsletterSubmit:{}, homeNewsletterStatus:status(),
    homeNewsletterFirstName:profile?{value:profile.firstName}:undefined,
    homeNewsletterCity:profile?{value:profile.city}:undefined
  };
  runInNewContext(moduleBody("public/assets/js/home-newsletter.js"), {
    document:{documentElement:{lang:"en"},getElementById:id=>nodes[id]},
    window:{location:{pathname}}, db:{}, collection:(_,name)=>name,
    addDoc:async(name,payload)=>{writes.push({name,payload});return{id:"fixture"};},
    ensureSignedIn:async()=>{},serverTimestamp:()=>123,sessionStorage:{setItem:noOp},console
  });
  await handler({preventDefault:noOp});
  return writes;
}
for (const [path,local] of [["/",false],["/locations/santa-ynez-valley/",true]]) {
  test("newsletter uses existing list and proper route for "+path, async()=>{
    const writes=await simulateSignup(path);
    assert.equal(writes.length,2);
    assert.equal(writes[0].name,"newsletter_subscribers");
    assert.equal(writes[0].payload.pagePath,path);
    assert.equal(writes[0].payload.consent,true);
    assert.equal(writes[1].name,"general_messages");
    routingCheck(writes[1].payload,local);
  });
}
test("newsletter without opt-in writes nothing",async()=>assert.equal((await simulateSignup("/",false)).length,0));

async function simulateFooter(pathname) {
  let handler;
  const dest="/connect/message.html", attrs={"aria-label":"Contact Administration",title:"Contact Administration"};
  const contact={href:dest,querySelector:()=>null,setAttribute:(k,v)=>attrs[k]=v};
  const email=contact;
  const target={getAttribute:()=>"/components/footer.html",querySelector:()=>contact};
  runInNewContext(read("public/assets/js/component-loader.js"),{
    document:{addEventListener:(_,fn)=>handler=fn,querySelectorAll:()=>[target],dispatchEvent:noOp},
    window:{location:{pathname}},fetch:async()=>({ok:true,text:async()=>read("public/components/footer.html")}),
    CustomEvent:class {},console
  });
  await handler();
  return {contact,email,attrs};
}
test("single footer contact icon routes correctly on both entry points",async()=>{
  for (const [path,dest,label] of [
    ["/","/connect/message.html","Contact Administration"],
    ["/locations/santa-ynez-valley/","/connect/message.html?location=santa-ynez-valley","Contact Local Management"],
    ["/locations/unknown/","/connect/message.html","Contact Administration"]
  ]) {
    const {contact,email,attrs}=await simulateFooter(path);
    assert.equal(contact,email); assert.equal(contact.href,dest);
    assert.equal(attrs["aria-label"],label); assert.equal(attrs.title,label);
  }
});
test("public and family reporting remain independently accessible",()=>{
  const footer=read("public/components/footer.html");
  assert.match(footer,/data-footer-contact href="\/connect\/message.html"/);
  assert.match(footer,/61595829314592/);
  assert.match(footer,/instagram\.com\/sandmancombatacademy/);
  assert.doesNotMatch(footer,/Safety &amp; Support/);
  for(const path of ["public/connect/message.html","public/parent/system/index.html"]){
    assert.match(read(path),/href="\/communications\/safety.html" referrerpolicy="no-referrer"/);
  }
  assert.match(read("public/communications/safety.html"),/uscenterforsafesport\.org\/report-a-concern/);
});
test("signup is present once and clearly scoped on both pages",()=>{
  const root=read("public/index.html"), local=read("public/locations/santa-ynez-valley/index.html");
  for(const html of [root,local]){
    assert.equal((html.match(/id="homeNewsletterForm"/g)||[]).length,1);
    assert.match(html,/name="consent"\s+type="checkbox"\s+required/);
  }
  assert.match(root,/Sandman-wide news, new academy locations/);
  assert.match(local,/your Santa Ynez Valley academy/);
  const featured = root.indexOf('class="academy-card academy-card--featured"');
  const signup = root.indexOf('id="homeNewsletterForm"');
  const finder = root.indexOf('id="academyFinder"');
  const result = root.indexOf('id="academyResultCard"');
  assert.ok(finder >= 0 && finder < result && result < signup);
  assert.ok(result < featured && featured < signup);
  assert.equal((root.match(/class="academy-card academy-card--featured"/g)||[]).length,1);
  assert.doesNotMatch(root,/Rooted in Solvang|PRIMARY ACTIVE ACADEMY/);
});

test("shared footer puts the brand slogan above the centered badge, not in Connect",()=>{
  const footer=read("public/components/footer.html");
  const brand=footer.match(/<div class="site-footer__brand">([\s\S]*?)<!-- Headquarters -->/);
  const connect=footer.match(/<div class="site-footer__connect">([\s\S]*?)<!-- Legal -->/);
  assert.ok(brand && connect);
  assert.match(brand[1],/footer-brand-line">Built in the Shadows\.<\/div>[\s\S]*?site-footer__seal-image/);
  assert.doesNotMatch(connect[1],/Built in the Shadows/);
  assert.equal((footer.match(/Built in the Shadows\./g)||[]).length,1);
});

test("contact form uses full width and only necessary fields",()=>{
  const page=read("public/connect/message.html");
  assert.match(page,/\.message-layout\s*\{[\s\S]*?grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(page,/\.message-panel\s*\{\s*width: 100%;/);
  assert.doesNotMatch(page,/id="preferredOrganization"|id="preferredLocation"|message-sidebar/);
  assert.match(page,/\.message-field\[hidden\][\s\S]*?display: none !important/);
  for(const id of ["contactName","email","phone","messageTopic","message","contactConsent","passType"]){
    assert.ok(page.includes('id="'+id+'"'));
  }
  assert.match(page,/id="contactAdministrationLink" hidden/);
  for (const [id,max] of [["contactName",120],["email",254],["phone",40],["message",4000]]) {
    assert.match(page,new RegExp(`id="${id}"[^>]*maxlength="${max}"`));
  }
  for(const price of ["1 Day Pass — $25", "2 Day Pass — $40", "1 Day Drop-In — $15"]){
    assert.ok(page.includes(price));
  }
});
async function contactFormUI(search){
  const html=read("public/connect/message.html");
  const inline=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
  const events={};
  const admin={hidden:false,disabled:false};
  const options=["","request-pass","admissions","academy-expansion","other"].map(value=>({value,disabled:false,closest:()=>value==="academy-expansion"?admin:null}));
  const nodes={
    messageTopic:{value:"",options,addEventListener:(name,fn)=>events[name]=fn},
    passTypeField:{hidden:true}, passType:{value:"",required:false,disabled:false},
    administrationTopics:admin,contactAdministrationLink:{hidden:true},
    messageRoutingEn:{textContent:"Your message goes to Sandman Administration."}, messageRoutingEs:{textContent:""},
    messageForm:{addEventListener:(name,fn)=>events[name]=fn}
  };
  runInNewContext(inline,{document:{getElementById:id=>nodes[id]},window:{location:{search}},URLSearchParams,queueMicrotask});
  return {nodes,events};
}
test("local topics and Admin link match contact destination",async()=>{
  const {nodes:local}=await contactFormUI("?location=santa-ynez-valley&topic=academy-expansion");
  assert.equal(local.administrationTopics.hidden,true);
  assert.equal(local.administrationTopics.disabled,true);
  assert.equal(local.contactAdministrationLink.hidden,false);
  assert.match(local.messageRoutingEn.textContent,/Santa Ynez Valley Management/);
  assert.equal(local.messageTopic.value,"");
  const {nodes:system}=await contactFormUI("?topic=academy-expansion");
  assert.equal(system.administrationTopics.disabled,false);
  assert.equal(system.contactAdministrationLink.hidden,true);
  assert.equal(system.messageTopic.value,"academy-expansion");
});
test("visitor pass appears and clears correctly, including legacy links and reset",async()=>{
  for(const topic of ["request-pass","visitor-pass"]){
    const {nodes,events}=await contactFormUI("?topic="+topic);
    assert.equal(nodes.messageTopic.value,"request-pass");
    assert.equal(nodes.passTypeField.hidden,false);
    assert.equal(nodes.passType.required,true);
    assert.equal(nodes.passType.disabled,false);
    nodes.passType.value="combat-dropin-1day";
    nodes.messageTopic.value="other"; events.change();
    assert.equal(nodes.passTypeField.hidden,true);
    assert.equal(nodes.passType.required,false);
    assert.equal(nodes.passType.disabled,true);
    assert.equal(nodes.passType.value,"");
    nodes.messageTopic.value="request-pass"; events.change();
    events.reset(); nodes.messageTopic.value=""; await Promise.resolve();
    assert.equal(nodes.passTypeField.hidden,true);
  }
});

test("footer has one contact destination and preserves social links",()=>{
  const footer=read("public/components/footer.html");
  assert.equal((footer.match(/href="\/connect\/message\.html"/g)||[]).length,1);
  assert.match(footer,/aria-label="Contact Administration"[^>]*data-footer-email data-footer-contact href="\/connect\/message.html"/);
  assert.match(footer,/<span class="site-footer__social-label">Contact<\/span>/);
});
async function mockFinder(registry,search){
  const root=read("public/index.html");
  const inline=root.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
  let submit;
  const nodes={};
  for(const id of ["academyFinder","academyCity","academyResultCard","academyResultStatus","academyResultName","academyResultSummary","academyResultOfferings","academyResultArea","academyResultLink","academyNoResult","academyExpansionCity","academyExpansionCityDisplay","academyExpansionForm","academyExpansionStatus","showAcademyExpansionForm","showAcademyExpansionFormEs"]){
    nodes[id]={hidden:true,textContent:"",value:"",href:"",classList:{add:noOp,remove:noOp,toggle:noOp},scrollIntoView:noOp,removeAttribute:noOp,focus:noOp};
  }
  nodes.academyExpansionForm.reset=noOp;
  nodes.academyFinder.addEventListener=(name,fn)=>submit=fn;
  nodes.academyCity.value=search;
  const doc = {documentElement:{lang:"en"}, getElementById:id=>nodes[id], querySelector:()=>null};
  const listeners = {};
  doc.addEventListener = (name,fn) => { listeners[name]=fn; };
  nodes.academyCity.setAttribute = noOp;
  nodes.academyFinder.querySelector = () => nodes.findButton;
  nodes.findButton = {};
  runInNewContext(inline,{document:doc,fetch:async()=>({ok:true,json:async()=>registry}),console});
  nodes.language = lang => {
    doc.documentElement.lang = lang;
    listeners["sandman:language-changed"]();
  };
  await submit({preventDefault:noOp});
  return {nodes,submit};
}
test("City Finder renders registry offerings and areas in one full dynamic card",async()=>{
  const registry=JSON.parse(read("public/locations/locations.json"));
  const {nodes}=await mockFinder(registry,"Solvang");
  assert.equal(nodes.academyResultCard.hidden,false);
  assert.equal(nodes.academyResultName.textContent,"Santa Ynez Valley, CA");
  assert.equal(nodes.academyResultOfferings.textContent,"Wrestling · Muay Thai · Boxing · Fitness");
  assert.match(nodes.academyResultArea.textContent,/Solvang/);
  assert.equal(nodes.academyResultLink.href,"/locations/santa-ynez-valley/");
  const onlyBoxing={locations:[{...registry.locations[0],programs:["Path2Legend Boxing"],serviceAreas:["Santa Ynez Valley"]}]};
  const {nodes:boxing}=await mockFinder(onlyBoxing,"Santa Ynez Valley");
  assert.equal(boxing.academyResultOfferings.textContent,"Boxing");
  const {nodes:lompoc}=await mockFinder(registry,"Lompoc");
  assert.equal(lompoc.academyResultStatus.textContent,"Coming Soon");
  lompoc.language("es");
  assert.equal(lompoc.academyResultStatus.textContent,"Próximamente");
  assert.equal(lompoc.findButton.textContent,"Buscar academia");
  assert.equal(lompoc.academyCity.value,"Lompoc");
  lompoc.language("en");
  assert.equal(lompoc.academyResultStatus.textContent,"Coming Soon");
  assert.equal(lompoc.academyResultOfferings.textContent,"Programs vary by location.");
  const {nodes:unknown,submit}=await mockFinder(registry,"Santa Maria");
  assert.equal(unknown.academyResultCard.hidden,true);
  assert.equal(unknown.academyExpansionCity.value,"Santa Maria");
  unknown.academyExpansionForm.hidden=false;
  unknown.academyCity.value="Solvang";
  await submit({preventDefault:noOp});
  assert.equal(unknown.academyExpansionForm.hidden,true);
  assert.equal(unknown.academyResultCard.hidden,false);
});

test("previous cached national signup remains compatible with selected interests",async()=>{
  const writes=await simulateSignup("/",true,{firstName:" Alex ",city:" Santa Maria ",boxes:[
    {value:"combat",checked:true},{value:"academy",checked:true},{value:"fitness",checked:false},
    {value:"bad",checked:true},{value:"combat",checked:true}
  ]});
  assert.equal(writes.length,2);
  assert.equal(writes[0].payload.firstName,"Alex");
  assert.equal(writes[0].payload.city,"Santa Maria");
  assert.deepEqual(Array.from(writes[0].payload.interests),["combat","academy"]);
  assert.equal(writes[1].payload.contactName,"Alex");
  assert.match(writes[1].payload.message,/City: Santa Maria/);
  assert.match(writes[1].payload.message,/Interests: combat, academy/);
  routingCheck(writes[1].payload,false);
});
test("simple national newsletter saves optional name and city, not interest preferences",async()=>{
  let writes=await simulateSignup("/",true,{firstName:" Alex ",city:" Santa Maria ",boxes:[]});
  assert.equal(writes[0].payload.firstName,"Alex");
  assert.equal(writes[0].payload.city,"Santa Maria");
  assert.deepEqual(Array.from(writes[0].payload.interests),[]);
  routingCheck(writes[1].payload,false);
  assert.match(writes[1].payload.message,/City: Santa Maria/);
  assert.doesNotMatch(writes[1].payload.message,/Interests:/);
  writes=await simulateSignup("/",true,{firstName:"",city:"",boxes:[]});
  assert.deepEqual(Array.from(writes[0].payload.interests),[]);
  assert.ok(!("firstName" in writes[0].payload));assert.ok(!("city" in writes[0].payload));
  writes=await simulateSignup("/locations/santa-ynez-valley/");
  assert.deepEqual(Array.from(writes[0].payload.interests),["combat","fitness","community-events","promotions"]);
  routingCheck(writes[1].payload,true);
  assert.equal(writes[1].payload.message,"Homepage Stay Connected subscription");
  const root=read("public/index.html");
  assert.match(root,/id="homeNewsletterFirstName"[^>]*maxlength="80"/);
  assert.match(root,/id="homeNewsletterCity"[^>]*maxlength="120"/);
  assert.doesNotMatch(root,/name="homeNewsletterInterest"|name="homeNewsletterPhone"/);
  for(const option of ["combat","academy","fitness"]){
    assert.match(root,new RegExp('name="expansionInterest" type="checkbox" value="'+option+'"'));
  }
});

async function simulateExpansion(values={},interests=[],lang="en",valid=true){
  const root=read("public/index.html");
  const script=root.match(/<script type="module">\s*([\s\S]*?)<\/script>/)[1]
    .replace(/^\s*import\s*\{[\s\S]*?\}\s*from\s*"[^"]+";\s*/,"");
  let handler,auth=0,reset=0;
  const writes=[];
  const form={hidden:false,reportValidity:()=>valid,addEventListener:(_,fn)=>handler=fn,reset:()=>reset++};
  const nodes={academyExpansionForm:form,academyExpansionSubmit:{disabled:false},academyExpansionStatus:{textContent:""},
    academyExpansionCity:{value:"Santa Maria"},academyExpansionCityDisplay:{value:"Santa Maria"},
    showAcademyExpansionForm:{addEventListener:noOp},showAcademyExpansionFormEs:{addEventListener:noOp}};
  class Data {
    get(key){return Object.hasOwn(values,key)?values[key]:({contactName:"Alex",email:"fixture@example.invalid",phone:"",city:"Santa Maria",message:"Two facilities available",contactConsent:"yes"})[key];}
    getAll(){return interests;}
  }
  runInNewContext(script,{document:{documentElement:{lang},getElementById:id=>nodes[id]},window:{location:{pathname:"/"}},
    FormData:Data,db:{},collection:(_,name)=>name,addDoc:async(name,payload)=>{writes.push({name,payload});},
    ensureSignedIn:async()=>auth++,serverTimestamp:()=>123,console});
  await handler({preventDefault:noOp});
  return {writes,auth,reset,nodes};
}
test("expansion inquiry submits once to Admin with actual requested city and valid interests",async()=>{
  const {writes,auth,reset,nodes}=await simulateExpansion({},["combat","academy","combat","bogus","fitness"]);
  assert.equal(auth,1);assert.equal(reset,1);assert.equal(writes.length,1);
  assert.equal(writes[0].name,"general_messages");
  const payload=writes[0].payload;
  routingCheck(payload,false);
  assert.equal(payload.pipeline,"general-messaging");assert.equal(payload.source,"public-message-page");
  assert.equal(payload.topic,"academy-expansion");assert.equal(payload.assignmentStatus,"UNASSIGNED");
  assert.match(payload.message,/Requested city: Santa Maria/);
  assert.match(payload.message,/Interests: Combat, Academy, Fitness/);
  assert.match(payload.message,/Community notes: Two facilities available/);
  assert.ok(!("requestedCity" in payload));
  assert.equal(nodes.academyExpansionCity.value,"Santa Maria");
  assert.match(nodes.academyExpansionStatus.textContent,/Received/);
});
test("expansion consent, city and field constraints reject invalid requests before auth",async()=>{
  for(const values of [{contactConsent:""},{city:""},{contactName:" "},{email:"a"},{phone:"x".repeat(41)},{message:"x".repeat(3401)}]){
    const result=await simulateExpansion(values);
    assert.equal(result.writes.length,0);assert.equal(result.auth,0);
  }
  const invalid=await simulateExpansion({},[],"en",false);
  assert.equal(invalid.writes.length,0);assert.equal(invalid.auth,0);
  const optional=await simulateExpansion({message:"",phone:""},[],"es");
  assert.equal(optional.writes.length,1);assert.equal(optional.writes[0].payload.language,"es");
  assert.equal(optional.writes[0].payload.message,"Requested city: Santa Maria");
  assert.match(optional.nodes.academyExpansionStatus.textContent,/Recibido/);
});
