// Separate, default-off Origin 9B V5 staff preview. Existing 14B and Modal routes are unchanged.
import { z } from "zod";
import {buildOrigin14SystemPrompt} from "./origin14-system-prompt.server";
import {originToolIntent,runOriginChatTool,type Origin14ToolSources} from "./origin14-chat-tools.server";
import {isOriginIdentityTurn,sanitizeOriginSelfAttribution} from "./origin14-identity.server";
import type {OriginToolBadge} from "./origin14-tool-catalog";
import { inspectOwnerRequest } from "./owner-access";
import { creatorAccessForUser } from "./creator-access";
import { validOwnerUid, ownerJson } from "./owner-common";
import type { AuthedUser } from "./memory-server";
import { readJson, bounded } from "./isolated-text-http";
import { validateOrigin14Endpoint, postToOrigin14Milan } from "./ssrf-guard";
import { checkContent, refusalMessage } from "./content-filters";
import { isChinaSensitive } from "./sensitive-topics";

export const ORIGIN9_MILAN_MODEL = "igseek-origin-9b-v5";
// SHA256("base=<verified GGUF SHA>\nadapter=<verified V5 F32 GGUF SHA>\n").
// The gateway must independently verify the active artifacts and reject non-unit LoRA scale.
export const ORIGIN9_MILAN_CHECKPOINT = "a9ee819979608179850469c1980162b9f5c28114505606a43a4d4a95b53b75a4";
const identityCard=(text:string)=>/\p{Script=Cyrillic}/u.test(text)
  ?"Справка IGseek: IGseek Origin 9B V5. Это экспериментальная модель, дообученная командой IGseek. Детали базовой модели не публикуются."
  :"IGseek model info: IGseek Origin 9B V5 is an experimental model fine-tuned by the IGseek team. Its underlying model details are not public.";
// Do not permit a user/assistant history to inject raw serialized chat protocol delimiters.
const protocolMarker=/<\|[^\n]{1,40}\|>|<\/?(?:tool_call|tool_response|think)\b/iu;


const message = z.object({role:z.enum(["user","assistant"]),content:z.string().trim().min(1).max(4000)}).strict();
const input = z.discriminatedUnion("action",[
  z.object({action:z.literal("status")}).strict(),
  z.object({action:z.literal("chat"),messages:z.array(message).min(1).max(15)}).strict(),
]);
export type Origin9MilanDeps = {
  inspect(request:Request):Promise<{user:AuthedUser;isOwner:boolean}>;
  creator(user:AuthedUser):Promise<{role:string}>;
  env:NodeJS.ProcessEnv;
  toolSources?:Origin14ToolSources;
  call(url:string,init:RequestInit,host:string):Promise<Response>;
};
const defaults = ():Origin9MilanDeps => ({inspect:inspectOwnerRequest,creator:creatorAccessForUser,env:process.env,
  call:postToOrigin14Milan});
