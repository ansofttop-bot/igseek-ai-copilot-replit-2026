// Run with the workspace TypeScript loader: pnpm --filter @workspace/scripts exec tsx --test ../artifacts/igseek/tests/assistant-browser-dispatch.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import {browserPreviewFor,childBrowserScope,executeAssistantBrowser,verifiedBrowserScope} from "../src/lib/assistant-browser-tool.ts";
import {readBrowserPreview} from "../src/lib/browser-preview.ts";

test("verified user and thread partition browser state; anonymous and foreign threads are rejected", () => {
  const who = "104efaf6-6b21-4a56-ba84-c3002120dc26";
  const other = "20ef9354-9469-47cd-8749-1c9a131b2072";
  const first = "assistant_" + who;
  const second = "assistant-" + who + "-77d83c4e-eed1-4f3d-af00-ccc03b0a3f73";
  assert.ok(verifiedBrowserScope(who,first));
  assert.equal(verifiedBrowserScope(who,first),verifiedBrowserScope(who,first));
  assert.notEqual(verifiedBrowserScope(who,first),verifiedBrowserScope(who,second));
  assert.notEqual(verifiedBrowserScope(who,first),verifiedBrowserScope(other,"assistant_"+other));
  for (const id of [null,undefined,"","guest","guest_workspace"]) assert.equal(verifiedBrowserScope(id),undefined);
  assert.equal(verifiedBrowserScope(other,first),undefined);
  assert.equal(verifiedBrowserScope(who,"not-a-thread"),undefined);
  assert.notEqual(verifiedBrowserScope(who),verifiedBrowserScope(who),"unthreaded requests cannot share a tab");
  assert.notEqual(childBrowserScope(verifiedBrowserScope(who,first)),childBrowserScope(verifiedBrowserScope(who,first)));
  assert.equal(childBrowserScope(undefined),undefined);
});

test("only bounded, labelled preview data crosses the server to UI frame boundary", () => {
  const url = "https://example.com/reading?chapter=2#words";
  const meta = {ok:true,url,title:"Chapter two",text:"body-only",value:"form-only",mimeType:"image/jpeg",imageBase64:"/9j/AAAA"};
  const wire = browserPreviewFor("screenshot",meta);
  const card = readBrowserPreview(JSON.stringify(wire));
  assert.equal(wire.url,"https://example.com");
  assert.deepEqual(card,{status:"ready",action:"screenshot",origin:"https://example.com",title:meta.title,screenshot:"data:image/jpeg;base64,"+meta.imageBase64});
  for (const bad of ["/9j/(", "x".repeat(409601), "AAAA"]) assert.equal(browserPreviewFor("screenshot",{...meta,imageBase64:bad}).screenshot,undefined);
  for (const [action, ok, code, status] of [["close",true,"","closed"],["open",false,"browser_unavailable","unavailable"],["click",false,"browser_action_failed","error"]]) {
    const next = browserPreviewFor(action,{...meta,ok,code});
    assert.deepEqual(next,{action,status});
    assert.deepEqual(readBrowserPreview(JSON.stringify(next)),{status});
  }
});

test("guest, invalid argument and pre-aborted calls fail before a browser is launched",async () => {
  const events=[];
  const opts={onPreview:e=>events.push(e)};
  const guest=await executeAssistantBrowser(undefined,{action:"open",url:"https://example.com/"},opts);
  assert.equal(guest.ok,false); assert.equal(guest.code,"browser_auth_required");
  assert.equal(events.at(-1).status,"unavailable");
  for (const args of [{action:"fill",element_index:0},{action:"scroll",direction:"diagonal"},{action:"imaginary"},
      {action:"submit_form",fields:{label:42}}]) {
    const failed=await executeAssistantBrowser("fixture",args,opts);
    assert.equal(failed.code,"invalid_browser_arguments");
    assert.equal(events.at(-1).status,"error");
  }
  const count=events.length;
  const cancel=await executeAssistantBrowser("fixture",{action:"open",url:"https://example.com/"},{...opts,signal:AbortSignal.abort()});
  assert.equal(cancel.code,"browser_aborted"); assert.equal(events.length,count);
});

test("disabled browser is explicitly unavailable through the same assistant dispatch, never a fetch-only success",async t=>{
  const old=process.env.IGSEEK_BROWSER_ENABLED; process.env.IGSEEK_BROWSER_ENABLED="0";
  t.after(()=>{if(old===undefined)delete process.env.IGSEEK_BROWSER_ENABLED;else process.env.IGSEEK_BROWSER_ENABLED=old;});
  let preview;
  const result=await executeAssistantBrowser("fixture",{action:"status"},{onPreview:e=>{preview=e;}});
  assert.equal(result.ok,false); assert.equal(result.code,"browser_unavailable"); assert.equal(preview.status,"unavailable");
});
