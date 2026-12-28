import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { executeAssistantBrowser } from "../src/lib/assistant-browser-tool.ts";
import { runVercelSandboxBrowser } from "../src/lib/vercel-sandbox-browser.ts";
import { representativeBrowserReceipt } from "../src/lib/browser-effect-receipts.ts";
import { browserReceiptText } from "../src/lib/browser-intent.ts";

const scope = "1".repeat(64), other = "2".repeat(64), turn = () => new AbortController().signal;
const fail = code => ({ok:false,engine:"chromium",code});
const ok = action => ({ok:true,engine:"chromium",action});
function sandbox(t, mode, workspace = async()=>{ throw Error("no workspace"); }) {
  const prior = [process.env.VERCEL,process.env.IGSEEK_BROWSER_BACKEND];
  process.env.VERCEL = "1"; process.env.IGSEEK_BROWSER_BACKEND = "vercel-sandbox";
  t.after(() => ["VERCEL","IGSEEK_BROWSER_BACKEND"].forEach((key,i) => {
    if (prior[i]===undefined) delete process.env[key]; else process.env[key]=prior[i];
  }));
  let input;
  const calls = [];
  const session = {
    async writeFiles(files) { input = JSON.parse(files[0].content.toString()); },
    async runCommand() { calls.push(input.action); return {exitCode:0}; },
    async readFile({path}) {
      if (path.endsWith("/ready")) return Readable.from([Buffer.from("v1")]);
      if (path.endsWith("/workspace/downloads/test.txt") && mode==="real-copy") return Readable.from([Buffer.from("abc")]);
      if (!path.endsWith(".out")) throw Error("not available");
      if (mode==="receipt-lost" && input.action!=="extract") return null;
      const r = mode==="wrong-action" ? ok("status") : ok(input.action);
      if (input.action==="download" && mode!=="malformed-download") Object.assign(r,{savedPath:"/workspace/downloads/test.txt",bytes:3});
      return Readable.from([Buffer.from(JSON.stringify(r))]);
    },
  };
  const provider = { async get({name}) { return {name,persistent:false,status:"running",tags:{adapter:"igseek-browser-v3"},currentSession:()=>session}; } };
  const run = p => runVercelSandboxBrowser(p,workspace,provider);
  return {calls,run};
}
function call(signal, args, run, opts = {}, key = scope) {
  return executeAssistantBrowser(key,args,{signal,...opts},run);
}
test("lost managed receipt: send only once; inspection cannot confirm the website result", async t => {
  const f=sandbox(t,"receipt-lost"), signal=turn(), rows=[];
  const request = async args => {const result=await call(signal,args,f.run);rows.push({action:args.action,result});return result;};
  const first=await request({action:"submit_form",form_index:1}); assert.equal(first.code,"browser_effect_unconfirmed");
  assert.equal(first.outcome,"unconfirmed");
  assert.equal((await request({action:"extract"})).ok,true);
  for(const args of [{action:"submit_form",form_index:1},{action:"click",element_index:1},{action:"open",url:"https://example.com"}])
    assert.equal((await request(args)).code,"browser_replay_blocked");
  assert.deepEqual(f.calls,["submit_form","extract"]);
  assert.equal(representativeBrowserReceipt(rows).result,first);
  for (const ru of [true,false]) assert.match(browserReceiptText("submit_form",first,ru), /не подтверждён|unconfirmed/i);
  assert.equal((await call(turn(),{action:"submit_form",form_index:1},f.run)).code,"browser_effect_unconfirmed");
  assert.equal(f.calls.length,3);
});
test("file downloaded in VM but not delivered: neither success nor attachment; do not download again",async t=>{
  const f=sandbox(t,"download"),sig=turn();
  const r=await call(sig,{action:"download",filename:"test.txt"},f.run);
  assert.equal(r.outcome,"partial");assert.equal(r.code,"browser_download_not_delivered");
  for (const key of ["savedPath","imageBase64","url"]) assert.ok(!(key in r));
  assert.equal((await call(sig,{action:"download",filename:"other.txt"},f.run)).code,"browser_replay_blocked");
  assert.deepEqual(f.calls,["download"]);assert.match(browserReceiptText("download",r,true),/перенос.*не подтверждён/);
});
for (const mode of ["wrong-action","malformed-download"]) test(mode+" worker response is not proof of file delivery",async t=>{
  const f=sandbox(t,mode);assert.equal((await call(turn(),{action:"download"},f.run)).code,"browser_effect_unconfirmed");
});
test("ordinary pre-dispatch failures do not lock, and permission/manual/expiry remain distinct",async()=>{
  for(const code of ["browser_no_session","browser_auth_required","browser_manual_control","browser_unavailable","invalid_browser_arguments"]){
    const signal=turn(),args={action:"click",element_index:1};
    assert.equal((await call(signal,args,async()=>fail(code))).code,code);
    assert.equal((await call(signal,args,async()=>ok("click"))).ok,true);
  }
  assert.match(browserReceiptText("click",fail("browser_manual_control"),false),/have control/);
  assert.match(browserReceiptText("click",fail("browser_auth_required"),false),/Sign in/);
  assert.match(browserReceiptText("click",fail("browser_no_session"),false),/expired/);
});
test("throw after dispatch holds only matching turn + scope and leaks no error details",async()=>{
  const s=turn(),args={action:"click",element_index:1};
  const r=await call(s,args,async()=>{throw Error("private-page-value");});
  assert.equal(r.code,"browser_effect_unconfirmed");assert.ok(!JSON.stringify(r).includes("private-page-value"));
  assert.equal((await call(s,args,async()=>ok("click"),{},other)).ok,true);
  assert.equal((await call(s,args,async()=>ok("click"))).code,"browser_replay_blocked");
});
test("concurrent write cannot slip through a pending write; successful next intentional click still runs",async()=>{
  const s=turn(),args={action:"click",element_index:1}; let finish; let n=0;
  const p=call(s,args,async()=>{n++;return await new Promise(resolve=>{finish=resolve;});});
  const mutate=async()=>{n++;return ok("click");};assert.equal((await call(s,args,mutate)).code,"browser_busy");
  finish(ok("click"));assert.equal((await p).ok,true);assert.equal((await call(s,args,mutate)).ok,true);assert.equal(n,2);
});
test("side effect confirmation survives failed UI preview delivery; receipt gets no image pixels",async()=>{
  const r=await call(turn(),{action:"click",element_index:1},async()=>({...ok("click"),mimeType:"image/jpeg",imageBase64:"/9j/AAAA"}),
    {onPreview(){throw Error("disconnected");}});
  assert.equal(r.ok,true);assert.equal(r.previewShown,false);assert.equal(r.imageBase64,undefined);
});
test("known failure of a read must not taint a later successful mutation",async()=>{
  const signal=turn(); assert.equal((await call(signal,{action:"extract"},async()=>{throw Error();})).ok,false);
  const one={action:"click",result:await call(signal,{action:"click",element_index:2},async()=>ok("click"))};
  assert.equal(one.result.ok,true);assert.equal(representativeBrowserReceipt([{action:"extract",result:fail("browser_action_failed")},one]),one);
});
test("production browser reply selects the deterministic mixed receipt; no new model call in browser modules",async()=>{
  const chat=await readFile(new URL("../src/routes/api/chat.ts",import.meta.url),"utf8");
  assert.match(chat,/const lastReceipt=representativeBrowserReceipt\(browserReceipts\)/);
  assert.match(chat,/if\(lastReceipt\?\.result\.ok===false\) finalAssistantText=browserReceiptText/);
  for(const mod of ["browser-effect-receipts","assistant-browser-tool","browser-intent","vercel-sandbox-browser"])
    assert.doesNotMatch(await readFile(new URL("../src/lib/"+mod+".ts",import.meta.url),"utf8"),/chat\.completions|generateText\(|streamText\(/);
});

test("verified three-byte delivery is readable; a conflicting destination gets a fresh verified path and preserves the original",async t=>{
  const workspaceDir=await mkdtemp(join(tmpdir(),"igseek-receipts-test-")), downloadsDir=join(workspaceDir,"downloads");
  await mkdir(downloadsDir);t.after(()=>rm(workspaceDir,{recursive:true,force:true}));
  const f=sandbox(t,"real-copy",async()=>({workspaceDir,downloadsDir})),args={action:"download",filename:"test.txt"};
  assert.equal((await call(turn(),args,f.run)).savedPath,"/workspace/downloads/test.txt");
  assert.equal(await readFile(join(downloadsDir,"test.txt"),"utf8"),"abc");
  await writeFile(join(downloadsDir,"test.txt"),"older content");
  const second=await call(turn(),args,f.run);
  assert.equal(second.ok,true);
  assert.equal(second.savedPath,"/workspace/downloads/test-1.txt");
  assert.equal(await readFile(join(downloadsDir,"test-1.txt"),"utf8"),"abc");
  assert.equal(await readFile(join(downloadsDir,"test.txt"),"utf8"),"older content");
});
