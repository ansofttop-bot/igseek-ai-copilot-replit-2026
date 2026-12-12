import crypto from "node:crypto";
import {getPostgresPool,isPostgresConfigured} from "../db/postgres";
import {checkServerPhotoQuota,consumeServerPhotoQuota,releaseServerPhotoQuota,evaluateProHourlyImageRoute,recordProHourlyImageGeneration,DAILY_PHOTO_LIMIT,PHOTO_RESET_INTERVAL_MS,PRO_HOURLY_PAID_IMAGE_LIMIT,PRO_HOURLY_WINDOW_MS} from "./photo-limits-server";
type Kind="free"|"pro";
type Slot={id:string;at:number};
type State={slots:Slot[];resetAt:number};
type Reservation={id:string|null;allowed:boolean;used:number;limit:number;resetAt:number};
let ready:Promise<unknown>|undefined;
const localReservations=new Map<string,{actor:string;kind:Kind;at:number}>();
async function init(){ready??=getPostgresPool().query("CREATE TABLE IF NOT EXISTS igseek_image_quota_v2 (actor text NOT NULL, kind text NOT NULL, state jsonb NOT NULL DEFAULT '{\"slots\":[],\"resetAt\":0}'::jsonb, PRIMARY KEY(actor,kind))").catch(e=>{ready=undefined;throw e;});await ready;}
function requireDurable(){if(!isPostgresConfigured()&&(process.env.VERCEL==="1"||process.env.AWS_LAMBDA_FUNCTION_NAME))throw Error("Image quota storage unavailable. Try again later.");}
async function mutate<T>(actor:string,kind:Kind,fn:(s:State,now:number)=>T):Promise<T>{
  await init();const c=await getPostgresPool().connect();try{await c.query("BEGIN");
    await c.query("INSERT INTO igseek_image_quota_v2(actor,kind) VALUES($1,$2) ON CONFLICT DO NOTHING",[actor,kind]);
    const q=await c.query("SELECT state, (EXTRACT(EPOCH FROM clock_timestamp())*1000)::bigint AS now FROM igseek_image_quota_v2 WHERE actor=$1 AND kind=$2 FOR UPDATE",[actor,kind]);
    const now=Number(q.rows[0].now);const s=q.rows[0].state as State;
    if(kind==="free"&&s.resetAt>0&&s.resetAt<=now){s.slots=[];s.resetAt=0;}
    if(kind==="pro")s.slots=s.slots.filter(x=>x.at>now-PRO_HOURLY_WINDOW_MS);
    const result=fn(s,now);
    await c.query("UPDATE igseek_image_quota_v2 SET state=$3 WHERE actor=$1 AND kind=$2",[actor,kind,JSON.stringify(s)]);
    await c.query("COMMIT");return result;
  }catch(e){await c.query("ROLLBACK").catch(()=>{});throw e;}finally{c.release();}
}
export async function reserveImageSlot(actor:string,kind:Kind):Promise<Reservation>{
  requireDurable();const limit=kind==="free"?DAILY_PHOTO_LIMIT:PRO_HOURLY_PAID_IMAGE_LIMIT;
  if(!isPostgresConfigured()){
    const id=crypto.randomUUID();const now=Date.now();
    if(kind==="free"){const before=checkServerPhotoQuota(actor);if(!before.allowed)return {...before,id:null};const next=consumeServerPhotoQuota(actor);localReservations.set(id,{actor,kind,at:now});return {...next,allowed:true,id};}
    const route=evaluateProHourlyImageRoute(actor);if(route.usePollinationsFallback)return {id:null,allowed:false,used:route.countInLastHour,limit,resetAt:route.resetAt||0};
    const used=recordProHourlyImageGeneration(actor);localReservations.set(id,{actor,kind,at:now});return {id,allowed:true,used,limit,resetAt:0};
  }
  return mutate(actor,kind,(s,now)=>{
    const allowed=s.slots.length<limit;const id=allowed?crypto.randomUUID():null;
    if(id)s.slots.push({id,at:now});
    if(kind==="free"&&s.slots.length>=limit&&!s.resetAt)s.resetAt=now+PHOTO_RESET_INTERVAL_MS;
    const resetAt=kind==="free"?s.resetAt:s.slots.length>=limit?s.slots[0].at+PRO_HOURLY_WINDOW_MS:0;
    return {id,allowed,used:s.slots.length,limit,resetAt};
  });
}
export async function refundImageSlot(actor:string,kind:Kind,id:string):Promise<void>{
  requireDurable();
  if(!isPostgresConfigured()){
    const r=localReservations.get(id);if(!r||r.actor!==actor||r.kind!==kind)return;localReservations.delete(id);
    if(kind==="free"&&Date.now()-r.at<PHOTO_RESET_INTERVAL_MS)releaseServerPhotoQuota(actor);
    // Keep an attempted paid slot on uncertain provider failures to avoid duplicate charges.
    return;
  }
  await mutate(actor,kind,s=>{const before=s.slots.length;s.slots=s.slots.filter(x=>x.id!==id);if(kind==="free"&&before!==s.slots.length&&s.slots.length<DAILY_PHOTO_LIMIT)s.resetAt=0;});
}
export function completeImageSlot(id:string|null){if(id)localReservations.delete(id);}
