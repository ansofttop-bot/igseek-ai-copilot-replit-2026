// Owner community endpoint contract. No database or infrastructure imports.
export const audiences=["all","free","pro","ultra"] as const;
export type Audience=typeof audiences[number];
export type DecisionState="pending"|"accepted"|"rejected"|"assigned";
export type DecisionAssignee="owner"|"submitter"|null;
export type Metrics={
 registered:number|null;active:number|null;free:number|null;pro:number|null;ultra:number|null;
 modelUsage:null;errorRate:null;apiSpend:null;subscriptionSource:string;updatedAt:string;
};
export type Broadcast={id:string;text:string;audience:Audience;count:number|null;publishedAt:string;acknowledged:number|null};
export type Decision={id:string;text:string;submittedAt:string;state:DecisionState;assignee:DecisionAssignee;revision:number};
export type CommunityPoll={id:string;title:string;status:"published"|"closed";result:unknown|null};
export type CommunitySnapshot={broadcasts:Broadcast[];decisions:Decision[];polls:CommunityPoll[];availability:{broadcasts:boolean;decisions:boolean;polls:boolean}};
type BroadcastPayload={audience:Audience;text:string;count:number|null};
type PreviewState="prepared"|"in_progress"|"succeeded"|"rejected"|"unconfirmed";
type PublishState=Exclude<PreviewState,"prepared">;
export class CommunityError extends Error{constructor(public status:number,public code:string){super(code);}}
export type CommunityDependencies={
 authorize(request:Request):Promise<{uid:string}>;
 metrics():Promise<Metrics>;
 snapshot(uid:string):Promise<CommunitySnapshot>;
 validateNotice(text:string):string;
 prepare(uid:string,input:{kind:string;revision:string;payload:BroadcastPayload}):Promise<{actionId:string;expiresAt:string;state:PreviewState}>;
 publish(uid:string,input:{actionId:string;kind:string;revision:string;payload:BroadcastPayload}):Promise<{state:PublishState;result?:string}>;
 review(uid:string,input:{id:string;revision:number;state:Exclude<DecisionState,"pending">;assignee:DecisionAssignee}):Promise<Decision>;
};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const decisionId=/^[a-f0-9]{64}$/;
const broadcastKind="community.broadcast",revision="owner-community-notice-v1";
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"cache-control":"private,no-store","vary":"Authorization","x-content-type-options":"nosniff"}});
const invalid=()=>new CommunityError(400,"owner_invalid_action");
const exact=(b:Record<string,unknown>,keys:string[])=>Object.keys(b).every(k=>keys.includes(k));
const audience=(v:unknown):v is Audience=>typeof v==="string"&&(audiences as readonly string[]).includes(v);
const count=(v:unknown):v is number|null=>v===null||(typeof v==="number"&&Number.isSafeInteger(v)&&v>=0);
const missingMetrics=():Metrics=>({registered:null,active:null,free:null,pro:null,ultra:null,modelUsage:null,errorRate:null,apiSpend:null,subscriptionSource:"unavailable",updatedAt:new Date().toISOString()});
export function audienceCount(metrics:Metrics,segment:Audience){
 return segment==="all"?metrics.registered:metrics[segment];
}
function safeMetric(value:unknown):number|null{return count(value)?value:null;}
function cleanMetrics(raw:Metrics):Metrics{
 return {registered:safeMetric(raw.registered),active:safeMetric(raw.active),free:safeMetric(raw.free),pro:safeMetric(raw.pro),ultra:safeMetric(raw.ultra),
  modelUsage:null,errorRate:null,apiSpend:null,
  subscriptionSource:typeof raw.subscriptionSource==="string"&&["verified_pg_entitlements","verified_rest_entitlements","unavailable"].includes(raw.subscriptionSource)?raw.subscriptionSource:"unavailable",
  updatedAt:typeof raw.updatedAt==="string"&&Number.isFinite(Date.parse(raw.updatedAt))?new Date(raw.updatedAt).toISOString():new Date().toISOString()};
}
async function boundedBody(request:Request):Promise<Record<string,unknown>>{
 if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||"")||!request.body||Number(request.headers.get("content-length")||0)>8192)throw invalid();
 const reader=request.body.getReader(),chunks:Uint8Array[]=[];let total=0;
 try{
  while(true){const next=await reader.read();if(next.done)break;total+=next.value.length;if(total>8192){await reader.cancel();throw invalid();}chunks.push(next.value);}
  const parsed=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks,total)));
  if(!parsed||Array.isArray(parsed)||typeof parsed!=="object")throw invalid();
  return parsed;
 }catch{throw invalid();}finally{reader.releaseLock();}
}
const countNote=(segment:Audience,n:number|null)=>n===null?
 "Exact audience count is unavailable. Delivery is evaluated for the selected segment at the next signed-in app visit; no external message is sent.":segment==="pro"||segment==="ultra"?
 "This is the currently verified entitlement count in the main subscription store, not a guaranteed recipient total. Eligibility is rechecked at sign-in.": 
 "Current verified count; membership can change before the next signed-in app visit.";
