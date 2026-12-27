import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const root = process.argv[2] || ".";
const load = lane => fs.readFileSync(root + "/public/athletes/lanes/" + lane + "/" + lane + ".js", "utf8");
const esc = s => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function template(lane, pending=false, approved=false, provided=true) {
  const source = load(lane), start = lane==="strength" ? source.indexOf('<section id="strength-closing"') : source.indexOf('${scripture.text ? `');
  const end = lane==="strength" ? source.indexOf("</section>", start)+10 : source.indexOf('` : ""}',source.indexOf('</section>',start))+7;
  assert.ok(start>=0 && end>start);
  const context={esc, isPending:pending, isApproved:approved, session:{quote:"<Lift>",quoteAuthor:"Coach"}, scripture:{text:provided?"<Wisdom>":"",ref:"Reference"}};
  return vm.runInNewContext("`"+source.slice(start,end)+"`",context);
}
for(const lane of ["strength","honor"]){
  test(lane+" hides passage pre-submit and displays it for pending/approved",()=>{
    assert.match(template(lane),/display:none/);
    assert.doesNotMatch(template(lane,true),/display:none/);
    assert.doesNotMatch(template(lane,false,true),/display:none/);
    assert.match(template(lane),lane==="strength"?/&lt;Lift&gt;/:/&lt;Wisdom&gt;/);
    assert.match(template(lane),/Back to Hub/);
  });
  test(lane+" renders closing passage after response and reveals only after successful write",()=>{
    const source=load(lane);
    assert.ok(source.indexOf('id="'+lane+'-closing"')>source.indexOf('id="'+lane+'-status"'));
    const submitted=source.lastIndexOf('Submitted. Awaiting coach review.');
    const reveal=source.indexOf('if (closing) {',submitted);
    const end=source.indexOf('} catch (err)',reveal);
    assert.ok(reveal>submitted && end>reveal);
    const write=source.lastIndexOf(lane==="strength"?"await setDoc(":'await spartanAction("honor-submit"',submitted);
    assert.ok(write>=0 && write<submitted);
    let calls=[];
    const context={closing:{style:{removeProperty:p=>calls.push(p)},focus:()=>calls.push("focus"),scrollIntoView:()=>calls.push("scroll")},goToHub:()=>calls.push("hub"),returnToHub:()=>calls.push("hub"),setTimeout(fn){fn()}};
    vm.runInNewContext(source.slice(reveal,end).trim(),context);
    assert.deepEqual(calls,["display","focus","scroll"]);
    calls=[];context.closing=null;
    vm.runInNewContext(source.slice(reveal,end).trim(),context);
    assert.deepEqual(calls,["hub"]);
    assert.match(source.slice(end),/Error submitting/);
  });
}
test("Honor without a passage renders no empty closing panel",()=>assert.equal(template("honor",false,false,false),""));
