import type { PoolClient } from "pg";
import { requireOwner, OwnerAccessError, ownerJson, ownerError } from "./owner-access";
import { withOwnerTransaction, runOwnerAction, prepareOwnerAction } from "./owner-store";
import {
  OWNER_OPERATION_MODELS, OWNER_OPERATION_FEATURES, parseOwnerOperationsSettings,
  validOwnerOperationsRevision, ownerSettingsEqual, type OwnerOperation, type OwnerOperationRow,
  type OwnerOperationsSettings,
} from "./owner-operations-contract";
import {
  OWNER_OPERATIONS_TABLE, readOwnerOperations, ownerOperationsEnabled, getOwnerProviderSignals,
} from "./owner-operations-runtime";
import { getAiRouterHealthSummary } from "./ai-router";

const EVENTS="igseek_owner_ops_v1.events";
const invalid=()=>new OwnerAccessError(400,"owner_operations_invalid");
const unavailable=()=>new OwnerAccessError(503,"owner_operations_unavailable");
const revisionConflict=()=>new OwnerAccessError(409,"owner_revision_conflict");
type Event={revision:string;operation:OwnerOperation;createdAt:string};
type ConfiguredSnapshot=OwnerOperationRow&{recentEvents:Event[]};

function safeMeta(value:string|undefined,regex:RegExp):string|null {
  return value&&regex.test(value)?value:null;
}
function operationalHealth(settings:OwnerOperationsSettings|null,storage:"available"|"unconfigured"|"unavailable") {
  // Health is based on this running instance; no synthetic uptime/latency,
  // external infrastructure permissions, or decrypted credential values.
  const id=safeMeta(process.env.VERCEL_DEPLOYMENT_ID,/^dpl_[A-Za-z0-9]{1,128}$/);
  const commit=safeMeta(process.env.VERCEL_GIT_COMMIT_SHA,/^[a-f0-9]{40}$/i);
  const branch=safeMeta(process.env.VERCEL_GIT_COMMIT_REF,/^[A-Za-z0-9._/-]{1,160}$/);
  const environment=safeMeta(process.env.VERCEL_ENV,/^(production|preview|development)$/);
  const configured=getAiRouterHealthSummary().configuredProviders.aikeys;
  return {
    runtime:{state:"serving",checkedAt:new Date().toISOString(),uptimeSeconds:Math.floor(process.uptime())},
    provider:{
      state:settings?.paused||settings?.maintenance?"disabled":storage==="unavailable"?"unknown":configured?"configured":"unconfigured",
      scope:"this-instance-http-headers",observations:getOwnerProviderSignals(),
    },
    deployment:{state:id||commit?"reported":"unavailable",id,commit,branch,environment},
    storage:{state:storage},
  };
}
async function readSnapshot(db:PoolClient):Promise<ConfiguredSnapshot>{
  const row=await readOwnerOperations(db);
  const history=await db.query("SELECT revision::text,operation,created_at FROM "+EVENTS+" ORDER BY revision DESC LIMIT 20");
  const recentEvents:Event[]=history.rows.map(event=>{
    if(!validOwnerOperationsRevision(event.revision)||(event.operation!=="configure"&&event.operation!=="restore"))throw unavailable();
    const timestamp=new Date(event.created_at).toISOString();
    return {revision:event.revision,operation:event.operation,createdAt:timestamp};
  });
  return {...row,recentEvents};
}
function shape(row:ConfiguredSnapshot|null,storage:"available"|"unconfigured"|"unavailable"){
  return {
    available:row!==null,revision:row?.revision??null,settings:row?.settings??null,previousSettings:row?.previousSettings??null,
    supportedModels:[...OWNER_OPERATION_MODELS],supportedFeatures:[...OWNER_OPERATION_FEATURES],
    // Current architecture has one text provider. Never imply alternative
    // credentials/adapters or a privileged infrastructure rollback exist.
    controls:{
      providerSwitch:{available:false,reason:"single_text_provider"},
      deploymentRollback:{available:false,reason:"infrastructure_action_not_configured"},
    },
    health:operationalHealth(row?.settings??null,storage),recentEvents:row?.recentEvents??[],
  };
}
async function snapshot(uid:string){
  if(!ownerOperationsEnabled())return shape(null,"unconfigured");
  try{return shape(await withOwnerTransaction(uid,readSnapshot),"available");}
  catch(e){if(e instanceof OwnerAccessError&&e.status!==503)throw e;return shape(null,"unavailable");}
}
async function body(request:Request):Promise<Record<string,unknown>>{
  if(!request.body||!/^application\/json(?:;|$)/i.test(request.headers.get("content-type")||"")||
      Number(request.headers.get("content-length"))>8192)throw invalid();
  const reader=request.body.getReader(), chunks:Uint8Array[]=[];let total=0;
  try{
    while(true){
      const read=await reader.read();if(read.done)break;
      total+=read.value.length;
      if(total>8192){await reader.cancel().catch(()=>{});throw invalid();}
      chunks.push(read.value);
    }
    const value=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks,total)));
    if(!value||typeof value!=="object"||Array.isArray(value))throw invalid();
    return value;
  }catch{throw invalid();}finally{reader.releaseLock();}
}
function target(row:OwnerOperationRow,operation:OwnerOperation,revision:string,settings:OwnerOperationsSettings|null){
  if(row.revision!==revision)throw revisionConflict();
  const desired=operation==="restore"?row.previousSettings:settings;
  if(!desired)throw new OwnerAccessError(409,"owner_restore_unavailable");
  if(ownerSettingsEqual(desired,row.settings))throw new OwnerAccessError(409,"owner_no_change");
  return desired;
}
export async function handleOwnerOperations(request:Request):Promise<Response>{
  try{
    // Re-check the singleton grant via the foundation, separately from any
    // creator, co-owner or subscription feature. Do not trust caller UID.
    const {uid}=await requireOwner(request);
    if(request.method==="GET")return ownerJson({ok:true,...await snapshot(uid)});
    if(request.method!=="POST")throw new OwnerAccessError(405,"owner_method_not_allowed");
    if(!ownerOperationsEnabled())throw unavailable();
    const b=await body(request);
    const preview=b.action==="preview",op=preview?b.operation:b.action;
    if(op!=="configure"&&op!=="restore"||!validOwnerOperationsRevision(b.expectedRevision))throw invalid();
    const revision=b.expectedRevision;
    const allowed=preview?["action","operation","expectedRevision",...(op==="configure"?["settings"]:[])]:
      ["action","expectedRevision","actionId","confirm",...(op==="configure"?["settings"]:[])];
    if(Object.keys(b).some(key=>!allowed.includes(key)))throw invalid();
    const settings=op==="configure"?parseOwnerOperationsSettings(b.settings):null;
    if(op==="configure"&&!settings)throw invalid();
    const payload={operation:op,...(settings?{settings}:{})};
    const kind="operations."+op;
    if(preview){
      const desired=await withOwnerTransaction(uid,async db=>target(await readOwnerOperations(db),op,revision,settings));
      const prepared=await prepareOwnerAction(uid,{kind,revision,payload});
      return ownerJson({ok:true,...prepared,preview:{operation:op,settings:desired,expectedRevision:revision}});
    }
    if(b.confirm!==true||typeof b.actionId!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(b.actionId))throw invalid();
    const result=await runOwnerAction(uid,{kind,revision,payload,actionId:b.actionId},async db=>{
      // Foundation owner lock and action/audit ledger plus explicit CAS in
      // the same PG transaction. A mismatch performs no change.
      const current=await readOwnerOperations(db);
      const desired=target(current,op,revision,settings);
      const updated=await db.query(
        "UPDATE "+OWNER_OPERATIONS_TABLE+" SET previous_settings=settings,settings=$2::jsonb,revision=revision+1,changed_at=clock_timestamp() WHERE singleton=TRUE AND revision=$1::bigint RETURNING revision::text",
        [revision,JSON.stringify(desired)]);
      const nextRevision=updated.rows[0]?.revision;
      if(updated.rowCount!==1||!validOwnerOperationsRevision(nextRevision))throw revisionConflict();
      await db.query("INSERT INTO "+EVENTS+"(revision,operation) VALUES($1::bigint,$2)",[nextRevision,op]);
      return {revision:nextRevision};
    });
    // Replaying the same confirmed action reads current truth instead of
    // performing it twice. Another successful action may have advanced revision.
    if(result.state!=="succeeded")return ownerJson({ok:false,state:result.state},result.state==="in_progress"?409:422);
    return ownerJson({ok:true,state:result.state,data:await snapshot(uid)});
  }catch(e){return ownerError(e);}
}
