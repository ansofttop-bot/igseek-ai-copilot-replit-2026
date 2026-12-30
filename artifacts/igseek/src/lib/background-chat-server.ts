import { isGuidedChatBody } from "./guided-choices";
import { isBrowserChatId } from "./space-chat-import";
import { privateBackgroundSyncStore } from "./sync-server";
import firebaseConfig from "../../firebase-applet-config.json";
import { encodeFields, fromFirestoreValue, getUserFromToken } from "./memory-server";
import { belongsToAssistant } from "./assistant-threads";
import { SseDecoder, readTextDelta, type SseFrame } from "./sse-decoder";
import { readArtifactFrame } from "./artifact-payload";
import { readWebImageFrame } from "./web-image-payload";
import { readBrowserPreview, type BrowserPreview } from "./browser-preview";
import {
  BACKGROUND_IMAGE_RESERVE_BYTES, LEGACY_BACKGROUND_IMAGE_BYTES, LEGACY_BACKGROUND_ROW_BYTES,
  PRIVATE_BACKGROUND_IMAGE_BYTES, PRIVATE_BACKGROUND_ROW_BYTES, fitBackgroundGeneratedImage,
  readBackgroundGeneratedImage, type BackgroundGeneratedImage
} from "./background-image-storage";

const project = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || firebaseConfig.projectId;
const database = process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_DATABASE_ID || firebaseConfig.firestoreDatabaseId || "(default)";
const dbPath=`projects/${project}/databases/${database}/documents`;
const endpoint = `https://firestore.googleapis.com/v1/projects/${project}/databases/${encodeURIComponent(database)}/documents`;
const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export const BACKGROUND_LIMIT_MS = 240_000;
const LIMIT_BYTES=LEGACY_BACKGROUND_ROW_BYTES;

type JobMeta = { id:string;chatId:string;position:number;createdAt:string };
type Row = Record<string,unknown>;
type JobRecord = { row:Row; version:string };
type Store = {
  create: (id:string,row:Row)=>Promise<{version:string}|true|false>;
  read:(id:string)=>Promise<JobRecord|null>;
  patch:(id:string,row:Row,version:string)=>Promise<boolean>;
  list?:(owner:string,chatId:string)=>Promise<Row[]>;
};
type Handler=(request:Request)=>Promise<Response>;
type Schedule=(promise:Promise<void>)=>void;
type Auth=(token:string)=>Promise<{id:string;isJwt:boolean}|null>;

