import {auth} from "@/lib/firebase";
export type OwnerSection="me"|"access"|"operations"|"community"|"audit"|"command"|"origin";
export type Row=Record<string,unknown>;
export const row=(v:unknown):Row=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Row:{};
export const string=(v:unknown):string=>typeof v==="string"?v:"";
export const rows=(v:unknown):Row[]=>Array.isArray(v)?v.map(row):[];
export const strings=(v:unknown):string[]=>Array.isArray(v)?v.filter((x):x is string=>typeof x==="string"):[];
export const num=(v:unknown):number|null=>typeof v==="number"&&Number.isFinite(v)?v:null;
export const validDate=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v));
export const dateText=(v:unknown,lang:string)=>validDate(v)?new Date(v).toLocaleString(lang):null;
export const isCurrentOwnerAccount=(uid:string)=>!!uid&&auth.currentUser?.uid===uid&&!auth.currentUser.isAnonymous;
export class OwnerRequestError extends Error{constructor(public status:number,public code:string){super("Owner request failed");}}
export async function ownerRequest(uid:string,section:OwnerSection,{query={},body,signal}:{query?:Record<string,string>;body?:Row;signal?:AbortSignal}={}):Promise<Row>{
 const account=auth.currentUser;
 if(!account||!isCurrentOwnerAccount(uid)||signal?.aborted)throw new OwnerRequestError(401,"not_signed_in");
 const token=await account.getIdToken();
 if(!token||auth.currentUser!==account||signal?.aborted)throw new OwnerRequestError(401,"not_signed_in");
 const url="/api/owner?"+new URLSearchParams({section,...query});
 const response=await fetch(url,{method:body?"POST":"GET",cache:"no-store",credentials:"same-origin",signal,
   headers:{Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(section==="access"?{...body,section}:body)}:{})});
 const data=row(await response.json().catch(()=>null));
 if(auth.currentUser!==account||!isCurrentOwnerAccount(uid)||signal?.aborted)throw new OwnerRequestError(401,"not_signed_in");
 if(!response.ok||data.ok===false||Object.keys(data).length===0)throw new OwnerRequestError(response.status,string(data.error)||string(data.code));
 return data;
}
export async function verifiedOwner(uid:string,signal:AbortSignal){
 const r=await ownerRequest(uid,"me",{signal});return r.ok===true&&r.role==="owner"&&r.ownerId===uid&&isCurrentOwnerAccount(uid);
}