function parsePayload(body:Record<string,unknown>,validate:(s:string)=>string):BroadcastPayload{
 if(!audience(body.audience)||typeof body.text!=="string"||!count(body.count))throw invalid();
 let text:string;try{text=validate(body.text);}catch{throw invalid();}
 if(!text||text!==body.text)throw invalid();
 return {audience:body.audience,text,count:body.count};
}
function errorResponse(e:unknown){
 const status=Number((e as {status?:unknown})?.status);
 const code=(e as {code?:unknown})?.code;
 if([400,401,403,409,413,429,503].includes(status)&&typeof code==="string"&&/^[a-z][a-z0-9_]{2,63}$/.test(code))
  return json({ok:false,code},status);
 return json({ok:false,code:"owner_community_unavailable"},503);
}
export function createOwnerCommunityHandler(deps:CommunityDependencies){
 const metrics=async()=>{try{return cleanMetrics(await deps.metrics());}catch{return missingMetrics();}};
 return async(request:Request):Promise<Response>=>{
  try{
   if(request.method!=="GET"&&request.method!=="POST")return json({ok:false,code:"method_not_allowed"},405);
   const {uid}=await deps.authorize(request);
   if(request.method==="GET"){
    const [stats,data]=await Promise.all([metrics(),deps.snapshot(uid)]);
    // Do not return a late result under a revoked or switched owner session.
    if((await deps.authorize(request)).uid!==uid)throw new CommunityError(403,"owner_access_denied");
    return json({ok:true,metrics:stats,...data});
   }
   const b=await boundedBody(request);
   if(b.action==="previewBroadcast"){
    if(!exact(b,["action","audience","text"])||!audience(b.audience)||typeof b.text!=="string")throw invalid();
    let text:string;try{text=deps.validateNotice(b.text);}catch{throw invalid();}
    const n=audienceCount(await metrics(),b.audience);
    const payload={audience:b.audience,text,count:n};
    const prepared=await deps.prepare(uid,{kind:broadcastKind,revision,payload});
    return json({ok:true,preview:{...prepared,revision,...payload,countNote:countNote(payload.audience,n)}});
   }
   if(b.action==="confirmBroadcast"){
    if(!exact(b,["action","actionId","revision","audience","text","count","confirm"])||b.confirm!==true||typeof b.actionId!=="string"||!uuid.test(b.actionId)||b.revision!==revision)throw new CommunityError(409,"owner_confirmation_required");
    const payload=parsePayload(b,deps.validateNotice);
    const performed=await deps.publish(uid,{actionId:b.actionId,kind:broadcastKind,revision,payload});
    return json({ok:true,state:performed.state,...(performed.state==="succeeded"?{broadcastId:performed.result??b.actionId}:{})});
   }
   if(b.action==="reviewDecision"){
    if(!exact(b,["action","id","revision","state","assignee","confirm"])||b.confirm!==true||typeof b.id!=="string"||!decisionId.test(b.id)||typeof b.revision!=="number"||!Number.isSafeInteger(b.revision)||b.revision<0||(b.state!=="accepted"&&b.state!=="rejected"&&b.state!=="assigned")||
      (b.state==="assigned"?(b.assignee!=="owner"&&b.assignee!=="submitter"):b.assignee!==null))throw invalid();
    const result=await deps.review(uid,{id:b.id,revision:b.revision,state:b.state,assignee:b.assignee as DecisionAssignee});
    return json({ok:true,decision:result});
   }
   throw invalid();
  }catch(e){return errorResponse(e);}
 };
}