const json = (body:unknown,status=200) => Response.json(body,{status,headers:{"cache-control":"no-store"}});
// Use Firestore's document RPCs instead of individual PATCH/GET paths.
// Atomic writes return the actual document version; commit can subsequently
// CAS the original version without an additional quota-sensitive read.
export function makeFirestoreBackgroundStore(token:string,fetcher:typeof fetch=fetch):Store {
  const name=(id:string)=>`${dbPath}/chat_messages/${id}`;
  function storageCode(value:unknown){
    const status=(value as any)?.error?.status ?? (value as any)?.[0]?.error?.status;
    return typeof status==="string"&&/^[A-Z_]{1,64}$/.test(status)?status:"UNKNOWN";
  }
  async function rpc(action:string,body:unknown) {
    const response=await fetcher(endpoint+":"+action,{method:"POST",
      headers:{authorization:`Bearer ${token}`,"content-type":"application/json","cache-control":"no-store"},
      body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
    const text=await response.text();
    let data:any=null;
    try{data=JSON.parse(text);}catch{
      // batchGet/runQuery can be served as newline-delimited JSON.
      try{data=text.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));}catch{}
    }
    const code=storageCode(data);
    if(!response.ok||code!=="UNKNOWN")console.warn("[background-chat] firestore",action,response.status,code);
    return {status:response.status,data,code};
  }
  const decode=(fields:Record<string,unknown>)=>Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,fromFirestoreValue(v)]));
  const conflict=(status:number,code:string)=>status===409||status===412||code==="FAILED_PRECONDITION"||code==="ALREADY_EXISTS"||code==="ABORTED";
  const commit=async(id:string,row:Row,currentDocument:Record<string,unknown>,mask?:string[])=>{
    const {status,data,code}=await rpc("commit",{writes:[{
      update:{name:name(id),fields:encodeFields(row)},currentDocument,
      ...(mask?{updateMask:{fieldPaths:mask}}:{})
    }]});
    if(conflict(status,code))return false;
    if(status!==200)throw Error("Background storage unavailable");
    const version=data?.writeResults?.[0]?.updateTime;
    if(typeof version!=="string"||!version)throw Error("Background commit version missing");
    return {version};
  };
  return {
    create:(id,row)=>commit(id,row,{exists:false}),
    read:async(id)=>{
      const {status,data}=await rpc("batchGet",{documents:[name(id)]});
      if(status===404)return null;
      if(status!==200)throw Error("Background storage unavailable");
      const records=Array.isArray(data)?data:[data];
      const found=records.find(r=>r?.found?.name===name(id))?.found;
      if(!found){
        if(records.some(r=>r?.missing===name(id)))return null;
        throw Error("Background batch read response missing");
      }
      if(!found.fields||typeof found.updateTime!=="string")throw Error("Background batch read version missing");
      return {row:decode(found.fields),version:found.updateTime};
    },
    list:async(owner,chatId)=>{
      const {status,data}=await rpc("runQuery",{structuredQuery:{from:[{collectionId:"chat_messages"}],limit:200,where:{compositeFilter:{op:"AND",filters:[
        {fieldFilter:{field:{fieldPath:"user_id"},op:"EQUAL",value:{stringValue:owner}}},
        {fieldFilter:{field:{fieldPath:"chat_id"},op:"EQUAL",value:{stringValue:chatId}}}
      ]}}}});
      if(status!==200)throw Error("Background lookup unavailable");
      return Array.isArray(data)?data.flatMap(item=>item.document?.fields?[decode(item.document.fields)]:[]):[];
    },
    patch:async(id,row,version)=>Boolean(await commit(id,row,{updateTime:version},Object.keys(row))),
  };
}

function parseMeta(raw:unknown,owner:string,payload:unknown):JobMeta|null {
  if(!raw||typeof raw!=="object"||!payload||typeof payload!=="object")return null;
  const {id,chatId,position,createdAt}=raw as JobMeta;
  const p=payload as Record<string,unknown>;
  if(typeof id!=="string"||!UUID.test(id)||typeof chatId!=="string"||chatId.length>128||
    !Number.isSafeInteger(position)||position<0||typeof createdAt!=="string"||
    !Number.isFinite(Date.parse(createdAt))||Math.abs(Date.now()-Date.parse(createdAt))>300_000||
    p.assistantSources!==undefined||p.assistantTask!==undefined||p.assistantConversationAction!==undefined||p.castTurn!==undefined||isGuidedChatBody(p)||p.enhancePrompt||
    !(p.workspace===undefined||p.workspace==="chat"||p.workspace==="assistant"))return null;
  if(p.workspace==="assistant" ? !belongsToAssistant(owner,chatId)||p.browserThreadId!==chatId : !isBrowserChatId(chatId)||p.browserChatId!==chatId)return null;
  if(!Array.isArray(p.messages)||!p.messages.some(m=>m&&m.role==="user"&&typeof m.content==="string"&&m.content.trim()))return null;
  return {id,chatId,position,createdAt:new Date(createdAt).toISOString()};
}

