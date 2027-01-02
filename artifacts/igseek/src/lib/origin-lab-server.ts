// Server-only, deliberately isolated from ordinary chat, tools, memory and AI provider fallback.
import { z } from "zod";
import { withConversationContext } from "./conversation-context";
import { inspectOwnerRequest } from "./owner-access";
import { creatorAccessForUser } from "./creator-access";
import { validOwnerUid, ownerJson } from "./owner-common";
import type { AuthedUser } from "./memory-server";
import { readJson } from "./isolated-text-http";
import { ORIGIN_MODAL_URL, postToOriginModal } from "./ssrf-guard";
import { checkContent, refusalMessage } from "./content-filters";
import { isChinaSensitive } from "./sensitive-topics";

export const ORIGIN_LAB_MODEL = "igseek-origin-v5";
const checkpoint = "491849c3ae76d64f02a4a1aea75a2d47d56e6187883468880f64e604cdbdc5fc";
const message = z.object({role:z.enum(["user","assistant"]),content:z.string().trim().min(1).max(4000)}).strict();
const input = z.discriminatedUnion("action",[
  z.object({action:z.literal("status")}).strict(),
  z.object({action:z.literal("chat"),messages:z.array(message).min(1).max(15)}).strict(),
]);
export type OriginLabDeps = {
  inspect(request:Request):Promise<{user:AuthedUser;isOwner:boolean}>;
  creator(user:AuthedUser):Promise<{role:string}>;
  env:NodeJS.ProcessEnv;
  call(url:string,init:RequestInit):Promise<Response>;
};
const defaults = ():OriginLabDeps => ({inspect:inspectOwnerRequest,creator:creatorAccessForUser,env:process.env,
  call:postToOriginModal});
function allowedUids(env:NodeJS.ProcessEnv):Set<string>|null {
  const ids=(env.IGSEEK_ORIGIN_LAB_ALLOWED_UIDS||"").split(",").map(x=>x.trim());
  return ids.length===2&&new Set(ids).size===2&&ids.every(validOwnerUid)?new Set(ids):null;
}
function backend(env:NodeJS.ProcessEnv):{url:string;key:string;proxyHeaders:Record<string,string>}|null {
  const raw=env.IGSEEK_ORIGIN_LAB_URL?.trim(),key=env.IGSEEK_ORIGIN_LAB_TOKEN?.trim();
  if(raw!==ORIGIN_MODAL_URL||!key||key.length<24||key.length>4096||/\s/.test(key))return null;
  try {
    const u=new URL(raw);
    if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.port&&u.port!=="443"||u.pathname!=="/v1/chat/completions")return null;
    const proxyHeaders:Record<string,string>={};
    // Modal's proxy authentication rejects anonymous requests before a billable container wakes.
    // Never forward its credentials to a different hosting service or an arbitrary request URL.
    if(u.hostname.endsWith(".modal.run")){
      const id=env.IGSEEK_ORIGIN_MODAL_PROXY_ID?.trim(),secret=env.IGSEEK_ORIGIN_MODAL_PROXY_SECRET?.trim();
      if(!id||!secret||!/^wk-[A-Za-z0-9_-]{10,256}$/.test(id)||!/^ws-[A-Za-z0-9_-]{10,256}$/.test(secret))return null;
      proxyHeaders["Modal-Key"]=id;proxyHeaders["Modal-Secret"]=secret;
    }
    return {url:u.href,key,proxyHeaders};
  }catch{return null;}
}
const fail=(status:number,code:string)=>ownerJson({ok:false,code},status);
export async function handleOriginLab(request:Request,deps:OriginLabDeps=defaults()):Promise<Response>{
  if(request.method!=="POST")return fail(405,"origin_method_not_allowed");
  const ids=allowedUids(deps.env);if(!ids)return fail(404,"origin_unavailable");
  let user:AuthedUser,isOwner:boolean;
  try {({user,isOwner}=await deps.inspect(request));}catch(e){const status=(e as {status?:number})?.status;return fail(status===401?401:503,status===401?"origin_auth_required":"origin_unavailable");}
  if(user?.isJwt!==true||!user.signInProvider||user.signInProvider==="anonymous"||!ids.has(user.id))return fail(403,"origin_forbidden");
  if(!isOwner){try {if((await deps.creator(user)).role!=="cofounder")return fail(403,"origin_forbidden");}catch{return fail(503,"origin_unavailable");}}
  const target=backend(deps.env);
  let parsed:z.infer<typeof input>;
  try{parsed=input.parse(await readJson(request,48_000,AbortSignal.any([request.signal,AbortSignal.timeout(8000)])));}catch{return fail(400,"origin_invalid_request");}
  if(parsed.action==="status")return ownerJson({ok:true,model:ORIGIN_LAB_MODEL,configured:!!target,experimental:true});
  if(!target)return fail(503,"origin_backend_not_configured");
  const messages=parsed.messages;
  if(messages.length%2!==1||messages.some((m,i)=>m.role!==(i%2===0?"user":"assistant"))||messages.reduce((n,m)=>n+m.content.length,0)>16000)return fail(400,"origin_invalid_history");
  for(const m of messages){const check=checkContent(m.content);if(check.blocked)return ownerJson({ok:true,model:ORIGIN_LAB_MODEL,text:refusalMessage(check.category,/\p{Script=Cyrillic}/u.test(m.content)?"ru":"en"),refused:true});if(isChinaSensitive(m.content))return fail(422,"origin_content_unavailable");}
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(240000)]);
  try {
    const turns = withConversationContext(messages, {
      product: "IGseek AI", tab: "Chat", activity: "conversation", agent: "universal",
      assistantName: "IGseek Origin", selectedMode: "IGseek Origin 9B", assistantRole: "AI assistant",
    });
    const response=await deps.call(target.url,{method:"POST",signal,headers:{...target.proxyHeaders,authorization:"Bearer "+target.key,"content-type":"application/json",accept:"application/json","x-igseek-checkpoint":checkpoint},body:JSON.stringify({model:ORIGIN_LAB_MODEL,stream:false,max_tokens:512,temperature:0,messages:[{role:"system",content:"You are IGseek Origin, an experimental text-only assistant. No external tools are connected; do not claim to have performed actions or accessed live data. Be accurate and explicit about uncertainty. Do not provide dangerous or abusive instructions."},...turns]})});
    if(!response.ok){console.warn("[origin] upstream status",response.status);void response.body?.cancel().catch(()=>{});return fail(response.status===429?429:503,"origin_backend_unavailable");}
    const raw=await readJson(response,64_000,signal);
    const out=z.object({model:z.literal(ORIGIN_LAB_MODEL),choices:z.array(z.object({finish_reason:z.literal("stop"),message:z.object({role:z.literal("assistant"),content:z.string().trim().min(1).max(16000),tool_calls:z.never().optional()})})).length(1)}).safeParse(raw);
    if(!out.success||response.headers.get("x-igseek-checkpoint")!==checkpoint)return fail(502,"origin_unverified_response");
    const text=out.data.choices[0].message.content;if(checkContent(text).blocked||isChinaSensitive(text)||/<\/?(?:tool_call|tool_response)\b/i.test(text))return fail(422,"origin_content_unavailable");
    return ownerJson({ok:true,model:ORIGIN_LAB_MODEL,text});
  }catch(e){console.warn("[origin] transport failure",e instanceof Error?e.name:"unknown");return fail(503,"origin_backend_unavailable");}
}
