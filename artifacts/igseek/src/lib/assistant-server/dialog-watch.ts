// Reuses the authenticated assistant scheduler. No new deployments, provider
// calls, browser cookies, user bearer tokens, or push subscriptions are needed.
import {randomUUID} from "node:crypto";
import {getPostgresPool,isPostgresConfigured} from "../../db/postgres";
import {publicWatchUrl} from "../browser-public-network";
import {readPublicRevision} from "../dialog-browser-monitor";
import {AssistantError,decrypt,encrypt,initStore,locked,read,write} from "./store";

const MIN=60_000, STEP=15*MIN,LIFE=24*60*MIN;
const KIND="dialog_url_watch_v1",ID="browser-watch-v1",HEART="browser-watch-heartbeat-v1";
type State="running"|"stopped"|"complete"|"failed";
type Row={scope:string;state:State;expires:number;due:number;checks:number;changes:number;errors:number;last:number;target?:string;digest?:string;lease?:string};
type Heart={last:number;prior:number};
type Operation="start"|"status"|"stop";
const baseRead=async(owner:string)=>read<Row>(owner,ID);
const store={
 read:baseRead,save:(owner:string,row:Row)=>write(owner,ID,KIND,row),
 lock:<T>(owner:string,fn:()=>Promise<T>)=>locked(owner,ID,fn),
 seal:encrypt,unseal:(owner:string,v:string)=>decrypt<string>(owner,v),
 heartbeat:()=>read<Heart>("system",HEART),
 configured:()=>isPostgresConfigured()&&Boolean(process.env.SESSION_SECRET)&&process.env.ASSISTANT_BACKGROUND_ENABLED==="true"&&
   (process.env.VERCEL!=="1"||Boolean(process.env.CRON_SECRET)),
 persisted:()=>isPostgresConfigured(),now:Date.now,revision:readPublicRevision,
};
export const isDurableWatchConfigured=store.configured;
type Store=typeof store;
const validScope=(v:string)=>/^[a-f0-9]{64}$/.test(v);
function fresh(h:Heart|null,now:number){return !!h&&h.last<=now&&now-h.last<5*MIN&&h.last-h.prior>=30_000&&h.last-h.prior<=5*MIN;}
function finish(row:Row,state:State){row.state=state;delete row.lease;delete row.target;delete row.digest;}
const failed=(code:string)=>({ok:false,code});
const summary=(r:Row,healthy:boolean)=>({state:r.state==="running"&&!healthy?"paused":r.state,checks:r.checks,changes:r.changes,errors:r.errors,lastCheck:r.last,expiresAt:r.expires,intervalMinutes:15});
export async function durableWatchCommand(op:Operation,owner:string,scope:string,url?:string,db:Store=store):Promise<Record<string,unknown>>{
 if(!owner||!validScope(scope))return failed("browser_auth_required");
 let target:URL|undefined;
 if(op==="start"){try{target=publicWatchUrl(url!);}catch{return failed("browser_watch_target");}}
 if(!db.persisted()||(op==="start"&&!db.configured()))return failed("browser_watch_scheduler_unavailable");
 try{
   return await db.lock(owner,async()=>{
     const now=db.now(),r=await db.read(owner);
     // No cross-dialog metadata; the same owner's global quota reveals capacity only.
     if(r?.state==="running"&&r.expires<=now){finish(r,"complete");await db.save(owner,r);}
     if(op==="stop"){
       if(r?.scope!==scope)return {ok:true,watch:{state:"none"}};
       if(r.state==="running"){finish(r,"stopped");await db.save(owner,r);}
       return {ok:true,watch:summary(r,true)};
     }
     const healthy=db.configured()&&fresh(await db.heartbeat(),now);
     if(op==="status")return {ok:true,watch:r?.scope===scope?summary(r,healthy):{state:"none"}};
     if(!healthy)return failed("browser_watch_scheduler_unavailable");
     if(r?.state==="running")return failed("browser_watch_long_busy");
     const row:Row={scope,state:"running",target:db.seal(owner,target!.href),expires:now+LIFE,
       due:Math.max(now,r?.due??0),checks:0,changes:0,errors:0,last:0};
     await db.save(owner,row);
     return {ok:true,watch:summary(row,true)};
   });
 }catch(e){return failed(e instanceof AssistantError&&e.status===409?"browser_busy":"browser_watch_storage_unavailable");}
}
export async function tickOneWatch(owner:string,db:Store=store){
 const claim=await db.lock(owner,async()=>{
   const r=await db.read(owner),now=db.now();
   if(!r||r.state!=="running")return;
   if(r.expires<=now){finish(r,"complete");await db.save(owner,r);return;}
   if(r.due>now||!r.target)return;
   const token=randomUUID();r.lease=token;r.due=now+STEP;await db.save(owner,r);
   return {token,target:r.target,expires:r.expires};
 });
 if(!claim)return;
 let digest:string|undefined;
 try{digest=await db.revision(publicWatchUrl(db.unseal(owner,claim.target)),AbortSignal.timeout(Math.max(1,Math.min(8000,claim.expires-db.now()))));}catch{/* error counter only */}
 await db.lock(owner,async()=>{
   const r=await db.read(owner);
   // Ignore late reads after cancel, replacement or lease expiry.
   if(!r||r.state!=="running"||r.lease!==claim.token)return;
   delete r.lease;r.last=db.now();
   if(r.last>=r.expires)finish(r,"complete");
   else if(digest){
     if(r.digest!==undefined&&r.digest!==digest)r.changes++;
     r.digest=digest;r.checks++;
   }else if(++r.errors>=3)finish(r,"failed");
   await db.save(owner,r);
 });
}
// Authenticated cron or trusted Express timer only, at most four 8-second
// cookie-free reads per tick. Heartbeats verify ticks, config alone cannot.
export async function tickDurableWatches(){
 if(!store.configured())return;
 await initStore();
 await locked("system",HEART,async()=>{
   const now=Date.now(),h=await store.heartbeat();
   if(!h||now-h.last>=30_000)await write("system",HEART,"watch_scheduler_heartbeat",{last:now,prior:h?.last??0});
 });
 const rows=await getPostgresPool().query("SELECT owner_id FROM igseek_assistant_records WHERE kind=$1 AND data->>'state'='running' AND (data->>'due')::bigint <= $2 ORDER BY (data->>'due')::bigint LIMIT 4",[KIND,Date.now()]);
 await Promise.all(rows.rows.map(async row=>{try{await tickOneWatch(String(row.owner_id));}catch{/* next tick retries */}}));
}
