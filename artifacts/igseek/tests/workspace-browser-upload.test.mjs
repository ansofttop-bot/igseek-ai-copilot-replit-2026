import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {parseBrowserControl,handleAssistantBrowserControl} from "../src/lib/assistant-browser-control.ts";
import {verifiedBrowserScope,executeAssistantBrowser,DEBIAN_BROWSER_TOOL} from "../src/lib/assistant-browser-tool.ts";
import {runDebianFileManager,debianWorkspacePaths} from "../src/lib/debian-agent-runtime.ts";
import {readUpload,uploadSource,secureOrigin,attachUpload,MAX_BROWSER_UPLOAD_BYTES} from "../src/lib/workspace-browser-upload.ts";
const origin="https://documents.example", controlId=randomUUID(), frameId=randomUUID(), owner=randomUUID(), threadId="assistant_"+owner;
const args={threadId,controlId,frameId,path:"/workspace/downloads/report.csv",destinationOrigin:origin,action:"review_workspace_upload"};
const req=(body,token="test")=>new Request("https://igseek.test/api/browser-control",{method:"POST",headers:{authorization:"Bearer "+token},body:JSON.stringify(body)});
const verify=async token=>token==="test"?{id:owner,isJwt:true}:null;
const scope=verifiedBrowserScope(owner,threadId), file=debianWorkspacePaths(scope);
const pageFor=(site,simulate={})=>({url:()=>site,locator:()=>({elementHandles:async()=>Array.from({length:simulate.count??1},()=>({evaluate:async()=>simulate.allowed!==false,dispose:async()=>{},setInputFiles:async payload=>simulate.receive?.(payload)}))})});
test("only explicit human approval, exact HTTPS origin and supported virtual paths are accepted",async()=>{
  for(const name of ["../report.csv","downloads/../report.csv","/etc/password.txt",".env.txt","a/secret.txt","folder\\x.csv","/workspace/downloads/notes.js","/workspace/.hidden/report.pdf","/workspace/downloads/report.csv\n"]){assert.equal(uploadSource(name),undefined,name);}
  for(const site of [origin+"/file","http://documents.example","https://u@documents.example","about:blank"]){assert.equal(secureOrigin(site),undefined);}
  for(const overrides of [{confirmShare:false},{digest:"x"},{frameId:""},{destinationOrigin:origin+"/"}])assert.equal(parseBrowserControl({...args,action:"manual_upload",confirmShare:true,digest:"a".repeat(64),...overrides}),undefined);
  assert(!DEBIAN_BROWSER_TOOL.function.parameters.properties.action.enum.includes("manual_upload"));
  let calls=0;
  assert.equal((await executeAssistantBrowser(scope,{action:"manual_upload",controlId,frameId,value:"data"},{},async()=>{calls++;})).ok,false);
  assert.equal(calls,0);
});
test("file-manager → authenticated review → consent → existing browser control; no bytes in client receipts",async t=>{
  const sample="town,total\nКазань,2\n";
  assert.equal((await runDebianFileManager({scope,action:"write",path:args.path,content:sample})).ok,true);
  t.after(()=>fs.rm(file.homeDir,{recursive:true,force:true}));
  let calls=0,uploaded=0,last;
  const deps={authorize:async()=>({denied:null,plan:"pro"}),verify,run:async p=>{
    calls++;assert.equal(p.scope,scope);
    if(p.action==="manual_refresh")assert.equal(p.upload,undefined);
    else {assert.equal(p.action,"manual_upload");assert(await attachUpload(pageFor(origin+"/upload",{receive:f=>{last=f;uploaded++;}}),p.upload,()=>{}));}
    return {ok:true,engine:"chromium",url:origin+"/upload",controlId,frameId};
  }};
  const review=await (await handleAssistantBrowserControl(req(args),deps)).json();
  assert.equal(review.reviewed.size,Buffer.byteLength(sample));assert.match(review.reviewed.digest,/^[0-9a-f]{64}$/);assert.equal(uploaded,0);
  const approved={...args,action:"manual_upload",confirmShare:true,digest:review.reviewed.digest};
  const r=await (await handleAssistantBrowserControl(req(approved),deps)).json();
  assert.equal(r.ok,true);assert.equal(uploaded,1);assert.equal(last.name,"report.csv");assert.equal(last.buffer.toString(),sample);
  for(const receipt of [r,review])assert(!JSON.stringify(receipt).includes(Buffer.from(sample).toString("base64")));
  await runDebianFileManager({scope,action:"write",path:args.path,content:"changed"});
  assert.equal((await (await handleAssistantBrowserControl(req(approved),deps)).json()).code,"browser_upload_source_changed");
  for(const input of [{threadId:"assistant_"+randomUUID()},{threadId:randomUUID()}])assert.equal((await handleAssistantBrowserControl(req({...approved,...input}),deps)).status,403);
  const otherThread="assistant-"+owner+"-"+randomUUID();
  assert.equal((await (await handleAssistantBrowserControl(req({...approved,threadId:otherThread}),deps)).json()).code,"browser_upload_source_unavailable");
  assert.equal((await handleAssistantBrowserControl(req(approved,"other"),deps)).status,401);
  assert.equal(calls,2);assert.equal(uploaded,1);
});
test("symlinks, hardlinks, oversized, empty and redirected/ambiguous targets fail closed",async t=>{
  const dir=await fs.mkdtemp("/tmp/igseek-upload-unit-"), signal=new AbortController().signal;
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  await fs.writeFile(path.join(dir,"real.csv"),"data");await fs.symlink("real.csv",path.join(dir,"alias.csv"));
  await assert.rejects(readUpload(dir,"alias.csv",origin,signal));
  const f=await readUpload(dir,"real.csv",origin,signal);let dispatches=0;
  for(const page of [pageFor("https://other.example"),pageFor(origin,{allowed:false}),pageFor(origin,{count:2})])assert.equal(await attachUpload(page,f,()=>dispatches++),false);
  assert.equal(dispatches,0);
  await fs.link(path.join(dir,"real.csv"),path.join(dir,"hard.csv"));await assert.rejects(readUpload(dir,"hard.csv",origin,signal));
  await fs.writeFile(path.join(dir,"big.csv"),"x");await fs.truncate(path.join(dir,"big.csv"),MAX_BROWSER_UPLOAD_BYTES+1);
  await fs.writeFile(path.join(dir,"empty.csv"),"");
  for(const name of ["empty.csv","big.csv"])await assert.rejects(readUpload(dir,name,origin,signal));
});
test("Chromium attaches actual bytes to same-origin form, never submits; cross-origin form is refused",{skip:process.env.IGSEEK_RUN_UPLOAD_CHROMIUM!=="1"},async t=>{
  const {chromium}=await import("playwright-core");
  const browser=await chromium.launch({executablePath:process.env.IGSEEK_CHROMIUM_PATH||"/usr/bin/chromium",headless:true});t.after(()=>browser.close());
  const page=await browser.newPage();await page.route("**/*",route=>route.fulfill({contentType:"text/html",body:'<form><input type="file"></form>'}));
  await page.goto(origin+"/upload");const upload={name:"sample.csv",mime:"text/csv",origin,base64:Buffer.from("one,two").toString("base64")};
  let sent=0;assert(await attachUpload(page,upload,()=>sent++));assert.equal(sent,1);
  assert.deepEqual(await page.locator("input").evaluate(async el=>[el.files[0].name,await el.files[0].text()]),["sample.csv","one,two"]);
  assert.equal(page.url(),origin+"/upload");await page.locator("form").evaluate(el=>el.action="https://other.example/");
  assert.equal(await attachUpload(page,upload,()=>sent++),false);assert.equal(sent,1);
});
test("model may propose an attachment; no attachment, file bytes or upload call precedes the user's decision",async()=>{
  let operations=[],frames=[];
  const run=async p=>{operations.push(p);return {ok:true,engine:"chromium",action:"screenshot",url:origin+"/form",title:"Form"};};
  const r=await executeAssistantBrowser(scope,{action:"request_upload",path:args.path,scope:"forged",confirmShare:true,upload:{base64:"fake"}},{workspaceScope:scope,onPreview:f=>frames.push(f)},run);
  assert.equal(r.attached,false);assert.equal(r.status,"awaiting_user");assert.equal(frames[0].suggestedUpload,args.path);assert.equal(frames[0].url,origin);
  assert.deepEqual(operations.map(({action,upload,path})=>({action,upload,path})),[{action:"screenshot",upload:undefined,path:undefined}]);
  for(const [path,opts] of [[args.path,{workspaceScope:"wrong",onPreview:()=>{}}],["/etc/example.csv",{workspaceScope:scope,onPreview:()=>{}}],[args.path,{workspaceScope:scope}]])assert.equal((await executeAssistantBrowser(scope,{action:"request_upload",path},opts,run)).ok,false);
  assert.equal(operations.length,1);
});
