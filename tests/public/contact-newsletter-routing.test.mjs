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
