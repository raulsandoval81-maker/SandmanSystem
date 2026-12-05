import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const uri = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const asset = (name) => readFileSync("public/assets/js/" + name, "utf8");
const styleUri = uri(asset("athlete-portrait-style.js"));
const { addPortraitEditor, addPortraitDisciplineSwitcher } = await import(uri(asset("athlete-portrait-editor.js")
  .replace("./athlete-portrait-style.js", styleUri)
  .replace("./athlete-rank-portrait.js", uri("export function positionSportAccessories() {}"))));
const { selfPortraitKey } = await import(styleUri);

function fixture(href="https://example.test/athletes/profile/athlete-profile.html?id=fixture&discipline=wrestling") {
  const data = new Map();
  const listeners = {};
  const location = new URL(href);
  const view = { location, history: {state:{a:1},replaceState(state, _, url) { assert.deepEqual(state,{a:1}); location.hash=url.hash; }}, addEventListener(name, fn) { listeners[name]=fn; } };
  const doc = { defaultView: view, createElement(tag) {
    const attributes = {};
    const events = {};
    const classes = new Set();
    return {tag, attributes, dataset:{}, children:[], hidden:false, textContent:"",
      classList:{toggle(k,on){on?classes.add(k):classes.delete(k)},add(k){classes.add(k)},remove(k){classes.delete(k)},contains(k){return classes.has(k)}},
      get options(){return this.children},
      append(...children){this.children.push(...children)},
      setAttribute(k,v){attributes[k]=v}, getAttribute(k){return attributes[k]},
      removeAttribute(k){delete attributes[k]},
      querySelector(){return null},
      focus(){doc.focused=this},
      addEventListener(k,fn){events[k]=fn}, fire(k){events[k]?.()},
      ownerDocument:doc};
  } };
  const art=doc.createElement("picture");
  const render=(key,isCurrent=()=>true)=>{
    const root=doc.createElement("div");
    addPortraitEditor(root,art,{key,isCurrent,storage:()=>({getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)})});
    return root.children[0]?.children;
  };
  return { data, render, location, listeners, doc, art };
}
const rootUrl="https://example.test/athletes/profile/mini-profile.html?id=fixture&discipline=wrestling";

test("avatar appearance saves and reloads without displaying a profile edit button",()=>{
  const f=fixture();
  const key=selfPortraitKey({uid:"owner"},{id:"fixture",authUid:"owner"});
  const [form]=f.render(key);
  assert.equal(form.tag,"section");
  assert.equal(form.hidden,true);
  f.location.hash="#edit-avatar";
  f.listeners.hashchange();
  assert.equal(form.hidden,false);
  form.children.find(n=>n.tag==="label" && n.textContent==="Hair").children[0].value="curls";
  form.children.at(-2).fire("click");
  assert.equal(form.hidden,true);
  assert.equal(JSON.parse(f.data.get(key)).hair,"curls");
  assert.equal(f.render(key)[0].hidden,true);
  assert.equal(f.art.dataset.hair,"curls");
  assert.equal(f.render("another account")[0].hidden,true);
  assert.equal(f.art.dataset.hair,"short");
});

test("Settings is the only edit entry and keeps the selected discipline",()=>{
  const f=fixture(rootUrl+"#edit-avatar");
  const [form]=f.render("owned");
  assert.equal(form.hidden,false);
  assert.equal(f.location.href,rootUrl);
  form.children.at(-1).fire("click");
  assert.equal(form.hidden,true);
  f.location.hash="#edit-avatar";
  f.listeners.hashchange();
  assert.equal(form.hidden,false);
  assert.equal(f.location.href,rootUrl);
});

test("Settings cannot open a viewer's or stale owner's editor",()=>{
  const f=fixture(rootUrl+"#edit-avatar");
  assert.equal(f.render(""),undefined);
  assert.equal(f.render("owned",()=>false),undefined);
  assert.equal(f.location.hash,"#edit-avatar");
  let signedIn=true;
  f.location.hash="";
  const [form]=f.render("owned",()=>signedIn);
  signedIn=false;
  f.location.hash="#edit-avatar";
  f.listeners.hashchange();
  assert.equal(form.hidden,true);
});

test("shared drawer routes Settings to the verified athlete's profile editor",()=>{
  const nav=asset("athlete-nav.js");
  assert.match(nav,/const profilePage=athleteProfilePage\(resolved\.athlete,id\)/);
  assert.match(nav,/canonicalAthleteHref\(profilePage,id,discipline\)\+"#edit-avatar"/);
  assert.match(nav,/"Edit Avatar":"Editar avatar"/);
  assert.ok(nav.includes('value="en">English'));
  assert.ok(nav.includes('value="es">Español'));
});

function disciplineFixture(disciplines, {key="owner", active="wrestling"}={}) {
  const f=fixture(rootUrl);
  const root=f.doc.createElement("section");
  const caption=f.doc.createElement("div");
  root.querySelector=(name)=>name===".rank-portrait__caption" ? caption : null;
  const routes=[];
  const storage=new Map();
  f.location.replace=(url)=>routes.push(new URL(url));
  let current=true;
  const shown=addPortraitDisciplineSwitcher(root,{key,disciplines,active,athleteId:"fixture",
    isCurrent:()=>current,storage:()=>({setItem:(name,value)=>storage.set(name,value)})});
  const select=caption.children[0]?.children[1];
  return {shown,select,routes,storage,signOut:()=>{current=false}};
}

test("portrait shows Combat discipline only for an owned multi-discipline profile",()=>{
  for (const [choices, opts] of [
    [["wrestling"],{}], [["wrestling","wrestling"],{}],
    [["wrestling","boxing"],{key:""}], [["wrestling","boxing"],{active:"mma"}],
  ]) assert.equal(disciplineFixture(choices,opts).shown,false);
  const f=disciplineFixture(["wrestling","boxing","wrestling","<img>"]);
  assert.equal(f.shown,true);
  assert.deepEqual(f.select.options.map(o=>o.value),["wrestling","boxing"]);
  assert.equal(f.select.value,"wrestling");
});

test("discipline switching preserves identity and changes only the verified viewing lane",()=>{
  const f=disciplineFixture(["wrestling","boxing"]);
  f.select.value="mma";
  f.select.fire("change");
  assert.equal(f.routes.length,0);
  f.select.value="boxing";
  f.select.fire("change");
  assert.equal(f.routes.length,1);
  assert.equal(f.routes[0].pathname,"/athletes/profile/mini-profile.html");
  assert.equal(f.routes[0].searchParams.get("id"),"fixture");
  assert.equal(f.routes[0].searchParams.get("discipline"),"boxing");
  assert.deepEqual([...f.storage],[["sandman_active_discipline_fixture","boxing"]]);
  f.signOut();
  f.select.fire("change");
  assert.equal(f.routes.length,1);
});
