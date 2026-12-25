import { SseDecoder, readTextDelta, type SseFrame } from "./sse-decoder";
export type ResearchHit = {url:string; title:string; snippet?:string};
export type ResearchSource = ResearchHit & {id:string};
export type ResearchRound = {query:string; status:"pending"|"searching"|"found"|"empty"|"failed"; sourceIds?:string[];discardedCount?:number};
export type ResearchPhase = "plan"|"search"|"report"|"done"|"error"|"cancelled";
export type Notebook = {topic:string; startedAt:number; phase:ResearchPhase; rounds:ResearchRound[]; sources:ResearchSource[]};
export const RESEARCH_ENABLED = "igseek:deep_research_enabled";
export function researchEnabled() { try { return window.localStorage.getItem(RESEARCH_ENABLED)==="1"; } catch { return false; } }

const clean = (v:unknown,n:number) => typeof v==="string" ? v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g," ").replace(/\s+/g," ").trim().slice(0,n) : "";
// Only links returned by the existing search service. Never parse URLs out of a model delta.
export function receiptHits(value:unknown):ResearchHit[] {
  if (!Array.isArray(value)) throw Error("Invalid search receipt");
  const out:ResearchHit[]=[];
  for(const entry of value.slice(0,6)) {
    if(typeof entry?.url!=="string"||entry.url.length>2048||/[\s\\\u0000-\u001f]/.test(entry.url)) continue;
    try {
      const u=new URL(entry.url), host=u.hostname.toLowerCase().replace(/\.$/,"");
      if(!/^https?:$/.test(u.protocol)||u.username||u.password||!host.includes(".")||/^[\d.]+$/.test(host)||host.startsWith("[")||/(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(host))continue;
      u.hash="";
      if(out.some(hit=>hit.url===u.href))continue;
      out.push({url:u.href,title:clean(entry.title,180)||host,snippet:clean(entry.snippet,360)});
    }catch{ /* Not an eligible link. */ }
  }
  return out;
}
type Stage = "plan"|"search"|"report";
export type ResearchRequest = (stage:Stage, content:string)=>Promise<Response>;
export function parseQueries(plan:string):string[]{
  const unique:string[]=[];
  for(const line of plan.split(/\r?\n/)){
    const q=line.trim().replace(/^(?:[-*•]\s+|\d{1,2}[.)]\s+)/,"").replace(/^["'`]+|["'`]+$/g,"").trim();
    if(q.length<6||q.length>160||q.startsWith("#")||unique.some(v=>v.toLowerCase()===q.toLowerCase()))continue;
    unique.push(q);if(unique.length===3)break;
  }
  return unique;
}
const isSse = (r:Response) => r.ok && r.body && r.headers.get("content-type")?.split(";")[0].trim().toLowerCase()==="text/event-stream";
async function readRound(res:Response, stage:"plan"|"search",signal:AbortSignal){
  if(!isSse(res)) {void res.body?.cancel().catch(()=>{});throw Error("Research stage unavailable");}
  const reader=res.body!.getReader(), decoder=new SseDecoder();
  const cancel=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener("abort",cancel,{once:true});
  let text="", hits:ResearchHit[]|undefined, discardedCount:number|undefined;
  try {
    signal.throwIfAborted();
    for(;;){
      const {done,value}=await reader.read();signal.throwIfAborted();
      for(const f of decoder.push(value,done)){
        if(f.event==="error"||f.event==="stream_warning")throw Error("Incomplete research stage");
        if(f.event==="done"){
          if(stage==="search"&&hits===undefined)throw Error("No search receipt");
          if(stage==="plan"&&!text.trim())throw Error("No search plan");
          return {text,hits:hits||[],discardedCount};
        }
        if(stage==="plan"&&f.event==="delta")text=(text+readTextDelta(f.data)).slice(0,3000);
        if(stage==="search"&&f.event==="research_sources"){
          if(hits!==undefined)throw Error("Ambiguous search receipt");
          const receipt=JSON.parse(f.data);
          hits=receiptHits(receipt?.hits);
          if(Number.isSafeInteger(receipt?.discardedCount)&&receipt.discardedCount>=0&&receipt.discardedCount<=100)discardedCount=receipt.discardedCount;
        }
      }
      if(done)throw Error("Incomplete research stage");
    }
  }finally{signal.removeEventListener("abort",cancel);cancel();reader.releaseLock();}
}
// This wrapper observes the exact body consumed by Chat (no clone/second inference).
// Forward the original stream bytes, preserve backpressure/cancel, never pronounce
// a finished report from headers, text alone, or a terminal error followed by done.
function watchReport(res:Response, signal:AbortSignal, finish:(p:ResearchPhase)=>void){
  if(!isSse(res)){void res.body?.cancel().catch(()=>{});throw Error("Research report unavailable");}
  const reader=res.body!.getReader(), decoder=new SseDecoder();
  let ended=false, gotText=false, gotDone=false, bad=false;
  const close=(p:ResearchPhase)=>{if(!ended){ended=true;signal.removeEventListener("abort",abort);finish(p);}};
  const abort=()=>{close("cancelled");void reader.cancel().catch(()=>{});};
  const frame=(f:SseFrame)=>{
    if(f.event==="error"||f.event==="stream_warning")bad=true;
    if(f.event==="delta"&&!gotDone)gotText=Boolean(readTextDelta(f.data).trim())||gotText;
    if(f.event==="done")gotDone=true;
  };
  signal.addEventListener("abort",abort,{once:true});if(signal.aborted)abort();
  return new Response(new ReadableStream<Uint8Array>({
    async pull(controller){
      try{
        const {done,value}=await reader.read();
        if(signal.aborted){close("cancelled");controller.close();return;}
        for(const f of decoder.push(value,done))frame(f);
        if(value)controller.enqueue(value);
        if(done){close(!bad&&gotText&&gotDone?"done":"error");controller.close();}
      }catch(e){close(signal.aborted?"cancelled":"error");controller.error(e);}
    },
    cancel(reason){close("cancelled");return reader.cancel(reason);}
  }),{status:res.status,headers:res.headers});
}
export async function researchNotebook(input:{topic:string;isRu:boolean;signal:AbortSignal;request:ResearchRequest;publish:(s:Notebook)=>void}):Promise<Response>{
  const {isRu,request,publish,signal}=input, topic=input.topic.trim().slice(0,600), startedAt=Date.now();
  let state:Notebook={topic,startedAt,phase:"plan",rounds:[],sources:[]};
  const patch=(p:Partial<Notebook>)=>{state={...state,...p};publish(state);};
  patch({});
  try {
    signal.throwIfAborted();
    const planned=await readRound(await request("plan",`Break this research question into 3 concise, distinct web search queries (one per line, no numbering, no extra text):\n\n${topic}`),"plan",signal);
    const queries=parseQueries(planned.text);
    if(!queries.length)throw Error(isRu?"Не удалось составить план исследования.":"Could not create a research plan.");
    patch({phase:"search",rounds:queries.map(query=>({query,status:"searching"}))});
    const groups:ResearchHit[][]=queries.map(()=>[]);
    await Promise.all(queries.map(async(q,i)=>{
      try{
        const {hits,discardedCount}=await readRound(await request("search",q),"search",signal);
        groups[i]=hits;
        const sources=Array.from(new Map(groups.flat().map(h=>[h.url,{...h,id:h.url}])).values());
        patch({sources,rounds:state.rounds.map((r,j)=>i===j?{...r,status:hits.length?"found":"empty",sourceIds:hits.map(h=>h.url),...(discardedCount!==undefined?{discardedCount}:{})}:r)});
      }catch(e){
        if(signal.aborted)return;
        patch({rounds:state.rounds.map((r,j)=>i===j?{...r,status:"failed"}:r)});
      }
    }));
    signal.throwIfAborted();
    if(!state.sources.length)throw Error(isRu?"Поиск не вернул источников. Отчёт не составлен.":"No sources were returned. No research report was written.");
    const dossier=JSON.stringify(queries.map((query,i)=>({query,status:state.rounds[i].status,results:groups[i]})));
    patch({phase:"report"});
    const report=await request("report",`${topic}\n\n[IGseek Deep Research Dossier — multi-round web findings]\n${dossier}\n\nInstructions: Cross-check the findings above, note any gaps or conflicts, and write a comprehensive, well-structured research report in the user's language with clear headings, comparisons where helpful, and clickable Markdown links to the primary sources.`);
    signal.throwIfAborted();
    return watchReport(report,signal,phase=>patch({phase}));
  }catch(err){
    patch({phase:signal.aborted?"cancelled":"error"});throw err;
  }
}