function resultCollector(ru:boolean,privateStorage:boolean) {
  const row:Row={content:""};
  let done=false,warning=false,oversize=false,browserStatus:string|undefined,preview:BrowserPreview|undefined;
  const resultLimit=privateStorage?PRIVATE_BACKGROUND_ROW_BYTES:LEGACY_BACKGROUND_ROW_BYTES;
  const imageLimit=privateStorage?PRIVATE_BACKGROUND_IMAGE_BYTES:LEGACY_BACKGROUND_IMAGE_BYTES;
  const images:BackgroundGeneratedImage[]=[];
  let imageInputBytes=0;
  const text=(key:string,value:string)=>{
    const current=String(row[key]||"");
    const next=current+value;
    if(next.length>180000){row[key]=next.slice(0,180000);oversize=true;return;}
    row[key]=next;
  };
  const push=(key:string,value:unknown)=>{
    const list=Array.isArray(row[key])?row[key] as unknown[]:[];
    if(list.length>=16||Buffer.byteLength(JSON.stringify(value||null))>500000){oversize=true;return;}
    const next={...row,[key]:[...list,value]};
    if(Buffer.byteLength(JSON.stringify(next))>LIMIT_BYTES){oversize=true;return;}
    row[key]=next[key];
  };
  const add=(frame:SseFrame)=>{
    try{
      if(frame.event==="delta")text("content",readTextDelta(frame.data));
      else if(frame.event==="reasoning")text("reasoning",readTextDelta(frame.data));
      else if(frame.event==="artifact"){const v=readArtifactFrame(frame.data);if(v)push("artifacts",v);}
      else if(frame.event==="web_image"){const v=readWebImageFrame(frame.data);if(v)push("web_images",v);}
      else if(frame.event==="browser_preview"){const v=readBrowserPreview(frame.data);if(v){browserStatus=v.status;preview=v;}}
      else if(frame.event==="done")done=true;
      else if(frame.event==="stream_warning"||frame.event==="error")warning=true;
      else if(frame.event==="memory_updated")row.memory_saved=true;
      else if(["calendar_event","task_event","gmail_event","refusal_event","tab_transition_event"].includes(frame.event)){
        const key:Record<string,string>={calendar_event:"calendar_events",task_event:"task_events",gmail_event:"gmail_events",refusal_event:"refusals",tab_transition_event:"tab_transitions"};
        push(key[frame.event],JSON.parse(frame.data));
      }else if(frame.event==="image"){
        const v=readBackgroundGeneratedImage(JSON.parse(frame.data));
        if(!v||images.length>=16||imageInputBytes+v.dataUrl.length>24_000_000){oversize=true;return;}
        images.push(v);imageInputBytes+=v.dataUrl.length;
      }
    } catch {warning=true;}
  };
  return {add,finish:async(aborted:boolean)=>{
    // The old generic 500 KB item limit silently dropped valid FLUX photos.
    // Allocate a backend-specific budget after receiving the complete text, then
    // preserve original image bytes or compress at high quality if needed.
    for(let i=0;i<images.length;i++){
      const left=resultLimit-BACKGROUND_IMAGE_RESERVE_BYTES-Buffer.byteLength(JSON.stringify(row));
      const budget=Math.min(imageLimit,Math.floor(left/(images.length-i))-64);
      const image=await fitBackgroundGeneratedImage(images[i],budget);
      if(!image){oversize=true;continue;}
      row.images=[...(Array.isArray(row.images)?row.images:[]),image];
    }
    let status=aborted?"cancelled":done&&!warning?"complete":"failed";
    if(!String(row.content).trim()&&!Object.keys(row).some(k=>Array.isArray(row[k])&&(row[k] as unknown[]).length)){
      if(browserStatus==="ready")row.content=ru?"Страница браузера обновлена. Откройте свежий снимок при необходимости.":"Browser page updated. Request a fresh screenshot if needed.";
      else if(status==="complete"){status="failed";row.content=ru?"Модель не вернула ответа.":"The model returned no reply.";}
      else row.content=ru?"Генерация остановилась до получения ответа.":"Generation stopped before a reply arrived.";
    }
    if(status==="failed"&&String(row.content).trim())row.content+=ru?"\n\n⚠ Ответ мог быть неполным.":"\n\n⚠ The reply may be incomplete.";
    if(oversize)row.content+=ru?"\n\n⚠ Часть большого результата не поместилась в фоновое сохранение.":"\n\n⚠ Part of the large result could not be saved in the background.";
    // Retain a single validated screenshot, scoped to the owner's message.
    // Store origin as "url" so every reader revalidates the display-only frame.
    if(preview){
      const safe={status:preview.status,origin:preview.origin,url:preview.origin,title:preview.title,action:preview.action,screenshot:preview.screenshot};
      if(Buffer.byteLength(JSON.stringify({...row,background_preview:safe}))<=resultLimit-BACKGROUND_IMAGE_RESERVE_BYTES)
        row.background_preview=safe;
      else {
        row.background_preview={...safe,screenshot:undefined};
        row.content+=ru?"\n\nЗапросите свежий снимок, чтобы увидеть страницу.":"\n\nRequest a fresh screenshot to see the page.";
      }
    }
    // Keep the selected store's hard document cap including map/list overhead.
    if(Buffer.byteLength(JSON.stringify(row))>resultLimit){delete row.reasoning; if(Buffer.byteLength(JSON.stringify(row))>resultLimit)row.content=String(row.content).slice(0,90000);}
    return {...row,background_status:status,updated_at:new Date().toISOString(),updatedAt:new Date().toISOString()};
  }};
}

