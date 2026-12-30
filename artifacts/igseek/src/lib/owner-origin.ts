// Server-only founder identity. Never infer ownership from profile metadata.
import type {PoolClient} from "pg";
import {requireOwner,ownerJson,ownerError,OwnerAccessError} from "./owner-access";
import {getOwnerPool,getActiveOwnerUid,prepareOwnerAction,runOwnerAction} from "./owner-store";
import {safeCreatorImage} from "./creator-personalization";
import {sanitizeSpaceRaster} from "./space-raster";
import {readJson} from "./isolated-text-http";

const SCHEMA="igseek_owner_origin_v1", PROFILE=SCHEMA+".profiles", TIMELINE=SCHEMA+".timeline";
const TITLE="Founder & Owner of IGseek",BADGE="Origin",SIGNATURE="IGseek Origin";
const themes=["system","light","dark"] as const,fonts=["system","rounded","serif","mono"] as const;
export type OriginEditable={displayName:string;bio:string;theme:typeof themes[number];color:string;font:typeof fonts[number];avatar:string|null;background:string|null;emoji:string|null;status:string|null;signature:string};
export const defaultOriginProfile:OriginEditable={displayName:"IGseek",bio:"",theme:"dark",color:"#a74c50",font:"system",avatar:null,background:null,emoji:null,status:null,signature:""};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const only=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).every(k=>keys.includes(k));
const unsafe=/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u;
const plain=(x:unknown,max:number,empty=false)=>typeof x==="string"&&(empty||x.trim().length>0)&&x.length<=max&&!unsafe.test(x)?x.trim():null;
const invalid=()=>new OwnerAccessError(400,"invalid_origin_input");
const revision=(v:unknown)=>typeof v==="string"&&/^(?:0|[1-9]\d{0,14})$/.test(v);
const uuid=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const publicProfile=(profile:OriginEditable)=>({...profile,title:TITLE,badge:BADGE});
function image(input:unknown,limit:number):string|null|undefined{
 if(input===null)return null;
 const jpeg=safeCreatorImage(input,limit);if(!jpeg)return undefined;
 const approved=sanitizeSpaceRaster(jpeg);return approved&&approved.length<=limit?approved:undefined;
}
function optionalText(value:unknown,max:number){return value===null?null:plain(value,max);}
export function readOriginProfile(input:unknown):OriginEditable|null{
 if(!object(input)||!only(input,Object.keys(defaultOriginProfile))||Object.keys(input).length!==Object.keys(defaultOriginProfile).length)return null;
 const displayName=plain(input.displayName,48),bio=plain(input.bio,240,true),signature=plain(input.signature,80,true);
 if(!displayName||bio===null||signature===null||!themes.includes(input.theme as any)||!fonts.includes(input.font as any)||typeof input.color!=="string"||!/^#[0-9a-f]{6}$/i.test(input.color))return null;
 const avatar=image(input.avatar,200_000),background=image(input.background,800_000),emoji=optionalText(input.emoji,32),status=optionalText(input.status,80);
 if(avatar===undefined||background===undefined||(input.emoji!==null&&emoji===null)||(input.status!==null&&status===null))return null;
 if(emoji&&!/^(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Emoji_Modifier}|\uFE0F|\u200D|[0-9#*\u20e3])+$/u.test(emoji))return null;
 return {displayName,bio,theme:input.theme as OriginEditable["theme"],color:input.color.toLowerCase(),font:input.font as OriginEditable["font"],avatar,background,emoji,status,signature};
}
export type OriginEntry={title:string;summary:string;publishedAt:string};
export function readOriginEntry(input:unknown,now=Date.now()):OriginEntry|null{
 if(!object(input)||!only(input,["title","summary","publishedAt"])||Object.keys(input).length!==3)return null;
 const title=plain(input.title,100),summary=plain(input.summary,600);
 if(!title||!summary||typeof input.publishedAt!=="string"||!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)?$/.test(input.publishedAt))return null;
 const at=Date.parse(input.publishedAt);if(!Number.isFinite(at)||at>now||at<Date.parse("2015-01-01T00:00:00Z"))return null;
 const iso=new Date(at).toISOString();if(input.publishedAt.length===10?iso.slice(0,10)!==input.publishedAt:iso!==(input.publishedAt.length===20?input.publishedAt.replace(/Z$/,".000Z"):input.publishedAt))return null;
 return {title,summary,publishedAt:new Date(at).toISOString()};
}
type Db=Pick<PoolClient,"query">;
async function snapshot(db:Db,uid:string){
 const row=(await db.query(`SELECT revision,public_profile FROM ${PROFILE} WHERE owner_uid=$1`,[uid])).rows[0];
 const rev=row?String(row.revision):"0";if(!revision(rev))throw Error("Origin storage");
 const profile=row?.public_profile==null?null:readOriginProfile(row.public_profile);if(row?.public_profile!=null&&!profile)throw Error("Origin profile invalid");
 const rows=(await db.query(`SELECT id,title,summary,published_at FROM ${TIMELINE} WHERE owner_uid=$1 ORDER BY published_at DESC,id LIMIT 100`,[uid])).rows;
 const timeline=rows.flatMap(r=>{const entry=readOriginEntry({title:r.title,summary:r.summary,publishedAt:new Date(r.published_at).toISOString()});return entry&&uuid(r.id)?[{id:r.id,...entry,signature:SIGNATURE,source:"owner_verified" as const}]:[];});
 return {revision:rev,profile,timeline};
}
async function writeRevision(db:Db,uid:string,expected:string,profile:OriginEditable|null,replace:boolean){
 const r=expected==="0"?await db.query(`INSERT INTO ${PROFILE}(owner_uid,revision,public_profile) VALUES($1,1,$2::jsonb) ON CONFLICT(owner_uid) DO NOTHING RETURNING revision`,[uid,replace?JSON.stringify(profile):null]):replace?await db.query(`UPDATE ${PROFILE} SET revision=revision+1,public_profile=$3::jsonb,updated_at=now() WHERE owner_uid=$1 AND revision=$2::bigint RETURNING revision`,[uid,expected,JSON.stringify(profile)]):await db.query(`UPDATE ${PROFILE} SET revision=revision+1,updated_at=now() WHERE owner_uid=$1 AND revision=$2::bigint RETURNING revision`,[uid,expected]);
 if(r.rowCount!==1)throw new OwnerAccessError(409,"origin_revision_conflict");return String(r.rows[0].revision);
}
// Public Space authors are compared against one verified server UID lookup.
// This helper never returns a profile/UID to the browser. Missing migration,
// disabled/revoked grants, or unpublished profile produce no badge.
export async function originOnPage(authors:string[]):Promise<string|null>{
 if(!authors.length)return null;
 try{const uid=await getActiveOwnerUid();if(!uid||!authors.includes(uid))return null;
  const row=(await getOwnerPool().query(`SELECT public_profile FROM ${PROFILE} WHERE owner_uid=$1`,[uid])).rows[0];
  return row&&readOriginProfile(row.public_profile)?uid:null;
 }catch{return null;}
}
export async function handlePublicOwnerOrigin(request:Request){
 if(request.method!=="GET")return ownerJson({ok:false,code:"method_not_allowed"},405);
 try{
  const params=new URL(request.url).searchParams;
  if([...params.keys()].some(k=>k!=="section"&&k!=="authorId")||params.getAll("authorId").length>1)return ownerJson({ok:false,code:"invalid_origin_query"},400);
  const author=params.get("authorId"),uid=await getActiveOwnerUid();
  if(!uid||(author!==null&&author!==uid))return ownerJson({ok:true,profile:null,timeline:[]});
  const s=await snapshot(getOwnerPool(),uid);
  if(!s.profile||await getActiveOwnerUid()!==uid)return ownerJson({ok:true,profile:null,timeline:[]});
  return ownerJson({ok:true,profile:publicProfile(s.profile),timeline:s.timeline});
 }catch{return ownerJson({ok:false,code:"origin_unavailable"},503);}
}
export async function handleOwnerOrigin(request:Request){
 try{
  const {uid}=await requireOwner(request);
  if(request.method==="GET"){
   const s=await snapshot(getOwnerPool(),uid);
   return ownerJson({ok:true,profile:publicProfile(s.profile??defaultOriginProfile),published:!!s.profile,revision:s.revision,timeline:s.timeline});
  }
  if(request.method!=="POST")return ownerJson({ok:false,code:"method_not_allowed"},405);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))throw invalid();
  const input=await readJson(request,1_100_000,request.signal).catch(()=>null);if(!object(input)||!revision(input.expectedRevision))throw invalid();
  const action=input.action,entryAction=action==="prepareTimeline"||action==="confirmTimeline",prepare=action==="prepare"||action==="prepareTimeline",confirm=action==="confirm"||action==="confirmTimeline";
  if(!prepare&&!confirm||!only(input,["action","expectedRevision",entryAction?"entry":"profile",...(confirm?["actionId","confirm"]:[])]))throw invalid();
  const payload=entryAction?readOriginEntry(input.entry):readOriginProfile(input.profile);if(!payload)throw invalid();
  const expected=String(input.expectedRevision),kind=entryAction?"origin.timeline":"origin.profile";
  if(prepare){const s=await snapshot(getOwnerPool(),uid);if(s.revision!==expected)throw new OwnerAccessError(409,"origin_revision_conflict");
   const prepared=await prepareOwnerAction(uid,{kind,revision:expected,payload});return ownerJson({ok:true,...prepared,preview:{expectedRevision:expected,...(entryAction?{entry:payload}:{profile:payload})}});
  }
  if(!uuid(input.actionId)||input.confirm!==true)throw invalid();
  const result=await runOwnerAction(uid,{actionId:String(input.actionId),kind,revision:expected,payload},async(db:PoolClient)=>{
   const updated=await writeRevision(db,uid,expected,entryAction?null:payload as OriginEditable,!entryAction);
   if(entryAction){const {title,summary,publishedAt}=payload as OriginEntry;const count=(await db.query(`SELECT count(*)::int AS n FROM ${TIMELINE} WHERE owner_uid=$1`,[uid])).rows[0]?.n;
    if(count>=100)throw new OwnerAccessError(409,"origin_timeline_limit");
    const inserted=await db.query(`INSERT INTO ${TIMELINE}(owner_uid,id,title,summary,published_at) VALUES($1,$2,$3,$4,$5::timestamptz) RETURNING id`,[uid,input.actionId,title,summary,publishedAt]);if(inserted.rowCount!==1)throw Error("Origin release insert");}
   return {revision:updated};
  });
  if(result.state!=="succeeded")return ownerJson({ok:false,state:result.state,code:"origin_action_not_applied"},409);
  const s=await snapshot(getOwnerPool(),uid);return ownerJson({ok:true,state:"succeeded",profile:publicProfile(s.profile??defaultOriginProfile),published:!!s.profile,revision:s.revision,timeline:s.timeline});
 }catch(e){return ownerError(e);}
}
