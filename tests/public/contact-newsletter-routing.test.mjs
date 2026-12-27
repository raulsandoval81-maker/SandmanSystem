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

async function simulateSignup(pathname, consent=true) {
  let handler;
  const writes = [], form = {addEventListener: (_, fn) => handler=fn, reset:noOp}, nodes={
    homeNewsletterForm:form, homeNewsletterEmail:{value:"fixture@example.invalid",checkValidity:()=>true,focus:noOp},
    homeNewsletterConsent:{checked:consent,focus:noOp}, homeNewsletterSubmit:{}, homeNewsletterStatus:status()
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
  const dest="/connect/message.html", en={textContent:"Contact Administration"}, es={textContent:"Contactar a Administración"};
  const contact={href:dest,querySelector:s=>s.includes('"en"')?en:es}, email={href:dest};
  const target={getAttribute:()=>"/components/footer.html",querySelector:s=>s.includes("email")?email:contact};
  runInNewContext(read("public/assets/js/component-loader.js"),{
    document:{addEventListener:(_,fn)=>handler=fn,querySelectorAll:()=>[target],dispatchEvent:noOp},
    window:{location:{pathname}},fetch:async()=>({ok:true,text:async()=>read("public/components/footer.html")}),
    CustomEvent:class {},console
  });
  await handler();
  return {contact,email,en};
}
test("footer link and email icon agree on both entry points",async()=>{
  for (const [path,dest,label] of [
    ["/","/connect/message.html","Contact Administration"],
    ["/locations/santa-ynez-valley/","/connect/message.html?location=santa-ynez-valley","Contact Local Management"],
    ["/locations/unknown/","/connect/message.html","Contact Administration"]
  ]) {
    const {contact,email,en}=await simulateFooter(path);
    assert.equal(contact.href,dest); assert.equal(email.href,dest); assert.equal(en.textContent,label);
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
  assert.ok(featured >= 0 && featured < signup && signup < finder && finder < result);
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
