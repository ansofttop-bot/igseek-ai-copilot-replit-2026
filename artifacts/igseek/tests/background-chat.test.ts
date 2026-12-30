import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { handleBackgroundChat } from "../src/lib/background-chat-server";

const id="8d079f8f-e69e-4abe-8fb4-870e4bfb9fe1";
const chatId="18ee8255-dcc4-4454-b346-13d155015292";
function harness(limitMs=3000,pollMs=20,privateStorage=false) {
  const rows=new Map<string,{row:Record<string,unknown>;version:string}>();
  let version=0;
  let queued:Promise<void>|undefined;
  const store={
    async create(id:string,row:Record<string,unknown>){if(rows.has(id))return false;const v=(privateStorage?"pg:":"")+String(++version);rows.set(id,{row,version:v});return privateStorage?{version:v}:true as const;},
    async read(id:string){return rows.get(id)||null;},
    async patch(id:string,patch:Record<string,unknown>,v:string){const before=rows.get(id);if(!before||before.version!==v)return false;rows.set(id,{row:{...before.row,...patch},version:(privateStorage?"pg:":"")+String(++version)});return true;},
  };
  const handler=(request:Request,chat:(req:Request)=>Promise<Response>)=>handleBackgroundChat(request,chat,p=>{queued=p},{auth:async(token)=>token?{id:token,isJwt:true}:null,store:()=>store,limitMs,pollMs});
  function post(owner="alice",signal?:AbortSignal,other:Record<string,unknown>={}){
    return new Request("https://igseek.test/api/background-chat",{method:"POST",headers:{authorization:"Bearer "+owner,"content-type":"application/json"},signal,
      body:JSON.stringify({job:{id,chatId,position:1,createdAt:new Date().toISOString()},payload:{browserChatId:chatId,messages:[{role:"user",content:"Открой сайт"}],...other}})});
  }
  function status(owner="alice",method="GET") {return new Request("https://igseek.test/api/background-chat?id="+id,{method,headers:{authorization:"Bearer "+owner}});}
  return {rows,handler,post,status,wait:()=>queued};
}
const pause=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const enc=new TextEncoder();
const fake=(frames:string[],delay=5)=>async(request:Request)=>{
  let cancelled=false;
  return new Response(new ReadableStream<Uint8Array>({
    async start(c){for(const frame of frames){await pause(delay);if(cancelled||request.signal.aborted)return;c.enqueue(enc.encode(frame));}if(!cancelled)c.close();},
    cancel(){cancelled=true;},
  }),{headers:{"content-type":"text/event-stream"}});
};
const answer=[
  'event: delta\ndata: "Готово."\n\n',
  'event: browser_preview\ndata: {"status":"ready","url":"https://example.com/a","title":"Example","action":"open","screenshot":"data:image/jpeg;base64,/9j/AAAA"}\n\n',
  'event: done\ndata: 1\n\n',
];
test("closing the client stream does not interrupt the detached job; reply and sanitized preview are durable",async()=>{
  const h=harness(),client=new AbortController();
  const response=await h.handler(h.post("alice",client.signal),fake(answer,25));
  assert.equal(response.headers.get("x-igseek-background"),"1");
  assert.equal(h.rows.get(id)?.row.background_status,"running");
  client.abort();
  await response.body?.cancel();
  await h.wait();
  const result=h.rows.get(id)?.row;
  assert.equal(result?.background_status,"complete");
  assert.equal(result?.content,"Готово.");
  assert.equal((result?.background_preview as Record<string,unknown>)?.url,"https://example.com");
  assert.equal((result?.background_preview as Record<string,unknown>)?.screenshot,"data:image/jpeg;base64,/9j/AAAA");
});
test("visible client receives done only after the durable result is saved",async()=>{
  const h=harness(),response=await h.handler(h.post(),fake(answer));
  assert.match(await response.text(),/event: browser_preview/);
  assert.equal(h.rows.get(id)?.row.background_status,"complete");
  assert.equal((await h.handler(h.status(),fake([]))).status,200);
});
test("foreign owner cannot read or cancel; explicit owner cancellation stops provider",async()=>{
  const h=harness(),response=await h.handler(h.post(),fake(answer,80));
  assert.equal((await h.handler(h.status("bob"),fake([]))).status,404);
  assert.equal((await h.handler(h.status("bob","DELETE"),fake([]))).status,404);
  assert.equal((await h.handler(h.status("alice","DELETE"),fake([]))).status,200);
  assert.match(await response.text(),/event: error/);
  await h.wait();
  assert.equal(h.rows.get(id)?.row.background_status,"cancelled");
});
test("duplicate request is rejected without doing inference a second time",async()=>{
  const h=harness();let starts=0;
  const provider=async(r:Request)=>{starts++;return fake(answer)(r);};
  const first=await h.handler(h.post(),provider);
  const duplicate=await h.handler(h.post(),provider);
  assert.equal(duplicate.status,409);
  await first.text();
  assert.equal(starts,1);
});
test("background deadline captures a truthful failure and never claims completion",async()=>{
  const h=harness(30,10),r=await h.handler(h.post(),fake(answer,200));
  assert.match(await r.text(),/event: error/);
  await h.wait();
  assert.equal(h.rows.get(id)?.row.background_status,"failed");
});
test("invalid workspace/thread pair rejected before inference",async()=>{
  const h=harness();
  const r=await h.handler(h.post("alice",undefined,{workspace:"assistant",browserThreadId:"assistant_bob"}),fake(answer));
  assert.equal(r.status,400);
  assert.equal(h.rows.size,0);
});
test("failed durable initialization is a clear pre-inference rejection",async()=>{
  let called=false;
  const h=harness();
  const response=await handleBackgroundChat(h.post(),async()=>{called=true;return new Response();},()=>{},
    {auth:async()=>({id:"alice",isJwt:true}),store:()=>({create:async()=>false,read:async()=>null,patch:async()=>false})});
  assert.equal(response.status,503);
  assert.equal((await response.json()).code,"background_unavailable");
  assert.equal(called,false);
});