function allowedUids(env:NodeJS.ProcessEnv):Set<string>|null {
  const ids=(env.IGSEEK_ORIGIN_LAB_ALLOWED_UIDS||"").split(",").map(x=>x.trim());
  return ids.length===2&&new Set(ids).size===2&&ids.every(validOwnerUid)?new Set(ids):null;
}
function backend(env:NodeJS.ProcessEnv){
  const url=env.IGSEEK_ORIGIN9_MILAN_URL?.trim(),host=env.IGSEEK_ORIGIN9_MILAN_HOST?.trim();
  const key=env.IGSEEK_ORIGIN9_MILAN_TOKEN?.trim(),checkpoint=env.IGSEEK_ORIGIN9_MILAN_CHECKPOINT?.trim();
  const rawMax=env.IGSEEK_ORIGIN9_MILAN_MAX_TOKENS??"128",maxTokens=Number(rawMax);
  if(!url||!host||!validateOrigin14Endpoint(url,host)||!key||key.length<24||key.length>4096||/\s/.test(key)||checkpoint!==ORIGIN9_MILAN_CHECKPOINT||!/^\d+$/.test(rawMax)||maxTokens<16||maxTokens>384)return null;
  return {url,host,key,checkpoint,maxTokens};
}
const fail=(status:number,code:string)=>ownerJson({ok:false,code},status);
export async function handleOrigin9MilanPreview(request:Request,deps:Origin9MilanDeps=defaults()):Promise<Response>{
  if(request.method!=="POST")return fail(405,"origin_method_not_allowed");
  if(deps.env.IGSEEK_ORIGIN9_MILAN_PREVIEW_ENABLED!=="1")return fail(404,"origin_unavailable");
  const ids=allowedUids(deps.env);if(!ids)return fail(404,"origin_unavailable");
  let user:AuthedUser,isOwner:boolean;
  try {({user,isOwner}=await deps.inspect(request));}catch(e){const status=(e as {status?:number})?.status;return fail(status===401?401:503,status===401?"origin_auth_required":"origin_unavailable");}
  if(user?.isJwt!==true||!user.signInProvider||user.signInProvider==="anonymous"||!ids.has(user.id))return fail(403,"origin_forbidden");
  if(!isOwner){try {if((await deps.creator(user)).role!=="cofounder")return fail(403,"origin_forbidden");}catch{return fail(503,"origin_unavailable");}}
  const target=backend(deps.env);
  let parsed:z.infer<typeof input>;
  try{parsed=input.parse(await readJson(request,48_000,AbortSignal.any([request.signal,AbortSignal.timeout(8000)])));}catch{return fail(400,"origin_invalid_request");}
  if(parsed.action==="status")return ownerJson({ok:true,model:ORIGIN9_MILAN_MODEL,configured:!!target,experimental:true});
  if(!target)return fail(503,"origin_backend_not_configured");
  const messages=parsed.messages;
  if(messages.length%2!==1||messages.some((m,i)=>m.role!==(i%2===0?"user":"assistant"))||messages.reduce((n,m)=>n+m.content.length,0)>6000)return fail(400,"origin_invalid_history");
  for(const m of messages){if(protocolMarker.test(m.content))return fail(400,"origin_invalid_history");const check=checkContent(m.content);if(check.blocked)return ownerJson({ok:true,model:ORIGIN9_MILAN_MODEL,text:refusalMessage(check.category,/\p{Script=Cyrillic}/u.test(m.content)?"ru":"en"),refused:true});if(isChinaSensitive(m.content))return fail(422,"origin_content_unavailable");}
  const signal=AbortSignal.any([request.signal,AbortSignal.timeout(260000)]);
  const last=messages[messages.length-1];
  if(signal.aborted)return fail(504,"origin_request_cancelled_or_timed_out");
  if(isOriginIdentityTurn(messages))return ownerJson({ok:true,model:ORIGIN9_MILAN_MODEL,source:"service_metadata",text:identityCard(last.content),truncated:false});
  const intent=originToolIntent(last.content);
  let badge:OriginToolBadge|undefined,turns=messages;
  if(intent){
    try{
      const used=await runOriginChatTool(intent,user,signal,deps.toolSources);
      badge=used.badge;
      // The pinned proxy supports only text roles, not native function calls.
      // Keep user instructions and actual read-only results distinct. Neither result nor
      // generated text is ever passed to the dispatcher. No more than one tool per turn.
      turns=[...messages.slice(0,-1),{role:"user",content:JSON.stringify({
        user_request:last.content,tool_name:badge.name,tool_result:used.result
      })}];
    }catch(error){
      if(signal.aborted)return fail(504,"origin_request_cancelled_or_timed_out");
      if(error instanceof Error&&error.message==="origin_tool_invalid_arguments")return fail(400,"origin_tool_invalid_arguments");
      if(error instanceof Error&&error.message==="origin_tool_forbidden")return fail(403,"origin_tool_forbidden");
      return fail(503,"origin_tool_source_unavailable");
    }
  }
  try {
    const response=await bounded(deps.call(target.url,{method:"POST",signal,headers:{authorization:"Bearer "+target.key,"content-type":"application/json",accept:"application/json","x-igseek-checkpoint":target.checkpoint},body:JSON.stringify({model:ORIGIN9_MILAN_MODEL,stream:false,max_tokens:target.maxTokens,temperature:0,chat_template_kwargs:{enable_thinking:false},messages:[{role:"system",content:buildOrigin14SystemPrompt({surface:"chat",availableTools:badge?[badge.name]:[]})},...turns]})},target.host),signal);
    if(!response.ok){console.warn("[origin9-milan] upstream status",response.status);void response.body?.cancel().catch(()=>{});return response.status===413?fail(413,"origin_context_exceeded"):fail(response.status===429?429:503,"origin_backend_unavailable");}
    const raw=await readJson(response,64_000,signal);
    const out=z.object({model:z.literal(ORIGIN9_MILAN_MODEL),choices:z.array(z.object({finish_reason:z.enum(["stop","length"]),message:z.object({role:z.literal("assistant"),content:z.string().trim().min(1).max(16000),tool_calls:z.never().optional()})})).length(1)}).safeParse(raw);
    if(!out.success||response.headers.get("x-igseek-checkpoint")!==target.checkpoint)return fail(502,"origin_unverified_response");
    const text=out.data.choices[0].message.content;if(checkContent(text).blocked||isChinaSensitive(text)||protocolMarker.test(text))return fail(422,"origin_content_unavailable");
    const display=sanitizeOriginSelfAttribution(text,last.content);
    return ownerJson({ok:true,model:ORIGIN9_MILAN_MODEL,source:"model",text:display.text,...(display.changed?{identityAdjusted:true}:{}),...(badge?{toolReceipt:badge}:{}),truncated:out.data.choices[0].finish_reason==="length"});
  }catch(e){console.warn("[origin9-milan] transport failure",e instanceof Error?e.name:"unknown");return fail(signal.aborted?504:503,signal.aborted?"origin_request_cancelled_or_timed_out":"origin_backend_unavailable");}
}
