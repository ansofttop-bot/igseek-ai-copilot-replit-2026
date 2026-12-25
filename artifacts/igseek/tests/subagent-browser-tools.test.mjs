// No external requests or model secrets: exercise the specialist's real tool
// selection, argument execution and follow-up receipt instead of mocking tools.
import assert from "node:assert/strict";
import test from "node:test";
import { runSubagentTask } from "../src/lib/subagent-runtime.ts";
import { verifiedBrowserScope, browserModelReceipt } from "../src/lib/assistant-browser-tool.ts";

test("isolated signed-in specialist dispatches Chromium, exact scheduler and units; guest has no browser", async t => {
  const keys = ["AIKEYS_API_KEY", "AIKEYS_BASE_URL", "IGSEEK_BROWSER_ENABLED"];
  const old = Object.fromEntries(keys.map(k => [k,process.env[k]]));
  t.after(() => { for (const k of keys) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } });
  process.env.AIKEYS_API_KEY = "local-subagent-fixture";
  process.env.AIKEYS_BASE_URL = "http://127.0.0.1:1/subagent-fixture";
  process.env.IGSEEK_BROWSER_ENABLED = "0";
  const args = { scope:"fixture_user", role:"Planning", task:"Inspect browser status, optimize one job, convert 36 km/h.", agent:"universal", workspace:"assistant", useDebian:true };
  let authed = true;
  t.mock.method(globalThis,"fetch",async (target,init) => {
    assert.equal(String(target),process.env.AIKEYS_BASE_URL+"/chat/completions");
    const body = JSON.parse(init.body);
    const names = body.tools.map(x=>x.function.name);
    assert.equal(names.includes("debian_browser"),authed);
    for (const name of ["optimize_schedule","convert_units"]) assert.ok(names.includes(name));
    const reply = message => Response.json({choices:[{message}]});
    if (!authed) return reply({content:"No browser available."});
    const receipts = body.messages.filter(m=>m.role==="tool").map(m=>JSON.parse(m.content));
    if (receipts.length) {
      assert.equal(receipts[0].code,"browser_unavailable");
      assert.deepEqual(receipts[1].optimal.order,["A"]);
      assert.equal(receipts[2].value,"10");
      return reply({content:"Browser unavailable. Job A; 10 m/s."});
    }
    const calls = [["debian_browser",{action:"status"}],["optimize_schedule",{jobs:[{id:"A",duration:1,due:2}]}],["convert_units",{value:"36",from:"km/h",to:"m/s"}]];
    return reply({tool_calls:calls.map(([name,args],i)=>({id:"call"+i,type:"function",function:{name,arguments:JSON.stringify(args)}}))});
  });
  const result = await runSubagentTask({...args,browserScope:verifiedBrowserScope(args.scope,"assistant_"+args.scope)});
  assert.equal(result.ok,false,JSON.stringify(result)); assert.match(result.output,/10 m\/s/);
  assert.deepEqual(result.tool_receipts,{requested:3,succeeded:2,failed:1,not_executed:0});
  assert.deepEqual(result.tools_used,["debian_browser","optimize_schedule","convert_units"]);
  authed = false;
  const guest = await runSubagentTask({...args,scope:"guest_workspace"});
  assert.equal(guest.ok,true,JSON.stringify(guest)); assert.deepEqual(guest.tools_used,[]);
});


test("model receipts never contain UI pixels and retain valid, bounded navigation indices on a long page", () => {
  const img = "/9j/" + "A".repeat(200_000);
  const links = Array.from({length:60},(_,i)=>({index:i+1,text:"Choose "+i,href:"https://example.com/"+("x".repeat(500))}));
  const full = {ok:true,action:"click",mimeType:"image/jpeg",imageBase64:img,text:"Read this ".repeat(1_500),links,elements:links.map(x=>({index:x.index,role:"a",label:x.text}))};
  const json = JSON.stringify(browserModelReceipt("click",full,true));
  assert.ok(json.length<=11_800); assert.ok(!json.includes("imageBase64") && !json.includes("/9j/") && !json.includes("mimeType"));
  const doc = JSON.parse(json); assert.ok(doc.truncated); assert.equal(doc.links[0].index,1); assert.equal(doc.elements[0].index,1);
  assert.deepEqual(browserModelReceipt("screenshot",{ok:true,imageBase64:img,mimeType:"image/jpeg"},false),{ok:true,previewShown:false});
  assert.equal(full.links.length,60,"creating the model receipt must not mutate the snapshot");
});
