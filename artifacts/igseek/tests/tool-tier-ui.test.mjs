import assert from "node:assert/strict";
import {test} from "node:test";
import {admitTool,displayToolPlan,toolTierBadge} from "../src/lib/tool-tier-ui.ts";
import {planFeatures} from "../src/lib/tool-plan-copy.ts";

test("minimum tiers are independent of account display and never treat a guest as paid",()=>{
  assert.equal(displayToolPlan(true,true,true),"free");
  assert.equal(toolTierBadge("web_search"),null);
  for(const key of ["advanced_assistant","debian_browser","deep_research","presentation","canon","voice"]) assert.equal(toolTierBadge(key),"Pro");
  assert.equal(toolTierBadge("super_council"),"Ultra");
  for (const [pro,ultra] of [[false,false],[true,false],[true,true]]) {
    const plan=displayToolPlan(false,pro,ultra),notices=[];
    assert.equal(admitTool(plan,"phone_action","ru",n=>notices.push(n)),true);
    assert.equal(admitTool(plan,"canon","ru",n=>notices.push(n)),pro);
    assert.equal(admitTool(plan,"super_council","ru",n=>notices.push(n)),ultra);
    assert.equal(notices.length,(pro?0:1)+(ultra?0:1));
  }
});
test("all plans use the same localised comparison on the profile and landing page",()=>{
  for(const locale of ["en","ru","es","fr","ar"])for(const tier of ["free","pro","ultra"]){
    const labels=planFeatures(locale,tier);
    assert.equal(labels.filter(x=>x.includes("IGseek Action")).length,1);
    assert.equal(new Set(labels).size,labels.length);
    assert(labels.length>=4);
    if(tier==="pro")assert(labels.some(x=>x.includes("Pollinations")));
  }
});
