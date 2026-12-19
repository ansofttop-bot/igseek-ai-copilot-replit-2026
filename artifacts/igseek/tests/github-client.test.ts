import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import vm from "node:vm";
import { githubAction, githubSession } from "../src/lib/github-actions";

const repo="org/demo";
function fixture(accepted = true) {
  const ui:string[]=[];
  let connected=true;
  const session=githubSession({token:"test-token",signal:new AbortController().signal,ru:false,
    engineFiles:{"src/main.ts":"hello\n","README.md":"line 1\nline 2"},
    isCurrent:()=>connected, approve:async (target,preview)=>{ui.push(target+" "+preview);return accepted;}});
  return {...session,ui,disconnect(){connected=false;}};
}
test("GitHub rejects unsafe routes, aborts declined actions and checks account identity", async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>Response.json({}));
  for(const path of ["../readme","/readme","a/../b","./foo","folder\\file"]) {
    assert.equal(githubAction.safeParse({action:"contents",repo,path}).success,false);
  }
  assert.equal(githubAction.safeParse({action:"contents",repo:"a/../../user"}).success,false);
  assert.equal(githubAction.safeParse({action:"create_branch",repo,branch:"../main"}).success,false);
  assert.equal(githubAction.safeParse({action:"http",url:"https://example.invalid"}).success,false);
  const session=fixture(false);
  await assert.rejects(session.execute({action:"create_issue",repo,title:"Bug"}),/cancelled/);
  assert.match(session.ui[0],/org\/demo.*create_issue/);
  await assert.rejects(session.execute({action:"comment",repo,number:2,body:"test-token"}),/Secret/);
  session.disconnect();
  await assert.rejects(session.execute({action:"issues",repo}),/disconnected/);
  assert.equal(fetch.mock.callCount(),0);
});
test("GitHub writes use matching file revisions, UTF-8 bytes and reviewed PR head", async t=>{
  const session=fixture();
  const calls:any[]=[];
  t.mock.method(globalThis,"fetch",async (url:string, init:RequestInit)=>{
    assert.equal(new URL(url).origin,"https://api.github.com");
    assert.equal(new Headers(init.headers).get("authorization"),"Bearer test-token");
    assert.equal(init.redirect,"error");
    calls.push([url,init.method,init.body && JSON.parse(String(init.body))]);
    if(url.endsWith("/pulls/7"))return Response.json({head:{sha:"pr-head",label:"fix"},base:{label:"main"}});
    if(url.endsWith("/merge"))return Response.json({merged:true});
    if(init.method==="GET")return Response.json({type:"file",size:3,sha:"before",encoding:"base64",content:btoa("old")});
    return Response.json({commit:{sha:"after"}});
  });
  const file={repo,branch:"feature/ru",path:"a b.ts"};
  await session.execute({action:"contents",...file});
  const update={action:"put_file" as const,...file,content:"Привет",message:"Update"};
  await session.execute(update);
  await assert.rejects(session.execute(update),/Duplicate/);
  assert.ok(calls[0][0].endsWith("contents/a%20b.ts?ref=feature%2Fru"));
  assert.equal(calls[1][2].sha,"before");
  assert.equal(Buffer.from(calls[1][2].content,"base64").toString(),"Привет");
  await session.execute({action:"merge_pull",repo,number:7,method:"squash"});
  assert.deepEqual(calls[3][2],{sha:"pr-head",merge_method:"squash"});
  assert.equal(session.ui.length,2);
  assert.equal(session.receipts.length,2);
});
test("Engine publishes a single non-forced commit and preserves unrelated files",async t=>{
  const session=fixture();
  const calls:any[]=[];
  t.mock.method(globalThis,"fetch",async (url:string,init:RequestInit)=>{
    calls.push([url,init.method,init.body && JSON.parse(String(init.body))]);
    return Response.json([{sha:"head",commit:{tree:{sha:"base"}}},{sha:"new-tree"},{sha:"commit"},{}][calls.length-1]);
  });
  await session.execute({action:"publish_engine",repo,branch:"main",message:"Publish"});
  assert.equal(calls[1][2].tree.length,2);
  assert.equal(calls[1][2].base_tree,"base");
  assert.deepEqual(calls[2][2].parents,["head"]);
  assert.deepEqual(calls[3][2],{sha:"commit",force:false});
  assert.match(session.receipts[0],/commit\/commit/);
});
test("Shared plugin connects once, supplies real observations to all surfaces, excludes PAT from model and logout",async()=>{
  const { build }=createRequire(new URL("../../api-server/package.json",import.meta.url))("esbuild");
  const source=new URL("../src/lib/",import.meta.url).pathname;
  const bundle=await build({stdin:{contents:'export * from "./plugins-store";export * from "./github-agent"',resolveDir:source},
    bundle:true,write:false,format:"iife",globalName:"client",plugins:[{name:"fixture",setup(b:any){
      b.onResolve({filter:/^\.\/(firebase|google-workspace-auth|subscription-client)$/},({path}:any)=>({path,namespace:"test"}));
      b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:"module.exports = globalThis.mocks"}));
    }}]});
  const storage=new Map<string,string>();
  const user={uid:"alice",getIdToken:async()=>"firebase-id"};
  let listener:any;
  const auth={currentUser:user,onAuthStateChanged(fn:any){listener=fn;fn(user);}};
  const localStorage={getItem:(k:string)=>storage.get(k),setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)};
  const seen:string[]=[];
  const context:any={Response,URL,AbortSignal,AbortController,TextEncoder,TextDecoder,CustomEvent,console,localStorage,
    sessionStorage:{...localStorage,setItem(){}},mocks:{auth,getStoredSubscriptionProof:()=>null},dispatchEvent(){},
    fetch:async(url:string,init:RequestInit)=>{
      const bearer=new Headers(init.headers).get("authorization");
      if(url.startsWith("https://api.github.com/")){
        assert.equal(bearer,"Bearer fake-personal-token");
        return Response.json(url.endsWith("/user")?{login:"dev"}:[{number:8,title:"Test issue"}]);
      }
      assert.equal(url,"/api/flow");
      assert.equal(bearer,"Bearer firebase-id");
      assert.equal(String(init.body).includes("fake-personal-token"),false);
      const data=JSON.parse(String(init.body));
      if(!data.observations.length)return Response.json({action:"issues",repo});
      assert.match(data.observations[0],/Test issue/);
      seen.push(data.workspace);
      return Response.json({action:"answer",text:"Issue 8"});
    }};
  context.window=context;
  vm.runInNewContext(bundle.outputFiles[0].text,context);
  const client=context.client;
  await client.connectGitHubByToken("fake-personal-token");
  client.setPluginInstalled("google_tasks",true);
  assert.ok(!JSON.stringify([...storage]).includes("fake-personal-token"));
  const goal="Проверь GitHub org/demo issues";
  for(const workspace of ["chat","assistant","engine","wave"]) {
    const response=await client.chatWithGitHub({body:JSON.stringify({messages:[{role:"user",content:goal}]})},{workspace});
    assert.match(await response.text(),/Issue 8[\s\S]*event: done/);
  }
  assert.equal(await client.runGitHub({workspace:"flow",signal:new AbortController().signal,goal}),"Issue 8");
  assert.deepEqual(seen,["chat","assistant","engine","wave","flow"]);
  listener(null);
  assert.equal(client.getGitHubConnection(),null);
});
