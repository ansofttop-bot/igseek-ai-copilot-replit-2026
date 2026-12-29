// Compiled handler, real filesystem, HTTP download logic and harmless test-mode
// shell commands. Network responses, authority and model are strictly local.
import assert from "node:assert/strict";
import test, {after} from "node:test";
import {randomUUID,createHash} from "node:crypto";
import {Readable} from "node:stream";
import {EventEmitter} from "node:events";
import http from "node:http";
import fs from "node:fs/promises";
import {accountHeaders,localAuthority,owner} from "./fixtures/tool-account.mjs";
const host="http://127.0.0.1:1/tool-chain";
const nativeBrowser = process.env.IGSEEK_CHROMIUM_PATH || "/usr/bin/chromium";
Object.assign(process.env,{AIKEYS_API_KEY:"fixture",AIKEYS_BASE_URL:host,NODE_ENV:"test",
  IGSEEK_LOCAL_TERMINAL:"1",IGSEEK_BROWSER_ENABLED:"1",IGSEEK_CHROMIUM_PATH:process.execPath});
const {handleChatPost}=await import("../server/_handlers.mjs");
const home="/tmp/igseek_debian/home/"+createHash("sha256").update(JSON.stringify(["browser:v1",owner,"assistant_"+owner])).digest("hex");
after(()=>fs.rm(home,{recursive:true,force:true}));
const address="http://93.184.216.34/data.csv";
const call=(id,name,args)=>({id,type:"function",function:{name,arguments:typeof args==="string"?args:JSON.stringify(args)}});
const respond=(content,tool_calls)=>Response.json({choices:[{message:{content,tool_calls},finish_reason:tool_calls?"tool_calls":"stop"}]});
const browser=call("download","debian_browser",{action:"download",url:address});
const terminal=call("count","debian_terminal",{input_path:"{{result:debian_browser.savedPath}}",command:'wc -l < "$IGSEEK_INPUT"'});
function mockDownload(t, status=200) {
  return t.mock.method(http,"get",(options,callback)=>{
    assert.equal(options.hostname,"93.184.216.34");
    assert.equal(options.path,"/data.csv");
    const response=Readable.from([Buffer.from("name,n\nfoo,1\nbar,2\n")]);
    Object.assign(response,{statusCode:status,headers:{"content-type":"text/csv"},complete:true});
    callback(response);
    return new EventEmitter();
  });
}
async function run(t,prompt,provider,{workspace="assistant",guest=false}={}) {
  const bodies=[];
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    const auth=localAuthority(url);if(auth)return auth;
    assert.equal(String(url),host+"/chat/completions");
    const body=JSON.parse(options.body);
    bodies.push(body);
    return provider(body,bodies.length);
  });
  const result=await handleChatPost(new Request("https://fixture.invalid/api/chat",{method:"POST",
    headers:{"content-type":"application/json",...(!guest && accountHeaders())},
    body:JSON.stringify({workspace,...(workspace==="chat"?{browserChatId:randomUUID()}:{browserThreadId:"assistant_"+owner}),
      model:"instinct",messages:[{role:"user",content:prompt}]})}));
  const raw=await result.text();
  assert.equal(result.status,200,raw);
  const events=[...raw.matchAll(/^event: (\w+)\ndata: (.+)$/gm)].map(([,event,data])=>({event,data:JSON.parse(data)}));
  assert.equal(events.at(-1)?.event,"done",raw.slice(-500));
  return {events,bodies,answer:events.filter(e=>e.event==="delta").map(e=>e.data).join("")};
}
const receipts=body=>Object.fromEntries(body.messages.filter(m=>m.role==="tool").map(m=>[m.tool_call_id,JSON.parse(m.content)]));
const names=body=>body.tools.map(t=>t.function.name);

test("Assistant: cold download → terminal → file → attachment, including HTTP 422 compatibility retry",async t=>{
  const download=mockDownload(t);
  const prompt="Скачай "+address+", выполни команду wc -l в терминале и прикрепи итоговый файл count.txt";
  const {events,bodies,answer}=await run(t,prompt,(_,n)=>{
    if(n===1)return new Response("unsupported reasoning_effort",{status:422});
    if(n===2)return respond("Premature success",[browser,terminal,
      call("write","debian_files",{action:"write",path:"count.txt",content:"{{result:debian_terminal.stdout}}"}),
      call("export","share_workspace_file",{path:"{{result:debian_files.path}}"})]);
    return respond("В файле три строки.");
  });
  assert.equal(bodies.length,3);
  assert.deepEqual(names(bodies[1]),names(bodies[0]));
  assert.equal(bodies[1].reasoning_effort,undefined);
  assert.deepEqual(names(bodies[1]).sort(),["debian_browser","debian_files","debian_terminal","share_workspace_file"]);
  assert.equal(download.mock.callCount(),1);
  const r=receipts(bodies[2]);
  assert.equal(r.download.savedPath,"/workspace/downloads/data.csv");
  assert.equal(r.count.stdout.trim(),"3");
  assert.equal(r.export.ok,true);
  assert.deepEqual(Object.keys(r),["download","count","write","export"]);
  const chunks=events.filter(e=>e.event==="workspace_file" && e.data.op==="chunk");
  assert.equal(Buffer.from(chunks[0].data.data,"base64").toString().trim(),"3");
  assert.equal(answer,"В файле три строки.");
  assert.equal(events.filter(e=>e.event==="tool_activity" && e.data.state==="complete").length,4);
});

