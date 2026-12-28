import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../public/'+p,import.meta.url),'utf8');
const source=read('management/shared/management-shell-frame.js');
const css=read('management/shared/page-guide.css');
const mount=vm.runInNewContext(source.replace(/\nensureManagementShellFrame\(\);\s*\n\s*export \{[^}]+\};\s*$/, '')+'\nmountHeaderGuide');
function node(){
  const cls=new Set();
  return {classList:{add:(x)=>cls.add(x),contains:x=>cls.has(x)},hidden:false,parentElement:null,
    children:[],handlers:{},append(el){this.children.push(el);el.parentElement=this},
    addEventListener(k,fn){this.handlers[k]=fn},focus(){this.focused=true}};
}
function fixture({hasGuide=true,hasDrawer=true,hasHeader=true,hasSignOut=true}={}){
 const actions=node(),header=node(),signout=node(),drawerSignout=node(),slot=node(),details=node(),summary=node();
 details.open=false;details.querySelector=()=>summary;slot.querySelector=()=>details;
 actions.querySelector=()=>hasSignOut?signout:null;header.querySelector=()=>actions;
 const shell={querySelector(q){return ({
  '.management-main > .management-header':hasHeader?header:null,
  '.management-sidebar #sidebarSignOutBtn':hasDrawer?drawerSignout:null,
  '.management-guide-slot':hasGuide?slot:null})[q]}};
 return {shell,header,actions,signout,drawerSignout,slot,details,summary};
}
test('Move the existing Guide into the header; hide duplicate only with drawer sign-out',()=>{
 const f=fixture();mount(f.shell);
 assert.equal(f.slot.parentElement,f.actions);
 assert.equal(f.actions.children.length,1);
 assert.equal(f.signout.hidden,true);
 assert.equal(f.drawerSignout.hidden,false);
 assert.ok(f.header.classList.contains('management-header--guide'));
 assert.ok(f.actions.classList.contains('management-guide-header-actions'));
});
test('Repeated shell initialization does not duplicate the Guide or sign-out',()=>{
 const f=fixture();mount(f.shell);const first=f.details.handlers.keydown;mount(f.shell);
 assert.equal(f.actions.children.length,1);assert.equal(f.details.handlers.keydown,first);
});
test('Fallback: missing guide, drawer, header or signout keeps current controls untouched',()=>{
 for(const opt of [{hasGuide:false},{hasDrawer:false},{hasHeader:false},{hasSignOut:false}]){
  const f=fixture(opt);mount(f.shell);assert.equal(f.signout.hidden,false);assert.equal(f.slot.parentElement,null);
 }
});
test('Native details support Escape, return focus, and preserve the same content',()=>{
 const f=fixture();mount(f.shell);f.details.open=true;
 f.details.handlers.keydown({key:'Escape'});assert.equal(f.details.open,false);assert.equal(f.summary.focused,true);
});
test('Desktop and mobile header actions stay available, and open guide does not expand the sticky row',()=>{
 assert.match(css,/management-guide-header-actions\s*\{[\s\S]*?display: flex !important/);
 assert.match(css,/#signOutBtn\[hidden\]\s*\{ display: none !important/);
 assert.match(css,/details\[open\] > \.management-page-guide__body\s*\{[\s\S]*?position: absolute/);
 assert.match(css,/max-height: min\(65dvh, 480px\)/);
 assert.match(css,/@media screen and \(max-width: 640px\)/);
});