test("owner can recover complete result directly by job ID without collection sync",async()=>{
  const h=harness(),client=new AbortController();
  const response=await h.handler(h.post("alice",client.signal),fake(answer,15));
  client.abort();await response.body?.cancel();await h.wait();
  const retrieved=await h.handler(h.status(),fake([]));
  const body=await retrieved.json();
  assert.equal(body.status,"complete");
  assert.equal(body.result.id,id);
  assert.equal(body.result.chatId,chatId);
  assert.equal(body.result.content,"Готово.");
  assert.equal(body.result.background_preview.url,"https://example.com");
  assert.equal(body.result.background_preview.screenshot,"data:image/jpeg;base64,/9j/AAAA");
  assert.equal(body.result.user_id,undefined);
  assert.equal((await h.handler(h.status("bob"),fake([]))).status,404);
});

test("conversation lookup returns only scoped metadata, including cross-device jobs",async()=>{
  const owner="alice",now=new Date().toISOString();
  const row={id,user_id:owner,chat_id:chatId,role:"assistant",position:1,created_at:now,background_status:"complete",content:"private"};
  const request=new Request("https://igseek.test/api/background-chat?chatId="+chatId,{headers:{authorization:"Bearer alice"}});
  const response=await handleBackgroundChat(request,async()=>new Response(),()=>{},
    {auth:async()=>({id:owner,isJwt:true}),store:()=>({
      create:async()=>false,read:async()=>null,patch:async()=>false,
      list:async()=>[row,{...row,user_id:"bob"},{...row,chat_id:"other"},{...row,background_status:undefined}],
    })});
  assert.equal(response.status,200);
  assert.deepEqual((await response.json()).jobs,[{id,chatId,position:1,createdAt:now}]);
});

test("Firestore atomic commit returns CAS version and batchGet reads exact document",async()=>{
  const {makeFirestoreBackgroundStore}=await import("../src/lib/background-chat-server");
  const calls:Array<{url:string;body:any}>=[];
  let name="";
  const mocked=async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=String(input),body=JSON.parse(String(init?.body));
    calls.push({url,body});
    if(url.endsWith(":commit")){
      name=body.writes[0].update.name;
      return Response.json({writeResults:[{updateTime:"2026-12-22T19:00:00.000000Z"}]});
    }
    return Response.json([{found:{name,updateTime:"2026-12-22T19:00:00.000000Z",fields:{user_id:{stringValue:"alice"}}}}]);
  };
  const store=makeFirestoreBackgroundStore("test-token",mocked as typeof fetch);
  assert.deepEqual(await store.create(id,{user_id:"alice"}),{version:"2026-12-22T19:00:00.000000Z"});
  assert.deepEqual(calls[0].body.writes[0].currentDocument,{exists:false});
  assert.equal(await store.patch(id,{content:"Done"},"2026-12-22T19:00:00.000000Z"),true);
  assert.deepEqual(calls[1].body.writes[0].currentDocument,{updateTime:"2026-12-22T19:00:00.000000Z"});
  assert.deepEqual(calls[1].body.writes[0].updateMask,{fieldPaths:["content"]});
  assert.equal(calls[1].body.writes[0].update.fields.content.stringValue,"Done");
  assert.deepEqual(await store.read(id),{row:{user_id:"alice"},version:"2026-12-22T19:00:00.000000Z"});
  assert.match(calls[2].url,/:batchGet$/);
  assert.deepEqual(calls[2].body.documents,[name]);
});

test("final CAS saves even when every advisory background read hits quota",async()=>{
  const h=harness();let patched=false;
  const response=await handleBackgroundChat(h.post(),fake(answer),()=>{},{
    auth:async()=>({id:"alice",isJwt:true}),store:()=>({
      create:async()=>({version:"initial"}),
      read:async()=>{throw Error("Read quota");},
      patch:async(_id,row,version)=>{assert.equal(version,"initial");assert.equal(row.content,"Готово.");patched=true;return true;},
    })});
  assert.match(await response.text(),/event: done/);
  assert.ok(patched);
});