test("failed download blocks dependent commands even if the model guesses a path",async t=>{
  mockDownload(t,404);
  const {bodies,answer}=await run(t,"Скачай "+address+" и выполни команду wc -l",(_,n)=>n===1
    ?respond("",[browser,call("run","debian_terminal",{command:"printf stale"})])
    :respond("False success"));
  const r=receipts(bodies[1]);
  assert.equal(r.download.code,"browser_download_http");
  assert.equal(r.run.code,"tool_dependency_failed");
  assert.doesNotMatch(answer,/False success|stale/);
  assert.match(answer,/Сайт не отдал файл/);
});

test("early stop after a successful download triggers one continuation, no duplicate file or action",async t=>{
  const download=mockDownload(t);
  const {bodies,answer}=await run(t,"Скачай "+address+" и посчитай строки",(_,n)=>{
    if(n===1)return respond("",[browser]);
    if(n===2)return respond("All done");
    if(n===3)return respond("",[terminal]);
    return respond("Три строки.");
  });
  assert.equal(download.mock.callCount(),1);
  assert.equal(receipts(bodies[3]).count.stdout.trim(),"3");
  assert.equal(answer,"Три строки.");
});

test("opening a page alone does not satisfy a download: use its observed link and run a command",{
  skip:process.env.IGSEEK_BROWSER_TEST_NATIVE !== "1",timeout:60_000
},async t=>{
  const {chromium}=await import("playwright-core");
  const launch=chromium.launch.bind(chromium);
  process.env.IGSEEK_CHROMIUM_PATH=nativeBrowser;
  t.after(()=>{process.env.IGSEEK_CHROMIUM_PATH=process.execPath;});
  const url="https://fixture.example.com/table";
  t.mock.method(chromium,"launch",async opts=>{
    const chromiumBrowser=await launch(opts);
    t.after(()=>chromiumBrowser.close().catch(()=>{}));
    const newContext=chromiumBrowser.newContext.bind(chromiumBrowser);
    t.mock.method(chromiumBrowser,"newContext",async options=>{
      const context=await newContext(options),page=context.newPage.bind(context);
      t.mock.method(context,"newPage",async()=>{
        const p=await page();
        await p.route(url,route=>route.fulfill({contentType:"text/html",body:'<a href="'+address+'">Get CSV</a>'}));
        return p;
      });
      return context;
    });
    return chromiumBrowser;
  });
  const download=mockDownload(t);
  try {
    const {bodies,answer}=await run(t,"Скачай CSV с сайта "+url+" и посчитай строки",(_,n)=>{
      if(n===1)return respond("",[call("inspect","debian_browser",{action:"open",url})]);
      if(n===2)return respond("Opened.");
      if(n===3)return respond("",[call("save","debian_browser",{action:"download",link_index:1}),terminal]);
      return respond("Три строки.");
    },{workspace:"assistant"});
    assert.equal(receipts(bodies[1]).inspect.ok,true);
    assert.ok(bodies[2].messages.some(x=>x.content?.includes("debian_browser (action=download)")));
    assert.equal(download.mock.callCount(),1);
    assert.equal(receipts(bodies[3]).count.stdout.trim(),"3");
    assert.equal(answer,"Три строки.");
  } finally {
    await run(t,"Закрой браузер",()=>respond(""),{workspace:"assistant"});
  }
});

test("replayed call IDs do not append twice even across provider rounds",async t=>{
  const append=call("once","debian_files",{action:"append",path:"once.txt",content:"one"});
  const {events,bodies}=await run(t,"Добавь слово one в рабочий файл once.txt",()=>respond("",[append]),{workspace:"assistant"});
  assert.equal(bodies.length,2);
  assert.equal(receipts(bodies[1]).once.ok,true);
  assert.equal(await fs.readFile(home+"/workspace/once.txt","utf8"),"one");
  assert.ok(events.some(e=>e.event==="stream_warning"));
});

