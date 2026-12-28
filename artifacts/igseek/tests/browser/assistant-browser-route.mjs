// Build with pnpm --filter @workspace/api-server exec node build.mjs --vercel-only,
// then: node --test artifacts/igseek/tests/browser/assistant-browser-route.mjs
// No account, API key, browser install or external requests. The production route,
// function catalog, auth verification, tool dispatcher, SSE reader and preview parser are real.
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import test from "node:test";
import {readAssistantStream} from "../../src/lib/assistant-stream.ts";
import {readBrowserPreview} from "../../src/lib/browser-preview.ts";

const project="browser-route-fixture", uid="reading_fixture_user";
const provider="http://127.0.0.1:1/browser-route-fixture";
const authority="https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
process.env.FIREBASE_PROJECT_ID=project;
process.env.AIKEYS_API_KEY="fixture-not-a-key";
process.env.AIKEYS_BASE_URL=provider;
process.env.IGSEEK_BROWSER_ENABLED="0";
const {privateKey, publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const {POST}=await import("../../api/index.mjs");
const base64=value=>Buffer.from(JSON.stringify(value)).toString("base64url");
function credential() {
  const now=Math.floor(Date.now()/1000);
  const bytes=base64({alg:"RS256",kid:"reader"})+"."+base64({iss:"https://securetoken.google.com/"+project,aud:project,sub:uid,iat:now,exp:now+600});
  return bytes+"."+sign("RSA-SHA256",Buffer.from(bytes),privateKey).toString("base64url");
}
const stream=value=>new Response("data: "+JSON.stringify({choices:[value]})+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
const stop=()=>stream({delta:{content:"Checked."},finish_reason:"stop"});
async function drive(t,owner,thread,args={action:"status"},prompt="Check the Debian browser status.") {
  const menus=[],receipts=[],cards=[],otherRequests=[];
  const fetchMock=t.mock.method(globalThis,"fetch",async(target,opts)=>{
    const dest=String(target);
    if(dest===authority)return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"reader",alg:"RS256",use:"sig"}]});
    if(dest.split("?")[0]==="https://identitytoolkit.googleapis.com/v1/accounts:lookup")return Response.json({users:[{localId:uid}]});
    if(dest.startsWith("https://firestore.googleapis.com/"))return Response.json({error:{code:404}},{status:404});
    if(dest!==provider+"/chat/completions"){otherRequests.push(dest.split("?")[0]);throw Error("Non-fixture request");}
    const input=JSON.parse(opts.body);
    const menu=input.tools?.map(item=>item.function.name)||[];
    if(input.stream===false)return Response.json({choices:[{message:{content:'{"tool":"none"}'}}]});
    const receipt=input.messages.find(m=>m.role==="tool"&&m.tool_call_id==="browser_fixture");
    if(receipt){receipts.push(JSON.parse(receipt.content));return stop();}
    menus.push(menu);
    if(!menu.includes("debian_browser"))return stop();
    return stream({finish_reason:"tool_calls",delta:{tool_calls:[{index:0,id:"browser_fixture",type:"function",function:{name:"debian_browser",arguments:JSON.stringify(args)}}]}});
  });
  const result=await POST(new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",
    headers:{"content-type":"application/json",...(owner?{authorization:"Bearer "+credential()}:{})},
    body:JSON.stringify({workspace:"assistant",browserThreadId:thread,agent:"universal",model:"instinct",
      messages:[{role:"user",content:prompt}]})}));
  try {
  assert.equal(result.status,200);
  await readAssistantStream(result,new AbortController().signal,true,({event,data})=>{
    if(event==="browser_preview")cards.push(readBrowserPreview(data));
  });
  assert.deepEqual(otherRequests,[],"never send fixture credentials to an external request");
  if(prompt==="Close browser") assert.equal(menus.length,0);
  else assert.ok(menus.length,"must exercise model/tool routing");
  return {menus,receipts,cards};
  } finally { fetchMock.mock.restore(); }
}

test("Assistant /api/chat: verified owner receives an unavailable preview and an honest model receipt when Chromium is disabled", {timeout:30000}, async t=>{
  const result=await drive(t,true,"assistant_"+uid);
  assert.ok(result.menus.some(menu=>menu.includes("debian_browser")));
  assert.deepEqual(result.cards,[{status:"unavailable"}]);
  assert.equal(result.receipts.length,1);
  assert.equal(result.receipts[0].code,"browser_unavailable");
  assert.equal(result.receipts[0].ok,false);
  assert.equal(result.receipts[0].imageBase64,undefined);
});

for (const [label,owner,thread] of [["guest",false,"assistant_guest"],["different account's thread",true,"assistant_other_fixture"]]) {
  test("Assistant /api/chat: "+label+" does not get the browser tool, preview or receipt",{timeout:30000},async t=>{
    const result=await drive(t,owner,thread);
    assert.ok(result.menus.every(menu=>!menu.includes("debian_browser")));
    assert.deepEqual(result.cards,[]); assert.deepEqual(result.receipts,[]);
  });
}


test("Assistant /api/chat: real rendered page and JPEG SSE preview never enter the provider receipt",{
  skip:process.env.IGSEEK_BROWSER_TEST_NATIVE !== "1" && "opt in on a sandbox-capable Debian worker",timeout:60_000
},async t=>{
  process.env.IGSEEK_BROWSER_ENABLED="1";
  t.after(()=>{process.env.IGSEEK_BROWSER_ENABLED="0";});
  const fixture="https://fixture.example.com/chapter";
  const {chromium}=await import("playwright-core");
  const launch=chromium.launch.bind(chromium);
  t.mock.method(chromium,"launch",async opts=>{
    assert.equal(opts.chromiumSandbox,true);
    const browser=await launch(opts), newContext=browser.newContext.bind(browser);
    t.mock.method(browser,"newContext",async options=>{
      const context=await newContext(options), newPage=context.newPage.bind(context);
      t.mock.method(context,"newPage",async()=>{
        const page=await newPage();
        await page.route(fixture,route=>route.fulfill({contentType:"text/html",body:
          '<!doctype html><title>Reading lab</title><p></p><script>document.querySelector("p").textContent="lesson loaded";</script>'}));
        return page;
      });
      return context;
    });
    return browser;
  });
  const thread="assistant_"+uid;
  try {
    const open=await drive(t,true,thread,{action:"open",url:fixture});
    assert.equal(open.receipts.length,1); assert.equal(open.receipts[0].ok,true,JSON.stringify(open.receipts[0]));
    assert.match(open.receipts[0].text,/lesson loaded/);
    const shot=await drive(t,true,thread,{action:"screenshot"});
    assert.equal(shot.receipts.length,1);assert.equal(shot.receipts[0].previewShown,true);
    for(const result of [open,shot]){
      assert.equal(result.cards.length,1);
      const card=result.cards[0];
      assert.equal(card.status,"ready");assert.equal(card.origin,"https://fixture.example.com");
      assert.equal(card.title,"Reading lab");assert.match(card.screenshot,/^data:image\/jpeg;base64,\/9j\//);
      assert.ok(card.screenshot.length>150);
      assert.ok(!JSON.stringify(result.receipts).includes(card.screenshot.split(",")[1].slice(0,30)));
      assert.equal(result.receipts[0].imageBase64,undefined);
    }
  } finally {
    // Closing a persistent browser is a direct user action, never a model tool.
    const closed=await drive(t,true,thread,undefined,"Close browser");
    assert.deepEqual(closed.cards,[{status:"closed"}]);
  }
});
