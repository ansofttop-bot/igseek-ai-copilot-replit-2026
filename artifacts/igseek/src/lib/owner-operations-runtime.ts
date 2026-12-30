// Server-only emergency gates. No cached default when an enabled store fails.
import { getOwnerPool, ownerSubsystemEnabled } from "./owner-store";
import { OWNER_OPERATION_MODELS, parseOwnerOperationRow, type OwnerFeature, type OwnerOperationRow } from "./owner-operations-contract";

export const OWNER_OPERATIONS_TABLE="igseek_owner_ops_v1.runtime_settings";
export function ownerOperationsEnabled(env:NodeJS.ProcessEnv=process.env) {
  return ownerSubsystemEnabled(env) && env.IGSEEK_OWNER_OPERATIONS_ENABLED==="1";
}
type Reader={query: (sql:string)=>Promise<{rows:unknown[]}>};
export async function readOwnerOperations(db:Reader):Promise<OwnerOperationRow>{
  const {rows}=await db.query("SELECT revision::text, settings, previous_settings FROM "+OWNER_OPERATIONS_TABLE+" WHERE singleton=TRUE");
  const parsed=rows.length===1?parseOwnerOperationRow(rows[0]):null;
  if(!parsed)throw new Error("owner_operations_unavailable");
  return parsed;
}
export async function readEnabledOwnerOperations():Promise<OwnerOperationRow|null>{
  return ownerOperationsEnabled()?readOwnerOperations(getOwnerPool()):null;
}
type BlockCode="owner_maintenance"|"owner_provider_paused"|"owner_model_disabled"|"owner_feature_disabled"|"owner_operations_unavailable";
const errors:Record<BlockCode,string>={
 owner_maintenance:"IGseek server is in read-only maintenance. Please try again later.",
 owner_provider_paused:"IGseek text provider is temporarily paused.",
 owner_model_disabled:"This text model is temporarily unavailable.",
 owner_feature_disabled:"This feature is temporarily unavailable.",
 owner_operations_unavailable:"IGseek operations settings are temporarily unavailable.",
};
function blocked(code:BlockCode):Response{
  return Response.json({error:errors[code],code},{status:503,headers:{"cache-control":"private, no-store","retry-after":"60"}});
}
const readMethods=new Set(["GET","HEAD","OPTIONS"]);
const isOwnerPath=(p:string)=>p==="/api/owner"||p.startsWith("/api/owner/");
const healthPath=(p:string)=>p==="/api/health"||p==="/healthz";
// These GET handlers cause background/OAuth writes or may export LLM calls.
const sideEffectRead=(p:string)=>p==="/api/assistant/cron"||p==="/api/assistant/oauth/callback"||p==="/api/auth/github/callback"||p==="/api/auth/github/url";
function requestFeature(p:string,method:string):OwnerFeature|null{
  if(readMethods.has(method))return null;
  if(p==="/api/chat"||p==="/api/background-chat")return "chat";
  if(p==="/api/video/code-studio"||p==="/api/video/generate")return "video";
  if(p==="/api/wave/tts")return "wave-tts";
  if(p==="/api/playbook-step")return "playbook";
  if(p==="/api/assistant-reference")return "assistant-reference";
  if(p==="/api/air-revision")return "air-revision";
  return null;
}
/** Called at the real Vercel and Express API dispatchers before business routes.
 * Owner recovery and health remain reachable. Existing read routes stay open;
 * maintenance is explicitly a server API write gate, not a Firebase lock. */
export async function guardOwnerRuntimeRequest(request:Request,path?:string):Promise<Response|null>{
  if(!ownerOperationsEnabled())return null;
  const url=new URL(request.url);
  const p=(path??url.pathname).replace(/\/+$/,"")||"/";
  if(isOwnerPath(p)||healthPath(p)||!p.startsWith("/api/"))return null;
  const method=request.method.toUpperCase();
  if(readMethods.has(method)&&!sideEffectRead(p))return null;
  try {
    const row=await readEnabledOwnerOperations();
    if(!row)return null;
    if(row.settings.maintenance)return blocked("owner_maintenance");
    const feature=requestFeature(p,method);
    if(feature&&row.settings.disabledFeatures.includes(feature))return blocked("owner_feature_disabled");
    return null;
  }catch{return blocked("owner_operations_unavailable");}
}
/** Used inside real feature handlers too (e.g. background-dispatched chat and
 * video embedded in chat), not just one public routing alias. */
export async function guardOwnerFeature(feature:OwnerFeature):Promise<Response|null>{
  if(!ownerOperationsEnabled())return null;
  try{
    const row=await readEnabledOwnerOperations();if(!row)return null;
    if(row.settings.maintenance)return blocked("owner_maintenance");
    if(row.settings.disabledFeatures.includes(feature))return blocked("owner_feature_disabled");
    return null;
  }catch{return blocked("owner_operations_unavailable");}
}
export async function ownerBackgroundMayRun():Promise<boolean>{
  if(!ownerOperationsEnabled())return true;
  try{return !(await readEnabledOwnerOperations())?.settings.maintenance;}catch{return false;}
}
export class OwnerRuntimeUnavailable extends Error{
  readonly status=503;
  constructor(readonly code:BlockCode){super(errors[code]);this.name="OwnerRuntimeUnavailable";}
}
/** Check actual resolved model on every text transport / retry. Disabled
 * requests do not touch the upstream. Already-started requests may finish. */
export async function assertOwnerTextModelAllowed(modelId:string):Promise<void>{
  if(!ownerOperationsEnabled())return;
  let row:OwnerOperationRow|null;
  try{row=await readEnabledOwnerOperations();}catch{throw new OwnerRuntimeUnavailable("owner_operations_unavailable");}
  if(!row)return;
  if(row.settings.maintenance)throw new OwnerRuntimeUnavailable("owner_maintenance");
  if(row.settings.paused)throw new OwnerRuntimeUnavailable("owner_provider_paused");
  if(row.settings.disabledModels.includes(modelId))throw new OwnerRuntimeUnavailable("owner_model_disabled");
}
type ProviderSignal={modelId:string;state:"headers_ok"|"http_error"|"network_error";status:number|null;latencyMs:number;observedAt:string};
const observations=new Map<string,ProviderSignal>();
export function getOwnerProviderSignals():ProviderSignal[]{
  const cutoff=Date.now()-15*60_000;
  return [...observations.values()].filter(s=>Date.parse(s.observedAt)>=cutoff);
}
/** Only the last HTTP-header result per supported model, local to this
 * instance. No payload, URL, credentials, response body or user identity. */
export async function ownerTextProviderFetch(modelId:string,input:RequestInfo|URL,init?:RequestInit):Promise<Response>{
  await assertOwnerTextModelAllowed(modelId);
  const start=Date.now();
  const record=(state:ProviderSignal["state"],status:number|null)=>{
    if(!OWNER_OPERATION_MODELS.includes(modelId))return;
    observations.set(modelId,{modelId,state,status,latencyMs:Date.now()-start,observedAt:new Date().toISOString()});
  };
  try{const response=await fetch(input,init);record(response.ok?"headers_ok":"http_error",response.status);return response;}
  catch(e){if(!init?.signal?.aborted)record("network_error",null);throw e;}
}