test("non-file output can be supplied as terminal data without rewriting the program",async t=>{
  const command='cat "$IGSEEK_INPUT"';
  const {bodies,answer}=await run(t,"Переведи 36 км/ч в м/с и выполни команду в терминале",(_,n)=>n===1
    ?respond("",[call("input","convert_units",{from:"km/h",to:"m/s",value:36}),
      call("copy","debian_terminal",{command,input_text:"{{result:@input.value}}"})])
    :respond("Получилось 10."));
  assert.equal(receipts(bodies[1]).copy.stdout,"10");
  assert.equal(receipts(bodies[1]).copy.command,command);
  assert.match(bodies[1].messages.find(m=>m.tool_calls).tool_calls[1].function.arguments,/\{\{result:@input.value\}\}/);
  assert.equal(answer,"Получилось 10.");
});

test("guest cannot acquire a browser, file or terminal through chaining",async t=>{
  const download=mockDownload(t);
  const {bodies,answer}=await run(t,"Скачай "+address+" и выполни команду wc -l",(_,n)=>
    n===1?respond("",[browser,terminal]):respond("False success"),{guest:true});
  assert.equal(download.mock.callCount(),0);
  assert.ok(bodies.every(b=>!b.tools?.some(t=>t.function.name.startsWith("debian_"))));
  assert.match(answer,/войти/);
  assert.doesNotMatch(answer,/False success/);
});

test("cumulative SSE arguments, numeric conversion and safe recovery from a missing argument",async t=>{
  const {bodies,answer}=await run(t,"Переведи 36 км/ч в м/с и сохрани в result.txt",(_,n)=>{
    if(n===1){
      const convert=call("convert","convert_units",{from:"km/h",to:"m/s",value:36});
      const parts=[{...convert,function:{name:"convert_",arguments:'{"from":"km/h"'}},convert];
      return new Response(parts.map((c,i)=>"data: "+JSON.stringify({choices:[{delta:{tool_calls:[{index:0,...c}]},finish_reason:i?"tool_calls":null}]})+"\n\n").join("")+"data: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
    }
    if(n===2)return respond("",[call("broken","debian_files",{action:"write",path:"result.txt"})]);
    if(n===3)return respond("",[call("fixed","debian_files",{action:"write",path:"result.txt",content:"{{result:convert_units.value}}"}),
      call("export","share_workspace_file",{path:"{{result:debian_files.path}}"})]);
    return respond("10 м/с.");
  });
  assert.equal(receipts(bodies[1]).convert.value,"10");
  assert.equal(receipts(bodies[2]).broken.code,"invalid_tool_arguments");
  assert.equal(receipts(bodies[3]).fixed.size,2);
  assert.equal(receipts(bodies[3]).export.ok,true);
  assert.equal(answer,"10 м/с.");
});


test("ordinary authenticated Chat: agent-only actions never run; file creation remains available",async t=>{
  const blocked=["debian_browser","debian_terminal","debian_files","share_workspace_file","share_workspace_zip","spawn_subagent"];
  const {events,bodies}=await run(t,"Создай файл notes.txt с текстом hello",(_,n)=>n===1
    ?respond("",[...blocked.map((name,i)=>call("unoffered"+i,name,{})),call("artifact","create_artifact",{title:"notes.txt",language:"text",content:"hello"})])
    :respond("Готово."),{workspace:"chat"});
  assert.ok(bodies[0].tools.some(t=>t.function.name==="create_artifact"));
  assert.ok(bodies.every(b=>!b.tools?.some(t=>blocked.includes(t.function.name))));
  const toolResults=receipts(bodies.at(-1));assert.ok(blocked.every((_,i)=>toolResults["unoffered"+i]?.error==="tool_unavailable_for_this_turn"));
  assert.ok(events.some(e=>e.event==="artifact"&&e.data.content==="hello"));
  assert.ok(!events.some(e=>e.event==="tool_activity"&&blocked.includes(e.data.tool)));
});

test("mixed Chat requests finish allowed calculations, explicitly leaving terminal work undone",async t=>{
  const {events,answer,bodies}=await run(t,"Переведи 36 км/ч в м/с и выполни команду в терминале",(_,n)=>n===1
    ?respond("",[call("input","convert_units",{from:"km/h",to:"m/s",value:36})])
    :respond("Получилось 10 м/с."),{workspace:"chat"});
  assert.deepEqual(names(bodies[0]),["convert_units"]);
  assert.ok(events.some(e=>e.event==="tool_activity"&&e.data.tool==="convert_units"&&e.data.state==="complete"));
  assert.match(answer,/10 м\/с/);assert.match(answer,/не выполнялись.*Kitsun/);
});