export async function handleBackgroundChat(
  request:Request, runChat:Handler, schedule:Schedule,
  deps?:{auth?:Auth;store?:(token:string)=>Store;limitMs?:number;pollMs?:number}
):Promise<Response>{
  const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  const user=await (deps?.auth||getUserFromToken)(token);
  if(!user?.isJwt)return json({error:"Authentication required"},401);
  const legacy=makeFirestoreBackgroundStore(token);
  const primary=deps?.store?null:privateBackgroundSyncStore(user.id);
  // New jobs use durable private SQL. Legacy jobs already started in Firestore
  // remain readable/cancellable; never create in a second store after a failed
  // or ambiguous SQL write (that could execute the model twice).
  const store:Store=deps?.store?deps.store(token):primary?{
    create:primary.create,
    read:async(id)=>{const item=await primary.read(id);if(item)return item;
      try{const old=await legacy.read(id);return old?{row:old.row,version:"fs:"+old.version}:null;}catch{return null;}},
    patch:(id,row,version)=>version.startsWith("fs:")?legacy.patch(id,row,version.slice(3)):primary.patch(id,row,version),
    list:async(owner,chatId)=>{const rows=await primary.list(owner,chatId);
      try{const old=await legacy.list?.(owner,chatId)??[];const ids=new Set(rows.map(row=>row.id));return [...rows,...old.filter(row=>!ids.has(row.id))];}catch{return rows;}},
  }:legacy;
  const url=new URL(request.url);
  if(request.method==="GET"&&url.searchParams.has("chatId")){
    const chatId=url.searchParams.get("chatId")||"";
    if(!isBrowserChatId(chatId)&&!belongsToAssistant(user.id,chatId))return json({error:"Invalid chat"},400);
    try{
      if(!store.list)return json({jobs:[]});
      const rows=await store.list(user.id,chatId);
      const jobs=rows.filter(row=>row.user_id===user.id&&row.chat_id===chatId&&row.role==="assistant"&&
        typeof row.id==="string"&&UUID.test(row.id)&&Number.isSafeInteger(row.position)&&typeof row.created_at==="string"&&
        Number.isFinite(Date.parse(row.created_at))&&["running","complete","failed","cancelled"].includes(String(row.background_status)))
        .sort((a,b)=>Date.parse(String(b.created_at))-Date.parse(String(a.created_at))).slice(0,100)
        .map(row=>({id:row.id,chatId,position:row.position,createdAt:row.created_at}));
      return json({jobs});
    }catch{return json({error:"Background lookup unavailable"},503);}
  }
  if(request.method==="DELETE"||request.method==="GET"){
    const id=url.searchParams.get("id")||"";
    if(!UUID.test(id))return json({error:"Invalid job ID"},400);
    try{
      const record=await store.read(id);
      if(!record||record.row.user_id!==user.id||typeof record.row.background_status!=="string")return json({error:"Job not found"},404);
      if(request.method==="DELETE"&&record.row.background_status==="running"){
        const ok=await store.patch(id,{background_status:"cancelled",...(record.row.content?{}:{content:"⏹ Генерация остановлена пользователем."}),updated_at:new Date().toISOString(),updatedAt:new Date().toISOString()},record.version);
        return ok?json({status:"cancelled"}):json({error:"Job status changed; refresh"},409);
      }
      const row=record.row;
      const result:Row={id,chatId:row.chat_id,role:row.role,content:typeof row.content==="string"?row.content:""};
      for(const field of ["reasoning","artifacts","images","web_images","calendar_events","task_events","gmail_events","refusals","tab_transitions","memory_saved"]){
        if(row[field]!==undefined)result[field]=row[field];
      }
      // Never return arbitrary Firestore fields or active image formats.
      const preview=row.background_preview?readBrowserPreview(JSON.stringify(row.background_preview)):undefined;
      if(preview)result.background_preview={status:preview.status,title:preview.title,url:preview.origin,action:preview.action,screenshot:preview.screenshot};
      return json({status:row.background_status,deadline:row.background_deadline,result});
    }catch{return json({error:"Background storage unavailable"},503);}
  }
  if(request.method!=="POST")return json({error:"Method not allowed"},405);
  const body=await request.json().catch(()=>null);
  const payload=body?.payload;
  const meta=parseMeta(body?.job,user.id,payload);
  if(!meta)return json({error:"Invalid background request"},400);
  const limitMs=deps?.limitMs||BACKGROUND_LIMIT_MS;
  const deadline=Date.now()+limitMs;
  const ru=/[а-яё]/i.test(String(payload.messages.filter((m:any)=>m.role==="user").at(-1)?.content||""));
  let initialVersion:string|undefined;
  try{
    const created=await store.create(meta.id,{id:meta.id,user_id:user.id,userId:user.id,chat_id:meta.chatId,chatId:meta.chatId,role:"assistant",position:meta.position,
      content:"",created_at:meta.createdAt,createdAt:meta.createdAt,updated_at:meta.createdAt,updatedAt:meta.createdAt,
      background_status:"running",background_deadline:new Date(deadline).toISOString()});
    if(!created){
      // Never rerun a possibly-started job on duplicate submission.
      const current=await store.read(meta.id);
      if(current?.row.user_id===user.id)return json({error:"Background job already exists",code:"background_duplicate"},409);
      console.warn("[background-chat] storage failed");
      return json({error:"Background storage unavailable",code:"background_unavailable"},503);
    }
    if(typeof created==="object")initialVersion=created.version;
  }catch{console.warn("[background-chat] storage failed");return json({error:"Background storage unavailable",code:"background_unavailable"},503);}
  console.info("[background-chat] accepted");
  const abort=new AbortController();
  const collector=resultCollector(ru,Boolean(primary)||Boolean(initialVersion?.startsWith("pg:")));
  let live:ReadableStreamDefaultController<Uint8Array>|null=null;
  let attached=true;
  const stream=new ReadableStream<Uint8Array>({
    start(controller){live=controller;},
    cancel(){attached=false;live=null;}, // disconnect never cancels the real job
  });
  const encoder=new TextEncoder();
  const emit=(event:string,data:unknown)=>{
    if(!attached||!live)return;
    try{live.enqueue(encoder.encode(`event: ${event}\ndata: ${typeof data==="string"?data:JSON.stringify(data)}\n\n`));}catch{attached=false;live=null;}
  };
  const finishLive=()=>{try{live?.close();}catch{} live=null;attached=false;};
  request.signal.addEventListener("abort",()=>{attached=false;live=null;},{once:true});
  emit("background_started",JSON.stringify({deadline:new Date(deadline).toISOString()}));
  // Start the server work with its own cancellation controller. It must not
  // inherit the network request signal: switching tabs and closing the app do
  // not grant permission to cancel, only the explicit Stop action does.
  const worker=(async()=>{
    let checking=false, deadlineReached=false;
    const timeout=setTimeout(()=>{deadlineReached=true;abort.abort(new Error("Background deadline"));},limitMs);
    const poll=setInterval(async()=>{
      if(checking||abort.signal.aborted)return;
      checking=true;
      try{
        const record=await store.read(meta.id);
        if(!record||record.row.user_id!==user.id||record.row.background_status!=="running")abort.abort(new Error("Background cancelled"));
      }catch{ /* a transient storage error does not cancel already-authorized work */ }
      finally{checking=false;}
    },deps?.pollMs||8000);
    try{
      const detached=new Request(new URL("/api/chat",request.url),{method:"POST",headers:request.headers,body:JSON.stringify(payload),signal:abort.signal});
      const response=await runChat(detached);
      if(!response.ok||!response.body||!response.headers.get("content-type")?.includes("text/event-stream"))throw Error("Chat generation unavailable");
      const reader=response.body.getReader(),decoder=new SseDecoder();
      const terminate=()=>void reader.cancel().catch(()=>{});
      abort.signal.addEventListener("abort",terminate,{once:true});
      try{
        for(;;){
          abort.signal.throwIfAborted();
          const {value,done}=await reader.read();
          abort.signal.throwIfAborted();
          for(const frame of decoder.push(value,done)){
            collector.add(frame);
            // Terminal event is emitted only after durable save below.
            if(frame.event!=="done"&&frame.event!=="error")emit(frame.event,frame.data);
          }
          if(done)break;
        }
      }finally{abort.signal.removeEventListener("abort",terminate);void reader.cancel().catch(()=>{});reader.releaseLock();}
    }catch{collector.add({event:"error",data:"\"Interrupted\""});}
    finally{
      clearTimeout(timeout);clearInterval(poll);
      const result=await collector.finish(abort.signal.aborted&&!deadlineReached);
      try{
        // Prefer the version returned by the accepted atomic create. Reads are
        // advisory for cancellation; a read-quota error must not discard the result.
        let version=initialVersion;
        if(!version){
          const record=await store.read(meta.id);
          if(record?.row.user_id===user.id&&record.row.background_status==="running")version=record.version;
        }
        let saved=Boolean(version&&await store.patch(meta.id,result,version));
        if(!saved){
          // A concurrent confirmed Stop or delete must never be overwritten.
          const record=await store.read(meta.id);
          if(!record||record.row.user_id!==user.id||record.row.background_status==="cancelled"){
            console.info("[background-chat] finalized cancelled");
            emit("error",JSON.stringify(ru?"Фоновая генерация остановлена.":"Background generation stopped."));
            return;
          }
          if(record.row.background_status!=="running")throw Error("Background save conflict");
          // Only a positively verified still-running row can be patched again.
          if(record.version!==version)saved=await store.patch(meta.id,result,record.version);
        }
        if(!saved)throw Error("Background save conflict");
        console.info("[background-chat] finalized",result.background_status);
        if(result.background_status==="complete")emit("done","1");
        else emit("error",JSON.stringify(result.content||"Background generation interrupted"));
      }catch{
        console.warn("[background-chat] save conflict/storage failed");
        // Preserve the actual streamed answer. Mark its durability honestly,
        // never turn a completed provider response into a fake inference error.
        emit("background_save_failed",JSON.stringify({status:result.background_status}));
        if(result.background_status==="complete")emit("done","1");
        else emit("error",JSON.stringify(result.content||"Background generation interrupted"));
      }
      finally{finishLive();}
    }
  })();
  schedule(worker);
  return new Response(stream,{headers:{"content-type":"text/event-stream; charset=utf-8","cache-control":"no-cache, no-transform","x-accel-buffering":"no","x-igseek-background":"1"}});
}