test("failed durable commit preserves complete live result and labels cloud save failure",async()=>{
  const h=harness();
  const response=await handleBackgroundChat(h.post(),fake(answer),()=>{},{
    auth:async()=>({id:"alice",isJwt:true}),store:()=>({
      create:async()=>({version:"initial"}),
      read:async()=>{throw Error("Read quota");},
      patch:async()=>{throw Error("Write quota");},
    })});
  const result=await response.text();
  assert.match(result,/Готово\./);
  assert.match(result,/event: browser_preview/);
  assert.match(result,/event: background_save_failed/);
  assert.match(result,/event: done/);
  assert.doesNotMatch(result,/event: error/);
});

async function genuineLargeImage(width:number,height:number){
  // Deterministic high entropy creates a real PNG larger than the old 500KB
  // JSON cap. No external inference, personal content or paid provider.
  const rgb=Buffer.alloc(width*height*3);
  let seed=0x9e3779b9;
  for(let i=0;i<rgb.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;rgb[i]=seed&255;}
  const bytes=await sharp(rgb,{raw:{width,height,channels:3}}).png().toBuffer();
  return {id:"test-image",title:"Test image",prompt:"Synthetic fixture",description:"Generated",dataUrl:"data:image/png;base64,"+bytes.toString("base64")};
}
const imageFrame=(image:Record<string,unknown>)=>"event: image\ndata: "+JSON.stringify(image)+"\n\n";
const imageDone=['event: delta\ndata: "Изображение готово."\n\n','event: done\ndata: 1\n\n'];
test("private SQL background storage preserves an original image larger than the legacy 500KB cap after disconnect",async()=>{
  const image=await genuineLargeImage(512,512);
  assert.ok(image.dataUrl.length>500_000 && image.dataUrl.length<1_700_000);
  const h=harness(10000,20,true),client=new AbortController();
  const response=await h.handler(h.post("alice",client.signal),fake([imageFrame(image),...imageDone],25));
  client.abort();await response.body?.cancel();await h.wait();
  const recovered=await (await h.handler(h.status(),fake([]))).json();
  assert.equal(recovered.status,"complete");
  assert.deepEqual(recovered.result.images,[image]);
  assert.equal(recovered.result.content,"Изображение готово.");
  assert.equal((await h.handler(h.status("bob"),fake([]))).status,404);
});
test("legacy background storage compacts a large photo into the existing row without blank image or truncation warning",async()=>{
  const image=await genuineLargeImage(512,512);
  const h=harness(10000),response=await h.handler(h.post(),fake([imageFrame(image),...imageDone]));
  const live=await response.text();
  assert.ok(live.includes(image.dataUrl),"live frame retains original bytes");
  const recovered=await (await h.handler(h.status(),fake([]))).json();
  assert.equal(recovered.result.images.length,1);
  const saved=recovered.result.images[0];
  assert.ok(saved.dataUrl.startsWith("data:image/webp;base64,"));
  assert.equal(saved.id,image.id);
  assert.equal(saved.prompt,image.prompt);
  const meta=await sharp(Buffer.from(saved.dataUrl.split(",")[1],"base64")).metadata();
  assert.equal(meta.width,512);assert.equal(meta.height,512);
  assert.ok(Buffer.byteLength(JSON.stringify(h.rows.get(id)?.row))<750_000);
  assert.equal(recovered.result.content,"Изображение готово.");
});
test("multiple large images use a shared private row budget rather than silently dropping later images",async()=>{
  const a=await genuineLargeImage(512,512),b={...a,id:"second"};
  const h=harness(10000,20,true),r=await h.handler(h.post(),fake([imageFrame(a),imageFrame(b),...imageDone]));
  await r.text();
  const recovered=await (await h.handler(h.status(),fake([]))).json();
  assert.deepEqual(recovered.result.images.map((image:any)=>image.id),["test-image","second"]);
  assert.ok(Buffer.byteLength(JSON.stringify(h.rows.get(id)?.row))<1_800_000);
  assert.equal(recovered.result.content,"Изображение готово.");
});
test("an oversized 1024px image is re-encoded at full resolution for the private store",async()=>{
  const image=await genuineLargeImage(1024,1024);assert.ok(image.dataUrl.length>1_800_000);
  const h=harness(10000,20,true),r=await h.handler(h.post(),fake([imageFrame(image),...imageDone]));
  await r.text();
  const recovered=await (await h.handler(h.status(),fake([]))).json();
  const saved=recovered.result.images[0].dataUrl;
  const meta=await sharp(Buffer.from(saved.split(",")[1],"base64")).metadata();
  assert.equal(meta.width,1024);assert.equal(meta.height,1024);
  assert.ok(saved.length<1_700_000);
  assert.equal(recovered.result.content,"Изображение готово.");
});
